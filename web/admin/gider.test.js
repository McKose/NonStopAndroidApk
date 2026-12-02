// `gider.js` testleri.
//
// Bu modülün işi küçük ama kırılması sessiz: yanlış sıralama listeyi her
// yenilemede farklı gösterir, eksik arşiv süzgeci çıkarılmış kalemi geri
// getirir, eksik teklik kontrolü kullanıcıya ham PostgREST metni gösterir.
// Hiçbiri hata vermiyor, hepsi yanlış görünüyor.
//
// Ad sınırları AYRICA SQL'e karşı sınanıyor: iki yerde yazılı bir sayı,
// ayrışmaya açık bir sayıdır.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  GIDER_AD_SINIRI,
  giderAdiniDogrula,
  giderAgaci,
  kategoriCikarilabilir,
  arsivGovdesi,
  adGovdesi,
  GIDER_YONTEMLERI,
  kurusaCevir,
  tarihiMsYap,
  giderKaydiniDogrula,
} from "./gider.js";

const BURADA = dirname(fileURLToPath(import.meta.url));

// ─── Ad doğrulama ──────────────────────────────────────────────────────────

test("boş ve yalnızca boşluklu ad reddediliyor", () => {
  for (const ham of ["", "   ", "\n\t ", null, undefined, 42]) {
    const s = giderAdiniDogrula(ham);
    assert.equal(s.gecerli, false, `kabul edilmemeliydi: ${JSON.stringify(ham)}`);
    assert.match(s.mesaj, /Ad yazın/);
  }
});

test("ad kırpılıyor", () => {
  const s = giderAdiniDogrula("  Mali müşavir  ");
  assert.equal(s.gecerli, true);
  assert.equal(s.ad, "Mali müşavir");
});

test("sınırdaki uzunluklar: 60 geçiyor, 61 geçmiyor", () => {
  assert.equal(giderAdiniDogrula("a".repeat(60)).gecerli, true);
  const uzun = giderAdiniDogrula("a".repeat(61));
  assert.equal(uzun.gecerli, false);
  assert.match(uzun.mesaj, /60/);
});

test("kırpma uzunluk sayımından ÖNCE yapılıyor", () => {
  // Boşluklarla 62 karakter ama özü 60: sunucu `btrim`den sonra saydığı için
  // kabul ediyor, istemci de kabul etmeli. Tersi olsaydı kullanıcı sebebini
  // anlamadığı bir ret görürdü.
  const s = giderAdiniDogrula(" " + "a".repeat(60) + " ");
  assert.equal(s.gecerli, true);
  assert.equal(s.ad.length, 60);
});

test("aynı adlı aktif kardeş reddediliyor, büyük/küçük harf duyarsız", () => {
  const kardesler = [{ id: "1", name: "Mali müşavir" }];
  const s = giderAdiniDogrula("MALİ MÜŞAVİR", { kardesler });
  assert.equal(s.gecerli, false);
  assert.match(s.mesaj, /zaten var/);
  // Mesaj MEVCUT yazımı gösteriyor, kullanıcının yazdığını değil: aradığı
  // kalemi listede bulabilmesi için.
  assert.match(s.mesaj, /Mali müşavir/);
});

test("ARŞİVLENMİŞ kardeşle aynı ad KABUL EDİLİYOR", () => {
  // Sunucudaki teklik yalnızca aktif satırlarda. Burası onunla aynı
  // davranmazsa, çıkarılan bir kalemi geri eklemek imkânsız görünürdü —
  // "çıkarılabilir" tek yönlü bir kapı olurdu.
  const kardesler = [{ id: "1", name: "Mali müşavir", deleted_at_ms: 99 }];
  assert.equal(giderAdiniDogrula("Mali müşavir", { kardesler }).gecerli, true);
});

test("yeniden adlandırmada satır kendisiyle çakışmıyor", () => {
  const kardesler = [{ id: "1", name: "Mali müşavir" }, { id: "2", name: "İlaçlama" }];
  // Aynı adı tekrar kaydetmek (ör. yalnızca boşluk düzeltmek) geçmeli.
  assert.equal(
    giderAdiniDogrula("Mali müşavir", { kardesler, haricTut: "1" }).gecerli,
    true,
  );
  // Ama BAŞKA bir kardeşin adını almak geçmemeli.
  assert.equal(
    giderAdiniDogrula("İlaçlama", { kardesler, haricTut: "1" }).gecerli,
    false,
  );
});

