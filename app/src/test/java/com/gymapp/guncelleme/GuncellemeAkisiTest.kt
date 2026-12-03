package com.gymapp.guncelleme

import com.gymapp.data.update.InstalledVersion
import com.gymapp.data.update.UpdateApi
import com.gymapp.data.update.UpdateChecker
import com.gymapp.data.update.UpdateManifest
import java.io.File
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Güncelleme akışının durum kuralları.
 *
 * Buradaki kuralların hiçbiri gözle fark edilmiyor ve hepsi ancak gerçek bir
 * yayında görünürdü. En pahalısı ilki: sunucuya ulaşılamayan bir kontrol de
 * "güncel" döndürüyor (bilinçli, bkz. `UpdateStatus.UpToDate`) ve o yanıt
 * zorunlu bir güncellemenin kilidini AÇMAMALI — açsaydı uçak modu, zorunlu
 * güncellemeyi atlamanın yolu olurdu.
 */
class GuncellemeAkisiTest {

    // ── Sahteler ───────────────────────────────────────────────────────────

    private class SahteIndirici : GuncellemeIndirici {
        var sonuc: IndirmeSonucu = IndirmeSonucu.Tamam(File("sahte.apk"))
        var bekleyen: CompletableDeferred<Unit>? = null
        var yakalananIlerleme: ((Float) -> Unit)? = null
        var cagrildi = 0

        override suspend fun indir(
            manifest: UpdateManifest,
            ilerleme: (Float) -> Unit,
        ): IndirmeSonucu {
            cagrildi++
            yakalananIlerleme = ilerleme
            bekleyen?.await()
            return sonuc
        }
    }

    private class SahteKurucu(var izinVar: Boolean = true) : GuncellemeKurucusu {
        var kurulan: File? = null
        var izinEkraniAcildi = 0

        override fun kurulumIzniVar() = izinVar
        override fun izinEkraniniAc() { izinEkraniAcildi++ }
        override fun kur(apk: File) { kurulan = apk }
    }

    private fun manifestMetni(surumKodu: Int = 10200, enAz: Int = 1): String = """
        {
          "bicim": 1,
          "surumKodu": $surumKodu,
          "surumAdi": "1.2.0",
          "apkDosyaAdi": "nonstop-1.2.0.apk",
          "apkSha256": "${"a".repeat(64)}",
          "apkBoyut": 21004412,
          "enAzSurumKodu": $enAz,
          "notlar": "",
          "yayinZamani": "2026-12-03T12:00:00.000Z"
        }
    """.trimIndent()

    private fun akis(
        manifest: String?,
        kuruluSurum: Int,
        indirici: SahteIndirici = SahteIndirici(),
        kurucu: SahteKurucu = SahteKurucu(),
    ) = GuncellemeAkisi(
        kontrol = UpdateChecker(
            api = object : UpdateApi {
                override suspend fun fetchManifest(): String? = manifest
            },
            installed = InstalledVersion { kuruluSurum },
        ),
        indirici = indirici,
        kurucu = kurucu,
        // `Unconfined`: başlatılan iş çağrının kendi içinde koşuyor, yani
        // testin bir şey beklemesi gerekmiyor.
        kapsam = CoroutineScope(Dispatchers.Unconfined),
    )

    // ── Kontrol ────────────────────────────────────────────────────────────

    @Test
    fun `guncel surumde hicbir sey gosterilmiyor`() {
        val a = akis(manifestMetni(), kuruluSurum = 10200)
        a.kontrolEt()
        assertEquals(GuncellemeDurumu.Yok, a.durum.value)
    }

    @Test
    fun `eski surumde kapatilabilir oneri gosteriliyor`() {
        val a = akis(manifestMetni(), kuruluSurum = 10100)
        a.kontrolEt()
        val d = assertIs<GuncellemeDurumu.Hazir>(a.durum.value)
        assertEquals(false, d.zorunlu)
        assertEquals("1.2.0", d.manifest.versionName)
    }

    @Test
    fun `asgari surumun altinda zorunlu gosteriliyor`() {
        val a = akis(manifestMetni(enAz = 10200), kuruluSurum = 10100)
        a.kontrolEt()
        assertTrue(assertIs<GuncellemeDurumu.Hazir>(a.durum.value).zorunlu)
    }

