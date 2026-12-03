package com.gymapp.data.update

import com.gymapp.data.sync.SupabaseConfig
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText

/**
 * Sunucudaki güncelleme manifestini getiren uç.
 *
 * Ham metin döndürüyor, ayrıştırılmış nesne değil: ayrıştırma ve doğrulama
 * [UpdateManifest.parse] içinde ve orada olması test edilebilirliği
 * koruyor — bu arayüzün testte yerine konan karşılığı tek satır.
 *
 * `null`: manifest alınamadı. Sebebi ayırt EDİLMİYOR (ağ yok, 404, sunucu
 * hatası) çünkü sonuç hepsinde aynı: güncelleme gösterilmiyor, uygulama
 * kilitlenmiyor.
 */
fun interface UpdateApi {
    suspend fun fetchManifest(): String?
}

/**
 * Sunucu ayarı olmadığında bağlanan karşılık.
 *
 * `:shared` içindeki `DisabledRemoteReader` ile aynı desen ve aynı gerekçe:
 * ayar eksikken grafiği kurmamak uygulamayı açılışta düşürürdü.
 */
class DisabledUpdateApi : UpdateApi {
    override suspend fun fetchManifest(): String? = null
}

/**
 * Manifesti Supabase Storage'ın **herkese açık** ucundan okur.
 *
 * ### Neden kimlik gönderilmiyor
 * Oturum olmadan da çalışmak zorunda ve bu sözleşmenin parçası: sunucu şeması
 * ilerleyip eski istemciyi kıracak hâle geldiğinde kullanıcı giriş
 * YAPAMAYABİLİR — ve tam o anda güncellemeye en çok ihtiyacı vardır. Kimlik
 * isteseydi, uygulamayı kurtaracak bilgi giriş yapamayan kullanıcıya kapalı
 * olurdu.
 *
 * ### Önbellek
 * Manifest kovaya `max-age=60` ile yükleniyor, yani CDN onu en çok bir dakika
 * tutuyor. İstekte ayrıca `no-cache` gönderiliyor; ikisi birden, telefonun
 * gördüğü sürümün yayındakinden en çok bir dakika geride olmasını sağlıyor.
 *
 * Panelin yaptığı gibi adrese zaman damgası EKLENMİYOR ve fark bilinçli:
 * panel "yayında ne var" sorusuna göre yayınlamayı reddedebiliyor, yani eski
 * bir yanıt onun KARARINI bozardı. Telefon için bir dakikalık gecikmenin
 * sonucu yok.
 */
class SupabaseUpdateApi(
    private val config: SupabaseConfig,
    private val httpClient: HttpClient,
) : UpdateApi {

    override suspend fun fetchManifest(): String? {
        val url = "${config.url}/storage/v1/object/public/" +
            "${UpdateManifest.BUCKET}/${UpdateManifest.MANIFEST_FILE}"

        return try {
            val response = httpClient.get(url) {
                header("Cache-Control", "no-cache")
            }
            // İlk yayından önce nesne yok ve sunucu 400/404 döndürüyor. Hata
            // olarak ele alınmıyor: "henüz sürüm yayınlanmadı" normal bir
            // durum ve sonucu zaten `UpToDate`.
            if (response.status.value !in 200..299) return null
            response.bodyAsText()
        } catch (e: Exception) {
            // Her Ktor motoru kendi istisna sınıflarını fırlatıyor; ortak kodda
            // tek tek yakalamak mümkün değil. `:shared` içindeki senkronizasyon
            // uçları da aynı şeyi yapıyor ve gerekçesi orada yazılı.
            null
        }
    }
}
