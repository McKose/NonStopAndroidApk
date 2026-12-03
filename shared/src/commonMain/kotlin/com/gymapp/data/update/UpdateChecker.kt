package com.gymapp.data.update

/**
 * Kurulu sürümü sunucudaki manifestle karşılaştırır.
 *
 * Saf karar katmanı: ağ [UpdateApi] arkasında, kurulu sürüm
 * [InstalledVersion] arkasında. İkisi de platforma özgü ve ikisi de burada
 * değil — bu sınıfın tamamı JVM testinden sınanabiliyor.
 */
class UpdateChecker(
    private val api: UpdateApi,
    private val installed: InstalledVersion,
) {

    /**
     * Tek tur kontrol.
     *
     * Hiçbir koşulda istisna fırlatmıyor: güncelleme kontrolü uygulamanın yan
     * işi ve açılışta çağrılıyor. Ağ hatası ya da bozuk manifest yüzünden
     * uygulamanın açılmaması, çözdüğünden büyük bir sorun olurdu.
     */
    suspend fun check(): UpdateStatus = decide(installed.versionCode(), api.fetchManifest())

    companion object {
        /**
         * Kararın kendisi — ağ yok, yan etki yok.
         *
         * Ayrı ve `internal` olmayan bir fonksiyon olmasının sebebi test:
         * kararın bütün uçları (manifest yok, eski sürüm, eşit sürüm, zorunlu
         * sınır, bozuk sınır) tek bir çağrıyla sınanabiliyor.
         */
        fun decide(installedVersionCode: Int, raw: String?): UpdateStatus {
            val manifest = UpdateManifest.parse(raw) ?: return UpdateStatus.UpToDate
            return decide(installedVersionCode, manifest)
        }

        fun decide(installedVersionCode: Int, manifest: UpdateManifest?): UpdateStatus {
            if (manifest == null) return UpdateStatus.UpToDate

            // ─── Sıra önemli ────────────────────────────────────────────────
            // Zorunluluk ÖNCE sınanıyor. Tersi olsaydı, kurulu sürüm hem
            // desteklenmeyen hem de güncellenebilir olduğunda (yani her zaman)
            // yalnızca "yeni sürüm var" denirdi ve kullanıcı kapatıp devam
            // ederdi — zorunluluk hiçbir zaman devreye girmezdi.
            if (installedVersionCode < manifest.effectiveMinVersionCode) {
                return UpdateStatus.Required(manifest)
            }
            if (installedVersionCode < manifest.versionCode) {
                return UpdateStatus.Available(manifest)
            }
            // Kurulu sürüm yayındakinden BÜYÜK de olabilir (elle kurulmuş bir
            // yapı). O da "güncel": Android zaten eski sürümü yeninin üzerine
            // kurmuyor, güncelleme önermek yalnızca kurulamayacak bir şeyi
            // önermek olurdu.
            return UpdateStatus.UpToDate
        }
    }
}

/**
 * Cihazda kurulu uygulamanın `versionCode`u.
 *
 * Platforma özgü: Android'de `PackageInfo`, başka yerde başka. Arayüz olması
 * [UpdateChecker]'ın tamamının testten sınanabilmesi için.
 */
fun interface InstalledVersion {
    fun versionCode(): Int
}
