package com.gymapp.guncelleme

import com.gymapp.data.update.UpdateManifest
import java.io.File

/**
 * İndirme ve kurulum uçları.
 *
 * Arayüz olmalarının tek sebebi test: [GuncellemeAkisi] içindeki kuralların
 * hiçbiri Android'e özgü değil ama uygulamaları öyle (`cacheDir`, `Intent`,
 * `PackageManager`). Arayüz olmasaydı akışın tamamı yalnızca gerçek bir
 * telefonda sınanabilirdi — ve oradaki kurallar tam olarak gözle fark
 * edilmeyen türden:
 *
 *   - sunucuya ulaşılamayan bir kontrol, zorunlu ekranı AÇMAMALI,
 *   - ertelenmiş bir güncellemenin ilerleme bildirimi ekranı GERİ AÇMAMALI,
 *   - zorunlu bir güncelleme ertelenememeli.
 *
 * Üçü de sessizce bozulur ve ancak gerçek bir yayında görünürdü.
 */
interface GuncellemeIndirici {
    suspend fun indir(manifest: UpdateManifest, ilerleme: (Float) -> Unit): IndirmeSonucu
}

sealed interface IndirmeSonucu {
    data class Tamam(val dosya: File) : IndirmeSonucu
    data class Hata(val mesaj: String) : IndirmeSonucu
}

interface GuncellemeKurucusu {
    /** "Bilinmeyen kaynaklardan kurulum" izni bu uygulamaya verilmiş mi? */
    fun kurulumIzniVar(): Boolean

    /** Kullanıcıyı izin ekranına götürür. */
    fun izinEkraniniAc()

    /** Sistemin kurulum ekranını açar. */
    fun kur(apk: File)
}
