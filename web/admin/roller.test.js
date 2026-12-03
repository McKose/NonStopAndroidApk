// Panelin rol tablosu, uygulamanın rol tablosuyla aynı mı?
//
// `roller.js` içindeki tablo Kotlin'deki `AppDestination.visibleTo` kuralının
// kopyası. Bu test o kopyayı **Kotlin dosyasını okuyup** karşılaştırıyor, yani
// iki taraf sapınca panel testi düşüyor.
//
// Bu testin varlık sebebi somut: aynı görünürlük kararı bu projede daha önce iki
// ekranda birbirinden habersiz duruyordu ve biri değişince kısıt gerçek bir
// kısıt olmaktan çıktı. Panel üçüncü kopya; sınanmasa aynı hata tekrar ederdi —
// üstelik bu kez fark etmek daha zor olurdu, çünkü iki ayrı dilde.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  SEKME_ROLLERI, SEKME_HEDEFI, PANEL_OZEL, PANEL_OZEL_GEREKCE,
  sekmeGorunur, gorunurSekmeler,
  TALEP_YAZMA_ROLLERI,
  talepYazabilir,
} from "./roller.js";

const buradan = dirname(fileURLToPath(import.meta.url));
const KOTLIN_YOLU = join(
  buradan,
  "..", "..", "shared", "src", "commonMain", "kotlin", "com", "gymapp", "data", "access", "RoleAccess.kt",
);

/**
 * Kotlin'deki `visibleTo` eşlemesini okur: hedef adı → rol kümesi.
 *
 * Ayrıştırma kırılgan ve bu **bilinçli olarak** kabul ediliyor: alternatif,
 * kuralı üçüncü bir yere elle yazmak. Kırılganlığın bedeli testin düşmesi —
 * yani gürültülü. Sessiz kalması ise kabul edilemez, o yüzden ayrıştırma
 * başarısız olursa (hiç eşleşme yok, beklenen hedefler eksik) test AÇIKÇA
 * düşüyor. "Ayrıştıramadım, o hâlde geçtim" bu testin yapabileceği en kötü şey.
 */
function kotlinRolleri() {
  const kaynak = readFileSync(KOTLIN_YOLU, "utf8");

  // `visibleTo` getter gövdesini al: `when (this) {` ile eşleşen kapanış
  // arasında. Dosyanın tamamında aramak, aşağıdaki `roleSummary` gibi başka
  // `when`lerin de eşleşmesine yol açardı.
  const bas = kaynak.indexOf("val visibleTo:");
  assert.ok(bas > 0, "RoleAccess.kt içinde `visibleTo` bulunamadı — test kuralı okuyamıyor.");
  const whenBas = kaynak.indexOf("when (this)", bas);
  assert.ok(whenBas > 0, "`visibleTo` içinde `when (this)` bulunamadı.");
  const govde = kaynak.slice(whenBas, kaynak.indexOf("\n    /** Bu rol", whenBas));
  assert.ok(govde.length > 50, "`visibleTo` gövdesi okunamadı.");

  // `HEDEF1, HEDEF2 -> setOf(StaffRole.X, StaffRole.Y)`
  // Satır sonu araya girebiliyor (Kotlin tarafında uzun satır bölünmüş).
  const desen = /([A-Z][A-Z_]*(?:\s*,\s*[A-Z][A-Z_]*)*)\s*->\s*\n?\s*setOf\(([^)]*)\)/g;
  const eslesme = {};
  for (const m of govde.matchAll(desen)) {
    const hedefler = m[1].split(",").map((h) => h.trim()).filter(Boolean);
    const roller = [...m[2].matchAll(/StaffRole\.([A-Z_]+)/g)].map((r) => r[1]);
    assert.ok(roller.length > 0, `Roller okunamadı: ${m[0]}`);
    for (const hedef of hedefler) eslesme[hedef] = roller.sort();
  }

  assert.ok(
    Object.keys(eslesme).length > 0,
    "RoleAccess.kt ayrıştırılamadı: hiçbir hedef okunamadı. Kotlin tarafındaki " +
      "biçim değiştiyse bu testin deseni de güncellenmeli — sessizce geçmemeli.",
  );
  return eslesme;
}

