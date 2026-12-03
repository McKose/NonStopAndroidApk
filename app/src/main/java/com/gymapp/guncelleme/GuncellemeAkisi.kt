package com.gymapp.guncelleme

import com.gymapp.data.update.UpdateChecker
import com.gymapp.data.update.UpdateManifest
import com.gymapp.data.update.UpdateStatus
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Güncelleme ekranının durumu.
 *
 * `Gorunur` ara arayüzü, "ekranda bir şey var" ile "ne var" sorularını
 * ayırıyor: kabuk yalnızca [Gorunur.zorunlu] alanına bakarak tam ekran mı
 * yoksa kapatılabilir bir kutu mu göstereceğine karar veriyor.
 */
sealed interface GuncellemeDurumu {

    /** Gösterilecek bir şey yok — kontrol yapılmadı, başarısız oldu ya da güncel. */
    data object Yok : GuncellemeDurumu

    sealed interface Gorunur : GuncellemeDurumu {
        val manifest: UpdateManifest

        /**
         * `true` ise uygulama kullanılamaz.
         *
         * Durumun içinde taşınıyor çünkü indirme sırasında da gerekli: zorunlu
         * bir güncellemede indirme ekranı da tam ekran kalmalı, yoksa
         * kullanıcı indirme başlar başlamaz uygulamaya geri düşerdi.
         */
        val zorunlu: Boolean
    }

    /** Güncelleme var, indirme başlamadı. İptal edilen kurulumdan sonra da buraya dönülüyor. */
    data class Hazir(
        override val manifest: UpdateManifest,
        override val zorunlu: Boolean,
    ) : Gorunur

    data class Iniyor(
        override val manifest: UpdateManifest,
        override val zorunlu: Boolean,
        val oran: Float,
    ) : Gorunur

    data class Hata(
        override val manifest: UpdateManifest,
        override val zorunlu: Boolean,
        val mesaj: String,
    ) : Gorunur

    /** "Bilinmeyen kaynaklardan kurulum" izni kapalı; kullanıcı ayarlardan açmalı. */
    data class IzinGerekli(
        override val manifest: UpdateManifest,
        override val zorunlu: Boolean,
    ) : Gorunur
}

/**
 * Güncelleme akışının tamamı: kontrol, indirme, kurulum.
 *
 * Uygulama ömrü boyunca yaşayan tek nesne (`single`). Ekran kapsamına
 * bağlansaydı, ekran döndüğünde devam eden indirme iptal olur ve kullanıcı 20
 * MB'ı yeniden indirirdi.
 */
class GuncellemeAkisi(
    private val kontrol: UpdateChecker,
    private val indirici: GuncellemeIndirici,
    private val kurucu: GuncellemeKurucusu,
    private val kapsam: CoroutineScope,
) {
    private val _durum = MutableStateFlow<GuncellemeDurumu>(GuncellemeDurumu.Yok)
    val durum: StateFlow<GuncellemeDurumu> = _durum.asStateFlow()

    private var indirmeIsi: Job? = null

    /**
     * Sunucuyu yoklar.
     *
     * Devam eden bir indirme varsa HİÇBİR ŞEY yapmıyor: kontrol sonucu durumu
     * `Hazir`a geri çekerdi ve inen 20 MB çöpe giderdi. Açılışta bir kez
     * çağrılıyor, ama kabuk yeniden oluşturulduğunda (ekran dönmesi) tekrar
     * çağrılabiliyor.
     */
    fun kontrolEt() {
        if (_durum.value is GuncellemeDurumu.Iniyor) return

        kapsam.launch {
            when (val sonuc = kontrol.check()) {
                is UpdateStatus.UpToDate -> {
                    // Zorunlu bir ekran açıkken kapatmıyoruz: sunucuya
                    // ulaşılamayan bir kontrol de `UpToDate` döndürüyor
                    // (bilinçli), ve o yanıt kilidi açmak için yeterli değil.
                    if (_durum.value.let { it !is GuncellemeDurumu.Gorunur || !it.zorunlu }) {
                        _durum.value = GuncellemeDurumu.Yok
                    }
                }
                is UpdateStatus.Available ->
                    _durum.value = GuncellemeDurumu.Hazir(sonuc.manifest, zorunlu = false)
                is UpdateStatus.Required ->
                    _durum.value = GuncellemeDurumu.Hazir(sonuc.manifest, zorunlu = true)
            }
        }
    }

    /** "Daha sonra" — yalnızca zorunlu olmayan güncellemede. */
    fun ertele() {
        val simdi = _durum.value
        if (simdi is GuncellemeDurumu.Gorunur && simdi.zorunlu) return
        indirmeIsi?.cancel()
        _durum.value = GuncellemeDurumu.Yok
    }

    fun izinEkraniniAc() = kurucu.izinEkraniniAc()

    /**
     * İndir ve sistemin kurulum ekranını aç.
     *
     * İzin her çağrıda YENİDEN sorgulanıyor: kullanıcı ayarlardan açıp geri
     * döndüğünde aynı düğme çalışmalı. Tek seferlik okunsaydı, izni verip
     * dönen kullanıcı hâlâ "izin gerekli" ekranında kalırdı.
     */
    fun indirVeKur() {
        val simdi = _durum.value as? GuncellemeDurumu.Gorunur ?: return
        if (simdi is GuncellemeDurumu.Iniyor) return

        if (!kurucu.kurulumIzniVar()) {
            _durum.value = GuncellemeDurumu.IzinGerekli(simdi.manifest, simdi.zorunlu)
            return
        }

        _durum.value = GuncellemeDurumu.Iniyor(simdi.manifest, simdi.zorunlu, oran = 0f)
        indirmeIsi?.cancel()
        indirmeIsi = kapsam.launch {
            val sonuc = indirici.indir(simdi.manifest) { oran ->
                // Durum yalnızca hâlâ bu indirmeye aitse güncelleniyor:
                // kullanıcı "Daha sonra" dediyse ilerleme bildirimi ekranı
                // geri açmamalı.
                val o = _durum.value
                if (o is GuncellemeDurumu.Iniyor && o.manifest == simdi.manifest) {
                    _durum.value = o.copy(oran = oran)
                }
            }

            when (sonuc) {
                is IndirmeSonucu.Tamam -> {
                    // Kurulum ekranı açılıyor ve durum `Hazir`a dönüyor:
                    // kullanıcı sistem ekranını iptal ederse "Güncelle"
                    // düğmesi yerinde olsun.
                    _durum.value = GuncellemeDurumu.Hazir(simdi.manifest, simdi.zorunlu)
                    kurucu.kur(sonuc.dosya)
                }
                is IndirmeSonucu.Hata ->
                    _durum.value = GuncellemeDurumu.Hata(simdi.manifest, simdi.zorunlu, sonuc.mesaj)
            }
        }
    }
}
