package com.gymapp.guncelleme

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File

/**
 * İnen APK'yı sistemin kurulum ekranına verir.
 *
 * ### Neden `PackageInstaller` değil
 * `PackageInstaller` modern API ve kurulum SONUCUNU geri bildiriyor; burada
 * seçilmemesinin sebebi o sonucun bu akışta bir karşılığı olmaması:
 *
 * - Kurulum başarılıysa uygulama zaten değiştirilip yeniden başlatılıyor,
 *   yani sonucu dinleyecek bir süreç kalmıyor.
 * - Kullanıcı iptal ederse ekran olduğu gibi duruyor ve "Güncelle" düğmesi
 *   yerinde — yapılacak başka bir şey yok.
 *
 * Karşılığında `PackageInstaller` bir oturum yönetimi, bir `BroadcastReceiver`
 * ve `STATUS_PENDING_USER_ACTION` dalı getiriyordu. Sonucu kullanılmayan bir
 * geri bildirim için üç parça eklemek, bakımı olan ama işi olmayan kod olurdu.
 *
 * ### `FileProvider` neden şart
 * API 24'ten beri `file://` adresi başka bir uygulamaya verilemiyor
 * (`FileUriExposedException`). Kurulumu yapan sistem uygulaması dosyayı
 * okuyabilmeli, bu yüzden `content://` adresi ve tek seferlik okuma izni
 * veriliyor.
 */
class ApkKurucu(private val context: Context) : GuncellemeKurucusu {

    /**
     * "Bilinmeyen kaynaklardan kurulum" izni bu uygulamaya verilmiş mi?
     *
     * API 26'dan beri izin uygulama başına veriliyor ve kullanıcı onu
     * ayarlardan açmak zorunda — uygulama kendisi isteyemiyor. Sormadan
     * kurulumu başlatmak, sistemin sessizce reddettiği bir ekran açardı:
     * kullanıcı "Güncelle"ye basar, hiçbir şey olmaz.
     */
    override fun kurulumIzniVar(): Boolean = context.packageManager.canRequestPackageInstalls()

    /** Kullanıcıyı izin ekranına götürür. */
    override fun izinEkraniniAc() {
        val niyet = Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${context.packageName}"),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(niyet)
    }

    /**
     * Kurulum ekranını açar.
     *
     * Buradan sonrası sistemin işi: onay ekranını o gösteriyor, imzayı o
     * doğruluyor. İmzanın telefondakiyle aynı olması zorunlu ve bunu zorlayan
     * Android — uygulamanın kendi beyanına güvenmesinin anlamı olmazdı.
     */
    override fun kur(apk: File) {
        val adres = FileProvider.getUriForFile(context, "${context.packageName}.guncelleme", apk)
        val niyet = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(adres, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            // Activity bağlamı olmayabilir (akış bir `single`dan sürülüyor);
            // yeni görev olmadan `startActivity` istisna fırlatırdı.
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(niyet)
    }
}