test("panelin rol tablosu Kotlin'deki AppDestination ile aynı", () => {
  const kotlin = kotlinRolleri();

  for (const [sekme, roller] of Object.entries(SEKME_ROLLERI)) {
    const hedef = SEKME_HEDEFI[sekme];
    assert.ok(hedef, `\`${sekme}\` sekmesi SEKME_HEDEFI içinde eşlenmemiş.`);

    // Panele özgü bölümlerin uygulamada karşılığı yok; karşılaştırılacak bir
    // şey de yok. Ama muafiyet GEREKÇESİZ olamıyor: aksi hâlde `PANEL_OZEL`
    // yazmak, gerçekten unutulmuş bir eşleşmeyi gizlemenin kolay yolu olurdu.
    if (hedef === PANEL_OZEL) {
      const gerekce = PANEL_OZEL_GEREKCE[sekme];
      assert.ok(
        gerekce && gerekce.length > 30,
        `\`${sekme}\` panele özgü işaretlenmiş ama PANEL_OZEL_GEREKCE içinde ` +
          `doyurucu bir gerekçe yok.`,
      );
      continue;
    }

    const beklenen = kotlin[hedef];
    assert.ok(
      beklenen,
      `\`${hedef}\` Kotlin'deki visibleTo içinde yok. Sekme yanlış hedefe mi bağlı?`,
    );

    assert.deepEqual(
      [...roller].sort(),
      beklenen,
      `\`${sekme}\` sekmesinin rolleri uygulamadaki \`${hedef}\` ile aynı değil. ` +
        `Kotlin tarafı değiştiyse roller.js de güncellenmeli.`,
    );
  }
});

/**
 * Kotlin'de görünen her hedefin panelde bir karşılığı var mı?
 *
 * Ters yön de önemli: uygulamaya yeni bir ekran eklenip panele eklenmezse bunu
 * bilmek istiyoruz. Ama panelin uygulamanın her ekranını taşıması gerekmiyor —
 * bu yüzden test düşmüyor, bilinçli olarak **atlanan** hedefleri listeliyor ve
 * listede olmayan bir hedef çıkarsa düşüyor.
 */
test("uygulamadaki her hedef ya panelde var ya bilinçli atlanmış", () => {
  const kotlin = kotlinRolleri();
  const panelde = new Set(Object.values(SEKME_HEDEFI));

  // Ayarlar: panelde karşılığı yok ve olmamalı. Uygulamada oradaki tek zorunlu
  // şey "Çıkış Yap" ve panelde çıkış düğmesi başlıkta duruyor.
  const bilincliAtlanan = new Set(["SETTINGS"]);

  for (const hedef of Object.keys(kotlin)) {
    assert.ok(
      panelde.has(hedef) || bilincliAtlanan.has(hedef),
      `Uygulamada \`${hedef}\` ekranı var, panelde karşılığı yok. Ya sekme ` +
        `eklenmeli ya da bu test içindeki \`bilincliAtlanan\` listesine ` +
        `gerekçesiyle yazılmalı.`,
    );
  }
});

/**
 * Panele özgü bölümler yalnızca bilinçli olarak işaretlenmiş olanlar.
 *
 * Ters yön: `PANEL_OZEL` yazılan her sekme gerçekten uygulamada karşılığı
 * olmayan bir sekme mi? Bir gün `uyeler` sekmesi yanlışlıkla böyle
 * işaretlenirse uygulamayla tutarlılık kontrolü sessizce devre dışı kalırdı.
 */
test("panele özgü bölümler sınırlı ve gerekçeli", () => {
  const ozel = Object.entries(SEKME_HEDEFI)
    .filter(([, hedef]) => hedef === PANEL_OZEL)
    .map(([sekme]) => sekme)
    .sort();

  assert.deepEqual(
    ozel,
    [
      "duyurular", "gider-kategorileri", "guncelleme", "personel-erisim",
      "talepler", "uye-hesaplari",
    ],
    "Panele özgü bölümlerin listesi değişmiş. Yeni bir bölüm gerçekten " +
      "uygulamada karşılığı olmayan bir bölüm mü, yoksa eşleşme mi unutuldu?",
  );

  for (const sekme of ozel) {
    assert.ok(PANEL_OZEL_GEREKCE[sekme], `${sekme} için gerekçe yok`);
  }
});

/**
 * Panele özgü bölümlerin rolleri SUNUCUDAKİ yazma kurallarıyla aynı olmalı.
 *
 * Bu bölümlerin Kotlin karşılığı olmadığı için tek doğru kaynak migrasyonlar.
 * Panel sunucudan geniş bir kapı açsaydı kullanıcı formu doldurup "kaydet" der,
 * sunucu sessizce reddederdi — kullanıcının göreceği tek şey hiçbir şeyin
 * olmaması olurdu.
 */
