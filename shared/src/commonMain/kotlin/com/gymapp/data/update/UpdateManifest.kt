package com.gymapp.data.update

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * Sunucudaki `surum.json` — uzaktan güncellemenin tek değişken işaretçisi.
 *
 * Sözleşmenin tamamı `docs/uzaktan-guncelleme.md` içinde; panel tarafındaki
 * karşılığı `web/admin/guncelleme.js`. Alan adları Türkçe çünkü **tel üzerinde
 * taşınan** adlar onlar; Kotlin tarafındaki adlar depodaki geri kalanla uyumlu
 * olsun diye İngilizce ve ikisi [SerialName] ile bağlanıyor.
 *
 * ### Neden `apkFileName`, tam adres değil
 * Manifeste tam bir URL konsaydı, manifesti değiştirebilen biri uygulamaya
 * **herhangi bir adresten** APK indirtebilirdi. Dosya adı olarak tutmak o
 * yüzeyi tamamen kaldırıyor: adres [apkUrl] içinde, uygulamanın kendi
 * derlemesine gömülü sunucudan kuruluyor.
 */
@Serializable
data class UpdateManifest(
    @SerialName("bicim") val format: Int,
    @SerialName("surumKodu") val versionCode: Int,
    @SerialName("surumAdi") val versionName: String,
    @SerialName("apkDosyaAdi") val apkFileName: String,
    @SerialName("apkSha256") val apkSha256: String,
    @SerialName("apkBoyut") val apkSize: Long,
    @SerialName("enAzSurumKodu") val minVersionCode: Int,
    @SerialName("notlar") val notes: String = "",
    @SerialName("yayinZamani") val publishedAt: String = "",
    // Kayıt alanları: uygulama bunlara BAKMIYOR ama manifestte duruyorlar ve
    // ayrıştırmanın onları tanıması gerekiyor. `imzaSha256`ya bakmamanın
    // sebebi şu: imzayı Android'in kendisi zorluyor ve istemcinin kendi
    // beyanına güvenmesinin bir anlamı olmazdı.
    @SerialName("imzaSha256") val signatureSha256: String = "",
    @SerialName("derlemeCommit") val buildCommit: String = "",
) {
    /**
     * İndirme adresi — manifestten değil, uygulamanın kendi sunucusundan.
     *
     * @param baseUrl Supabase proje adresi, sondaki eğik çizgi olmadan.
     */
    fun apkUrl(baseUrl: String): String =
        "$baseUrl/storage/v1/object/public/$BUCKET/$apkFileName"

    /**
     * `enAzSurumKodu`, yayınlanan sürümü AŞAMAZ.
     *
     * Panel böyle bir manifest üretmeyi reddediyor ama uygulama buna
     * güvenmiyor ve sebebi somut: aşan bir değer, yayınlanan sürümün
     * KENDİSİNİ "çok eski" sayardı — telefon güncelledikten sonra da kilitli
     * kalır ve kurtaracak güncelleme de kilidin arkasında olurdu.
     *
     * Kırpmak o durumu kurtarılabilir hâle getiriyor: en kötü ihtimalle herkes
     * en yeni sürüme zorlanır, ve o sürüm gerçekten var.
     */
    val effectiveMinVersionCode: Int get() = minOf(minVersionCode, versionCode)

    companion object {
        /** Migrasyon `0015`teki kova. */
        const val BUCKET = "uygulama-surumu"

        /** Kovadaki manifest dosyası. */
        const val MANIFEST_FILE = "surum.json"

        /**
         * Uygulamanın anladığı sözleşme sürümü.
         *
         * Tanımadığı bir `bicim` gören uygulama güncelleme GÖSTERMİYOR:
         * manifesti yanlış okumak, okumamaktan kötü. Alanların anlamı
         * değişirse eski uygulama "anlamadım" diyebilsin diye var.
         */
        const val FORMAT = 1

        /**
         * Dosya adı sözleşmesi: `nonstop-X.Y.Z.apk`.
         *
         * Serbest bırakılsaydı içine `/` ya da `..` girebilirdi ve o, indirme
         * adresini kovanın dışına çıkarmaya çalışan bir yol olurdu.
         */
        private val FILE_NAME = Regex("""^nonstop-\d+\.\d+\.\d+\.apk$""")

        private val JSON = Json {
            // Sunucu bir gün alan eklerse eski uygulama ÇÖKMEMELİ: bilmediği
            // alanı yoksayıp geri kalanını okuyor. Alanların ANLAMI değişirse
            // `bicim` zaten yükselir ve manifest tamamen reddedilir.
            ignoreUnknownKeys = true
        }

        /**
         * Ham metni manifeste çevirir; okunamıyorsa `null`.
         *
         * ### Neden istisna fırlatmıyor
         * Bu veri ağdan geliyor ve bozuk olabilir: yarım inmiş bir dosya,
         * CDN'in döndürdüğü bir hata sayfası, elle düzenlenmiş bir JSON. Hiçbiri
         * uygulamanın açılışta çökmesi için sebep değil — güncelleme kontrolü
         * uygulamanın yan işi, varlık sebebi değil.
         *
         * `null` dönmesinin sonucu [UpdateChecker] içinde: güncelleme
         * GÖSTERİLMİYOR ve uygulama da KİLİTLENMİYOR. Okunamayan bir manifestin
         * telefonları kilitlemesi, geri dönüşü olmayan tek hata olurdu.
         */
        fun parse(raw: String?): UpdateManifest? {
            if (raw.isNullOrBlank()) return null

            val manifest = try {
                JSON.decodeFromString(serializer(), raw)
            } catch (e: Exception) {
                // Bozuk JSON, eksik alan, yanlış tür — hepsi aynı sonuç.
                return null
            }

            if (manifest.format != FORMAT) return null
            if (manifest.versionCode < 1) return null
            if (manifest.minVersionCode < 1) return null
            if (!FILE_NAME.matches(manifest.apkFileName)) return null
            if (!SHA256.matches(manifest.apkSha256)) return null
            if (manifest.apkSize <= 0) return null

            return manifest
        }

        private val SHA256 = Regex("""^[0-9a-f]{64}$""")
    }
}
