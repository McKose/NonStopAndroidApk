package com.gymapp.data.update

/**
 * Güncelleme kontrolünün sonucu.
 *
 * Üç durum ve aralarındaki fark kullanıcının ne yapabildiği:
 *
 * - [UpToDate] — hiçbir şey gösterilmiyor.
 * - [Available] — güncelleme önerilir, **kapatılabilir**; uygulama çalışmaya
 *   devam eder.
 * - [Required] — uygulama normal ekranlarını açmaz. Yalnızca sunucu şeması
 *   eski istemciyi kıracak hâle geldiğinde kullanılır, çünkü bedeli ağır:
 *   güncellemeyi kuramayan kullanıcı uygulamayı hiç kullanamaz.
 */
sealed interface UpdateStatus {

    /**
     * Güncelleme yok — ya da **karar verilemedi**.
     *
     * İkisi bilinçli olarak aynı duruma düşüyor: manifest okunamadığında,
     * sunucuya ulaşılamadığında ya da sözleşme sürümü tanınmadığında uygulama
     * hiçbir şey göstermiyor ve hiçbir şeyi engellemiyor. Alternatif — "emin
     * değilim, o hâlde kilitle" — ağ hatasının bütün telefonları kilitlemesi
     * demek olurdu.
     */
    data object UpToDate : UpdateStatus

    /** Yeni sürüm var; kullanıcı isterse kurar. */
    data class Available(val manifest: UpdateManifest) : UpdateStatus

    /** Kurulu sürüm artık desteklenmiyor; uygulama güncellenmeden kullanılamaz. */
    data class Required(val manifest: UpdateManifest) : UpdateStatus
}
