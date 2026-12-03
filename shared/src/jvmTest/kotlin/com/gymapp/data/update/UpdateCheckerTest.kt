package com.gymapp.data.update

import com.gymapp.data.sync.SupabaseConfig
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.ktor.utils.io.ByteReadChannel
import java.io.File
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * Uzaktan güncelleme kararının testleri.
 *
 * Bu modülün yanlış bir kararı iki yönde de pahalı: kaçırılan bir güncelleme
 * düzeltmenin hiç ulaşmaması, yanlış bir "zorunlu" ise telefonun açılmaması.
 * İkincisinin geri dönüşü de yok — kurtaracak güncelleme kilidin arkasında
 * kalır.
 *
 * Sözleşme AYRICA panelle karşılaştırılıyor: manifesti panel yazıyor, uygulama
 * okuyor ve ikisi ayrı dillerde yazılmış iki ayrı kod tabanında. Alan adları
 * sessizce ayrışabilir ve ayrışma ancak gerçek bir yayından sonra, telefonda
 * görünürdü.
 */
class UpdateCheckerTest {

    private fun manifestMetni(
        bicim: Int = 1,
        surumKodu: Int = 10200,
        surumAdi: String = "1.2.0",
        apkDosyaAdi: String = "nonstop-1.2.0.apk",
        apkSha256: String = "a".repeat(64),
        apkBoyut: Long = 21_004_412,
        enAzSurumKodu: Int = 1,
    ): String = """
        {
          "bicim": $bicim,
          "surumKodu": $surumKodu,
          "surumAdi": "$surumAdi",
          "apkDosyaAdi": "$apkDosyaAdi",
          "apkSha256": "$apkSha256",
          "apkBoyut": $apkBoyut,
          "imzaSha256": "b634bbca34c1e8b354bebadb3b91598591162e4787ab5b489fbb87618b8049fb",
          "derlemeCommit": "bac4be4",
          "enAzSurumKodu": $enAzSurumKodu,
          "notlar": "Gider kaydı kategoriye bağlandı.",
          "yayinZamani": "2026-12-03T12:34:56.000Z"
        }
    """.trimIndent()

    // ───────────────────────────────────────────────────────────────────────
    // Ayrıştırma
    // ───────────────────────────────────────────────────────────────────────

    @Test
    fun `gecerli manifest okunuyor`() {
        val m = assertNotNull(UpdateManifest.parse(manifestMetni()))
        assertEquals(10200, m.versionCode)
        assertEquals("1.2.0", m.versionName)
        assertEquals("nonstop-1.2.0.apk", m.apkFileName)
        assertEquals(21_004_412, m.apkSize)
        assertEquals("Gider kaydı kategoriye bağlandı.", m.notes)
        assertEquals("bac4be4", m.buildCommit)
    }

    @Test
    fun `bilinmeyen alanlar yoksayiliyor`() {
        // Sunucu bir gün alan eklerse eski uygulama ÇÖKMEMELİ.
        val ham = manifestMetni().trimEnd().dropLast(1) + """, "yeniAlan": 42 }"""
        assertNotNull(UpdateManifest.parse(ham))
    }

    @Test
    fun `tanimadigi bicim reddediliyor`() {
        // Alanların ANLAMI değiştiyse manifesti yanlış okumak, okumamaktan kötü.
        assertNull(UpdateManifest.parse(manifestMetni(bicim = 2)))
        assertNull(UpdateManifest.parse(manifestMetni(bicim = 0)))
    }

    @Test
    fun `bozuk ve eksik manifest reddediliyor`() {
        assertNull(UpdateManifest.parse(null))
        assertNull(UpdateManifest.parse(""))
        assertNull(UpdateManifest.parse("   "))
        assertNull(UpdateManifest.parse("{ bu json değil"))
        assertNull(UpdateManifest.parse("[]"))
        // CDN'in hata sayfası döndürmesi gerçek bir durum.
        assertNull(UpdateManifest.parse("<html><body>404</body></html>"))
        // Zorunlu alan eksik.
        assertNull(UpdateManifest.parse("""{"bicim":1,"surumKodu":2}"""))
    }