test("panele özgü bölümlerin rolleri sunucudaki kuralla aynı", () => {
  const migrasyon = (ad) =>
    readFileSync(join(buradan, "..", "..", "supabase", "migrations", ad), "utf8");

  const kaynak = {
    "0005": migrasyon("0005_public_site_and_member_access.sql"),
    "0006": migrasyon("0006_member_signup_and_storage.sql"),
    "0011": migrasyon("0011_gider_kategorileri.sql"),
    "0015": migrasyon("0015_uygulama_surumu_kovasi.sql"),
  };

  // `uye-hesaplari` sekmesi İKİ kurala birden bağlı: hesabı bağlamak
  // (`member_accounts_insert`) ve isteği işaretlemek
  // (`link_requests_staff_update`). İkisi de aynı düğmenin arkasında, yani
  // ikisi de aynı rol kümesini istemeli — biri gevşerse düğme yarım çalışırdı.
  //
  // `gider-kategorileri` DÖRT kurala bağlı ve bu liste bir şeyi fazladan
  // sınıyor: `select` kuralları da burada, çünkü o sekmede görünürlük ile
  // yazabilirlik AYNI küme olmak zorunda (`roller.js`de yazılı karar).
  // Yalnızca `insert` sınanırsa biri ileride okumayı eğitmene açar, sekme
  // eğitmene görünmediği için kimse fark etmez ve karar sessizce bozulur.
  for (const [sekme, kuralAdi, dosya] of [
    ["duyurular", "announcements_insert", "0005"],
    ["uye-hesaplari", "member_accounts_insert", "0005"],
    ["uye-hesaplari", "link_requests_staff_update", "0006"],
    ["gider-kategorileri", "expense_categories_staff_select", "0011"],
    ["gider-kategorileri", "expense_categories_staff_insert", "0011"],
    ["gider-kategorileri", "expense_items_staff_select", "0011"],
    ["gider-kategorileri", "expense_items_staff_insert", "0011"],
    // `guncelleme` sekmesinin dayanağı bir TABLO kuralı değil, Storage
    // kuralı — kovaya kimin yazabildiği (`0015`). Karşılaştırma yine aynı:
    // panel sunucudan geniş bir kapı açarsa kullanıcı iki dosyayı seçer,
    // "Yayınla" der ve 403 alır.
    ["guncelleme", "uygulama_surumu_yazma", "0015"],
  ]) {
    const sql = kaynak[dosya];
    const bas = sql.indexOf(`create policy ${kuralAdi}`);
    assert.ok(bas > 0, `${kuralAdi} kuralı ${dosya} migrasyonunda bulunamadı`);

    const govde = sql.slice(bas, sql.indexOf(";", bas));
    const roller = [...govde.matchAll(/'(ADMIN|MANAGER|TRAINER)'/g)].map((m) => m[1]);
    assert.ok(roller.length > 0, `${kuralAdi} içindeki roller okunamadı`);

    assert.deepEqual(
      [...SEKME_ROLLERI[sekme]].sort(),
      [...new Set(roller)].sort(),
      `\`${sekme}\` sekmesinin rolleri sunucudaki \`${kuralAdi}\` ile aynı değil.`,
    );
  }
});

/**
 * `talepler` sekmesi ÜÇ ROLE de açık ve bunun dayanağı yazma değil OKUMA
 * kuralı.
 *
 * Yukarıdaki parity testi yazma kurallarını karşılaştırıyor ve `talepler` ona
 * BİLEREK eklenmedi: bölüm şu an salt okunur, yani karşılaştırılacak bir
 * yazma düğmesi yok. Dayanak `0010`daki okuma kuralı ve o kural role hiç
 * bakmıyor — yalnız salona (`user_gym_ids()`). Eğitmenin görmesi de bu
 * yüzden doğru: talebi arayacak kişi o olabilir.
 */
test("talepler okuma kuralı role değil salona bakıyor", () => {
  const sql = readFileSync(
    join(buradan, "..", "..", "supabase", "migrations", "0010_iletisim_istekleri.sql"),
    "utf8",
  );
  const bas = sql.indexOf("create policy contact_requests_staff_select");
  assert.ok(bas > 0, "okuma kuralı 0010'da bulunamadı");
  const govde = sql.slice(bas, sql.indexOf(";", bas));

  assert.match(govde, /user_gym_ids\(\)/, "kural salon kapsamlı değil");
  assert.equal(
    [...govde.matchAll(/'(ADMIN|MANAGER|TRAINER)'/g)].length,
    0,
    "okuma kuralına rol kısıtı girmiş — o hâlde sekmenin rolleri de " +
      "daraltılmalı, yoksa panel sunucudan geniş bir kapı açar",
  );
  assert.deepEqual(
    [...SEKME_ROLLERI.talepler].sort(),
    ["ADMIN", "MANAGER", "TRAINER"],
  );
});

/**
 * `talepler` YAZIYOR ve yazma denetimi role bağlı — ama sekme üç role açık.
 *
 * ### Bu test bir önceki hâlinin YERİNE geçti ve sebebi yazılmaya değer
 *
 * İlk yazımda buradaki test şunu söylüyordu: "`talepler` `ciz` ile kayıtlı
 * olmalı; `ozel`e dönerse yazma eklendi demek ve o anda rol listesi
 * DARALTILMALI." Tripwire görevini yaptı — durum değiştirme eklenince
 * düştü — ama kodladığı kural YANLIŞTI.
 *
 * Rolleri daraltmak, eğitmenin listeyi tamamen kaybetmesi demekti; oysa
 * talebi arayacak kişi eğitmen olabilir ve okuma kuralı (`0010`) ona zaten
 * açık. Doğru değişmez "roller daralsın" değil, "YAZMA DENETİMİ role
 * bağlansın": sekme üç role açık kalıyor, düğme iki role gösteriliyor.
 *
 * Test o yüzden değiştirildi, kural ona uydurulmadı.
 */