test("sınırlar SQL'deki `check` ile aynı", () => {
  const sql = readFileSync(
    join(BURADA, "..", "..", "supabase", "migrations", "0011_gider_kategorileri.sql"),
    "utf8",
  );
  const eslesmeler = [...sql.matchAll(/length\(btrim\(name\)\)\s+between\s+(\d+)\s+and\s+(\d+)/gi)];
  assert.ok(
    eslesmeler.length >= 2,
    "Migrasyonda iki tablonun ad kısıtı bulunamadı; ayrıştırıcı bozulmuşsa " +
      "bu test onarılmalı — sessizce geçmesi sınırları hiç sınamamak olurdu.",
  );
  for (const m of eslesmeler) {
    assert.equal(Number(m[1]), GIDER_AD_SINIRI.enAz, "en az uzunluk SQL ile ayrışmış");
    assert.equal(Number(m[2]), GIDER_AD_SINIRI.enCok, "en çok uzunluk SQL ile ayrışmış");
  }
});

// ─── Ağaç ──────────────────────────────────────────────────────────────────

const KATEGORILER = [
  { id: "k2", name: "Faturalar", sort_order: 20 },
  { id: "k1", name: "Personel ve yasal", sort_order: 10 },
  { id: "k3", name: "Çıkarılmış", sort_order: 30, deleted_at_ms: 5 },
];

const KALEMLER = [
  { id: "a2", category_id: "k1", name: "SGK primleri", sort_order: 20 },
  { id: "a1", category_id: "k1", name: "Maaşlar", sort_order: 10 },
  { id: "a3", category_id: "k1", name: "Eski kalem", sort_order: 30, deleted_at_ms: 7 },
  { id: "a4", category_id: "k2", name: "Elektrik", sort_order: 10 },
  { id: "a5", category_id: "yok", name: "Sahipsiz", sort_order: 10 },
];

test("ağaç: arşivlenmişler iki seviyede de süzülüyor", () => {
  const agac = giderAgaci(KATEGORILER, KALEMLER);
  assert.deepEqual(agac.map((k) => k.name), ["Personel ve yasal", "Faturalar"]);
  assert.deepEqual(agac[0].kalemler.map((k) => k.name), ["Maaşlar", "SGK primleri"]);
  assert.equal(agac[0].kalemler.some((k) => k.name === "Eski kalem"), false);
});

test("ağaç: kalemler doğru kategoriye giriyor, sahipsiz olan hiçbirine", () => {
  const agac = giderAgaci(KATEGORILER, KALEMLER);
  assert.deepEqual(agac[1].kalemler.map((k) => k.name), ["Elektrik"]);
  const hepsi = agac.flatMap((k) => k.kalemler.map((a) => a.name));
  assert.equal(hepsi.includes("Sahipsiz"), false);
});

test("ağaç: `sort_order` eşitse ada göre sıralanıyor", () => {
  // Panelden eklenen her satır `sort_order = 0` taşıyor, yani bu DURUM
  // İSTİSNA DEĞİL, varsayılan. İkincil ölçüt olmasaydı liste her yenilemede
  // farklı sırada görünebilirdi: sunucu eşit anahtarlarda sıra garanti
  // etmiyor.
  const agac = giderAgaci(
    [{ id: "x", name: "Zeytin", sort_order: 0 }, { id: "y", name: "Armut", sort_order: 0 }],
    [],
  );
  assert.deepEqual(agac.map((k) => k.name), ["Armut", "Zeytin"]);
});

test("ağaç: boş ve tanımsız girdi çökmüyor", () => {
  assert.deepEqual(giderAgaci(), []);
  assert.deepEqual(giderAgaci([], []), []);
  assert.deepEqual(giderAgaci(KATEGORILER)[0].kalemler, []);
});

test("ağaç İKİ girdiyi de DEĞİŞTİRMİYOR", () => {
  // `sort` yerinde sıralıyor. Kopyayı sağlayan şey `filter` — biri çıkarsa
  // çağıranın dizisi sessizce yeniden sıralanır ve o dizi sunucudan gelen
  // yanıtın kendisi; panelin başka yerleri de onu okuyor.
  //
  // İKİ dizi de sınanıyor: ilk yazımda yalnızca kategoriler sınanıyordu ve
  // kalem yolundaki aynı hata yakalanmıyordu. Bir mutasyon denemesi bu
  // boşluğu gösterdi.
  const kategoriAdlari = KATEGORILER.map((k) => k.name);
  const kalemAdlari = KALEMLER.map((k) => k.name);

  giderAgaci(KATEGORILER, KALEMLER);

  assert.deepEqual(KATEGORILER.map((k) => k.name), kategoriAdlari, "kategoriler yeniden sıralandı");
  assert.deepEqual(KALEMLER.map((k) => k.name), kalemAdlari, "kalemler yeniden sıralandı");
});

