// Uzaktan güncelleme yayınının KARAR MANTIĞI — DOM yok, ağ yok.
//
// Sözleşmenin tamamı: `docs/uzaktan-guncelleme.md`.
//
// Bu dosyanın ayrı olmasının sebebi öteki saf modüllerle aynı (`gider.js`,
// `finans.js`): `app.js` içindeki mantık ancak tarayıcıda, gerçek bir sunucuya
// bağlıyken denenebiliyor. Ama burada bir sebep daha var ve o daha ağır:
//
//   Bu modülün yanlış bir "tamam"ı, BÜTÜN telefonlardaki uygulamayı bozabilir.
//
// Panelin geri kalanında hatalı bir kayıt düzeltilebilir bir satır bırakıyor.
// Burada hatalı bir yayın, personelin tamamının güncellemeyi indirip kuramadığı
// ya da kurduktan sonra giriş yapamadığı bir duruma yol açıyor ve düzeltmenin
// tek yolu ikinci bir yayın. Dolayısıyla buradaki her kontrol sınanıyor.
//
// ### Kontroller CI'da da var ve bu bir kopya DEĞİL
//
// `dagitim-yayin.yml` sürümü APK'nın içinden okuyor, imzayı `apksigner` ile
// doğruluyor ve özeti baytlardan hesaplıyor — yani asıl kanıt orada üretiliyor.
// Buradaki kontroller o kanıtın BU İKİ DOSYAYA ait olduğunu doğruluyor:
// `apk-bilgi.json` iddia ediyor, panel seçilen APK'nın baytlarından hesaplayıp
// karşılaştırıyor. Yani CI "bu APK şu özete sahip" diyor, panel "elimdeki APK
// gerçekten o mu" diye soruyor.
//
// Yetkili taraf bu kez istemci ve sebebi somut: kovaya yüklemeyi yapan o.
// Sunucu tarafında "bu JSON şu APK'yı tarif ediyor mu" diye bakan bir şey yok;
// Storage kuralları yalnızca kimin yazabildiğine bakıyor.

/**
 * Kova adı (migrasyon `0015`).
 *
 * Adın başında `GUNCELLEME_` olması bir üslup tercihi değil, zorunluluk:
 * `onizleme.mjs` panelin bütün modüllerini TEK kapsamda birleştiriyor ve
 * `supabase.js` zaten `KOVA` adında bir sabit taşıyor (duyuru görselleri).
 * Çıplak `KOVA` burada da tanımlansa önizleme "Identifier 'KOVA' has already
 * been declared" ile tamamen ölürdü — sayfanın tamamı, bu sekme değil.
 */
export const GUNCELLEME_KOVASI = "uygulama-surumu";

/** Telefonun okuduğu tek değişken işaretçi. */
export const MANIFEST_ADI = "surum.json";

/** CI'ın bıraktığı bilgi dosyasının adı. */
export const BILGI_ADI = "apk-bilgi.json";

/**
 * Sözleşme sürümü.
 *
 * Panel yalnızca bunu üretiyor, uygulama yalnızca bunu okuyor. Tanımadığı bir
 * `bicim` gören uygulama güncelleme GÖSTERMİYOR — manifesti yanlış okumak,
 * okumamaktan kötü.
 */
export const BICIM = 1;

/**
 * Telefonlardaki uygulamanın imza parmak izi (`app/debug.keystore`).
 *
 * `dagitim-yayin.yml` içindeki `BEKLENEN_IMZA` ile AYNI değer ve burada
 * tekrarlanmasının sebebi şu: o iş akışı APK'yı doğruladığını söylüyor, ama
 * panele gelen dosya o iş akışından geldiğini KANITLAMIYOR — elle derlenmiş
 * bir APK da seçilebilir. İki yerde yazılı bir sabit ayrışmaya açık, bu yüzden
 * `guncelleme.test.js` iki dosyayı karşılaştırıyor.
 *
 * Android imzayı zaten kendisi zorluyor; buradaki kontrolün kazancı HATANIN
 * ZAMANI: yanlış anahtarla imzalı bir APK yayınlanırsa, bunu her telefon
 * kurulumun son anında `INSTALL_FAILED_UPDATE_INCOMPATIBLE` ile öğrenir.
 */
export const BEKLENEN_IMZA =
  "b634bbca34c1e8b354bebadb3b91598591162e4787ab5b489fbb87618b8049fb";

/**
 * Sürüm notu sınırı.
 *
 * Telefonda güncelleme ekranında gösteriliyor; uzun metin orada okunmaz.
 */
export const NOTLAR_SINIRI = 400;

