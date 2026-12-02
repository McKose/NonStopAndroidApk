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

// ───────────────────────────────────────────────────────────────────────────
// Gider KAYDI (3b) — kategori listesine bağlı defter satırı
// ───────────────────────────────────────────────────────────────────────────
//
// Salon sahibinin kararı (01.12.2026): ayda bir girilen ~25 sabit gider
// PANELDEN yazılacak, telefondan değil.
//
// ### Burada neden kural kopyalanmıyor
//
// `supabase.js` → `yaz` şu ölçütü koyuyor: panel yalnızca uygulamanın iş
// kuralı taşımadığı tablolara yazar. `ledger_entries` o listede DEĞİLDİ ve
// olmamasının sebebi gerçekti — `LedgerRepository.record` iki kural
// tutuyordu: tutar pozitif, açıklama boş değil.
//
// İkisi de artık SUNUCUDA (`amount_minor > 0` baştan vardı, açıklama kuralı
// `0012`de taşındı). Yani buradaki kontroller kuralın kopyası değil, aynı
// kuralın MESAJI: sunucu reddettiğinde PostgREST'in döndürdüğü metin salon
// sahibine gösterilecek bir şey değil.
//
// Uygulamanın HESAPLADIĞI defter kayıtları (hakediş, market satışı, üyelik
// tahakkuku) panelden YAZILMIYOR ve yazılmamalı: onlar gerçek iş kuralı
// taşıyor. Panelin yazdığı tek şey elle girilen gider.

/** Ödeme yöntemleri — sunucudaki `check`in gider için anlamlı olan altkümesi. */
export const GIDER_YONTEMLERI = { CASH: "Nakit", CARD: "Kart" };

/**
 * "1.234,56" → 123456 kuruş.
 *
 * Panel parayı `tr-TR` biçiminde GÖSTERİYOR (`domain.js` → `tutarYaz`), o
 * yüzden aynı biçimi okuyor: nokta binlik, virgül ondalık ayıracı.
 *
 * ### Tek başına noktanın belirsizliği
 *
 * "1.234" Türkçe'de 1234, ama "12.5" yazan biri 12,5 demek istiyor. Ayrım
 * şöyle çözülüyor: noktadan sonra TAM ÜÇ basamak varsa binlik ayıracı, aksi
 * hâlde ondalık. Bu, Türkçe biçimin kendi kuralı — binlik grupları her zaman
 * üç basamak.
 *
 * Belirsizliği sessizce bir tarafa yormak 1000 katı hataya yol açardı:
 * "12.5"i binlik sayıp 12.500 ₺ yazmak, ayda bir girilen bir gideri yüz
 * katına çıkarırdı ve kimse fark etmezdi.
 *
 * @returns kuruş cinsinden tam sayı, ya da `null` (okunamadı)
 */
export function kurusaCevir(ham) {
  if (typeof ham === "number") {
    return Number.isInteger(ham) && ham > 0 ? ham * 100 : null;
  }
  if (typeof ham !== "string") return null;

  // Para simgesi ve boşluklar (sıradan boşluk, bölünmez boşluk, incecik
  // bölünmez boşluk — `toLocaleString` bunları üretiyor) atılıyor.
  let s = ham.trim().replace(/[₺]|TL/gi, "").replace(/[\s  ]/g, "");
  if (s === "") return null;

  const noktaVar = s.includes(".");
  const virgulVar = s.includes(",");

  if (virgulVar) {
    // Virgül varsa o ondalık; noktalar binlik.
    s = s.replace(/\./g, "");
  } else if (noktaVar) {
    // Her nokta grubu tam üç basamaksa binlik, değilse tek nokta ondalık.
    const parcalar = s.split(".");
    const hepsiUclu = parcalar.slice(1).every((p) => /^\d{3}$/.test(p));
    if (hepsiUclu && /^\d{1,3}$/.test(parcalar[0])) {
      s = parcalar.join("");
    } else if (parcalar.length === 2) {
      s = parcalar.join(",");
    } else {
      return null;
    }
  }

  if (!/^\d+(,\d{1,2})?$/.test(s)) return null;

  const [tam, ondalik = ""] = s.split(",");
  const kurus = Number(tam) * 100 + Number(ondalik.padEnd(2, "0"));
  if (!Number.isSafeInteger(kurus)) return null;
  return kurus;
}

/**
 * `<input type="date">` değeri ("2026-12-01") → epoch ms.
 *
 * YEREL gece yarısı seçiliyor, UTC değil. Sebebi: `domain.js` → `tarihYaz`
 * damgayı yerel saatle gösteriyor, dolayısıyla UTC gece yarısı yazılsaydı
 * Türkiye'de (UTC+3) aynı tarih geri okunurdu ama saat dilimi negatif olan
 * bir yerde bir gün geriye kayardı. Yazan ve okuyan aynı yerelde olduğu
 * sürece yerel gece yarısı her zaman aynı tarihi veriyor.
 *
 * @returns epoch ms, ya da `null` (okunamadı)
 */
