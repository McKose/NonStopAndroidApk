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
