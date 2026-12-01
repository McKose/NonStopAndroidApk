// Gider kategorilerinin KARAR MANTIĞI — DOM yok, ağ yok.
//
// Ayrı dosya olmasının sebebi bu depoda birkaç kez kanıtlandı: `app.js`
// içindeki mantık ancak tarayıcıda, gerçek bir sunucuya bağlıyken
// denenebiliyor. Buradaki her şey saf fonksiyon, dolayısıyla `gider.test.js`
// doğrudan sınayabiliyor.
//
// ### Kurallar SUNUCUDA da var ve bu bir kopya DEĞİL
//
// Ad uzunluğu ve teklik `0011`de kısıt olarak duruyor
// (`length(btrim(name)) between 1 and 60`, aktif satırlarda tekil
// `lower(btrim(name))`). Burada tekrar edilmesinin sebebi mesaj: sunucu
// reddettiğinde PostgREST'in döndürdüğü şey "duplicate key value violates
// unique constraint …" oluyor ve bu, salon sahibine gösterilecek bir metin
// değil.
//
// Yetkili taraf yine SUNUCU. Bu dosyadaki kontroller atlanırsa (ör. iki
// sekme aynı anda aynı adı ekliyorsa) kısıt yine devrede ve `yaz()` 409'u
// "Bu kayıt zaten var." diye çeviriyor. Yani istemci kontrolü hızı ve
// anlaşılırlığı artırıyor, güvenliği taşımıyor.

/** Sunucudaki `check` ile aynı sınırlar. */
export const GIDER_AD_SINIRI = { enAz: 1, enCok: 60 };

/**
 * Ad doğrulama.
 *
 * @param ham kullanıcının yazdığı metin
 * @param kardesler aynı seviyedeki AKTİF satırlar (ana kategoriler için öteki
 *        ana kategoriler, alt kalemler için aynı kategorinin kalemleri).
 *        Boş bırakılırsa teklik sınanmıyor — çağıran yer unutmuşsa sunucu
 *        yine yakalar, ama mesaj ham kalır.
 * @param haricTut düzenlenen satırın kimliği; yeniden adlandırmada kendisiyle
 *        çakışmasın diye. Yoksa "Mali müşavir"i "Mali müşavir" diye
 *        kaydetmek "bu ad zaten var" derdi.
 */
export function giderAdiniDogrula(ham, { kardesler = [], haricTut = null } = {}) {
  if (typeof ham !== "string") {
    return { gecerli: false, mesaj: "Ad yazın." };
  }
  const ad = ham.trim();
  if (ad.length < GIDER_AD_SINIRI.enAz) {
    return { gecerli: false, mesaj: "Ad yazın." };
  }
  if (ad.length > GIDER_AD_SINIRI.enCok) {
    return {
      gecerli: false,
      mesaj: `Ad en fazla ${GIDER_AD_SINIRI.enCok} karakter olabilir.`,
    };
  }

  // Karşılaştırma küçük harfe çevrilip yapılıyor, sunucudaki `lower(btrim(...))`
  // ile aynı. Türkçe'ye özgü bir tuzak var ve bilerek göze alınıyor: "İLAÇLAMA"
  // ile "ilaçlama" PostgreSQL'in `lower`ında eşleşiyor ama JavaScript'in
  // `toLowerCase`ı "I"yı "i"ye çeviriyor, "İ"yi ise "i̇" (i + birleşen nokta)
  // yapıyor. Yani uçta ayrışabilirler. Ayrıştıkları yerde sunucu yakalıyor ve
  // kullanıcı 409 mesajını görüyor — eksik olan şey güvenlik değil, güzel
  // mesaj. `localeCompare` ile hizalamak tarayıcı yerelleştirmesine bağımlılık
  // getirirdi ve sunucunun `lower`ı yine farklı davranabilirdi.
  const kucuk = ad.toLocaleLowerCase("tr");
  const cakisan = kardesler.find(
    (k) =>
      !k.deleted_at_ms &&
      k.id !== haricTut &&
      String(k.name ?? "").trim().toLocaleLowerCase("tr") === kucuk,
  );
  if (cakisan) {
    return { gecerli: false, mesaj: `"${cakisan.name}" listede zaten var.` };
  }

  return { gecerli: true, ad };
}

/**
 * Ana kategoriler + alt kalemler → iki seviyeli, sıralı, arşivlenmişsiz liste.
 *
 * Arşivlenmiş satırlar BURADA süzülüyor, sorguda değil: raporlar onları
 * görmek zorunda (geçmiş gider kaydının etiketi o satırda) ve aynı veriyi iki
 * farklı sorguyla çekmek, hangisinin arşivi içerdiğini takip etmek demekti.
 *
 * Sıralama `sort_order`, eşitlikte ada göre. `sort_order` varsayılanı 0
 * olduğundan panelden eklenen her yeni satır aynı değeri taşıyor; ikincil
 * ölçüt olmasaydı liste her yenilemede farklı sırada görünebilirdi — sunucu
 * eşit anahtarlarda sıra garanti etmiyor.
 */