    @Test
    fun `sunucuya ulasilamazsa hicbir sey gosterilmiyor`() {
        val a = akis(manifest = null, kuruluSurum = 1)
        a.kontrolEt()
        assertEquals(GuncellemeDurumu.Yok, a.durum.value)
    }

    @Test
    fun `basarisiz kontrol zorunlu ekrani ACMIYOR`() {
        // Bu testin varlık sebebi: `UpdateStatus.UpToDate` hem "güncelsin" hem
        // "karar veremedim" demek. İkincisinin kilidi açması, uçak modunu
        // zorunlu güncellemeyi atlamanın yolu yapardı.
        val kurucu = SahteKurucu()
        val a = GuncellemeAkisi(
            kontrol = UpdateChecker(
                api = object : UpdateApi {
                    // İlk çağrı zorunlu güncelleme, ikincisi "ulaşılamadı".
                    private var tur = 0
                    override suspend fun fetchManifest(): String? =
                        if (tur++ == 0) manifestMetni(enAz = 10200) else null
                },
                installed = InstalledVersion { 10100 },
            ),
            indirici = SahteIndirici(),
            kurucu = kurucu,
            kapsam = CoroutineScope(Dispatchers.Unconfined),
        )

        a.kontrolEt()
        assertTrue(assertIs<GuncellemeDurumu.Hazir>(a.durum.value).zorunlu)

        a.kontrolEt()
        assertTrue(
            assertIs<GuncellemeDurumu.Hazir>(a.durum.value).zorunlu,
            "Ulaşılamayan kontrol zorunlu ekranı kapattı.",
        )
    }

    @Test
    fun `basarisiz kontrol kapatilabilir oneriyi kaldiriyor`() {
        // Zorunlu olmayanda ters karar doğru: güncelleme yayından kaldırılmış
        // ya da kullanıcı zaten güncellemiş olabilir.
        val a = GuncellemeAkisi(
            kontrol = UpdateChecker(
                api = object : UpdateApi {
                    private var tur = 0
                    override suspend fun fetchManifest(): String? =
                        if (tur++ == 0) manifestMetni() else null
                },
                installed = InstalledVersion { 10100 },
            ),
            indirici = SahteIndirici(),
            kurucu = SahteKurucu(),
            kapsam = CoroutineScope(Dispatchers.Unconfined),
        )
        a.kontrolEt()
        assertIs<GuncellemeDurumu.Hazir>(a.durum.value)
        a.kontrolEt()
        assertEquals(GuncellemeDurumu.Yok, a.durum.value)
    }

    // ── Erteleme ───────────────────────────────────────────────────────────

    @Test
    fun `oneri ertelenebiliyor`() {
        val a = akis(manifestMetni(), kuruluSurum = 10100)
        a.kontrolEt()
        a.ertele()
        assertEquals(GuncellemeDurumu.Yok, a.durum.value)
    }

    @Test
    fun `zorunlu guncelleme ERTELENEMIYOR`() {
        // Ertelenebilir bir zorunluluk, zorunluluk değil.
        val a = akis(manifestMetni(enAz = 10200), kuruluSurum = 10100)
        a.kontrolEt()
        a.ertele()
        assertTrue(assertIs<GuncellemeDurumu.Hazir>(a.durum.value).zorunlu)
    }

    // ── İndirme ve kurulum ─────────────────────────────────────────────────

    @Test
    fun `izin yoksa indirme baslamiyor`() {
        val indirici = SahteIndirici()
        val kurucu = SahteKurucu(izinVar = false)
        val a = akis(manifestMetni(), 10100, indirici, kurucu)
        a.kontrolEt()
        a.indirVeKur()

        assertIs<GuncellemeDurumu.IzinGerekli>(a.durum.value)
        assertEquals(0, indirici.cagrildi, "İzin yokken indirme başlatıldı.")
    }

