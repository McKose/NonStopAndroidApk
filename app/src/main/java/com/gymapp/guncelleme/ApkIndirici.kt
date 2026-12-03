package com.gymapp.guncelleme

import android.content.Context
import com.gymapp.data.update.UpdateManifest
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlin.coroutines.coroutineContext

/**
 * Yeni sürümün APK'sını indirir ve **baytlarını doğrular**.
 *
 * ### Neden `HttpURLConnection`, Ktor değil
 * Depodaki bütün ağ işleri Ktor ile yapılıyor ve bu bilinçli bir istisna:
 *
 * - İstek **kimliksiz** bir GET (kova herkese açık), yani Ktor'un getirdiği
 *   hiçbir şeye ihtiyaç yok: başlık yok, jeton yenileme yok, JSON yok.
 * - Buradaki iş akışın kendisi: baytlar akarken aynı anda hem diske yazılıyor
 *   hem özete besleniyor hem de ilerleme bildiriliyor. `java.io` ile bu on
 *   satır ve API'si yıllardır değişmiyor.
 * - `app` modülü Ktor'u görmüyordu (`:shared` onu `implementation` olarak
 *   taşıyor); yalnızca bu dosya için bağımlılık eklemek, kazancından büyük
 *   bir bağ olurdu.
 *
 * ### Özet neden indirirken hesaplanıyor
 * Dosyayı indirip sonra tekrar okumak 20 MB'ı iki kez okumak demek. Daha
 * önemlisi: iki ayrı okuma arasında dosya değişebilir ve doğrulanan bayt ile
 * kurulan bayt ayrışabilirdi.
 */
class ApkIndirici(
    private val context: Context,
    private val sunucuAdresi: String,
) : GuncellemeIndirici {

    /**
     * @param ilerleme 0..1 arası oran; ana iş parçacığından çağrılmıyor.
     */
    override suspend fun indir(
        manifest: UpdateManifest,
        ilerleme: (Float) -> Unit,
    ): IndirmeSonucu = withContext(Dispatchers.IO) {
        val klasor = File(context.cacheDir, KLASOR).apply { mkdirs() }

        // Yarım kalmış eski indirmeler temizleniyor. Önbellek klasörü sistem
        // tarafından da temizlenebiliyor ama ne zaman temizleneceği garanti
        // değil ve her başarısız deneme 20 MB bırakıyor.
        klasor.listFiles()?.forEach { if (it.name != manifest.apkFileName) it.delete() }

        val hedef = File(klasor, manifest.apkFileName)

        // Aynı sürüm daha önce inmiş olabilir (kullanıcı kurulumu iptal etti,
        // sonra tekrar bastı). Özeti tutuyorsa tekrar indirmenin anlamı yok.
        if (hedef.isFile && hedef.length() == manifest.apkSize) {
            val mevcutOzet = runCatching { ozetHesapla(hedef) }.getOrNull()
            if (mevcutOzet == manifest.apkSha256) {
                ilerleme(1f)
                return@withContext IndirmeSonucu.Tamam(hedef)
            }
        }
        hedef.delete()

        val adres = manifest.apkUrl(sunucuAdresi)
        val baglanti = try {
            (URL(adres).openConnection() as HttpURLConnection).apply {
                connectTimeout = BAGLANTI_ZAMAN_ASIMI_MS
                readTimeout = OKUMA_ZAMAN_ASIMI_MS
                requestMethod = "GET"
            }
        } catch (e: Exception) {
            return@withContext IndirmeSonucu.Hata("İndirme başlatılamadı: ${e.message ?: "bilinmeyen hata"}")
        }

        try {
            val kod = baglanti.responseCode
            if (kod !in 200..299) {
                // 404 burada gerçek bir hata: manifest o dosyayı işaret ediyor.
                // Panelin yükleme sırası (önce APK, sonra manifest) tam olarak
                // bunu önlemek için var; yine de olabiliyorsa söylenmeli.
                return@withContext IndirmeSonucu.Hata(
                    if (kod == 404) {
                        "Güncelleme dosyası sunucuda bulunamadı. Yayın yarım kalmış olabilir."
                    } else {
                        "Sunucu $kod döndürdü."
                    },
                )
            }

            val ozet = MessageDigest.getInstance("SHA-256")
            var inen = 0L
            var sonBildirilen = -1

            baglanti.inputStream.use { girdi ->
                hedef.outputStream().use { cikti ->
                    val tampon = ByteArray(TAMPON)
                    while (true) {
                        // Kullanıcı ekrandan çıktıysa indirme de bitsin.
                        coroutineContext.ensureActive()

                        val okunan = girdi.read(tampon)
                        if (okunan < 0) break
                        cikti.write(tampon, 0, okunan)
                        ozet.update(tampon, 0, okunan)
                        inen += okunan

                        // İlerleme yüzde başına bir kez bildiriliyor: her
                        // tamponda bildirmek saniyede yüzlerce yeniden çizim
                        // demek ve o, indirmenin kendisini yavaşlatıyor.
                        val yuzde = ((inen * 100) / manifest.apkSize.coerceAtLeast(1)).toInt()
                        if (yuzde != sonBildirilen) {
                            sonBildirilen = yuzde
                            ilerleme((yuzde / 100f).coerceIn(0f, 1f))
                        }
                    }
                }
            }

            // ─── Boyut ve özet ──────────────────────────────────────────────
            // Boyut ÖNCE: yarım inen bir dosyada özet de tutmaz ama "dosya
            // bozuk" demek yerine "eksik indi" demek, kullanıcıya tekrar
            // denemesi gerektiğini söylüyor.
            if (hedef.length() != manifest.apkSize) {
                hedef.delete()
                return@withContext IndirmeSonucu.Hata("İndirme yarım kaldı, tekrar deneyin.")
            }

            val inenOzet = ozet.digest().joinToString("") { "%02x".format(it) }
            if (inenOzet != manifest.apkSha256) {
                // Dosya SİLİNİYOR: bozuk bir APK'yı diskte bırakmak, bir
                // sonraki denemede "zaten inmiş" sayılma riski demek.
                hedef.delete()
                return@withContext IndirmeSonucu.Hata(
                    "İnen dosya doğrulanamadı. Güncelleme kurulmadı; tekrar deneyin.",
                )
            }

            IndirmeSonucu.Tamam(hedef)
        } catch (e: Exception) {
            hedef.delete()
            IndirmeSonucu.Hata("İndirme başarısız: ${e.message ?: "bağlantı koptu"}")
        } finally {
            baglanti.disconnect()
        }
    }

    private fun ozetHesapla(dosya: File): String {
        val ozet = MessageDigest.getInstance("SHA-256")
        dosya.inputStream().use { girdi ->
            val tampon = ByteArray(TAMPON)
            while (true) {
                val okunan = girdi.read(tampon)
                if (okunan < 0) break
                ozet.update(tampon, 0, okunan)
            }
        }
        return ozet.digest().joinToString("") { "%02x".format(it) }
    }

    companion object {
        /** Önbellek altındaki klasör; `FileProvider` yolu da buna bakıyor. */
        const val KLASOR = "guncelleme"

        private const val TAMPON = 64 * 1024
        private const val BAGLANTI_ZAMAN_ASIMI_MS = 15_000
        private const val OKUMA_ZAMAN_ASIMI_MS = 60_000
    }
}