/** `X.Y.Z` biçimi. */
const SURUM_BICIMI = /^(\d+)\.(\d+)\.(\d+)$/;

/** 64 onaltılık karakter, küçük harf. */
const OZET_BICIMI = /^[0-9a-f]{64}$/;

/**
 * `X.Y.Z` → `versionCode`.
 *
 * Formül `app/build.gradle.kts` içindeki `surumKoduHesapla`nın aynısı ve
 * `guncelleme.test.js` ikisini karşılaştırıyor. Burada TEKRAR hesaplanmasının
 * sebebi `apk-bilgi.json`un iki alanının tutarlı olduğunu sınamak: dosya hem
 * `surumAdi` hem `surumKodu` taşıyor ve elle düzenlenmiş bir dosyada ikisi
 * ayrışabilir.
 *
 * @returns tam sayı, ya da biçim tutmuyorsa `null`.
 */
export function surumKodu(surumAdi) {
  const esleme = SURUM_BICIMI.exec(String(surumAdi ?? ""));
  if (!esleme) return null;
  const [, buyuk, kucuk, yama] = esleme.map(Number);
  // Gradle'daki sınırın aynısı: ara numaralar 100'ü geçerse `versionCode`
  // sıralaması bozulur (1.0.100 ile 1.1.0 aynı sayıyı üretir).
  if (kucuk >= 100 || yama >= 100) return null;
  return buyuk * 10000 + kucuk * 100 + yama;
}

/**
 * Yayındaki manifesti ayrıştırır.
 *
 * Kovadan okunan metin bozuk ya da yok olabilir (ilk yayın, silinmiş dosya,
 * yarım yazılmış JSON). Hiçbiri hata DEĞİL: ilk yayında manifest zaten yok.
 * Bu yüzden `null` dönüyor ve çağıran taraf "yayında sürüm yok" diye
 * gösteriyor.
 *
 * Alanlar sıkı sınanmıyor — bu dosya BİZİM yazdığımız ve okunmasının tek amacı
 * iki şey: kullanıcıya yayındaki sürümü göstermek ve `enAzSurumKodu`nu
 * taşımak. Sıkı doğrulama, bozuk bir manifestin yeni yayını ENGELLEMESİ demek
 * olurdu — oysa bozuk manifest tam olarak yeni yayınla düzeliyor.
 */
