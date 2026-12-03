// `guncelleme.js` testleri.
//
// Bu modülün yanlış bir "tamam"ı bütün telefonlardaki uygulamayı bozabilir
// (gerekçesi `guncelleme.js`in başında). Testlerin de iki işi var:
//
//   1. Her kontrolün gerçekten reddettiğini göstermek.
//   2. Üç yerde yazılı sabitlerin AYRIŞMADIĞINI göstermek — imza parmak izi
//      (panel + iş akışı), sürüm kodu formülü (panel + Gradle) ve kova adı
//      (panel + migrasyon). Üçü de sessizce ayrışabilir: ayrışma ancak gerçek
//      bir yayın denenirken görünürdü ve o an geri dönüşü en pahalı an.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  GUNCELLEME_KOVASI,
  MANIFEST_ADI,
  BILGI_ADI,
  BICIM,
  BEKLENEN_IMZA,
  NOTLAR_SINIRI,
  surumKodu,
  manifestiOku,
  apkBilgisiniDogrula,
  apkDosyasiniDogrula,
  yayinlanabilirMi,
  ozetHesapla,
  manifestKur,
  boyutMetni,
} from "./guncelleme.js";

const buradan = dirname(fileURLToPath(import.meta.url));
const depoda = (...parcalar) => readFileSync(join(buradan, "..", "..", ...parcalar), "utf8");

/** Geçerli bir `apk-bilgi.json` gövdesi; testler tek alanını bozarak kullanıyor. */
const BILGI = {
  bicim: 1,
  surumKodu: 10200,
  surumAdi: "1.2.0",
  apkDosyaAdi: "nonstop-1.2.0.apk",
  apkSha256: "a".repeat(64),
  apkBoyut: 21004412,
  imzaSha256: BEKLENEN_IMZA,
  derlemeCommit: "d17c8c7",
};

const bilgiMetni = (ek = {}) => JSON.stringify({ ...BILGI, ...ek });

// ───────────────────────────────────────────────────────────────────────────
// Sürüm kodu formülü
// ───────────────────────────────────────────────────────────────────────────

test("sürüm kodu formülü Gradle'dakiyle aynı", () => {
  const gradle = depoda("app", "build.gradle.kts");

  // Formülün kendisi: `buyuk * 10_000 + kucuk * 100 + yama`.
  assert.match(
    gradle,
    /buyuk \* 10_000 \+ kucuk \* 100 \+ yama/,
    "Gradle'daki versionCode formülü değişmiş; `surumKodu` de değişmeli.",
  );
  // Ara numara sınırı da iki yerde yazılı.
  assert.match(
    gradle,
    /kucuk < 100 && yama < 100/,
    "Gradle'daki ara numara sınırı değişmiş.",
  );

  assert.equal(surumKodu("1.0.0"), 10000);
  assert.equal(surumKodu("1.2.0"), 10200);
  assert.equal(surumKodu("1.2.3"), 10203);
  assert.equal(surumKodu("0.0.2"), 2);
  assert.equal(surumKodu("12.34.56"), 123456);
});