test("talep yazma rolleri sunucudaki yazma kuralıyla aynı", () => {
  // Parity MAKİNEYLE kuruluyor: beklenen roller migrasyondan okunuyor, elle
  // yazılmıyor. Elle yazılsa sunucu kuralı değiştiğinde test yine geçerdi.
  const sql = readFileSync(
    join(buradan, "..", "..", "supabase", "migrations", "0010_iletisim_istekleri.sql"),
    "utf8",
  );
  const bas = sql.indexOf("create policy contact_requests_staff_update");
  assert.ok(bas > 0, "yazma kuralı 0010'da bulunamadı");
  const govde = sql.slice(bas, sql.indexOf(";", bas));

  const sunucuRolleri = [...new Set(
    [...govde.matchAll(/'(ADMIN|MANAGER|TRAINER)'/g)].map((x) => x[1]),
  )].sort();
  assert.ok(sunucuRolleri.length > 0, "kuraldaki roller okunamadı");

  assert.deepEqual(
    [...TALEP_YAZMA_ROLLERI].sort(),
    sunucuRolleri,
    "Panelin yazma rolleri sunucudaki `contact_requests_staff_update` ile " +
      "aynı değil. Panel geniş olursa kullanıcı düğmeye basar ve sunucudan " +
      "SESSİZCE reddedilir.",
  );
});

test("eğitmen listeyi görüyor ama durumu değiştiremiyor", () => {
  // Bölümün bütün tasarımı bu iki satırda: görünürlük ve yazma AYRI.
  assert.equal(sekmeGorunur("talepler", "TRAINER"), true, "eğitmen listeyi görmeli");
  assert.equal(talepYazabilir("TRAINER"), false, "eğitmen durumu değiştirmemeli");
  assert.equal(talepYazabilir("MANAGER"), true);
  assert.equal(talepYazabilir("ADMIN"), true);
  assert.equal(talepYazabilir(undefined), false, "rol bilinmiyorsa yazma kapalı");
  assert.equal(talepYazabilir("BASKA_ROL"), false);
});

test("durum düğmesi role göre gösteriliyor", () => {
  // `talepYazabilir` dosyada dursun ama `app.js` ona bakmasın — o hâlde
  // karar hiçbir şey yapmaz ve düğme herkese görünür. Sessiz ve tam yanlış
  // yönde, `FORM_ACIK` anahtarındaki aynı tuzak.
  const appJs = readFileSync(join(buradan, "app.js"), "utf8");
  assert.match(
    appJs,
    /talepYazabilir\(aktifRol\)/,
    "app.js `talepYazabilir(aktifRol)` çağırmıyor — düğme role bağlanmamış",
  );
});

test("finans eğitmene kapalı, geri kalanı açık", () => {
  assert.equal(sekmeGorunur("finans", "TRAINER"), false);
  assert.equal(sekmeGorunur("finans", "MANAGER"), true);
  assert.equal(sekmeGorunur("finans", "ADMIN"), true);

  for (const sekme of ["ozet", "uyeler", "paketler", "randevular", "market", "satislar", "personel"]) {
    assert.equal(sekmeGorunur(sekme, "TRAINER"), true, `${sekme} eğitmene kapalı`);
  }
});

/**
 * Tanımsız sekme gizleniyor, gösterilmiyor.
 *
 * Varsayılanın "göster" olması, yeni bir sekme eklenip tabloya yazılmadığında onu
 * sessizce herkese açardı — ve bu tam olarak görünürlük kuralının anlamını
 * yitirdiği durum.
 */
test("tanımsız sekme gizli sayılır", () => {
  assert.equal(sekmeGorunur("boyle-bir-sekme-yok", "ADMIN"), false);
});

test("bilinmeyen rol hiçbir şey görmez", () => {
  // Sunucudan tanınmayan bir rol gelirse (ör. ileride eklenen bir rol) panel
  // her şeyi açmamalı. Uygulamadaki karşılığı da en dar yetkiye düşmek.
  assert.deepEqual(gorunurSekmeler("BOYLE_BIR_ROL_YOK"), []);
});

test("her sekme en az bir rolde görünür", () => {
  for (const [sekme, roller] of Object.entries(SEKME_ROLLERI)) {
    assert.ok(roller.length > 0, `${sekme} hiçbir rolde görünmüyor.`);
  }
});