    @Test
    fun `dosya adi sozlesmeye uymuyorsa manifest reddediliyor`() {
        // Serbest bir dosya adı, indirme adresini kovanın DIŞINA çıkarmaya
        // çalışan bir yol olurdu.
        for (ad in listOf(
            "../surum.json",
            "alt/nonstop-1.2.0.apk",
            "nonstop-1.2.0.apk.txt",
            "nonstop.apk",
            "",
        )) {
            assertNull(
                UpdateManifest.parse(manifestMetni(apkDosyaAdi = ad)),
                "'$ad' kabul edildi",
            )
        }
    }

    @Test
    fun `bozuk ozet ve boyut reddediliyor`() {
        assertNull(UpdateManifest.parse(manifestMetni(apkSha256 = "kısa")))
        assertNull(UpdateManifest.parse(manifestMetni(apkSha256 = "A".repeat(64))))
        assertNull(UpdateManifest.parse(manifestMetni(apkBoyut = 0)))
        assertNull(UpdateManifest.parse(manifestMetni(apkBoyut = -1)))
    }

    @Test
    fun `indirme adresi manifestten degil uygulamanin sunucusundan kuruluyor`() {
        val m = assertNotNull(UpdateManifest.parse(manifestMetni()))
        assertEquals(
            "https://ornek.supabase.co/storage/v1/object/public/" +
                "uygulama-surumu/nonstop-1.2.0.apk",
            m.apkUrl("https://ornek.supabase.co"),
        )
    }

    // ───────────────────────────────────────────────────────────────────────
    // Karar
    // ───────────────────────────────────────────────────────────────────────

    @Test
    fun `manifest okunamazsa ne guncelleme gosteriliyor ne uygulama kilitleniyor`() {
        // Geri dönüşü olmayan tek hata bu olurdu: okunamayan bir manifestin
        // bütün telefonları kilitlemesi.
        assertEquals(UpdateStatus.UpToDate, UpdateChecker.decide(1, null as String?))
        assertEquals(UpdateStatus.UpToDate, UpdateChecker.decide(1, "{ bozuk"))
        assertEquals(UpdateStatus.UpToDate, UpdateChecker.decide(1, manifestMetni(bicim = 9)))
    }

    @Test
    fun `eski surum guncelleme goruyor`() {
        // `assertIs`, `assertTrue(x is T)` DEĞİL: ikincisi sözleşme taşımıyor,
        // yani akıllı dönüşüm olmuyor ve `sonuc.manifest` derlenmiyor.
        val sonuc = assertIs<UpdateStatus.Available>(UpdateChecker.decide(10100, manifestMetni()))
        assertEquals("1.2.0", sonuc.manifest.versionName)
    }

    @Test
    fun `esit ve buyuk surum guncel sayiliyor`() {
        assertEquals(UpdateStatus.UpToDate, UpdateChecker.decide(10200, manifestMetni()))
        // Elle kurulmuş daha yeni bir yapı: Android zaten eskisini üzerine
        // kurmuyor, güncelleme önermek kurulamayacak bir şeyi önermek olurdu.
        assertEquals(UpdateStatus.UpToDate, UpdateChecker.decide(10300, manifestMetni()))
    }

    @Test
    fun `asgari surumun altindaki istemci zorunlu guncelleme goruyor`() {
        val sonuc = UpdateChecker.decide(10100, manifestMetni(enAzSurumKodu = 10200))
        assertTrue(sonuc is UpdateStatus.Required, "beklenen Required, alınan $sonuc")
    }

    @Test
    fun `zorunluluk onerinin onunde geliyor`() {
        // Kurulu sürüm hem desteklenmiyor hem güncellenebilir olduğunda
        // (yani her zaman) sıra tersine olsaydı yalnızca "yeni sürüm var"
        // denir, kullanıcı kapatır ve zorunluluk hiç devreye girmezdi.
        val sonuc = UpdateChecker.decide(9000, manifestMetni(enAzSurumKodu = 10000))
        assertTrue(sonuc is UpdateStatus.Required, "beklenen Required, alınan $sonuc")
    }