export function manifestiOku(ham) {
  let m;
  try {
    m = JSON.parse(String(ham ?? ""));
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  if (!Number.isInteger(m.surumKodu) || m.surumKodu < 1) return null;
  return m;
}

/**
 * CI'ın bıraktığı `apk-bilgi.json`u doğrular.
 *
 * Her alan tek tek sınanıyor çünkü eksik bir alan sessizce `undefined` olarak
 * manifeste girer ve telefonda ancak güncelleme denenirken patlar.
 */
export function apkBilgisiniDogrula(ham) {
  let b;
  try {
    b = JSON.parse(String(ham ?? ""));
  } catch {
    return { gecerli: false, mesaj: `${BILGI_ADI} okunamadı — geçerli JSON değil.` };
  }
  if (!b || typeof b !== "object" || Array.isArray(b)) {
    return { gecerli: false, mesaj: `${BILGI_ADI} beklenen biçimde değil.` };
  }

  if (b.bicim !== BICIM) {
    return {
      gecerli: false,
      mesaj:
        `${BILGI_ADI} içindeki biçim ${JSON.stringify(b.bicim)}, panel ${BICIM} ` +
        "bekliyor. Dosya başka bir sürümün iş akışından gelmiş olabilir.",
    };
  }

  const kod = surumKodu(b.surumAdi);
  if (kod === null) {
    return {
      gecerli: false,
      mesaj: `Sürüm adı 'X.Y.Z' biçiminde olmalı, bulunan: ${JSON.stringify(b.surumAdi)}.`,
    };
  }
  if (b.surumKodu !== kod) {
    return {
      gecerli: false,
      mesaj:
        `${BILGI_ADI} tutarsız: '${b.surumAdi}' için sürüm kodu ${kod} olmalı, ` +
        `dosyada ${JSON.stringify(b.surumKodu)} yazıyor.`,
    };
  }
  // Telefonlardaki APK'ların `versionCode`u 1. Eşit sürümde Android
  // güncellemeyi kurmaz, uygulama da yeni sürüm görmez — hiçbir şey hata
  // vermez, sadece hiçbir şey olmaz.
  if (kod < 2) {
    return {
      gecerli: false,
      mesaj:
        `'${b.surumAdi}' sürüm kodu ${kod} üretiyor; telefonlardaki sürüm 1. ` +
        "En az '0.0.2' gerekiyor.",
    };
  }

  // Dosya adı sözleşmeyle birebir. Serbest bırakılsaydı içine `/` ya da `..`
  // girebilirdi ve o, kovanın dışına yazmaya çalışan bir yol olurdu.
  const beklenenAd = `nonstop-${b.surumAdi}.apk`;
  if (b.apkDosyaAdi !== beklenenAd) {
    return {
      gecerli: false,
      mesaj: `APK dosya adı '${beklenenAd}' olmalı, dosyada ${JSON.stringify(b.apkDosyaAdi)} yazıyor.`,
    };
  }

  if (typeof b.apkSha256 !== "string" || !OZET_BICIMI.test(b.apkSha256)) {
    return { gecerli: false, mesaj: "APK özeti 64 karakterlik onaltılık bir değer olmalı." };
  }
  if (!Number.isInteger(b.apkBoyut) || b.apkBoyut <= 0) {
    return { gecerli: false, mesaj: "APK boyutu pozitif bir tam sayı olmalı." };
  }

  if (b.imzaSha256 !== BEKLENEN_IMZA) {
    return {
      gecerli: false,
      mesaj:
        "Bu APK telefonlardaki anahtarla imzalanmamış görünüyor. Yayınlanırsa " +
        "kurulum her telefonda son anda düşer (INSTALL_FAILED_UPDATE_INCOMPATIBLE) " +
        "ve tek çıkış yolu uygulamayı kaldırmak — o da verileri siler.",
    };
  }

  if (typeof b.derlemeCommit !== "string" || !/^[0-9a-f]{7,40}$/.test(b.derlemeCommit)) {
    return { gecerli: false, mesaj: "Derleme commit'i okunamadı." };
  }

  return { gecerli: true, bilgi: b };
}

/**
 * Seçilen APK gerçekten bu bilgi dosyasının tarif ettiği APK mı?
 *
 * Zincirin kilit halkası. CI "bu APK şu özete sahip" diyor; burada seçilen
 * dosyanın BAYTLARINDAN hesaplanan özetle karşılaştırılıyor. Tutuyorsa iki
 * dosya birbirine ait, tutmuyorsa biri yanlış yapıttan gelmiş.
 *
 * Boyut da sınanıyor ve bu gereksiz değil: özet tutmadığında "hangisi yanlış"
 * sorusuna boyut farkı ilk yanıtı veriyor.
 *
 * @param secilen `{ad, boyut, ozet}` — `ozet` [ozetHesapla] çıktısı.
 */
export function apkDosyasiniDogrula(bilgi, secilen) {
  const { ad, boyut, ozet } = secilen ?? {};

  if (ad !== bilgi.apkDosyaAdi) {
    return {
      gecerli: false,
      mesaj: `Seçilen APK'nın adı '${ad}', beklenen '${bilgi.apkDosyaAdi}'. Aynı yapıttan gelmiyorlar.`,
    };
  }
  if (boyut !== bilgi.apkBoyut) {
    return {
      gecerli: false,
      mesaj: `APK boyutu ${boyut} bayt, ${BILGI_ADI} ${bilgi.apkBoyut} diyor.`,
    };
  }
  if (ozet !== bilgi.apkSha256) {
    return {
      gecerli: false,
      mesaj:
        "APK'nın özeti bilgi dosyasındakiyle tutmuyor. İki dosya aynı yapıttan " +
        "gelmiyor ya da APK indirilirken bozulmuş.",
    };
  }
  return { gecerli: true };
}

/**
 * Bu sürüm yayındakinin üzerine yayınlanabilir mi?
 *
 * @param mevcut yayındaki manifest ya da ilk yayında `null`.
 */
export function yayinlanabilirMi(bilgi, mevcut) {
  if (!mevcut) return { gecerli: true };

  if (bilgi.surumKodu <= mevcut.surumKodu) {
    return {
      gecerli: false,
      mesaj:
        `Yayında ${mevcut.surumAdi ?? "?"} (kod ${mevcut.surumKodu}) var. Yeni sürüm ` +
        "ondan BÜYÜK olmalı; küçük ya da eşit bir sürümü telefonlar hiç görmez, " +
        "Android de eski sürümü yeninin üzerine kurmaz.",
    };
  }
  // Sürüm büyükse dosya adı da farklı olmak zorunda (ad sürümden türüyor).
  // Yine de sınanıyor: eşitlik, kovadaki yayınlanmış bir APK'nın üzerine
  // yazmak demek ve o APK'yı o anda indiren bir telefon yarısı eski yarısı
  // yeni bir dosya alırdı.
  if (bilgi.apkDosyaAdi === mevcut.apkDosyaAdi) {
    return {
      gecerli: false,
      mesaj: `'${bilgi.apkDosyaAdi}' kovada zaten yayınlanmış; üzerine yazılamaz.`,
    };
  }
  return { gecerli: true };
}

/**
 * Baytların SHA-256 özeti, küçük harf onaltılık.
 *
 * `crypto.subtle` hem tarayıcıda hem Node 18+'ta var, yani bu fonksiyon da
 * testten çağrılabiliyor — zincirin kilit halkasını sınamanın başka yolu
 * olmazdı.
 */
export async function ozetHesapla(baytlar) {
  const ham = await crypto.subtle.digest("SHA-256", baytlar);
  return [...new Uint8Array(ham)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Telefonun okuyacağı manifesti kurar.
 *
 * CI'ın kanıtladığı alanlar olduğu gibi taşınıyor; eklenen üç alan politika:
 *
 * - `enAzSurumKodu` — `zorunlu` ise bu sürümün kendisi, değilse yayındaki
 *   değer olduğu gibi taşınıyor. Her yayında yükseltmek, hiç gerekmediği hâlde
 *   herkesi anında güncellemeye zorlamak olurdu.
 * - `notlar` — kullanıcıya "ne değişti" demek için; boş olabilir.
 * - `yayinZamani` — teşhis için.
 */
export function manifestKur(bilgi, secenekler = {}) {
  const { zorunlu = false, notlar = "", mevcut = null, simdiMs = Date.now() } = secenekler;

  const temizNot = String(notlar ?? "").trim();
  if (temizNot.length > NOTLAR_SINIRI) {
    return {
      gecerli: false,
      mesaj: `Sürüm notu en çok ${NOTLAR_SINIRI} karakter olabilir (şu an ${temizNot.length}).`,
    };
  }

  const enAz = zorunlu ? bilgi.surumKodu : (mevcut?.enAzSurumKodu ?? 1);

  if (!Number.isInteger(enAz) || enAz < 1) {
    return {
      gecerli: false,
      mesaj: "Yayındaki manifestteki asgari sürüm okunamadı; 'zorunlu kıl' seçeneğiyle yayınlayın.",
    };
  }
  // ─── Neden bu kontrol var ────────────────────────────────────────────────
  // `enAzSurumKodu > surumKodu` olsaydı yayınlanan sürümün KENDİSİ "çok eski"
  // sayılır ve uygulama güncelledikten sonra da kilitli kalırdı — kurtuluşu
  // olmayan bir durum, çünkü kurtaracak güncelleme de kilidin arkasında.
  //
  // Normal akışta imkânsız (`enAz`, ya bu sürümün kodu ya yayındaki daha
  // küçük sürümün asgarisi). Yine de yazılı: bozuk ya da elle düzenlenmiş bir
  // manifest bu durumu üretebilir.
  if (enAz > bilgi.surumKodu) {
    return {
      gecerli: false,
      mesaj:
        `Asgari sürüm (${enAz}) yayınlanan sürümden (${bilgi.surumKodu}) büyük olamaz: ` +
        "uygulama güncelledikten sonra da kilitli kalırdı.",
    };
  }

  return {
    gecerli: true,
    manifest: {
      bicim: BICIM,
      surumKodu: bilgi.surumKodu,
      surumAdi: bilgi.surumAdi,
      apkDosyaAdi: bilgi.apkDosyaAdi,
      apkSha256: bilgi.apkSha256,
      apkBoyut: bilgi.apkBoyut,
      imzaSha256: bilgi.imzaSha256,
      derlemeCommit: bilgi.derlemeCommit,
      enAzSurumKodu: enAz,
      notlar: temizNot,
      yayinZamani: new Date(simdiMs).toISOString(),
    },
  };
}

/** Bayt sayısını okunur hâle getirir: `21004412` → `20,0 MB`. */
export function boyutMetni(bayt) {
  const sayi = Number(bayt);
  if (!Number.isFinite(sayi) || sayi <= 0) return "—";

  // 1 MB altını MB olarak göstermek "0,0 MB" üretiyor ve o, boyutu hiç
  // göstermemekten kötü: ekranda bir sayı var ama anlamı yok. Gerçek bir APK
  // hiçbir zaman o kadar küçük olmuyor; bu dal yanlış bir dosya seçildiğinde
  // devreye giriyor ve tam o anda boyutun okunabilir olması gerekiyor —
  // "0,0 MB" yerine "17 KB" görmek, seçilen şeyin APK olmadığını söylüyor.
  const mb = sayi / (1024 * 1024);
  if (mb < 1) return `${Math.round(sayi / 1024)} KB`;
  return `${mb.toFixed(1).replace(".", ",")} MB`;
}