// ─── Çıkarılabilir mi ──────────────────────────────────────────────────────

test("sistem kategorisi çıkarılamıyor", () => {
  const s = kategoriCikarilabilir({ id: "k", system_code: "COMMISSION" }, []);
  assert.equal(s.olur, false);
  assert.equal(s.sebep, "sistem");
  assert.match(s.mesaj, /Adını değiştirebilirsiniz/);
});

test("aktif alt kalemi olan kategori çıkarılamıyor ve ADET söyleniyor", () => {
  const s = kategoriCikarilabilir({ id: "k1" }, KALEMLER);
  assert.equal(s.olur, false);
  assert.equal(s.sebep, "alt_kalem_var");
  // `a3` arşivli, yani engellememeli: k1'in aktif kalemi 2.
  assert.equal(s.adet, 2);
  assert.match(s.mesaj, /2 alt kalem/);
});

test("yalnızca arşivlenmiş kalemi olan kategori çıkarılabiliyor", () => {
  const s = kategoriCikarilabilir(
    { id: "k9" },
    [{ id: "z", category_id: "k9", name: "Eski", deleted_at_ms: 1 }],
  );
  assert.equal(s.olur, true);
});

test("boş kategori çıkarılabiliyor", () => {
  assert.equal(kategoriCikarilabilir({ id: "bos" }, KALEMLER).olur, true);
  assert.equal(kategoriCikarilabilir({ id: "bos" }).olur, true);
});

test("iki sebep AYRI tutuluyor: sistem kategorisi alt kalemli de olsa `sistem`", () => {
  // Birleştirilseydi kullanıcı "önce alt kalemleri çıkarın" mesajını görür,
  // çıkarır ve kategori yine çıkmazdı — boşa giden bir iş.
  const s = kategoriCikarilabilir(
    { id: "k1", system_code: "MARKET" },
    KALEMLER,
  );
  assert.equal(s.sebep, "sistem");
});

// ─── Gövdeler ──────────────────────────────────────────────────────────────

test("çıkarma arşivliyor, silmiyor", () => {
  const g = arsivGovdesi(1234);
  assert.deepEqual(g, { deleted_at_ms: 1234, updated_at_ms: 1234 });
  // Gövdede `delete` ya da kalıcı bir işaret yok: tek yaptığı iki zaman
  // damgası yazmak.
  assert.deepEqual(Object.keys(g).sort(), ["deleted_at_ms", "updated_at_ms"]);
});

test("yeniden adlandırma yalnızca adı ve zamanı yazıyor", () => {
  // `sort_order` ya da `system_code` gövdeye girerse yeniden adlandırma
  // sessizce başka bir şeyi de değiştirirdi.
  assert.deepEqual(adGovdesi("Yeni ad", 99), { name: "Yeni ad", updated_at_ms: 99 });
});

// ─── Tutar ayrıştırma ──────────────────────────────────────────────────────
//
// Bu testlerin varlık sebebi tek bir hata sınıfı: 1000 KATI sapma. Girilen
// "12.5"i binlik sayıp 12.500 ₺ yazmak, ayda bir girilen bir gideri yüz
// katına çıkarır ve raporda hiç göze batmaz — yanlış sayı da sonuçta bir
// sayıdır.

test("Türkçe biçim okunuyor: nokta binlik, virgül ondalık", () => {
  assert.equal(kurusaCevir("1.234,56"), 123456);
  assert.equal(kurusaCevir("1.250,00"), 125000);
  assert.equal(kurusaCevir("100.000,00"), 10000000);
  assert.equal(kurusaCevir("12,5"), 1250);
  assert.equal(kurusaCevir("1234"), 123400);
});