    @Test
    fun `asgari surum yayinlanani asarsa kirpiliyor`() {
        // Panel böyle bir manifesti reddediyor ama uygulama ona GÜVENMİYOR:
        // kırpılmasaydı telefon güncelledikten sonra da kilitli kalırdı ve
        // kurtaracak güncelleme kilidin arkasında olurdu.
        val m = assertNotNull(UpdateManifest.parse(manifestMetni(enAzSurumKodu = 99_999)))
        assertEquals(10200, m.effectiveMinVersionCode)

        // Güncelledikten sonra kilit açılıyor.
        assertEquals(UpdateStatus.UpToDate, UpdateChecker.decide(10200, m))
        assertTrue(UpdateChecker.decide(10199, m) is UpdateStatus.Required)
    }

    @Test
    fun `kontrol agi ve kurulu surumu birlestiriyor`() = runTest {
        val sabitApi = object : UpdateApi {
            override suspend fun fetchManifest(): String = manifestMetni()
        }

        val kontrol = UpdateChecker(sabitApi, InstalledVersion { 10100 })
        assertIs<UpdateStatus.Available>(kontrol.check())

        val guncel = UpdateChecker(sabitApi, InstalledVersion { 10200 })
        assertEquals(UpdateStatus.UpToDate, guncel.check())
    }

    @Test
    fun `sunucuya ulasilamazsa uygulama etkilenmiyor`() = runTest {
        val ulasilamayan = object : UpdateApi {
            override suspend fun fetchManifest(): String? = null
        }
        val kontrol = UpdateChecker(ulasilamayan, InstalledVersion { 1 })
        assertEquals(UpdateStatus.UpToDate, kontrol.check())
    }

    // ───────────────────────────────────────────────────────────────────────
    // Ağ ucu
    // ───────────────────────────────────────────────────────────────────────

    private fun istemci(
        durum: HttpStatusCode = HttpStatusCode.OK,
        govde: String = "{}",
        yakala: (HttpRequestData) -> Unit = {},
    ) = HttpClient(
        MockEngine { istek ->
            yakala(istek)
            respond(
                content = ByteReadChannel(govde),
                status = durum,
                headers = headersOf("Content-Type", "application/json"),
            )
        },
    )

    @Test
    fun `manifest herkese acik uctan ve KIMLIKSIZ isteniyor`() = runTest {
        var adres: String? = null
        var kimlikBasliklari: List<String> = emptyList()

        val api = SupabaseUpdateApi(
            config = SupabaseConfig("https://ornek.supabase.co", "anon-anahtar"),
            httpClient = istemci(govde = manifestMetni()) { istek ->
                adres = istek.url.toString()
                kimlikBasliklari = istek.headers.names()
                    .filter { it.equals("Authorization", true) || it.equals("apikey", true) }
            },
        )

        assertNotNull(UpdateManifest.parse(api.fetchManifest()))
        assertEquals(
            "https://ornek.supabase.co/storage/v1/object/public/uygulama-surumu/surum.json",
            adres,
        )
        // ─── Bu iddianın sebebi ───────────────────────────────────────────
        // Kontrol oturum AÇILMADAN çalışmak zorunda: sunucu şeması eski
        // istemciyi kıracak hâle geldiğinde kullanıcı giriş yapamayabilir ve
        // tam o anda güncellemeye en çok ihtiyacı vardır. Bir gün buraya
        // kimlik başlığı eklenirse uygulamayı kurtaracak bilgi, giriş
        // yapamayan kullanıcıya kapanır.
        assertEquals(
            emptyList<String>(),
            kimlikBasliklari,
            "Güncelleme kontrolü kimlik göndermemeli: $kimlikBasliklari",
        )
    }

    @Test
    fun `yayin yoksa ve sunucu hata verirse null doniyor`() = runTest {
        // İlk yayından önce nesne yok; 400/404 normal durum.
        for (durum in listOf(HttpStatusCode.NotFound, HttpStatusCode.BadRequest,
                             HttpStatusCode.InternalServerError)) {
            val api = SupabaseUpdateApi(
                config = SupabaseConfig("https://ornek.supabase.co", "k"),
                httpClient = istemci(durum = durum, govde = "yok"),
            )
            assertNull(api.fetchManifest(), "$durum için null bekleniyordu")
        }
    }

