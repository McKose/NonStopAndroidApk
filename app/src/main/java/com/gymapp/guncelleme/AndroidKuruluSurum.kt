package com.gymapp.guncelleme

import android.content.Context
import android.os.Build
import com.gymapp.data.update.InstalledVersion

/**
 * Cihazda kurulu uygulamanın `versionCode`u.
 *
 * `BuildConfig.VERSION_CODE` DEĞİL, `PackageManager`. Fark şurada: BuildConfig
 * derleme zamanı sabiti ve bu kodun derlendiği APK'yı anlatıyor;
 * `PackageManager` ise cihazda **kurulu olanı**. Normalde ikisi aynı, ama
 * kurulum yarıda kaldığında ya da başka bir yoldan farklı bir sürüm
 * kurulduğunda ayrışabiliyorlar — ve karar kurulu olana göre verilmeli.
 */
class AndroidKuruluSurum(private val context: Context) : InstalledVersion {

    override fun versionCode(): Int {
        val paket = context.packageManager.getPackageInfo(context.packageName, 0)
        // `longVersionCode` API 28'den beri var; depo `minSdk = 26`.
        val kod = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            paket.longVersionCode
        } else {
            @Suppress("DEPRECATION")
            paket.versionCode.toLong()
        }
        // `versionCode` sürüm formülü gereği `Int` sınırlarının çok altında
        // (en büyük değer 99.99.99 → 999999); daraltma güvenli.
        return kod.toInt()
    }
}