test("tek başına nokta: üç basamak binlik, değilse ondalık", () => {
  // Türkçe biçimin kendi kuralı — binlik grupları her zaman üç basamak.
  assert.equal(kurusaCevir("1.234"), 123400, "üç basamak → binlik");
  assert.equal(kurusaCevir("12.345"), 1234500, "üç basamak → binlik");
  assert.equal(kurusaCevir("1.234.567"), 123456700, "çoklu binlik");

  // 1000 katı hatanın yakalandığı yer.
  assert.equal(kurusaCevir("12.5"), 1250, "tek basamak → ondalık");
  assert.equal(kurusaCevir("12.50"), 1250, "iki basamak → ondalık");
  assert.equal(kurusaCevir("1234.56"), 123456, "iki basamak → ondalık");
});

test("para simgesi ve boşluklar atılıyor", () => {
  // `toLocaleString("tr-TR")` bölünmez boşluk üretiyor; kopyala-yapıştır
  // yapan kullanıcı onu da getiriyor.
  assert.equal(kurusaCevir("1.234,56 ₺"), 123456);
  assert.equal(kurusaCevir("1.234,56 ₺"), 123456);
  assert.equal(kurusaCevir(" 1.234,56 TL "), 123456);
});

test("okunamayan tutarlar `null`, sıfır değil", () => {
  // `0` dönseydi "tutar sıfırdan büyük olmalı" mesajı görünürdü ve kullanıcı
  // yazdığı şeyin okunamadığını değil, yanlış olduğunu sanırdı.
  for (const ham of ["", "   ", "abc", "1,234", "1,2,3", "-5", "1.23.4", "₺", null, undefined, {}]) {
    assert.equal(kurusaCevir(ham), null, `"${ham}" null olmalı`);
  }
});

test("üçten fazla ondalık basamak reddediliyor", () => {
  // Kuruşun altı yok; sessizce yuvarlamak girilen sayıyı değiştirmek olurdu.
  assert.equal(kurusaCevir("1,234"), null);
  assert.equal(kurusaCevir("1.2345"), null);
});

// ─── Tarih ─────────────────────────────────────────────────────────────────

test("tarih yerel gece yarısına çevriliyor", () => {
  const ms = tarihiMsYap("2026-12-01");
  const t = new Date(ms);
  assert.equal(t.getFullYear(), 2026);
  assert.equal(t.getMonth(), 11);
  assert.equal(t.getDate(), 1);
  assert.equal(t.getHours(), 0, "yerel gece yarısı olmalı");
});

test("olmayan tarih reddediliyor", () => {
  // `new Date(2026, 1, 31)` hata vermiyor, 3 Mart'a kayıyor. Sessiz kayma
  // kaydı yanlış aya yazardı.
  assert.equal(tarihiMsYap("2026-02-31"), null);
  assert.equal(tarihiMsYap("2026-13-01"), null);
  assert.equal(tarihiMsYap("01.12.2026"), null);
  assert.equal(tarihiMsYap(""), null);
  assert.equal(tarihiMsYap(null), null);
});

// ─── Gider kaydı doğrulama ─────────────────────────────────────────────────

const K_LISTE = [
  { id: "k-dis", name: "Dış hizmet" },
  { id: "k-pazar", name: "Pazarlama" },
  { id: "k-eski", name: "Eski başlık", deleted_at_ms: 500 },
];
const KL_LISTE = [
  { id: "kl-musavir", category_id: "k-dis", name: "Mali müşavir" },
  { id: "kl-reklam", category_id: "k-pazar", name: "Instagram reklamı" },
  { id: "kl-cikti", category_id: "k-dis", name: "Çıkarılmış", deleted_at_ms: 500 },
];

const GECERLI = {
  kategoriId: "k-dis",
  kalemId: "kl-musavir",
  tutar: "1.250,00",
  aciklama: "Aralık müşavirlik",
  tarih: "2026-12-01",
  yontem: "CASH",
};

const BAGLAM = { kategoriler: K_LISTE, kalemler: KL_LISTE, simdiMs: 777 };

test("geçerli kayıt gövdesi sunucunun beklediği alanları taşıyor", () => {
  const s = giderKaydiniDogrula(GECERLI, BAGLAM);
  assert.equal(s.gecerli, true, s.mesaj);
  assert.deepEqual(s.govde, {
    type: "EXPENSE",
    category: "OTHER",
    category_id: "k-dis",
    expense_item_id: "kl-musavir",
    amount_minor: 125000,
    payment_method: "CASH",
    description: "Aralık müşavirlik",
    occurred_at_ms: tarihiMsYap("2026-12-01"),
    created_at_ms: 777,
  });
});