test("sürüm kodu bozuk girdide null", () => {
  for (const ham of ["1.2", "1.2.3.4", "v1.2.3", "1.100.0", "1.0.100", "", null, {}, "a.b.c"]) {
    assert.equal(surumKodu(ham), null, `${JSON.stringify(ham)} kabul edildi`);
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Üç yerde yazılı sabitler
// ───────────────────────────────────────────────────────────────────────────

test("imza parmak izi iş akışındakiyle aynı", () => {
  const akis = depoda(".github", "workflows", "dagitim-yayin.yml");
  const esleme = /BEKLENEN_IMZA:\s*([0-9a-f]{64})/.exec(akis);
  assert.ok(esleme, "İş akışında BEKLENEN_IMZA bulunamadı.");
  assert.equal(
    esleme[1],
    BEKLENEN_IMZA,
    "Panel ile iş akışındaki imza parmak izi AYRIŞMIŞ. İkisi aynı anahtarı " +
      "tarif etmek zorunda: biri telefonlardaki anahtarı, öteki yayınlanan " +
      "APK'yı sınıyor.",
  );
});

test("kova adı migrasyondakiyle aynı", () => {
  const sql = depoda("supabase", "migrations", "0015_uygulama_surumu_kovasi.sql");
  assert.ok(
    sql.includes(`'${GUNCELLEME_KOVASI}'`),
    `Migrasyon 0015 '${GUNCELLEME_KOVASI}' kovasını tanımlamıyor.`,
  );
  // Yazma kuralı YALNIZCA ADMIN olmalı; sekme rolü de o (bkz. roller.test.js).
  const bas = sql.indexOf("create policy uygulama_surumu_yazma");
  assert.ok(bas > 0, "Yazma kuralı bulunamadı.");
  const govde = sql.slice(bas, sql.indexOf("$k$;", bas));
  assert.match(govde, /array\['ADMIN'\]/, "Yazma kuralı ADMIN'e bağlı değil.");
  assert.doesNotMatch(govde, /MANAGER|TRAINER/, "Yazma kuralı ADMIN dışına açılmış.");
});

test("en az sürüm sınırı iş akışındakiyle aynı", () => {
  const akis = depoda(".github", "workflows", "dagitim-yayin.yml");
  assert.match(
    akis,
    /"\$kod" -lt 2/,
    "İş akışındaki asgari sürüm kodu sınırı değişmiş; panel de 2 bekliyor.",
  );
  const sonuc = apkBilgisiniDogrula(
    JSON.stringify({ ...BILGI, surumAdi: "0.0.1", surumKodu: 1 }),
  );
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, /En az '0\.0\.2'/);
});

test("manifestin her alanı belgede tarif edilmiş", () => {
  const belge = depoda("docs", "uzaktan-guncelleme.md");
  const { manifest } = manifestKur(BILGI, { zorunlu: true, simdiMs: 0 });
  for (const alan of Object.keys(manifest)) {
    assert.ok(
      belge.includes(`\`${alan}\``),
      `\`${alan}\` alanı docs/uzaktan-guncelleme.md içinde tarif edilmemiş. ` +
        "Sözleşme iki istemci tarafından okunuyor; belgesiz bir alan, " +
        "uygulama tarafını yazan kişinin bilmediği bir alan.",
    );
  }
  assert.ok(belge.includes(`\`${MANIFEST_ADI}\``));
  assert.ok(belge.includes(`\`${BILGI_ADI}\``));
});

// ───────────────────────────────────────────────────────────────────────────
// `apk-bilgi.json` doğrulaması
// ───────────────────────────────────────────────────────────────────────────

test("geçerli bilgi dosyası kabul ediliyor", () => {
  const sonuc = apkBilgisiniDogrula(bilgiMetni());
  assert.equal(sonuc.gecerli, true);
  assert.equal(sonuc.bilgi.surumAdi, "1.2.0");
});

test("bozuk JSON anlaşılır mesaj veriyor", () => {
  const sonuc = apkBilgisiniDogrula("{ bu json değil");
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, /geçerli JSON değil/);
});

test("tanımadığı biçim reddediliyor", () => {
  const sonuc = apkBilgisiniDogrula(bilgiMetni({ bicim: 2 }));
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, new RegExp(`panel ${BICIM} bekliyor`));
});

test("sürüm adı ile sürüm kodu ayrışırsa reddediliyor", () => {
  // Elle düzenlenmiş bir dosyanın tipik hâli: ad güncellenmiş, kod kalmış.
  const sonuc = apkBilgisiniDogrula(bilgiMetni({ surumAdi: "1.3.0" }));
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, /sürüm kodu 10300 olmalı/);
});

test("dosya adı sürümden türemiyorsa reddediliyor", () => {
  for (const ad of [
    "nonstop-1.2.1.apk",
    "../surum.json",
    "alt/nonstop-1.2.0.apk",
    "nonstop-1.2.0.apk.txt",
  ]) {
    const sonuc = apkBilgisiniDogrula(bilgiMetni({ apkDosyaAdi: ad }));
    assert.equal(sonuc.gecerli, false, `${ad} kabul edildi`);
    assert.match(sonuc.mesaj, /APK dosya adı/);
  }
});

test("yanlış anahtarla imzalı APK reddediliyor ve sebebi yazıyor", () => {
  const sonuc = apkBilgisiniDogrula(bilgiMetni({ imzaSha256: "b".repeat(64) }));
  assert.equal(sonuc.gecerli, false);
  // Mesaj sonucu ANLATMALI: "imza yanlış" tek başına ne yapılacağını söylemiyor.
  assert.match(sonuc.mesaj, /INSTALL_FAILED_UPDATE_INCOMPATIBLE/);
  assert.match(sonuc.mesaj, /verileri siler/);
});