export function tarihiMsYap(ham) {
  if (typeof ham !== "string") return null;
  const e = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ham.trim());
  if (!e) return null;
  const [, y, a, g] = e.map(Number);
  const t = new Date(y, a - 1, g);
  // Taşmayı yakalar: "2026-02-31" `Date`te 3 Mart'a kayıyor, hata vermiyor.
  if (t.getFullYear() !== y || t.getMonth() !== a - 1 || t.getDate() !== g) {
    return null;
  }
  return t.getTime();
}

/**
 * Gider kaydını doğrular ve yazılacak gövdeyi üretir.
 *
 * Her kontrolün sunucuda bir karşılığı var ve hangi kısıt olduğu yanında
 * yazılı — buradaki iş o kısıtı okunur bir cümleye çevirmek.
 *
 * `alan` döndürülüyor ki çağıran yer hatayı doğru girdinin yanında
 * gösterebilsin; tek bir durum satırına basmak, üç alanlı bir formda hangi
 * alanın sorunlu olduğunu gizlerdi.
 *
 * @returns `{ gecerli: true, govde }` ya da `{ gecerli: false, alan, mesaj }`
 */
export function giderKaydiniDogrula(
  { kategoriId, kalemId, tutar, aciklama, tarih, yontem = "CASH" } = {},
  { kategoriler = [], kalemler = [], simdiMs = Date.now() } = {},
) {
  // Ana kategori: `0012`deki `ledger_entries_kalem_kategorisiz_olamaz` alt
  // kalem için zorunlu tutuyor; panel ana kategoriyi HER kayıt için zorunlu
  // tutuyor, çünkü raporun kırılımı ona dayanıyor ve kategorisiz bir panel
  // kaydı raporda eski `category` enum'ının "Diğer"ine düşerdi.
  const kategori = (kategoriler ?? []).find((k) => k.id === kategoriId);
  if (!kategori) {
    return { gecerli: false, alan: "kategoriId", mesaj: "Ana kategori seçin." };
  }
  if (kategori.deleted_at_ms) {
    return {
      gecerli: false,
      alan: "kategoriId",
      mesaj: `"${kategori.name}" listeden çıkarılmış; başka bir kategori seçin.`,
    };
  }

  // Alt kalem seçime bağlı. Seçildiyse SEÇİLEN kategorinin altında olmalı:
  // sunucudaki bileşik yabancı anahtar salonlar arası bağlamayı engelliyor
  // ama aynı salonda yanlış kategoriye yazmayı engellemiyor — o ancak
  // formun iki seçimi tutarlı tutmasıyla olur.
  let kalem = null;
  if (kalemId) {
    kalem = (kalemler ?? []).find((k) => k.id === kalemId);
    if (!kalem || kalem.deleted_at_ms) {
      return { gecerli: false, alan: "kalemId", mesaj: "Alt kalem bulunamadı." };
    }
    if (kalem.category_id !== kategori.id) {
      return {
        gecerli: false,
        alan: "kalemId",
        mesaj: `"${kalem.name}" bu ana kategorinin altında değil.`,
      };
    }
  }

  // Tutar: sunucuda `amount_minor > 0` (`0002`den beri) ve daima pozitif —
  // yön `type` ile ifade ediliyor, eksi tutar diye bir şey yok.
  const kurus = kurusaCevir(tutar);
  if (kurus === null) {
    return {
      gecerli: false,
      alan: "tutar",
      mesaj: "Tutarı sayı olarak yazın (örn. 1.250,00).",
    };
  }
  if (kurus <= 0) {
    return { gecerli: false, alan: "tutar", mesaj: "Tutar sıfırdan büyük olmalı." };
  }

  // Açıklama: `0012`deki `ledger_entries_aciklama_dolu`. Bu kural daha önce
  // YALNIZCA Kotlin'de vardı; panel ikinci istemci olunca kopyalanmak yerine
  // veritabanına taşındı.
  const metin = typeof aciklama === "string" ? aciklama.trim() : "";
  if (metin === "") {
    return {
      gecerli: false,
      alan: "aciklama",
      mesaj: "Açıklama yazın — rapor satırı bu metinle görünecek.",
    };
  }

  const ms = tarihiMsYap(tarih);
  if (ms === null) {
    return { gecerli: false, alan: "tarih", mesaj: "Geçerli bir tarih seçin." };
  }

  if (!(yontem in GIDER_YONTEMLERI)) {
    return { gecerli: false, alan: "yontem", mesaj: "Ödeme yöntemi seçin." };
  }

  return {
    gecerli: true,
    govde: {
      type: "EXPENSE",
      // Eski 8 değerli enum `not null`, dolayısıyla bir değer şart. "OTHER"
      // yazılıyor çünkü panel kaydının gerçek sınıfı artık `category_id`de ve
      // iki taksonomiyi eşlemek ikinci bir sözlük tutmak olurdu. Rapor bu
      // yüzden `category_id` doluysa onu kullanıyor.
      category: "OTHER",
      category_id: kategori.id,
      expense_item_id: kalem ? kalem.id : null,
      amount_minor: kurus,
      payment_method: yontem,
      description: metin,
      occurred_at_ms: ms,
      created_at_ms: simdiMs,
    },
  };
}