test("gövdede `id` ve `tenant_id` YOK", () => {
  // İkisini çağıran yer ekliyor (`adEklemeFormu`nun deseni). Buraya
  // konsaydı saf fonksiyon kimlik üretmek zorunda kalırdı ve test
  // rastgeleliği sınamak için kurgu kurardı.
  const { govde } = giderKaydiniDogrula(GECERLI, BAGLAM);
  assert.equal("id" in govde, false);
  assert.equal("tenant_id" in govde, false);
});

test("alt kalem seçime bağlı", () => {
  const s = giderKaydiniDogrula({ ...GECERLI, kalemId: "" }, BAGLAM);
  assert.equal(s.gecerli, true, s.mesaj);
  assert.equal(s.govde.expense_item_id, null);
  assert.equal(s.govde.category_id, "k-dis");
});

test("ana kategori zorunlu", () => {
  // Sunucu yalnızca "kalem varsa kategori de olsun" diyor; panel her kayıt
  // için istiyor, çünkü kategorisiz bir panel kaydı raporda eski enum'ın
  // "Diğer"ine düşer ve kırılım işe yaramaz hâle gelir.
  for (const kategoriId of ["", null, undefined, "yok-boyle"]) {
    const s = giderKaydiniDogrula({ ...GECERLI, kategoriId, kalemId: "" }, BAGLAM);
    assert.equal(s.gecerli, false);
    assert.equal(s.alan, "kategoriId");
  }
});

test("çıkarılmış kategoriye yazılamıyor", () => {
  // Liste arşivlenmiş satırları da taşıyor (rapor onların adını okuyor), o
  // yüzden "listede var" kontrolü tek başına yetmiyor.
  const s = giderKaydiniDogrula(
    { ...GECERLI, kategoriId: "k-eski", kalemId: "" },
    BAGLAM,
  );
  assert.equal(s.gecerli, false);
  assert.equal(s.alan, "kategoriId");
  assert.match(s.mesaj, /çıkarılmış/);
});

test("çıkarılmış alt kaleme yazılamıyor", () => {
  const s = giderKaydiniDogrula({ ...GECERLI, kalemId: "kl-cikti" }, BAGLAM);
  assert.equal(s.gecerli, false);
  assert.equal(s.alan, "kalemId");
});

test("alt kalem BAŞKA kategorinin altındaysa reddediliyor", () => {
  // Sunucunun bileşik yabancı anahtarı salonlar arası bağlamayı engelliyor
  // ama AYNI salonda yanlış başlığa yazmayı engellemiyor: iki satır da aynı
  // `tenant_id`yi taşıyor. Tutarlılığı sağlayan tek yer bu kontrol.
  const s = giderKaydiniDogrula({ ...GECERLI, kalemId: "kl-reklam" }, BAGLAM);
  assert.equal(s.gecerli, false);
  assert.equal(s.alan, "kalemId");
  assert.match(s.mesaj, /altında değil/);
});

test("boş açıklama reddediliyor ve alan adı doğru", () => {
  for (const aciklama of ["", "   ", null, undefined]) {
    const s = giderKaydiniDogrula({ ...GECERLI, aciklama }, BAGLAM);
    assert.equal(s.gecerli, false);
    assert.equal(s.alan, "aciklama");
  }
});

test("açıklamanın başındaki ve sonundaki boşluk kırpılıyor", () => {
  // Kırpılmazsa sunucudaki `btrim(description) <> ''` geçer ama raporda
  // girintili görünür.
  const s = giderKaydiniDogrula({ ...GECERLI, aciklama: "  Kira  " }, BAGLAM);
  assert.equal(s.govde.description, "Kira");
});

test("sıfır ve okunamayan tutar AYRI mesaj veriyor", () => {
  const sifir = giderKaydiniDogrula({ ...GECERLI, tutar: "0" }, BAGLAM);
  assert.equal(sifir.alan, "tutar");
  assert.match(sifir.mesaj, /sıfırdan büyük/);

  const bozuk = giderKaydiniDogrula({ ...GECERLI, tutar: "abc" }, BAGLAM);
  assert.equal(bozuk.alan, "tutar");
  assert.match(bozuk.mesaj, /sayı olarak/);
});