    @Test
    fun `baglanti koparsa null doniyor`() = runTest {
        val kopuk = HttpClient(MockEngine { throw java.io.IOException("bağlantı koptu") })
        val api = SupabaseUpdateApi(
            config = SupabaseConfig("https://ornek.supabase.co", "k"),
            httpClient = kopuk,
        )
        assertNull(api.fetchManifest())
    }

    @Test
    fun `ayar yoksa kontrol sessizce guncel diyor`() = runTest {
        assertNull(DisabledUpdateApi().fetchManifest())
    }

    // ───────────────────────────────────────────────────────────────────────
    // Sözleşme: panel yazıyor, uygulama okuyor
    // ───────────────────────────────────────────────────────────────────────

    @Test
    fun `manifest alanlari panelin yazdiklariyla birebir ayni`() {
        val panel = depoDosyasi("web/admin/guncelleme.js").readText()

        // `manifestKur` içindeki `manifest: { ... }` gövdesi: panelin
        // ÜRETTİĞİ alanlar. Listeyi elle yazmak, iki yerde tutulan üçüncü bir
        // kopya olurdu.
        val bas = panel.indexOf("manifest: {")
        if (bas < 0) fail("guncelleme.js içinde `manifest: {` bulunamadı.")
        val son = panel.indexOf("\n    },", bas)
        if (son < 0) fail("`manifest: {` bloğunun sonu bulunamadı.")
        val govde = panel.substring(bas, son)

        val panelAlanlari = Regex("""^\s{6}(\w+):""", RegexOption.MULTILINE)
            .findAll(govde).map { it.groupValues[1] }.toList().sorted()

        val kotlinAlanlari = Regex("""@SerialName\("(\w+)"\)""")
            .findAll(depoDosyasi(
                "shared/src/commonMain/kotlin/com/gymapp/data/update/UpdateManifest.kt",
            ).readText())
            .map { it.groupValues[1] }.toList().sorted()

        assertTrue(panelAlanlari.size >= 10, "Panel alanları okunamadı: $panelAlanlari")
        assertEquals(
            panelAlanlari,
            kotlinAlanlari,
            "Manifest sözleşmesi AYRIŞMIŞ. Panel yazıyor, uygulama okuyor; " +
                "ayrışma ancak gerçek bir yayından sonra, telefonda görünürdü.",
        )
    }

    @Test
    fun `kova ve dosya adi panel ve migrasyonla ayni`() {
        val panel = depoDosyasi("web/admin/guncelleme.js").readText()
        assertTrue(
            panel.contains("""export const GUNCELLEME_KOVASI = "${UpdateManifest.BUCKET}";"""),
            "Panel kova adı `${UpdateManifest.BUCKET}` ile aynı değil.",
        )
        assertTrue(
            panel.contains("""export const MANIFEST_ADI = "${UpdateManifest.MANIFEST_FILE}";"""),
            "Panel manifest adı `${UpdateManifest.MANIFEST_FILE}` ile aynı değil.",
        )
        assertTrue(
            panel.contains("export const BICIM = ${UpdateManifest.FORMAT};"),
            "Panel sözleşme sürümü ${UpdateManifest.FORMAT} ile aynı değil.",
        )

        val sql = depoDosyasi("supabase/migrations/0015_uygulama_surumu_kovasi.sql").readText()
        assertTrue(
            sql.contains("'${UpdateManifest.BUCKET}'"),
            "Migrasyon 0015 `${UpdateManifest.BUCKET}` kovasını tanımlamıyor.",
        )
    }

    /** Depo kökünü yukarı doğru arayıp dosyayı bulur (`MigrationsTest` deseni). */
    private fun depoDosyasi(yol: String): File {
        var dir: File? = File(".").absoluteFile
        while (dir != null) {
            val aday = File(dir, yol)
            if (aday.isFile) return aday
            dir = dir.parentFile
        }
        fail("$yol bulunamadı (arama başlangıcı: ${File(".").absolutePath})")
    }
}