// GİRDİ DEĞİŞTİRİLMİYOR ve bunu sağlayan şey `filter`: yeni bir dizi
// döndürdüğü için ardından gelen `sort` yalnızca o kopyayı sıralıyor.
// Buraya bir `.slice()` daha eklenmişti; `filter`dan sonra hiçbir şey
// yapmıyordu ve kaldırıldı (bir mutasyon denemesi onu ölü satır olarak
// gösterdi).
//
// Bu yüzden `filter` çağrıları KALDIRILAMAZ, yalnızca "arşivi süzmek"
// işini yaptıkları için değil: biri çıkarsa `sort` ÇAĞIRANIN dizisini
// yerinde sıralar — ve o dizi sunucudan gelen yanıtın kendisi, panelin
// başka yerleri de onu okuyor. İki yolun ikisi de testte.
export function giderAgaci(kategoriler = [], kalemler = []) {
  const aktifKalemler = (kalemler ?? []).filter((k) => !k.deleted_at_ms);

  return (kategoriler ?? [])
    .filter((k) => !k.deleted_at_ms)
    .sort(siralayici)
    .map((kategori) => ({
      ...kategori,
      kalemler: aktifKalemler
        .filter((k) => k.category_id === kategori.id)
        .sort(siralayici),
    }));
}

function siralayici(a, b) {
  const fark = (a.sort_order ?? 0) - (b.sort_order ?? 0);
  if (fark !== 0) return fark;
  return String(a.name ?? "").localeCompare(String(b.name ?? ""), "tr");
}

/**
 * Bu ana kategori listeden çıkarılabilir mi.
 *
 * İki sebeple hayır denebiliyor ve ikisi BİRLEŞTİRİLMEMELİ, çünkü
 * kullanıcının yapacağı şey farklı:
 *
 *  - `sistem`        — kodun yazdığı kategori (Hakediş, Üyelik, Market).
 *                      Yapılacak bir şey yok; düğme hiç gösterilmiyor.
 *  - `alt_kalem_var` — önce alt kalemleri çıkarmak gerekiyor.
 *
 * ### Neden alt kalemleri birlikte arşivlemiyoruz
 *
 * Tek tıkla 6 satırı arşivlemek daha kullanışlı görünüyor ama panelde işlem
 * bütünlüğü yok: ikinci yazma düşerse yarı arşivlenmiş bir kategori kalır ve
 * o hâli kullanıcı göremez. Her işlemi TEK SATIRLIK tutmak, bütünlüğü
 * yapısal olarak sağlıyor. Bedeli birkaç fazla tıklama; karşılığı yarım
 * kalmış bir durumun hiç oluşamaması.
 */
export function kategoriCikarilabilir(kategori, kalemler = []) {
  if (!kategori) return { olur: false, sebep: "yok" };

  if (kategori.system_code) {
    return {
      olur: false,
      sebep: "sistem",
      mesaj:
        "Bu kategori uygulamanın kendi kayıtları için gerekli; çıkarılamaz. " +
        "Adını değiştirebilirsiniz.",
    };
  }

  const bagli = (kalemler ?? []).filter(
    (k) => k.category_id === kategori.id && !k.deleted_at_ms,
  );
  if (bagli.length > 0) {
    return {
      olur: false,
      sebep: "alt_kalem_var",
      adet: bagli.length,
      mesaj:
        `Önce bu kategorinin ${bagli.length} alt kalemini çıkarın. ` +
        "Kategoriyi alt kalemleriyle birlikte çıkarmak, yarım kalabilecek " +
        "bir işlem olurdu.",
    };
  }

  return { olur: true };
}

/**
 * Arşivleme gövdesi — "çıkar" bunu yazıyor, `delete` değil.
 *
 * Gerçek silme hem yetki olarak kapalı (`0011`) hem yanlış olurdu: Mart'ta
 * "Mali müşavir" diye yazılmış bir gider, kalem Eylül'de çıkarıldığında
 * raporda isimsiz kalmamalı.
 */
export function arsivGovdesi(simdiMs = Date.now()) {
  return { deleted_at_ms: simdiMs, updated_at_ms: simdiMs };
}

/** Yeniden adlandırma gövdesi. */
export function adGovdesi(ad, simdiMs = Date.now()) {
  return { name: ad, updated_at_ms: simdiMs };
}