test("tanınmayan ödeme yöntemi reddediliyor", () => {
  // Sunucudaki `check` MULTISPORT'u kabul ediyor ama gider için anlamsız:
  // spor kartı üye tahsilatı, salonun ödediği bir gider değil.
  const s = giderKaydiniDogrula({ ...GECERLI, yontem: "MULTISPORT" }, BAGLAM);
  assert.equal(s.gecerli, false);
  assert.equal(s.alan, "yontem");
});

test("doğrulama girdileri DEĞİŞTİRMİYOR", () => {
  // Listeler sunucudan gelen yanıtın kendisi ve panelin başka yerleri de
  // onları okuyor.
  const kopyaK = structuredClone(K_LISTE);
  const kopyaKL = structuredClone(KL_LISTE);
  giderKaydiniDogrula(GECERLI, { kategoriler: K_LISTE, kalemler: KL_LISTE });
  assert.deepEqual(K_LISTE, kopyaK);
  assert.deepEqual(KL_LISTE, kopyaKL);
});

// ─── Sunucuyla bağ ─────────────────────────────────────────────────────────

test("gövdedeki alanlar `0012` ve `0002`deki kolonlarla örtüşüyor", () => {
  // Elle yazılmış kolon adları. Yanlış yazılan biri hata vermiyor: PostgREST
  // 400 dönüyor ve kullanıcı "Eklenemedi." görüyor, sebebi hiçbir yerde
  // yazmıyor.
  const sql =
    readFileSync(join(BURADA, "../../supabase/migrations/0002_data_tables.sql"), "utf8") +
    readFileSync(join(BURADA, "../../supabase/migrations/0012_defter_gider_kategorisi.sql"), "utf8");

  const { govde } = giderKaydiniDogrula(GECERLI, BAGLAM);
  for (const kolon of Object.keys(govde)) {
    assert.match(
      sql,
      new RegExp(`\\b${kolon}\\b`),
      `"${kolon}" migrasyonlarda geçmiyor — kolon adı yanlış yazılmış olabilir`,
    );
  }
});

/**
 * `create table ... public.<ad> ( ... )` gövdesini çıkarır.
 *
 * Tablo adına sabitlemek ZORUNLU ve ilk yazımda değildi: `category` kolonu
 * `gym_packages`te de var ve sabitlenmemiş regex onun kısıtını
 * (`'INDIVIDUAL','DUET','GROUP'`) yakalayıp testi düşürdü. Yanlış tabloya
 * bakan bir test, geçse de hiçbir şey söylemiyor.
 */
function tabloGovdesi(sql, ad) {
  const bas = new RegExp(
    `create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?public\\.${ad}\\s*\\(`,
    "i",
  ).exec(sql);
  assert.ok(bas, `${ad} tablosu migrasyonda bulunamadı`);

  let derinlik = 0;
  for (let i = bas.index + bas[0].length - 1; i < sql.length; i++) {
    if (sql[i] === "(") derinlik++;
    else if (sql[i] === ")" && --derinlik === 0) {
      return sql.slice(bas.index + bas[0].length, i);
    }
  }
  assert.fail(`${ad} tablosunun parantezi kapanmıyor`);
}

test("`category: OTHER` sunucunun kabul ettiği bir değer", () => {
  // Eski enum `not null` ve `check` listesi dışında bir değer yazmak her
  // kaydı reddettirirdi.
  const govdeSql = tabloGovdesi(
    readFileSync(join(BURADA, "../../supabase/migrations/0002_data_tables.sql"), "utf8"),
    "ledger_entries",
  );
  const { govde } = giderKaydiniDogrula(GECERLI, BAGLAM);
  const kisit = /check\s*\(category in \(([^)]*)\)\)/.exec(govdeSql);
  assert.ok(kisit, "`category` kontrol kısıtı okunamadı — migrasyon biçimi değişmiş olabilir");
  assert.match(kisit[1], new RegExp(`'${govde.category}'`));
});

test("ödeme yöntemleri sunucunun `check` listesinin altkümesi", () => {
  const govdeSql = tabloGovdesi(
    readFileSync(join(BURADA, "../../supabase/migrations/0002_data_tables.sql"), "utf8"),
    "ledger_entries",
  );
  const kisit = /check \(payment_method in \(([^)]*)\)\)/.exec(govdeSql);
  assert.ok(kisit, "`payment_method` kontrol kısıtı okunamadı");
  for (const kod of Object.keys(GIDER_YONTEMLERI)) {
    assert.match(kisit[1], new RegExp(`'${kod}'`), `"${kod}" sunucuda yok`);
  }
});