    @Test
    fun `izin verildikten sonra ayni dugme calisiyor`() {
        // İzin tek seferlik okunsaydı, ayarlardan izni verip dönen kullanıcı
        // hâlâ "izin gerekli" ekranında kalırdı.
        val indirici = SahteIndirici()
        val kurucu = SahteKurucu(izinVar = false)
        val a = akis(manifestMetni(), 10100, indirici, kurucu)
        a.kontrolEt()
        a.indirVeKur()
        assertIs<GuncellemeDurumu.IzinGerekli>(a.durum.value)

        kurucu.izinVar = true
        a.indirVeKur()
        assertEquals(1, indirici.cagrildi)
        assertEquals("sahte.apk", kurucu.kurulan?.name)
    }

    @Test
    fun `basarili indirme kurulumu aciyor ve durum Hazir kaliyor`() {
        // `Hazir`a dönmesi bilinçli: kullanıcı sistemin kurulum ekranını iptal
        // ederse "Güncelle" düğmesi yerinde olmalı.
        val indirici = SahteIndirici()
        val kurucu = SahteKurucu()
        val a = akis(manifestMetni(), 10100, indirici, kurucu)
        a.kontrolEt()
        a.indirVeKur()

        assertEquals("sahte.apk", kurucu.kurulan?.name)
        assertIs<GuncellemeDurumu.Hazir>(a.durum.value)
    }

    @Test
    fun `indirme hatasi mesajiyla gosteriliyor ve kurulum acilmiyor`() {
        val indirici = SahteIndirici().apply {
            sonuc = IndirmeSonucu.Hata("İnen dosya doğrulanamadı.")
        }
        val kurucu = SahteKurucu()
        val a = akis(manifestMetni(), 10100, indirici, kurucu)
        a.kontrolEt()
        a.indirVeKur()

        assertEquals("İnen dosya doğrulanamadı.", assertIs<GuncellemeDurumu.Hata>(a.durum.value).mesaj)
        assertNull(kurucu.kurulan, "Doğrulanmayan dosya kurulmaya çalışıldı.")
    }

    @Test
    fun `indirme surerken kontrol durumu geri almiyor`() {
        // Kontrol `Hazir`a çekseydi inen 20 MB çöpe giderdi.
        val indirici = SahteIndirici().apply { bekleyen = CompletableDeferred() }
        val a = akis(manifestMetni(), 10100, indirici)
        a.kontrolEt()
        a.indirVeKur()
        assertIs<GuncellemeDurumu.Iniyor>(a.durum.value)

        a.kontrolEt()
        assertIs<GuncellemeDurumu.Iniyor>(a.durum.value)
    }

    @Test
    fun `ertelendikten sonra gelen ilerleme ekrani GERI ACMIYOR`() {
        // İndirme iptal edilse bile son bir ilerleme bildirimi gelebiliyor;
        // korumasız bırakılsa kullanıcının kapattığı kutu kendiliğinden geri
        // açılırdı.
        val indirici = SahteIndirici().apply { bekleyen = CompletableDeferred() }
        val a = akis(manifestMetni(), 10100, indirici)
        a.kontrolEt()
        a.indirVeKur()
        assertIs<GuncellemeDurumu.Iniyor>(a.durum.value)

        a.ertele()
        assertEquals(GuncellemeDurumu.Yok, a.durum.value)

        indirici.yakalananIlerleme?.invoke(0.5f)
        assertEquals(GuncellemeDurumu.Yok, a.durum.value)
    }

    @Test
    fun `ilerleme bildirimi orani guncelliyor`() {
        val indirici = SahteIndirici().apply { bekleyen = CompletableDeferred() }
        val a = akis(manifestMetni(), 10100, indirici)
        a.kontrolEt()
        a.indirVeKur()

        indirici.yakalananIlerleme?.invoke(0.42f)
        assertEquals(0.42f, assertIs<GuncellemeDurumu.Iniyor>(a.durum.value).oran)
    }

    @Test
    fun `gosterilecek bir sey yokken indirme baslamiyor`() {
        val indirici = SahteIndirici()
        val a = akis(manifestMetni(), 10200, indirici)
        a.kontrolEt()
        a.indirVeKur()
        assertEquals(0, indirici.cagrildi)
    }
}
