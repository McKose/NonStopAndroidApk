package com.gymapp.guncelleme

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/**
 * Güncelleme ekranını uygulamanın ÜSTÜNE koyan katman.
 *
 * İki ayrı görünüm ve aradaki fark kullanıcının ne yapabildiği:
 *
 * - **Zorunlu**: tam ekran, [icerik] hiç çizilmiyor. Uygulamanın geri kalanına
 *   ulaşmanın yolu yok, çünkü ulaşılabilseydi zorunluluğun bir anlamı
 *   kalmazdı.
 * - **Öneri**: uygulama normal çalışıyor, üstünde kapatılabilir bir kutu.
 *
 * Kapı burada, gezinme grafiğinin içinde DEĞİL. Sebebi: grafik `:arayuz`
 * modülünde ve ortak koda ait; APK kurmak ise Android'e özgü bir iş. Kapının
 * grafiğin içinde olması, iOS kabuğunun da taşıyacağı bir ekranda Android'e
 * özgü bir karar bırakırdı.
 */
@Composable
fun GuncellemeKatmani(
    durum: GuncellemeDurumu,
    akis: GuncellemeAkisi,
    icerik: @Composable () -> Unit,
) {
    val gorunur = durum as? GuncellemeDurumu.Gorunur

    if (gorunur != null && gorunur.zorunlu) {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(
                modifier = Modifier.fillMaxSize().padding(24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Govde(durum = gorunur, akis = akis)
            }
        }
        return
    }

    icerik()

    if (gorunur != null) {
        AlertDialog(
            onDismissRequest = { akis.ertele() },
            title = { Text("Yeni sürüm var: ${gorunur.manifest.versionName}") },
            text = {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) { Aciklama(gorunur) }
            },
            confirmButton = { Eylem(durum = gorunur, akis = akis) },
            dismissButton = {
                // İndirme sürerken "Daha sonra" kapatma değil İPTAL: inen
                // dosya atılıyor. Düğmenin yazısının da bunu söylemesi
                // gerekiyor, yoksa kullanıcı indirmenin arka planda devam
                // ettiğini sanır.
                TextButton(onClick = { akis.ertele() }) {
                    Text(if (gorunur is GuncellemeDurumu.Iniyor) "Vazgeç" else "Daha sonra")
                }
            },
        )
    }
}

/** Tam ekran (zorunlu) görünümün gövdesi. */
@Composable
private fun Govde(durum: GuncellemeDurumu.Gorunur, akis: GuncellemeAkisi) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = "Güncelleme gerekli",
            style = MaterialTheme.typography.headlineSmall,
        )
        Text(
            text = "Bu sürüm artık kullanılamıyor. Devam etmek için " +
                "${durum.manifest.versionName} sürümünü kurun.",
            style = MaterialTheme.typography.bodyMedium,
        )
        Aciklama(durum)
        // "Daha sonra" düğmesi BİLİNÇLİ OLARAK YOK: bu görünüm yalnızca
        // zorunlu güncellemede çiziliyor ve ertelenebilir bir zorunluluk,
        // zorunluluk değil.
        Eylem(durum = durum, akis = akis)
    }
}

/** Sürüm notu, boyut ve o anki duruma ait metin — iki görünümde de aynı. */
@Composable
private fun Aciklama(durum: GuncellemeDurumu.Gorunur) {
    val notlar = durum.manifest.notes
    if (notlar.isNotBlank()) {
        Text(text = notlar, style = MaterialTheme.typography.bodyMedium)
    }

    when (durum) {
        is GuncellemeDurumu.Iniyor -> {
            // Oran hem çubukla hem yüzdeyle: çubuk tek başına "takıldı mı"
            // sorusunu yanıtlamıyor, yavaş bağlantıda ilerlemediği sanılıyor.
            LinearProgressIndicator(
                progress = { durum.oran },
                modifier = Modifier.fillMaxWidth(),
            )
            Text(
                text = "İndiriliyor… %${(durum.oran * 100).toInt()}",
                style = MaterialTheme.typography.bodySmall,
            )
        }

        is GuncellemeDurumu.Hata -> Text(
            text = durum.mesaj,
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodyMedium,
        )

        is GuncellemeDurumu.IzinGerekli -> Text(
            text = "Kurulum için \"bilinmeyen kaynaklardan uygulama yükleme\" " +
                "izni gerekiyor. Bu izni yalnızca siz verebilirsiniz; ayarları " +
                "açıp bu uygulamaya izin verin, sonra tekrar deneyin.",
            style = MaterialTheme.typography.bodyMedium,
        )

        is GuncellemeDurumu.Hazir -> Text(
            text = "İndirilecek boyut: ${boyutMetni(durum.manifest.apkSize)}",
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

/** Duruma göre tek bir eylem düğmesi. */
@Composable
private fun Eylem(durum: GuncellemeDurumu.Gorunur, akis: GuncellemeAkisi) {
    when (durum) {
        is GuncellemeDurumu.IzinGerekli ->
            Button(onClick = { akis.izinEkraniniAc() }) { Text("Ayarları aç") }

        is GuncellemeDurumu.Iniyor ->
            // Düğme kapalı ama GÖRÜNÜR: kaybolsaydı düzen indirme boyunca
            // zıplar, bitince geri gelirdi.
            Button(onClick = {}, enabled = false) { Text("İndiriliyor…") }

        is GuncellemeDurumu.Hata ->
            Button(onClick = { akis.indirVeKur() }) { Text("Tekrar dene") }

        is GuncellemeDurumu.Hazir ->
            Button(onClick = { akis.indirVeKur() }) { Text("Güncelle") }
    }
}

/**
 * `21004412` → `20,0 MB`. Panelin `boyutMetni`siyle aynı kural.
 *
 * `String.format` KULLANILMIYOR: ondalık ayıracı cihazın diline göre
 * değişiyor ve uygulamanın geri kalanı Türkçe. İngilizce yerelde "20.0 MB"
 * çıkardı — yanlış değil ama ekranın tek yerinde farklı bir biçim.
 */
private fun boyutMetni(bayt: Long): String {
    if (bayt <= 0) return "—"
    val kb = bayt / 1024
    if (kb < 1024) return "$kb KB"
    val onda = (bayt * 10) / (1024 * 1024)
    return "${onda / 10},${onda % 10} MB"
}