test("eksik ya da bozuk alanlar tek tek reddediliyor", () => {
  const bozuk = [
    [{ apkSha256: "kısa" }, /64 karakterlik/],
    [{ apkSha256: "A".repeat(64) }, /64 karakterlik/], // büyük harf: biçim küçük harf
    [{ apkBoyut: 0 }, /pozitif bir tam sayı/],
    [{ apkBoyut: "21004412" }, /pozitif bir tam sayı/],
    [{ derlemeCommit: "xyz" }, /commit'i okunamadı/],
    [{ surumAdi: "sürüm yok", surumKodu: 1 }, /biçiminde olmalı/],
  ];
  for (const [ek, kalip] of bozuk) {
    const sonuc = apkBilgisiniDogrula(bilgiMetni(ek));
    assert.equal(sonuc.gecerli, false, `${JSON.stringify(ek)} kabul edildi`);
    assert.match(sonuc.mesaj, kalip);
  }
});

// ───────────────────────────────────────────────────────────────────────────
// Zincirin kilit halkası: APK gerçekten bu bilgi dosyasının APK'sı mı
// ───────────────────────────────────────────────────────────────────────────

test("özet bilinen bir değerle doğrulanıyor", async () => {
  // SHA-256("abc") — RFC 6234 örneği. Kendi fonksiyonumuzu kendi
  // fonksiyonumuzla sınamamak için dışarıdan bilinen bir değer.
  const ozet = await ozetHesapla(new TextEncoder().encode("abc"));
  assert.equal(ozet, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("baytlardan hesaplanan özet tutuyorsa APK kabul ediliyor", async () => {
  const baytlar = new TextEncoder().encode("sahte apk içeriği");
  const ozet = await ozetHesapla(baytlar);

  const bilgi = apkBilgisiniDogrula(
    bilgiMetni({ apkSha256: ozet, apkBoyut: baytlar.byteLength }),
  );
  assert.equal(bilgi.gecerli, true);

  const sonuc = apkDosyasiniDogrula(bilgi.bilgi, {
    ad: "nonstop-1.2.0.apk",
    boyut: baytlar.byteLength,
    ozet,
  });
  assert.equal(sonuc.gecerli, true);
});

test("tek bayt değişirse APK reddediliyor", async () => {
  const baytlar = new TextEncoder().encode("sahte apk içeriği");
  const ozet = await ozetHesapla(baytlar);

  const bozuk = Uint8Array.from(baytlar);
  bozuk[0] ^= 1;
  const bozukOzet = await ozetHesapla(bozuk);
  assert.notEqual(bozukOzet, ozet);

  const bilgi = apkBilgisiniDogrula(
    bilgiMetni({ apkSha256: ozet, apkBoyut: baytlar.byteLength }),
  ).bilgi;

  const sonuc = apkDosyasiniDogrula(bilgi, {
    ad: "nonstop-1.2.0.apk",
    boyut: bozuk.byteLength,
    ozet: bozukOzet,
  });
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, /özeti bilgi dosyasındakiyle tutmuyor/);
});

test("başka yapıttan gelen APK adından yakalanıyor", () => {
  const sonuc = apkDosyasiniDogrula(BILGI, {
    ad: "nonstop-1.1.0.apk",
    boyut: BILGI.apkBoyut,
    ozet: BILGI.apkSha256,
  });
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, /Aynı yapıttan gelmiyorlar/);
});

test("boyut farkı özet farkından önce söylüyor", () => {
  const sonuc = apkDosyasiniDogrula(BILGI, {
    ad: BILGI.apkDosyaAdi,
    boyut: 123,
    ozet: "c".repeat(64),
  });
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, /boyutu 123 bayt/);
});

// ───────────────────────────────────────────────────────────────────────────
// Yayındaki sürümle karşılaştırma
// ───────────────────────────────────────────────────────────────────────────

test("ilk yayın her zaman yayınlanabilir", () => {
  assert.equal(yayinlanabilirMi(BILGI, null).gecerli, true);
});

test("yayındakine eşit ya da ondan küçük sürüm reddediliyor", () => {
  // Yayındaki sürüm kodları: yenisiyle (10200) eşit ve ondan büyük olanlar.
  for (const kod of [10200, 10201, 10300, 99999]) {
    const sonuc = yayinlanabilirMi(BILGI, {
      surumKodu: kod,
      surumAdi: "x",
      apkDosyaAdi: "nonstop-x.apk",
    });
    assert.equal(sonuc.gecerli, false, `kod ${kod} kabul edildi`);
    assert.match(sonuc.mesaj, /BÜYÜK olmalı/);
  }
});

test("büyük sürüm yayınlanabiliyor", () => {
  const sonuc = yayinlanabilirMi(BILGI, {
    surumKodu: 10100,
    surumAdi: "1.1.0",
    apkDosyaAdi: "nonstop-1.1.0.apk",
  });
  assert.equal(sonuc.gecerli, true);
});

test("yayındaki APK adı aynıysa reddediliyor", () => {
  const sonuc = yayinlanabilirMi(BILGI, {
    surumKodu: 10100,
    surumAdi: "1.1.0",
    apkDosyaAdi: "nonstop-1.2.0.apk",
  });
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, /zaten yayınlanmış/);
});

