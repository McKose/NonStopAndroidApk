package com.gymapp.guncelleme

import android.content.Context
import com.gymapp.data.update.InstalledVersion
import com.gymapp.data.update.UpdateChecker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import org.koin.dsl.module

/**
 * Uzaktan güncellemenin Android bağları.
 *
 * `:shared` tarafında DEĞİL ve sebebi şu: buradaki üç parçanın üçü de Android'e
 * özgü — kurulu sürümü `PackageManager` veriyor, indirme `cacheDir`e yazıyor,
 * kurulum `Intent` açıyor. iOS kabuğu bunların hiçbirini kullanamaz; ortak
 * modülde durmaları, orada hiç çağrılmayan bir grafiğin bakımını yapmak olurdu.
 *
 * Ortak kalan tek şey KARAR ([UpdateChecker]) ve o `:shared` içinde.
 *
 * @param sunucuAdresi `BuildConfig.SUPABASE_URL`. Ayar eksikse boş ve o
 *        durumda `UpdateApi` zaten kapalı karşılığa bağlı — kontrol sessizce
 *        "güncel" diyor.
 */
fun guncellemeModulu(context: Context, sunucuAdresi: String) = module {

    single<InstalledVersion> { AndroidKuruluSurum(context) }

    single<GuncellemeIndirici> { ApkIndirici(context, sunucuAdresi.trim().removeSuffix("/")) }

    single<GuncellemeKurucusu> { ApkKurucu(context) }

    single { UpdateChecker(api = get(), installed = get()) }

    single {
        GuncellemeAkisi(
            kontrol = get(),
            indirici = get(),
            kurucu = get(),
            // Kapsam uygulama ömrü boyunca yaşıyor ve bilinçli olarak iptal
            // edilmiyor: devam eden bir indirme, ekran döndüğünde ya da
            // kullanıcı başka bir ekrana geçtiğinde yarıda kalmamalı —
            // yarıda kalan 20 MB baştan iniyor. `SyncCoordinator`un kapsamıyla
            // aynı desen ve aynı gerekçe.
            kapsam = CoroutineScope(SupervisorJob() + Dispatchers.Default),
        )
    }
}