test("bozuk manifest yeni yayını engellemiyor", () => {
  // Bozuk manifest tam olarak yeni yayınla düzeliyor; engellemek kilitlemek
  // olurdu.
  for (const ham of ["", "{ bozuk", "null", "[]", '{"surumKodu":"on"}', undefined]) {
    assert.equal(manifestiOku(ham), null, `${JSON.stringify(ham)} okundu`);
  }
  assert.equal(yayinlanabilirMi(BILGI, manifestiOku("{ bozuk")).gecerli, true);
});

test("geçerli manifest okunuyor", () => {
  const m = manifestiOku(JSON.stringify({ surumKodu: 10100, enAzSurumKodu: 10000 }));
  assert.equal(m.surumKodu, 10100);
  assert.equal(m.enAzSurumKodu, 10000);
});

// ───────────────────────────────────────────────────────────────────────────
// Manifest kurma
// ───────────────────────────────────────────────────────────────────────────

test("zorunlu kılınan sürüm kendisini asgari yapıyor", () => {
  const { gecerli, manifest } = manifestKur(BILGI, { zorunlu: true, simdiMs: 0 });
  assert.equal(gecerli, true);
  assert.equal(manifest.enAzSurumKodu, BILGI.surumKodu);
});

test("zorunlu değilse yayındaki asgari olduğu gibi taşınıyor", () => {
  const { manifest } = manifestKur(BILGI, {
    zorunlu: false,
    mevcut: { surumKodu: 10100, enAzSurumKodu: 10000 },
    simdiMs: 0,
  });
  assert.equal(manifest.enAzSurumKodu, 10000);
});

test("ilk yayında asgari 1 — kimse zorlanmıyor", () => {
  const { manifest } = manifestKur(BILGI, { zorunlu: false, mevcut: null, simdiMs: 0 });
  assert.equal(manifest.enAzSurumKodu, 1);
});

test("asgari sürüm yayınlanandan büyük olamaz", () => {
  // Kurtuluşu olmayan durum: kurtaracak güncelleme de kilidin arkasında kalır.
  const sonuc = manifestKur(BILGI, {
    zorunlu: false,
    mevcut: { surumKodu: 10100, enAzSurumKodu: 99999 },
    simdiMs: 0,
  });
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, /kilitli kalırdı/);
});

test("uzun sürüm notu reddediliyor", () => {
  const sonuc = manifestKur(BILGI, { notlar: "x".repeat(NOTLAR_SINIRI + 1), simdiMs: 0 });
  assert.equal(sonuc.gecerli, false);
  assert.match(sonuc.mesaj, new RegExp(`en çok ${NOTLAR_SINIRI}`));
});

test("sürüm notu kırpılıyor ve boş kalabiliyor", () => {
  assert.equal(manifestKur(BILGI, { notlar: "  bir not  ", simdiMs: 0 }).manifest.notlar, "bir not");
  assert.equal(manifestKur(BILGI, { notlar: "   ", simdiMs: 0 }).manifest.notlar, "");
  assert.equal(manifestKur(BILGI, { simdiMs: 0 }).manifest.notlar, "");
});

test("manifest CI'ın alanlarını olduğu gibi taşıyor", () => {
  const { manifest } = manifestKur(BILGI, { zorunlu: true, simdiMs: 1764770000000 });
  for (const alan of Object.keys(BILGI)) {
    assert.equal(manifest[alan], BILGI[alan], `${alan} taşınmamış`);
  }
  assert.equal(manifest.yayinZamani, new Date(1764770000000).toISOString());
});

test("manifestte fazladan alan yok", () => {
  // Telefon tanımadığı alanı yoksayar ama fazladan alan sözleşmenin dışına
  // çıkmanın ilk adımı: bir gün biri ona bakmaya başlar ve belgede yazmaz.
  const { manifest } = manifestKur(BILGI, { zorunlu: true, simdiMs: 0 });
  assert.deepEqual(Object.keys(manifest).sort(), [
    "apkBoyut", "apkDosyaAdi", "apkSha256", "bicim", "derlemeCommit",
    "enAzSurumKodu", "imzaSha256", "notlar", "surumAdi", "surumKodu",
    "yayinZamani",
  ]);
});

test("boyut metni okunur", () => {
  assert.equal(boyutMetni(21004412), "20,0 MB");
  assert.equal(boyutMetni(0), "—");
  assert.equal(boyutMetni("abc"), "—");
  assert.equal(boyutMetni(-5), "—");
});

test("1 MB altı KB olarak gösteriliyor", () => {
  // Yanlış bir dosya seçildiğinde boyut "0,0 MB" diye görünüyordu; o, seçilen
  // şeyin APK olmadığını söylemek yerine gizliyor.
  assert.equal(boyutMetni(17000), "17 KB");
  assert.equal(boyutMetni(512), "1 KB");
  assert.equal(boyutMetni(1024 * 1024), "1,0 MB");
});
