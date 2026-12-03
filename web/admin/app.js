// Panelin akışı: giriş, sekmeler, listeler.
//
// Panel **salt okunur**. Yazma bilinçli olarak yok: uygulamadaki her yazma yolu
// aynı transaction içinde gönderim kuyruğuna kayıt bırakıyor ve iş kuralları
// (hakediş, seans düşme, defter kaydı) ortak Kotlin modülünde. Panelden yazmak,
// o kuralların ikinci bir kopyasını burada tutmak demek olurdu — ve iki kopya
// er geç birbirinden sapardı.

import { SupabaseClient } from "./supabase.js";
import {
  tutarYaz,
  tarihYaz,
  uyelikDurumu,
  durumEtiketi,
  silinmemisler,
  iptalEdilenKimlikler,
} from "./domain.js";
import { ayBasi, uyeDagilimi, yaklasanBitisler, defterToplami } from "./ozet.js";
import {
  FINANS_YONTEM_ETIKETLERI,
  defterOzeti,
  kategoriKirilimi,
  yontemKirilimi,
  aylikSeyir,
  kayitIptalDurumu,
  kategoriEtiketi,
} from "./finans.js";
import { demoIstemcisi, demoMu } from "./demo.js";
import { suz } from "./suzme.js";
import { stokHaritasi, stokYaz, stokUyarilari, stokDurumu } from "./stok.js";
import { sekmeGorunur, talepYazabilir } from "./roller.js";
// Adların `domain.js` ile ÇAKIŞMAMASI gerekiyor; `import ... as` yetmiyor.
// Önizleme üreticisi modülleri tek kapsamda birleştiriyor ve orada takma ad
// diye bir şey kalmıyor — çakışan iki tanım panelin tamamını düşürüyor.
// Bu yüzden `davet.js` kendi adlarını benzersiz seçiyor (`erisimEtiketi`).
import {
  DAVET_YETKILERI,
  YETKI_ACIKLAMA,
  YETKI_YOK_ACIKLAMA,
  erisimDurumu,
  erisimEtiketi,
  davetiDogrula,
  davetHataMesaji,
  davetBasariMesaji,
  erisimKaldirilabilirMi,
  kaldirmaOnayMetni,
  kaldirmaHataMesaji,
  kaldirmaBasariMesaji,
} from "./davet.js";
import { SIFRE_EN_AZ_UZUNLUK, sifreyiDogrula, sifreHataMesaji } from "./sifre.js";
import { SEKME_VERISI, tablolari } from "./sekmeler.js";
import {
  giderAdiniDogrula,
  giderAgaci,
  kategoriCikarilabilir,
  arsivGovdesi,
  adGovdesi,
  GIDER_YONTEMLERI,
  giderKaydiniDogrula,
} from "./gider.js";
import {
  MANIFEST_ADI,
  BILGI_ADI,
  NOTLAR_SINIRI,
  manifestiOku,
  apkBilgisiniDogrula,
  apkDosyasiniDogrula,
  yayinlanabilirMi,
  ozetHesapla,
  manifestKur,
  boyutMetni,
} from "./guncelleme.js";

const $ = (id) => document.getElementById(id);

// `?demo` ile açıldığında sunucuya hiç gidilmiyor: ekranı değerlendirmek için
// Supabase ayarı, hesap ve internet gerekmesin. Demo istemcisi gerçeğiyle aynı
// yüzeyi taşıyor, dolayısıyla aşağıdaki kodun hangisiyle çalıştığından haberi yok.
const ayar = window.NONSTOP_CONFIG;
const istemci = demoMu() ? demoIstemcisi() : new SupabaseClient(ayar?.url, ayar?.anonKey);

let aktifSekme = "ozet";

/** Giriş yapan kişinin rolü; sekme görünürlüğü buna bağlı. */
let aktifRol = null;

/** Giriş yapan kişinin salonu; yeni satır yazarken `tenant_id` buradan. */
let aktifTenant = null;

/**
 * Sunucudan gelen ham satırlar, açık olan sekme için.
 *
 * Süzme bunun üzerinde yapılıyor; her tuş vuruşunda sunucuya gidilmiyor.
 * Salonun ölçeğinde (birkaç yüz üye) bu anında sonuç veriyor. Sekme
 * değiştiğinde tazeleniyor, dolayısıyla bayat veri birikmiyor.
 */
let acikSatirlar = [];

// ─── Görünüm geçişleri ──────────────────────────────────────────────────────

function goster(bolum) {
  for (const id of ["giris", "panel", "ayar-eksik"]) {
    $(id).hidden = id !== bolum;
  }
}

function hataYaz(alanId, mesaj) {
  const alan = $(alanId);
  alan.textContent = mesaj ?? "";
  alan.hidden = !mesaj;
}

// ─── Giriş ──────────────────────────────────────────────────────────────────

$("giris-formu").addEventListener("submit", async (olay) => {
  olay.preventDefault();
  const dugme = $("giris-dugmesi");
  if (dugme.disabled) return; // çift tıklama koruması

  dugme.disabled = true;
  dugme.textContent = "Giriş yapılıyor…";
  hataYaz("giris-hata", null);

  const veri = new FormData(olay.target);
  const sonuc = await istemci.girisYap(
    String(veri.get("eposta")).trim(),
    String(veri.get("sifre")),
  );

  dugme.disabled = false;
  dugme.textContent = "Giriş yap";

  // Her başarısızlık türü kullanıcıyı farklı bir işe yönlendiriyor; tek bir
  // "giriş başarısız" mesajı çoğu zaman yanlış yönlendirirdi.
  if (sonuc.tur === "kimlik") return hataYaz("giris-hata", `E-posta veya şifre hatalı. (${sonuc.mesaj})`);
  if (sonuc.tur === "salonsuz") return hataYaz("giris-hata", sonuc.mesaj);
  if (sonuc.tur !== "tamam") return hataYaz("giris-hata", sonuc.mesaj);

  paneliAc(sonuc.oturum);
});

$("cikis").addEventListener("click", () => {
  istemci.oturumSil();
  goster("giris");
});

// ─── Şifre değiştirme ───────────────────────────────────────────────────────
//
// Panelde olmasının sebebi `personel-davet`: yeni personele geçici bir şifre
// üretiliyor ve kişinin onu değiştireceği bir yer olmadığı sürece o geçici
// şifre kalıcı hâle geliyordu — yönetici tarafından bilinen, muhtemelen bir
// yere not edilmiş bir şifreyle çalışılıyordu.

// En az uzunluk tek yerde tanımlı (`sifre.js`); HTML'e elle yazılsaydı ikisi
// sessizce ayrışır ve ekranda yazan sayı ile uygulanan kural farklı olurdu.
$("sifre-ipucu").textContent = `Yeni şifre en az ${SIFRE_EN_AZ_UZUNLUK} karakter olmalı.`;

$("sifre-degistir").addEventListener("click", () => {
  const form = $("sifre-formu");
  form.hidden = !form.hidden;
  if (form.hidden) {
    // Kapanırken alanlar temizleniyor: açık kalan bir "yeni şifre" kutusu,
    // ekranı bırakıp giden kullanıcının şifresini bir sonraki kişiye gösterir.
    form.reset();
    sifreSonucuYaz(null);
  } else {
    form.elements.mevcut.focus();
  }
});

$("sifre-formu").addEventListener("submit", async (olay) => {
  olay.preventDefault();
  const form = olay.currentTarget;

  const kontrol = sifreyiDogrula({
    mevcut: form.elements.mevcut.value,
    yeni: form.elements.yeni.value,
    tekrar: form.elements.tekrar.value,
  });
  if (!kontrol.gecerli) return sifreSonucuYaz(kontrol.mesaj, "hata");

  const dugme = $("sifre-kaydet");
  // Çift tıklama iki isteğe dönüşürdü ve ikincisi artık geçersiz olan eski
  // şifreyle gider, "mevcut şifreniz yanlış" derdi.
  dugme.disabled = true;
  sifreSonucuYaz("Gönderiliyor…");

  const sonuc = await istemci.sifreDegistir({
    mevcut: form.elements.mevcut.value,
    yeni: kontrol.sifre,
  });
  dugme.disabled = false;

  if (sonuc.tur === "tamam") {
    form.reset();
    return sifreSonucuYaz("Şifreniz değiştirildi. Bundan sonra yeni şifrenizle girin.", "iyi");
  }
  if (sonuc.tur === "yanlis-sifre") return sifreSonucuYaz(sonuc.mesaj, "hata");
  if (sonuc.tur === "oturumsuz") {
    istemci.oturumSil();
    hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
    return goster("giris");
  }
  sifreSonucuYaz(sifreHataMesaji(sonuc.kod ?? -1, sonuc.govde), "hata");
});

function sifreSonucuYaz(mesaj, sinif = null) {
  const alan = $("sifre-sonuc");
  alan.hidden = mesaj === null;
  alan.textContent = mesaj ?? "";
  alan.className = sinif === "hata" ? "hata" : sinif === "iyi" ? "alt deger-iyi" : "alt";
}

function paneliAc(oturum) {
  $("salon-adi").textContent = oturum.gym_name || "Salon";
  $("kullanici").textContent = oturum.email || "";
  $("rol").textContent = rolEtiketi(oturum.role);
  aktifRol = oturum.role;
  aktifTenant = oturum.gym_id;
  sekmeleriRoleGoreAyarla();
  goster("panel");
  sekmeYukle(aktifSekme);
}

/**
 * Rolün görmediği sekmeleri gizler.
 *
 * Kural `roller.js`te ve orası uygulamadaki `AppDestination` kuralının
 * sınanan kopyası: panel kendi kararını vermiyor. Daha önce veriyordu — Finans
 * sekmesi her role açıktı, oysa uygulama onu eğitmene göstermiyor. Aynı ürün
 * iki farklı cevap veriyordu.
 *
 * Gizleme bir güvenlik sınırı DEĞİL: sunucu okumayı salona bağlı her role açıyor
 * (migrasyon `0004`) ve paneli kandıran biri veriyi API'den yine okuyabilir.
 * Gerçek sınır yazma tarafında ve o sunucuda.
 */
function sekmeleriRoleGoreAyarla() {
  let aktifGizlendi = false;

  for (const dugme of $("sekmeler").querySelectorAll("button[data-sekme]")) {
    const gorunur = sekmeGorunur(dugme.dataset.sekme, aktifRol);
    dugme.hidden = !gorunur;
    if (!gorunur && dugme.dataset.sekme === aktifSekme) aktifGizlendi = true;
  }

  // Açık sekme bu rolde görünmüyorsa ilk görünür sekmeye dönülüyor. Aksi hâlde
  // rol değişen bir oturumda (ya da eski bir sekme hatırlandığında) panel boş
  // kalır ve kullanıcı sebebini anlamaz.
  if (aktifGizlendi) {
    const ilk = [...$("sekmeler").querySelectorAll("button[data-sekme]")]
      .find((d) => !d.hidden);
    aktifSekme = ilk ? ilk.dataset.sekme : "ozet";
    for (const d of $("sekmeler").querySelectorAll("button[data-sekme]")) {
      d.classList.toggle("secili", d.dataset.sekme === aktifSekme);
    }
  }
}

function rolEtiketi(rol) {
  switch (rol) {
    case "ADMIN": return "Yönetici";
    case "MANAGER": return "Müdür";
    case "TRAINER": return "Eğitmen";
    default: return rol || "—";
  }
}

// ─── Sekmeler ───────────────────────────────────────────────────────────────

$("sekmeler").addEventListener("click", (olay) => {
  const dugme = olay.target.closest("button[data-sekme]");
  if (!dugme) return;
  for (const d of $("sekmeler").querySelectorAll("button")) {
    d.classList.toggle("secili", d === dugme);
  }
  aktifSekme = dugme.dataset.sekme;
  sekmeYukle(aktifSekme);
});

/**
 * Sekmenin veri tanımı + çizim işi.
 *
 * Veri kısmı (tablo, sıra, aranan kolonlar) `sekmeler.js`te ve orada olmasının
 * sebebi test: o tanımlar 20'den fazla kolon adı taşıyor, bir yazım hatası
 * sessizce arama ya da süzgeci bozuyor ve `sekmeler.test.js` her adı SQL
 * şemasıyla karşılaştırıyor. Buradaki `ciz`/`ozel` işleri DOM'a dokunduğu için
 * Node'da koşamıyor, o yüzden ayrı duruyor.
 *
 * Çizim tablosu ile veri tablosunun aynı sekmeleri tanıdığı da sınanıyor
 * (aşağıdaki kontrol): biri güncellenip diğeri unutulursa sekme ya tanımsız
 * veriyle açılır ya hiç çizilmez.
 */
const CIZIMLER = {
  ozet: { ozel: ozetYukle },
  uyeler: { ciz: uyeleriCiz },
  paketler: { ciz: paketleriCiz },
  randevular: { ciz: randevulariCiz },
  market: { ozel: marketYukle },
  satislar: { ciz: satislariCiz },
  personel: { ciz: personeliCiz },
  finans: { ciz: finansiCiz },
  talepler: { ozel: talepleriYukle },
  "gider-girisi": { ozel: giderGirisiYukle },
  "gider-kategorileri": { ozel: giderKategorileriYukle },
  duyurular: { ozel: duyurulariYukle },
  "uye-hesaplari": { ozel: uyeHesaplariYukle },
  "personel-erisim": { ozel: personelErisimYukle },
  guncelleme: { ozel: guncellemeYukle },
};

const SEKMELER = Object.fromEntries(
  Object.entries(SEKME_VERISI).map(([ad, veri]) => [ad, { ...veri, ...CIZIMLER[ad] }]),
);

// İki tablonun ayrışması sessiz bir hata olurdu: çizimi olmayan sekme boş açılır,
// verisi olmayan sekme tanımsız tabloyu okumaya çalışır. Açılışta bir kez
// kontrol ediliyor — testte de var, ama burada olması gerçek bir kurulumda
// (ör. birleştirilmiş önizlemede) de yakalanmasını sağlıyor.
for (const ad of Object.keys(SEKME_VERISI)) {
  if (!CIZIMLER[ad]) console.error(`Sekme çizimi eksik: ${ad}`);
}
for (const ad of Object.keys(CIZIMLER)) {
  if (!SEKME_VERISI[ad]) console.error(`Sekme verisi eksik: ${ad}`);
}

async function sekmeYukle(ad) {
  const tanim = SEKMELER[ad];

  // Düğmeyi gizlemek yeterli değil: gizli bir düğme DOM'dan tetiklenebilir ve
  // sekme adı başka bir yoldan da (ör. hatırlanan durum) gelebilir. Kural tek
  // yerde uygulanmalı, yoksa "gizli ama çalışan" bir yol kalır — bu projede
  // daha önce tam olarak bu olmuştu: bir ekranda görünmeyen düğme, başka bir
  // ekrandan herkese açıktı.
  if (!tanim || !sekmeGorunur(ad, aktifRol)) {
    $("icerik").innerHTML = "";
    hataYaz("panel-hata", "Bu bölüm rolünüzde açık değil.");
    $("yukleniyor").hidden = true;
    return;
  }

  $("icerik").innerHTML = "";
  hataYaz("panel-hata", null);
  $("yukleniyor").hidden = false;

  if (tanim.ozel) {
    await tanim.ozel(ad);
    $("yukleniyor").hidden = true;
    return;
  }

  const sonuc = await istemci.oku(tanim.tablo, { order: tanim.order });
  $("yukleniyor").hidden = true;

  if (sonuc.tur === "oturumsuz") {
    hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
    return goster("giris");
  }
  if (sonuc.tur !== "tamam") return hataYaz("panel-hata", sonuc.mesaj);

  // Sekme bu arada değişmiş olabilir; geç gelen yanıt yeni sekmenin üzerine
  // yazmamalı.
  if (ad !== aktifSekme) return;

  acikSatirlar = silinmemisler(sonuc.satirlar);
  if (acikSatirlar.length === 0) {
    $("icerik").innerHTML = `<p class="alt">Kayıt yok.</p>`;
    return;
  }

  // Ek tablolar: sekmenin okuduğu ama SÜZMEDİĞİ tablolar. Bugün yalnızca
  // finans kullanıyor (gider kategorilerinin adları için).
  const ek = await ekTablolariOku(tanim);
  if (ad !== aktifSekme) return;

  const suzgec = suzgecCubugu(tanim, () => tabloyuTazele(tanim, suzgec, ek));
  $("icerik").appendChild(suzgec.kok);
  $("icerik").appendChild(suzgec.sonucKabi);
  tabloyuTazele(tanim, suzgec, ek);
}

/**
 * Sekmenin ana tablosu DIŞINDAKİ tabloları okur.
 *
 * `tablolari()` sekmenin gösterdiği tabloların tamamını veriyor; ana tablo
 * ayrı ele alınıyor çünkü süzgeç, sıralama ve arama ona ait. Geri kalanlar
 * çizime bağlam olarak gidiyor.
 *
 * ### Arşivlenmiş satırlar BURADA süzülmüyor
 *
 * `silinmemisler` BİLEREK uygulanmıyor — ana tabloda uygulanıyor, burada
 * değil. Sebebi gider kategorileri: çıkarılmış bir kategorinin adını okuyacak
 * başka yer yok ve geçmiş gider kayıtları ona bağlı kalıyor (`0011`de silme
 * tam bu yüzden yumuşak). Süzülseydi Mart'ta yazılmış bir gider, kategori
 * Eylül'de çıkarıldığında raporda isimsiz kalırdı.
 *
 * ### Okuma düşerse sekme ÇİZİLMEYE devam ediyor
 *
 * Ek tablo bağlam, veri değil. Düştüğünde rapor eski enum etiketleriyle
 * çizilmeye devam ediyor; sekmeyi tamamen boş göstermek, yan bilgisi
 * yüzünden asıl veriyi saklamak olurdu.
 */
async function ekTablolariOku(tanim) {
  const ekler = {};
  for (const tablo of tablolari(tanim)) {
    if (tablo === tanim.tablo) continue;
    const sonuc = await istemci.oku(tablo);
    ekler[tablo] = sonuc.tur === "tamam" ? sonuc.satirlar : [];
  }
  return ekler;
}

/**
 * Süzgeç değerlerini uygulayıp tabloyu yeniden çizer.
 *
 * Yalnızca sonuç kabı yenileniyor, süzgeç çubuğu değil: çubuk da yeniden
 * çizilseydi arama kutusu her tuşta odağı kaybederdi.
 */
function tabloyuTazele(tanim, suzgec, ek = {}) {
  const suzulen = suz(acikSatirlar, {
    sorgu: suzgec.sorgu(),
    alanlar: tanim.ara ?? [],
    tarihAlani: tanim.tarihAlani ?? null,
    baslangic: suzgec.baslangic(),
    bitis: suzgec.bitis(),
  });

  suzgec.sayac.textContent = suzulen.length === acikSatirlar.length
    ? `${acikSatirlar.length} kayıt`
    : `${suzulen.length} / ${acikSatirlar.length} kayıt`;

  suzgec.sonucKabi.innerHTML = "";
  if (suzulen.length === 0) {
    const bos = document.createElement("p");
    bos.className = "alt";
    // "Kayıt yok"tan farklı bir cümle: veri var ama süzgeç eliyor. Aynı
    // mesajı kullanmak, kullanıcıya verisinin kaybolduğunu düşündürürdü.
    bos.textContent = "Süzgece uyan kayıt yok.";
    suzgec.sonucKabi.appendChild(bos);
    return;
  }
  suzgec.sonucKabi.appendChild(tanim.ciz(suzulen, ek));
}

/** Arama kutusu, tarih aralığı ve sayaçtan oluşan çubuk. */
function suzgecCubugu(tanim, degisti) {
  const kok = document.createElement("div");
  kok.className = "suzgec";

  const arama = document.createElement("input");
  arama.type = "search";
  arama.className = "suzgec-arama";
  arama.placeholder = "Ara…";
  // `search` türü tarayıcının temizleme düğmesini getiriyor; `input` olayı o
  // düğmeyle temizlemede de tetikleniyor, `change` tetiklenmezdi.
  arama.addEventListener("input", degisti);
  arama.setAttribute("aria-label", "Listede ara");
  kok.appendChild(arama);

  let bas = null;
  let bit = null;
  if (tanim.tarihAlani) {
    const grup = document.createElement("div");
    grup.className = "suzgec-tarih";

    const etiket = document.createElement("span");
    etiket.className = "alt";
    etiket.textContent = `${tanim.tarihEtiketi}:`;
    grup.appendChild(etiket);

    bas = tarihKutusu(`${tanim.tarihEtiketi} başlangıcı`, degisti);
    bit = tarihKutusu(`${tanim.tarihEtiketi} bitişi`, degisti);
    grup.append(bas, arasiMetni(), bit);
    kok.appendChild(grup);
  }

  const temizle = document.createElement("button");
  temizle.type = "button";
  // Kendi sınıfı da var: `ikincil` görünüm sınıfı ve sayfada başka
  // düğmeler de (ör. Çıkış) taşıyor. Süzgeci temizleme düğmesini seçmek
  // isteyen kodun ona denk gelmesi gerekiyor.
  temizle.className = "ikincil suzgec-temizle";
  temizle.textContent = "Temizle";
  temizle.addEventListener("click", () => {
    arama.value = "";
    if (bas) bas.value = "";
    if (bit) bit.value = "";
    degisti();
  });
  kok.appendChild(temizle);

  const sayac = document.createElement("span");
  sayac.className = "alt suzgec-sayac";
  kok.appendChild(sayac);

  return {
    kok,
    sayac,
    sonucKabi: suzgecSonucKabi(),
    sorgu: () => arama.value,
    baslangic: () => (bas ? bas.value : null),
    bitis: () => (bit ? bit.value : null),
  };
}

function suzgecSonucKabi() {
  const kap = document.createElement("div");
  kap.className = "suzgec-sonuc";
  return kap;
}

function tarihKutusu(etiket, degisti) {
  const kutu = document.createElement("input");
  kutu.type = "date";
  kutu.setAttribute("aria-label", etiket);
  kutu.addEventListener("input", degisti);
  return kutu;
}

function arasiMetni() {
  const s = document.createElement("span");
  s.className = "alt";
  s.textContent = "–";
  return s;
}

// ─── Özet ───────────────────────────────────────────────────────────────────

/**
 * Özet sekmesi: iki tablo okunuyor ve sayılıyor.
 *
 * Sayma ve düz toplama dışında hesap yok. Üye bazında bakiye ve hakediş
 * bilinçli olarak burada değil — ikisi de ortak Kotlin modülünde tanımlı gerçek
 * iş kuralları ve kopyalanmaları panelde farklı, uygulamada farklı rakam
 * üretirdi.
 */
async function ozetYukle(ad) {
  const [uyeSonuc, defterSonuc] = await Promise.all([
    istemci.oku("gym_members", { order: "end_date_ms.asc" }),
    istemci.oku("ledger_entries", { order: "occurred_at_ms.desc" }),
  ]);

  for (const sonuc of [uyeSonuc, defterSonuc]) {
    if (sonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (sonuc.tur !== "tamam") return hataYaz("panel-hata", sonuc.mesaj);
  }

  if (ad !== aktifSekme) return;

  const simdi = Date.now();
  const uyeler = silinmemisler(uyeSonuc.satirlar);
  const defter = defterSonuc.satirlar; // defter append-only; tombstone yok
  const dagilim = uyeDagilimi(uyeler, simdi);
  const buAy = defterToplami(defter, ayBasi(simdi), simdi);
  const yaklasan = yaklasanBitisler(uyeler, simdi);

  const kap = document.createElement("div");
  kap.appendChild(kutular([
    ["Aktif üye", String(dagilim.AKTIF + dagilim.SURESIZ)],
    ["Süresi dolmuş", String(dagilim.SURESI_DOLDU)],
    ["Dondurulmuş", String(dagilim.DONDURULDU)],
    ["Bu ay tahsilat", tutarYaz(buAy.PAYMENT)],
    ["Bu ay gider", tutarYaz(buAy.EXPENSE)],
  ]));

  const baslik = document.createElement("h2");
  baslik.textContent = "14 gün içinde bitecek üyelikler";
  kap.appendChild(baslik);

  if (yaklasan.length === 0) {
    const bos = document.createElement("p");
    bos.className = "alt";
    bos.textContent = "Yaklaşan bitiş yok.";
    kap.appendChild(bos);
  } else {
    kap.appendChild(tabloYap(
      ["Ad Soyad", "Telefon", "Bitiş", "Kalan seans"],
      yaklasan.map((u) => [u.full_name, u.phone, tarihYaz(u.end_date_ms), u.remaining_sessions ?? "Sınırsız"]),
    ));
  }

  $("icerik").appendChild(kap);
}

// ─── Market ─────────────────────────────────────────────────────────────────

/**
 * Market sekmesi: ürünler ve **hareketlerden türeyen** eldeki stok.
 *
 * Ürün tablosunda stok kolonu yok ve bu bilinçli: mutlak bir sayaç olsaydı iki
 * cihaz aynı anda satış yaptığında bir satış sessizce kaybolurdu. Stok,
 * `stock_movements` toplamı — kural uygulamadaki `StockMovementDao.onHand` ile
 * birebir aynı ve `stok.js` içinde yazılı.
 *
 * ### Kesik liste durumunda sayı gösterilmiyor
 * Hareket sayısı okuma sınırına dayanırsa toplam eksik hesaplanır ve sonuç
 * tamamen makul bir sayı gibi görünür — 500 hareketin ilk 500'ünden çıkan bir
 * stok, doğru stoktan ayırt edilemez. O yüzden kesildiğinde sayı yerine "?"
 * yazıyor ve sebebi ekranda açıkça söyleniyor. Sınır ürün tablosundan çok daha
 * yüksek tutuluyor: bir ürün yüzlerce hareket taşıyabiliyor.
 */
async function marketYukle(ad) {
  const [urunSonuc, stokSonuc] = await Promise.all([
    istemci.oku("products", { order: "name.asc" }),
    istemci.oku("stock_movements", { order: "occurred_at_ms.desc", limit: 10000 }),
  ]);

  for (const sonuc of [urunSonuc, stokSonuc]) {
    if (sonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (sonuc.tur !== "tamam") return hataYaz("panel-hata", sonuc.mesaj);
  }

  if (ad !== aktifSekme) return;

  const urunler = silinmemisler(urunSonuc.satirlar);
  // Hareketlerde tombstone yok (tablo yalnızca eklenen); süzmek ölü kod olurdu.
  const harita = stokHaritasi(stokSonuc.satirlar);
  const hepsiOkundu = !stokSonuc.kesildi;

  const kap = document.createElement("div");

  if (!hepsiOkundu) {
    const uyari = document.createElement("p");
    uyari.className = "hata";
    uyari.textContent =
      "Stok hareketleri okuma sınırına dayandı; eldeki stok eksik hesaplanacağı " +
      "için sayı gösterilmiyor.";
    kap.appendChild(uyari);
  }

  // Sayaçlar ve tablodaki rozetler AYNI sınıflandırmadan geliyor (`stokDurumu`).
  // Ayrı yazıldıklarında gerçekten ayrıştılar: sayaç negatif stoğu "tükendi"
  // sayarken tablo ona ayrı bir rozet veriyordu ve kutudaki sayı tablodaki rozet
  // sayısıyla tutmuyordu.
  const gruplar = stokUyarilari(urunler, harita);
  const say = (ad) => (hepsiOkundu ? String(gruplar[ad].length) : "?");

  kap.appendChild(kutular([
    ["Ürün", String(urunler.length)],
    ["Tükendi", say("tukendi")],
    ["Azalıyor", say("azaliyor")],
    ["Eksi stok", say("eksi")],
    ["Bilinmiyor", say("bilinmiyor")],
  ]));

  if (urunler.length === 0) {
    const bos = document.createElement("p");
    bos.className = "alt";
    bos.textContent = "Ürün yok.";
    kap.appendChild(bos);
    $("icerik").appendChild(kap);
    return;
  }

  kap.appendChild(tabloYap(
    ["Ürün", "Kategori", "Fiyat", "Eldeki stok", "Durum"],
    urunler.map((u) => [
      u.name,
      u.category,
      tutarYaz(u.price_minor),
      stokYaz(harita, u.id, hepsiOkundu),
      stokRozeti(harita, u.id, hepsiOkundu),
    ]),
  ));

  $("icerik").appendChild(kap);
}

/**
 * Stok durumunun rozeti.
 *
 * Negatif stok "tükendi" değil **ayrı** bir durum: fazla satış ya da eksik alım
 * kaydı demek, yani veri sorunu. Aynı etiketi vermek onu sıradan bir tükenme
 * gibi gösterir ve kimse sebebini araştırmaz.
 */
const STOK_ETIKETLERI = {
  yeterli: "Yeterli",
  azaliyor: "Azalıyor",
  tukendi: "Tükendi",
  eksi: "Eksi stok",
  bilinmiyor: "Bilinmiyor",
};

function stokRozeti(harita, urunId, hepsiOkundu) {
  const durum = hepsiOkundu ? stokDurumu(harita, urunId) : "bilinmiyor";
  return { rozet: `stok-${durum}`, metin: STOK_ETIKETLERI[durum] };
}

function satislariCiz(satirlar) {
  return tabloYap(
    ["Tarih", "Tutar", "İndirim", "Ödenen", "Yöntem", "Ödeme", "Teslim"],
    satirlar.map((s) => [
      tarihYaz(s.date_ms),
      tutarYaz(s.total_price_minor),
      // Sıfır indirim "—" değil "₺0,00": indirim yok demek, bilinmiyor demek değil.
      tutarYaz(s.discount_minor),
      tutarYaz(s.final_price_minor),
      s.payment_method,
      s.payment_status,
      s.delivery_status === "PRE_DELIVERY" ? "Teslim edilmedi" : "Teslim edildi",
    ]),
  );
}

/**
 * Personel listesi.
 *
 * Maaş ve hakediş oranı gösteriliyor. Bu yeni bir açığa çıkarma **değil**:
 * uygulamadaki personel kartı da ikisini gösteriyor (`PersonnelScreen`) ve o
 * ekran eğitmene açık (`AppDestination.PERSONNEL`). Panel burada uygulamadan
 * farklı bir karar vermiyor — verseydi aynı ürün iki farklı cevap verirdi.
 *
 * Hakediş sunucuda on binde (`basis_points`) tutuluyor; yüzdeye çevrim yalnızca
 * gösterim anında, tam sayı bölmesiyle değil.
 */
function personeliCiz(satirlar) {
  return tabloYap(
    ["Ad Soyad", "Ünvan", "Rol", "Şube", "Hakediş", "Maaş", "Telefon"],
    satirlar.map((p) => [
      p.full_name,
      p.title,
      rolEtiketi(p.role),
      p.branch,
      hakedisYaz(p.commission_basis_points),
      tutarYaz(p.monthly_salary_minor),
      p.phone,
    ]),
  );
}

// ─── Talepler ───────────────────────────────────────────────────────────────

/** Talep durumu → rozet. */
const TALEP_DURUMLARI = {
  NEW:       { rozet: "talep-yeni",    metin: "Yeni" },
  CONTACTED: { rozet: "talep-arandi",  metin: "Arandı" },
  CLOSED:    { rozet: "talep-kapandi", metin: "Kapandı" },
};

/**
 * Siteden gelen deneme dersi talepleri.
 *
 * ### Telefon `tel:` bağlantısı — bu bölümün asıl işi
 * Listedeki tek eylem bu ve bilinçli: talep gelince yapılacak şey kişiyi
 * ARAMAK. Düz metin olsaydı numarayı seçip kopyalamak gerekirdi; panel de
 * telefondan açılıyor ve orada `tel:` doğrudan aramayı başlatıyor.
 *
 * Numara veritabanında KANONİK duruyor (`+90` + 10 hane, bkz. `0010` ve
 * `web/iletisim-formu.js`), yani `tel:` için ayrıca biçimlendirme gerekmiyor —
 * ve zaten yapılmamalı: ekranda okunur hâle getirmek için araya boşluk koyan
 * bir dönüşüm, bağlantının kendisini bozma riski taşır.
 *
 * ### Bölüm şu an SALT OKUNUR
 * Durum değiştirme (arandı/kapandı) ve personel notu HENÜZ YOK. Tablo ve
 * sunucu kuralları hazır (`0010`: `ADMIN` + `MANAGER` güncelleyebiliyor), ama
 * denetimlerin role göre gösterilmesi ayrı bir iş: eğitmen de bu listeyi
 * görüyor ve ona "arandı" düğmesi gösterilse sunucudan sessizce reddedilirdi.
 * Gerekçe `roller.js` içinde de yazılı.
 *
 * Bu hâliyle bile kara deliği kapatıyor: talepler görünüyor ve aranabiliyor.
 */
/**
 * Talepler bölümü.
 *
 * `ozel` oldu çünkü artık YAZIYOR (durum değiştirme). Okuma tarafı
 * değişmedi; eklenen tek şey satır başına bir düğme ve o düğme **role
 * bağlı**.
 *
 * ### Sekme üç role açık, düğme iki role
 * Bu ayrım bilinçli ve `roller.js`teki `talepYazabilir` ile taşınıyor.
 * Sunucuda okuma kuralı role bakmıyor (`0010`), yazma kuralı yalnız
 * ADMIN + MANAGER'a açık. Eğitmen listeyi görüyor ve arayabiliyor —
 * arayacak kişi o olabilir — ama durumu değiştiremiyor. Düğme ona hiç
 * gösterilmiyor; gösterilse basar ve sunucudan sessizce reddedilirdi.
 */
async function talepleriYukle(ad) {
  const tanim = SEKMELER[ad];
  const sonuc = await istemci.oku(tanim.tablo, { order: tanim.order });
  if (sonuc.tur === "oturumsuz") {
    hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
    return goster("giris");
  }
  if (sonuc.tur !== "tamam") return hataYaz("panel-hata", sonuc.mesaj);
  if (ad !== aktifSekme) return;

  const satirlar = sonuc.satirlar;
  if (satirlar.length === 0) {
    const bos = document.createElement("p");
    bos.className = "alt";
    bos.textContent = "Henüz talep yok. Siteden gelen istekler burada görünür.";
    $("icerik").appendChild(bos);
    return;
  }

  $("icerik").appendChild(talepleriCiz(satirlar));
}

/**
 * Durumu bir sonraki adıma taşıyan düğme.
 *
 * Akış tek yönlü değil: kapanmış bir talep YENİDEN AÇILABİLİYOR. Gerekçe
 * somut — "düşünüyorum" diyen biri iki hafta sonra geri dönebilir ve o
 * talebi yeniden açmak, aynı kişiyi ikinci kez kaydetmekten iyi.
 */
const SONRAKI_DURUM = {
  NEW:       { durum: "CONTACTED", etiket: "Arandı" },
  CONTACTED: { durum: "CLOSED",    etiket: "Kapat" },
  CLOSED:    { durum: "NEW",       etiket: "Yeniden aç" },
};

function talepDurumDugmesi(talep) {
  const sonraki = SONRAKI_DURUM[talep.state];
  if (!sonraki) return document.createTextNode("");

  const dugme = document.createElement("button");
  dugme.className = "ikincil";
  dugme.textContent = sonraki.etiket;
  dugme.addEventListener("click", async () => {
    dugme.disabled = true;
    const sonuc = await istemci.yaz(
      "contact_requests",
      { state: sonraki.durum, updated_at_ms: Date.now() },
      `id=eq.${encodeURIComponent(talep.id)}`,
    );
    if (sonuc.tur === "tamam") return sekmeYukle(aktifSekme);
    dugme.disabled = false;
    hataYaz("panel-hata", sonuc.mesaj ?? "Durum değiştirilemedi.");
  });
  return dugme;
}

function talepleriCiz(satirlar) {
  // Son kolon YALNIZCA yazabilen rollerde var. Boş bir kolon bırakmak
  // yerine kolonun kendisi düşüyor: eğitmen "neden bu sütun boş" diye
  // sormasın.
  const yazabilir = talepYazabilir(aktifRol);
  const basliklar = ["Tarih", "Ad Soyad", "Telefon", "E-posta", "Mesaj", "Durum"];
  if (yazabilir) basliklar.push("");

  return tabloYap(
    basliklar,
    satirlar.map((t) => {
      const tel = document.createElement("a");
      tel.href = `tel:${t.phone}`;
      tel.textContent = t.phone;
      const hucreler = [
        tarihYaz(t.created_at_ms),
        t.full_name,
        tel,
        t.email ?? "—",
        t.message ?? "—",
        TALEP_DURUMLARI[t.state] ?? { rozet: "talep-yeni", metin: t.state },
      ];
      if (yazabilir) hucreler.push(talepDurumDugmesi(t));
      return hucreler;
    }),
  );
}

/** On binde cinsinden oranı yüzde olarak yazar. */
function hakedisYaz(basisPoints) {
  const sayi = Number(basisPoints);
  if (!Number.isFinite(sayi)) return "—";
  // 4000 → %40 ; 350 → %3,5
  return `%${(sayi / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
}

// ─── Duyurular ──────────────────────────────────────────────────────────────

/**
 * Gider kategorileri: salon sahibinin KENDİ düzenlediği iki seviyeli liste.
 *
 * ### Neden panelde, uygulamada değil
 * Listeyi kurmak ayda bir yapılan, klavye ve geniş ekran isteyen bir iş.
 * Gerekçe `roller.js` → `PANEL_OZEL_GEREKCE`. Giderin KENDİSİ de panelden
 * giriliyor (salon sahibinin kararı, 01.12.2026 — bkz. `giderGirisiYukle`);
 * bu iki karar ayrı ve bu ekran yalnızca sözlüğü tutuyor.
 *
 * ### Her işlem TEK SATIRLIK yazma
 * Panelde işlem bütünlüğü yok. Bir kategoriyi alt kalemleriyle birlikte
 * çıkarmak çok satırlık bir yazma olurdu ve ikincisi düşerse yarı arşivlenmiş
 * bir kategori kalırdı — kullanıcının göremeyeceği bir hâl. Bu yüzden dolu
 * bir kategori çıkarılamıyor; gerekçe `gider.js` → `kategoriCikarilabilir`.
 */
async function giderKategorileriYukle(ad) {
  const [katSonuc, kalSonuc] = await Promise.all([
    istemci.oku("expense_categories", { order: "sort_order.asc" }),
    istemci.oku("expense_items", { order: "sort_order.asc" }),
  ]);

  for (const sonuc of [katSonuc, kalSonuc]) {
    if (sonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (sonuc.tur !== "tamam") return hataYaz("panel-hata", sonuc.mesaj);
  }
  if (ad !== aktifSekme) return;

  const kategoriler = katSonuc.satirlar;
  const kalemler = kalSonuc.satirlar;

  const kap = document.createElement("div");

  const aciklama = document.createElement("p");
  aciklama.className = "alt";
  aciklama.textContent =
    "Gider girişinde seçilecek liste. Ana kategori ekleyip altına kalem " +
    "yazabilirsiniz; çıkardığınız bir kalem geçmiş kayıtlarda adıyla durmaya " +
    "devam eder.";
  kap.appendChild(aciklama);

  kap.appendChild(yeniKategoriFormu(kategoriler));

  const agac = giderAgaci(kategoriler, kalemler);
  if (agac.length === 0) {
    const bos = document.createElement("p");
    bos.className = "alt";
    bos.textContent = "Henüz kategori yok. Yukarıdaki formla ekleyebilirsiniz.";
    kap.appendChild(bos);
  } else {
    for (const kategori of agac) {
      kap.appendChild(kategoriKarti(kategori, kategoriler, kalemler));
    }
  }

  $("icerik").appendChild(kap);
}

/** Yeni ana kategori formu. */
function yeniKategoriFormu(kategoriler) {
  return adEklemeFormu({
    baslik: "Yeni ana kategori",
    yerTutucu: "Örn. Yazılım ve lisans",
    kardesler: kategoriler,
    govdeYap: (adi) => ({
      tablo: "expense_categories",
      govde: { name: adi, system_code: null },
    }),
  });
}

/** Bir ana kategori ve altındaki kalemler. */
function kategoriKarti(kategori, kategoriler, kalemler) {
  const kart = document.createElement("div");
  kart.className = "gider-kategori";

  const ust = document.createElement("div");
  ust.className = "gider-satir";
  ust.appendChild(adSatiri(kategori, "expense_categories", kategoriler));
  ust.appendChild(kategoriCikarDugmesi(kategori, kalemler));
  kart.appendChild(ust);

  if (kategori.system_code) {
    const not = document.createElement("p");
    not.className = "alt";
    not.textContent =
      "Uygulamanın kendi kayıtları bu kategoriye yazılıyor; çıkarılamaz. " +
      "Adını değiştirebilirsiniz.";
    kart.appendChild(not);
  }

  // Alt kalemler ve ekleme kutusu AYNI girintili blokta. Blok her zaman var,
  // kategori boş olsa da: girintili kutu "bu kategorinin kalemleri" demek ve
  // yeni kalem de oraya giriyor. Ekleme kutusu dışarıda dursaydı hangi
  // kategoriye ekleyeceği belirsiz görünürdü.
  const liste = document.createElement("div");
  liste.className = "gider-kalemler";

  if (kategori.kalemler.length === 0) {
    const bos = document.createElement("p");
    bos.className = "alt";
    bos.textContent = "Alt kalem yok.";
    liste.appendChild(bos);
  }

  for (const kalem of kategori.kalemler) {
    const satir = document.createElement("div");
    satir.className = "gider-satir";
    // Kardeşler YALNIZCA bu kategorinin kalemleri: teklik kategori içinde
    // geçerli, çünkü "Su" hem Fatura hem İkram altında anlamlı (sunucudaki
    // tekil indeks de `category_id`yi içeriyor).
    satir.appendChild(adSatiri(kalem, "expense_items", kategori.kalemler));
    satir.appendChild(kalemCikarDugmesi(kalem));
    liste.appendChild(satir);
  }

  liste.appendChild(adEklemeFormu({
    baslik: null,
    yerTutucu: "Yeni alt kalem",
    kardesler: kategori.kalemler,
    govdeYap: (adi) => ({
      tablo: "expense_items",
      govde: { name: adi, category_id: kategori.id },
    }),
  }));

  kart.appendChild(liste);
  return kart;
}

/**
 * Adı DÜZENLENEBİLİR gösteren satır: girdi + "Kaydet".
 *
 * "Yeniden adlandır" düğmesine basıp girdiyi sonradan açmak yerine girdi
 * doğrudan açık; "Kaydet" ise ad değişene kadar PASİF. Böylece tek bir durum
 * var (açık girdi) ve kazara kaydetme de mümkün değil.
 */
function adSatiri(satir, tablo, kardesler) {
  // `contents`: sarmalın kendisi düzen kutusu OLUŞTURMUYOR, çocukları
  // doğrudan `.gider-satir`ın flex akışına giriyor. Normal bir `span`
  // olsaydı ad+Kaydet tek bir öge sayılır ve "Çıkar" onların yanına değil,
  // dar ekranda ayrı satıra düşerdi — ilk denemede tam bu oldu.
  const sarmal = document.createElement("span");
  sarmal.style.display = "contents";

  const girdi = document.createElement("input");
  girdi.type = "text";
  girdi.value = satir.name;
  girdi.setAttribute("aria-label", "Ad");
  // Sunucudaki `check` ile aynı sınır; tarayıcı fazlasını hiç yazdırmıyor.
  girdi.maxLength = 60;

  const kaydet = document.createElement("button");
  kaydet.className = "ikincil";
  kaydet.textContent = "Kaydet";
  kaydet.disabled = true;

  const durum = document.createElement("span");
  durum.className = "alt";

  girdi.addEventListener("input", () => {
    kaydet.disabled = girdi.value === satir.name;
    durum.textContent = "";
  });

  kaydet.addEventListener("click", async () => {
    const kontrol = giderAdiniDogrula(girdi.value, {
      kardesler,
      haricTut: satir.id,
    });
    if (!kontrol.gecerli) {
      durum.textContent = kontrol.mesaj;
      return;
    }

    kaydet.disabled = true;
    durum.textContent = "Kaydediliyor…";

    const sonuc = await istemci.yaz(
      tablo,
      adGovdesi(kontrol.ad),
      `id=eq.${encodeURIComponent(satir.id)}`,
    );
    if (sonuc.tur === "tamam") return sekmeYukle(aktifSekme);

    kaydet.disabled = false;
    durum.textContent = sonuc.mesaj ?? "Kaydedilemedi.";
  });

  sarmal.append(girdi, kaydet, durum);
  return sarmal;
}

/** Ana kategoriyi çıkarma düğmesi — sistem ve dolu kategorilerde pasif. */
function kategoriCikarDugmesi(kategori, kalemler) {
  const karar = kategoriCikarilabilir(kategori, kalemler);

  // Sistem kategorisinde düğme HİÇ gösterilmiyor: pasif bir düğme "bir gün
  // olabilir" diyor, oysa burada olmayacak. Sebebi kartın altındaki notta.
  if (karar.sebep === "sistem") return document.createTextNode("");

  const dugme = document.createElement("button");
  dugme.className = "ikincil";
  dugme.textContent = "Çıkar";

  if (!karar.olur) {
    // Pasif ama GÖRÜNÜR, ve sebebi `title`da: düğmeyi gizlemek "bu kategori
    // hiç çıkarılamaz" izlenimi verirdi, oysa alt kalemler çıkınca çıkabilir.
    dugme.disabled = true;
    dugme.title = karar.mesaj;
    const not = document.createElement("span");
    not.className = "alt";
    not.textContent = `${karar.adet} alt kalem var`;
    const sarmal = document.createElement("span");
    sarmal.style.display = "contents";
    sarmal.append(dugme, not);
    return sarmal;
  }

  dugme.addEventListener("click", async () => {
    if (!globalThis.confirm(
      `"${kategori.name}" listeden çıkarılsın mı? Geçmiş gider kayıtları ` +
      "etkilenmiyor; kategori yalnızca seçim listesinden kalkıyor.",
    )) return;

    dugme.disabled = true;
    const sonuc = await istemci.yaz(
      "expense_categories",
      arsivGovdesi(),
      `id=eq.${encodeURIComponent(kategori.id)}`,
    );
    if (sonuc.tur === "tamam") return sekmeYukle(aktifSekme);
    dugme.disabled = false;
    hataYaz("panel-hata", sonuc.mesaj ?? "Çıkarılamadı.");
  });

  return dugme;
}

/** Alt kalemi çıkarma düğmesi. */
function kalemCikarDugmesi(kalem) {
  const dugme = document.createElement("button");
  dugme.className = "ikincil";
  dugme.textContent = "Çıkar";

  dugme.addEventListener("click", async () => {
    if (!globalThis.confirm(
      `"${kalem.name}" listeden çıkarılsın mı? Geçmiş gider kayıtları ` +
      "etkilenmiyor.",
    )) return;

    dugme.disabled = true;
    const sonuc = await istemci.yaz(
      "expense_items",
      arsivGovdesi(),
      `id=eq.${encodeURIComponent(kalem.id)}`,
    );
    if (sonuc.tur === "tamam") return sekmeYukle(aktifSekme);
    dugme.disabled = false;
    hataYaz("panel-hata", sonuc.mesaj ?? "Çıkarılamadı.");
  });

  return dugme;
}

/**
 * Tek alanlı "ekle" formu — ana kategori ve alt kalem için ortak.
 *
 * İkisi yalnızca hedef tabloda ve gövdedeki bir alanda ayrılıyor; iki ayrı
 * form yazmak o farkı görünmez kılan bir kopya olurdu.
 */
function adEklemeFormu({ baslik, yerTutucu, kardesler, govdeYap }) {
  const form = document.createElement("form");
  form.className = "gider-satir gider-ekle";

  if (baslik) {
    const b = document.createElement("h2");
    b.textContent = baslik;
    b.style.width = "100%";
    b.style.margin = "0";
    form.appendChild(b);
  }

  const girdi = document.createElement("input");
  girdi.type = "text";
  girdi.placeholder = yerTutucu;
  girdi.setAttribute("aria-label", yerTutucu);
  girdi.maxLength = 60;

  const dugme = document.createElement("button");
  dugme.type = "submit";
  dugme.className = "ikincil";
  dugme.textContent = "Ekle";

  const durum = document.createElement("span");
  durum.className = "alt";

  form.append(girdi, dugme, durum);

  form.addEventListener("submit", async (olay) => {
    olay.preventDefault();
    if (dugme.disabled) return;

    const kontrol = giderAdiniDogrula(girdi.value, { kardesler });
    if (!kontrol.gecerli) {
      durum.textContent = kontrol.mesaj;
      return;
    }

    dugme.disabled = true;
    durum.textContent = "Ekleniyor…";

    const simdi = Date.now();
    const { tablo, govde } = govdeYap(kontrol.ad);
    const sonuc = await istemci.yaz(tablo, {
      // Kimlik istemcide üretiliyor; tablolar `text primary key` ve panelin
      // duyuru formunda da desen bu.
      id: `gider-${simdi}-${Math.random().toString(36).slice(2, 8)}`,
      tenant_id: aktifTenant,
      sort_order: 0,
      created_at_ms: simdi,
      updated_at_ms: simdi,
      ...govde,
    });

    dugme.disabled = false;

    if (sonuc.tur === "tamam") return sekmeYukle(aktifSekme);
    durum.textContent = sonuc.mesaj ?? "Eklenemedi.";
  });

  return form;
}

/**
 * Gider girişi — ayda bir girilen sabit giderlerin yazıldığı yer.
 *
 * ### Neden panelde
 * Salon sahibinin kararı (01.12.2026). Soru "ayda bir girilen ~25 sabit
 * gideri kim nereden yazacak" diye sorulmuştu; telefondan yazılacak olsaydı
 * iş gider tablolarının senkronizasyona girmesi olurdu. Panelden yazılması
 * `kararlar.md` → "Panelin finans bölümü rapor, kayıt dökümü değil"
 * kararını DARALTIYOR: rapor hâlâ rapor, sabit gider girişi istisna.
 *
 * ### Burada kopyalanan iş kuralı YOK
 * `supabase.js` → `yaz` ölçütü: panel yalnızca uygulamanın iş kuralı
 * taşımadığı yollara yazar. `ledger_entries` o listede değildi çünkü
 * `LedgerRepository.record` iki kural tutuyordu (tutar pozitif, açıklama boş
 * değil); ikisi de artık sunucuda ve açıklama kuralı oraya tam bu yüzden
 * taşındı (`0012`). Formdaki kontroller kuralın kopyası değil, aynı kuralın
 * MESAJI — gerekçesi `gider.js` başında.
 *
 * Uygulamanın HESAPLADIĞI kayıtlar (hakediş, market satışı, üyelik
 * tahakkuku) buradan yazılmıyor: ayrım tablo değil YOL.
 *
 * ### Form yazdıktan sonra KAPANMIYOR
 * Ayda 25 satır giriliyor. `adEklemeFormu`nun yaptığı gibi sekmeyi yeniden
 * yüklemek tarih, yöntem ve kategori seçimini her satırda sıfırlardı — 25
 * kez. Bunun yerine yalnızca tutar temizleniyor ve yazılan satır alttaki
 * döküme ekleniyor; bir sonraki kalem için yapılacak iş: seç, tutarı yaz,
 * Enter.
 */
async function giderGirisiYukle(ad) {
  const [katSonuc, kalSonuc, defterSonuc] = await Promise.all([
    istemci.oku("expense_categories", { order: "sort_order.asc" }),
    istemci.oku("expense_items", { order: "sort_order.asc" }),
    istemci.oku("ledger_entries", { order: "occurred_at_ms.desc" }),
  ]);

  for (const sonuc of [katSonuc, kalSonuc, defterSonuc]) {
    if (sonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (sonuc.tur !== "tamam") return hataYaz("panel-hata", sonuc.mesaj);
  }
  if (ad !== aktifSekme) return;

  const kategoriler = katSonuc.satirlar;
  const kalemler = kalSonuc.satirlar;
  const agac = giderAgaci(kategoriler, kalemler);

  const kap = document.createElement("div");

  if (agac.length === 0) {
    // Kategorisiz gider yazılamıyor (`gider.js` → `giderKaydiniDogrula`), o
    // yüzden form hiç çizilmiyor: boş seçim listesiyle dolu bir form,
    // doldurulup reddedilen bir form olurdu.
    const bos = document.createElement("p");
    bos.className = "alt";
    bos.textContent =
      "Önce gider kategorisi eklemeniz gerekiyor. Gider Kategorileri " +
      "sekmesinden ana kategori ve alt kalem ekleyebilirsiniz.";
    kap.appendChild(bos);
    $("icerik").appendChild(kap);
    return;
  }

  const dokumKabi = document.createElement("div");

  kap.appendChild(giderFormu(agac, kategoriler, kalemler, (yazilan) => {
    // Yazılan satır listenin başına ekleniyor; sunucudan tekrar okumak
    // gerekmiyor ve okumak formu bekletirdi.
    defterSonuc.satirlar.unshift(yazilan);
    dokumuCiz(dokumKabi, defterSonuc.satirlar, kategoriler, kalemler);
  }));

  kap.appendChild(bolumBasligi("Son girilen giderler"));
  dokumuCiz(dokumKabi, defterSonuc.satirlar, kategoriler, kalemler);
  kap.appendChild(dokumKabi);

  $("icerik").appendChild(kap);
}

/** Gider girişi formu. */
function giderFormu(agac, kategoriler, kalemler, yazildi) {
  const form = document.createElement("form");
  form.className = "gider-giris";

  const bugun = new Date();
  const ikiHane = (s) => String(s).padStart(2, "0");

  const tarih = alanli("Tarih", "date");
  tarih.girdi.value =
    `${bugun.getFullYear()}-${ikiHane(bugun.getMonth() + 1)}-${ikiHane(bugun.getDate())}`;

  const kategori = alanli("Ana kategori", "select");
  for (const k of agac) kategori.girdi.appendChild(secenek(k.id, k.name));

  const kalem = alanli("Alt kalem", "select");

  const tutar = alanli("Tutar", "text");
  tutar.girdi.placeholder = "1.250,00";
  // `type="number"` DEĞİL: tarayıcının sayı girdisi ondalık ayıracını
  // yerelleştirmede tutarsız davranıyor ve virgülle yazılan değeri bazı
  // yapılandırmalarda boş string olarak veriyor. Metin alıp `kurusaCevir`
  // ile okumak, biçimi tek yerde ve sınanabilir tutuyor.
  tutar.girdi.inputMode = "decimal";

  const aciklama = alanli("Açıklama", "text");
  aciklama.girdi.maxLength = 200;

  const yontem = alanli("Yöntem", "select");
  for (const [kod, etiket] of Object.entries(GIDER_YONTEMLERI)) {
    yontem.girdi.appendChild(secenek(kod, etiket));
  }

  // Açıklama seçilen kalemin adıyla dolduruluyor — ama KULLANICI yazdıysa
  // dokunulmuyor. 25 satırın çoğunda açıklama kalemin adının aynısı olacak;
  // her satırda elle yazmak işin yarısını gereksiz kılardı. Üzerine yazmak
  // ise kullanıcının yazdığını silmek olurdu.
  let aciklamaElle = false;
  aciklama.girdi.addEventListener("input", () => {
    aciklamaElle = aciklama.girdi.value.trim() !== "";
  });

  const varsayilanAciklama = () => {
    if (aciklamaElle) return;
    const secili = kalemler.find((k) => k.id === kalem.girdi.value);
    const anaKategori = agac.find((k) => k.id === kategori.girdi.value);
    aciklama.girdi.value = secili?.name ?? anaKategori?.name ?? "";
  };

  const kalemleriTazele = () => {
    const secili = agac.find((k) => k.id === kategori.girdi.value);
    kalem.girdi.innerHTML = "";
    // Alt kalem seçime bağlı: salon sahibi gideri yalnızca ana başlığa
    // yazmak isteyebilir ("Pazarlama", kalem yok).
    kalem.girdi.appendChild(secenek("", "— yok —"));
    for (const k of secili?.kalemler ?? []) {
      kalem.girdi.appendChild(secenek(k.id, k.name));
    }
    varsayilanAciklama();
  };

  kategori.girdi.addEventListener("change", kalemleriTazele);
  kalem.girdi.addEventListener("change", varsayilanAciklama);
  kalemleriTazele();

  const dugme = document.createElement("button");
  dugme.type = "submit";
  dugme.textContent = "Gideri kaydet";

  const durum = document.createElement("span");
  durum.className = "alt";

  form.append(
    tarih.kok, kategori.kok, kalem.kok, tutar.kok, aciklama.kok, yontem.kok,
  );
  const alt = document.createElement("div");
  alt.className = "gider-giris-alt";
  alt.append(dugme, durum);
  form.appendChild(alt);

  form.addEventListener("submit", async (olay) => {
    olay.preventDefault();
    if (dugme.disabled) return;

    // Önceki hatanın işareti temizleniyor: kalırsa düzeltilmiş bir alan
    // kırmızı görünmeye devam eder.
    for (const a of [tarih, kategori, kalem, tutar, aciklama, yontem]) {
      a.girdi.classList.remove("girdi-hata");
    }

    const kontrol = giderKaydiniDogrula(
      {
        kategoriId: kategori.girdi.value,
        kalemId: kalem.girdi.value,
        tutar: tutar.girdi.value,
        aciklama: aciklama.girdi.value,
        tarih: tarih.girdi.value,
        yontem: yontem.girdi.value,
      },
      { kategoriler, kalemler },
    );

    if (!kontrol.gecerli) {
      durum.textContent = kontrol.mesaj;
      const alanlar = {
        kategoriId: kategori, kalemId: kalem, tutar, aciklama,
        tarih, yontem,
      };
      const hatali = alanlar[kontrol.alan];
      if (hatali) {
        hatali.girdi.classList.add("girdi-hata");
        hatali.girdi.focus();
      }
      return;
    }

    dugme.disabled = true;
    durum.textContent = "Kaydediliyor…";

    const simdi = Date.now();
    const satir = {
      // Kimlik istemcide üretiliyor; `adEklemeFormu`daki desen.
      id: `gider-${simdi}-${Math.random().toString(36).slice(2, 8)}`,
      tenant_id: aktifTenant,
      ...kontrol.govde,
    };
    const sonuc = await istemci.yaz("ledger_entries", satir);

    dugme.disabled = false;

    if (sonuc.tur !== "tamam") {
      durum.textContent = sonuc.mesaj ?? "Kaydedilemedi.";
      return;
    }

    durum.textContent = `${tutarYaz(satir.amount_minor)} kaydedildi.`;
    // Yalnızca tutar ve açıklama temizleniyor; tarih, kategori ve yöntem
    // duruyor, çünkü sıradaki kalem büyük olasılıkla aynı gün ve aynı
    // başlık altında.
    tutar.girdi.value = "";
    aciklamaElle = false;
    varsayilanAciklama();
    tutar.girdi.focus();
    yazildi(satir);
  });

  return form;
}

/**
 * Etiketli bir girdi.
 *
 * Etiket `<label>` olarak bağlanıyor, `placeholder` ile değil: `placeholder`
 * değer yazıldığı anda kayboluyor ve kullanıcı hangi alanda olduğunu
 * göremiyor. Altı alanlı bir formda bu, dolu bir formu okunamaz yapardı.
 */
let alanSayaci = 0;
function alanli(etiket, tur) {
  const kok = document.createElement("div");
  kok.className = "gider-alan";

  const kimlik = `gider-alan-${++alanSayaci}`;
  const yazi = document.createElement("label");
  yazi.textContent = etiket;
  yazi.htmlFor = kimlik;

  const girdi = document.createElement(tur === "select" ? "select" : "input");
  girdi.id = kimlik;
  if (tur !== "select") girdi.type = tur;

  kok.append(yazi, girdi);
  return { kok, girdi };
}

function secenek(deger, metin) {
  const o = document.createElement("option");
  o.value = deger;
  o.textContent = metin;
  return o;
}

/**
 * Son girilen giderlerin dökümü.
 *
 * Yalnızca `category_id` taşıyan GİDER satırları: bu ekrandan yazılanlar.
 * Uygulamanın yazdıkları (hakediş, market satışı) burada gösterilmiyor —
 * onların yeri finans sekmesi ve buraya karıştırmak "ben bunu girmedim"
 * sorusunu doğurur.
 */
function dokumuCiz(kap, satirlar, kategoriler, kalemler) {
  const adlar = new Map(
    [...kategoriler, ...kalemler].filter((k) => k?.id).map((k) => [k.id, k.name]),
  );

  const girilenler = (satirlar ?? [])
    .filter((s) => s.type === "EXPENSE" && s.category_id)
    .slice(0, 20);

  kap.innerHTML = "";
  if (girilenler.length === 0) {
    kap.appendChild(bosSatir("Bu ekrandan henüz gider girilmemiş."));
    return;
  }

  kap.appendChild(tabloYap(
    ["Tarih", "Kategori", "Kalem", "Tutar", "Yöntem", "Açıklama"],
    girilenler.map((s) => [
      tarihYaz(s.occurred_at_ms),
      adlar.get(s.category_id) ?? "—",
      s.expense_item_id ? (adlar.get(s.expense_item_id) ?? "—") : "—",
      tutarYaz(s.amount_minor),
      FINANS_YONTEM_ETIKETLERI[s.payment_method] ?? s.payment_method,
      s.description,
    ]),
  ));
}

/**
 * Duyurular: herkese açık sitenin etkinlik vitrinini besleyen bölüm.
 *
 * Panelin **yazan** ilk bölümü. Panel bilinçli olarak salt okunurdu ve gerekçe
 * hâlâ geçerli: uygulamadaki yazma yolları iş kuralları taşıyor ve o kurallar
 * ortak Kotlin modülünde. Burada kopyalanan bir kural YOK — `announcements`
 * tablosunu uygulama hiç bilmiyor, okumuyor, yazmıyor. Ayrım `supabase.js`
 * içindeki `yaz` yönteminde de yazılı.
 */
async function duyurulariYukle(ad) {
  const sonuc = await istemci.oku("announcements", { order: "sort_order.asc" });
  if (sonuc.tur === "oturumsuz") {
    hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
    return goster("giris");
  }
  if (sonuc.tur !== "tamam") return hataYaz("panel-hata", sonuc.mesaj);
  if (ad !== aktifSekme) return;

  const kap = document.createElement("div");
  kap.appendChild(duyuruFormu());

  const satirlar = silinmemisler(sonuc.satirlar);
  const baslik = document.createElement("h2");
  baslik.textContent = "Mevcut duyurular";
  kap.appendChild(baslik);

  if (satirlar.length === 0) {
    const bos = document.createElement("p");
    bos.className = "alt";
    bos.textContent = "Henüz duyuru yok. Yukarıdaki formla ekleyebilirsiniz.";
    kap.appendChild(bos);
  } else {
    kap.appendChild(tabloYap(
      ["Başlık", "Tür", "Yayın", "Başlangıç", "Bitiş", ""],
      satirlar.map((d) => [
        d.title,
        turEtiketi(d.kind),
        d.is_published
          ? { rozet: "aktif", metin: "Yayında" }
          : { rozet: "donduruldu", metin: "Taslak" },
        tarihYaz(d.starts_at_ms),
        tarihYaz(d.ends_at_ms),
        yayinDugmesi(d),
      ]),
    ));
  }

  $("icerik").appendChild(kap);
}

/** Yeni duyuru formu. */
function duyuruFormu() {
  const form = document.createElement("form");
  form.className = "kart";
  form.style.marginBottom = "24px";

  const baslik = document.createElement("h2");
  baslik.textContent = "Yeni duyuru";
  form.appendChild(baslik);

  const alanlar = {};
  const ekle = (ad, etiket, tur = "text") => {
    const l = document.createElement("label");
    l.textContent = etiket;
    const i = tur === "textarea" ? document.createElement("textarea") : document.createElement("input");
    if (tur !== "textarea") i.type = tur;
    if (tur === "textarea") i.rows = 3;
    l.appendChild(i);
    form.appendChild(l);
    alanlar[ad] = i;
  };

  ekle("title", "Başlık");
  ekle("body", "Metin", "textarea");

  const turL = document.createElement("label");
  turL.textContent = "Tür";
  const tur = document.createElement("select");
  for (const [deger, metin] of [["EVENT", "Etkinlik"], ["AD", "Kampanya"], ["NOTICE", "Duyuru"]]) {
    const o = document.createElement("option");
    o.value = deger;
    o.textContent = metin;
    tur.appendChild(o);
  }
  turL.appendChild(tur);
  form.appendChild(turL);
  alanlar.kind = tur;

  ekle("starts", "Başlangıç tarihi (boş bırakılabilir)", "date");
  ekle("ends", "Bitiş tarihi — bu tarihte siteden kendiliğinden kalkar", "date");
  ekle("image_url", "Görsel adresi (isteğe bağlı)");
  form.appendChild(gorselYukleyici(alanlar.image_url));

  // `styles.css` etiketleri IZGARA yapıyor (`label { display: grid }`), yani
  // `flex-direction` hiçbir işe yaramıyordu: onay kutusu metnin ÜSTÜNDE, ortada
  // duruyordu ve hangi metne ait olduğu belli değildi. `display` burada açıkça
  // `flex`e çevriliyor.
  const yayinL = document.createElement("label");
  yayinL.style.display = "flex";
  yayinL.style.alignItems = "center";
  yayinL.style.gap = "8px";
  const yayin = document.createElement("input");
  yayin.type = "checkbox";
  yayinL.append(yayin, document.createTextNode(" Hemen yayınla"));
  form.appendChild(yayinL);
  alanlar.is_published = yayin;

  const dugme = document.createElement("button");
  dugme.type = "submit";
  dugme.textContent = "Kaydet";
  form.appendChild(dugme);

  const durum = document.createElement("p");
  durum.className = "alt";
  form.appendChild(durum);

  form.addEventListener("submit", async (olay) => {
    olay.preventDefault();
    if (dugme.disabled) return;

    // Başlıksız duyuru sitede boş bir kart olurdu.
    if (!alanlar.title.value.trim()) {
      durum.textContent = "Başlık gerekli.";
      return;
    }

    dugme.disabled = true;
    durum.textContent = "Kaydediliyor…";

    const simdi = Date.now();
    const sonuc = await istemci.yaz("announcements", {
      // Kimlik istemcide üretiliyor; tablo `text primary key` ve uygulamanın
      // geri kalanında da desen bu.
      id: `duyuru-${simdi}-${Math.random().toString(36).slice(2, 8)}`,
      tenant_id: aktifTenant,
      title: alanlar.title.value.trim(),
      body: alanlar.body.value.trim(),
      kind: alanlar.kind.value,
      image_url: alanlar.image_url.value.trim() || null,
      starts_at_ms: tariheCevir(alanlar.starts.value),
      ends_at_ms: tariheCevir(alanlar.ends.value, true),
      is_published: alanlar.is_published.checked,
      sort_order: 0,
      created_at_ms: simdi,
      updated_at_ms: simdi,
    });

    dugme.disabled = false;

    if (sonuc.tur === "tamam") {
      durum.textContent = "Kaydedildi.";
      return sekmeYukle(aktifSekme);
    }
    durum.textContent = sonuc.mesaj ?? "Kaydedilemedi.";
  });

  return form;
}

/**
 * Görsel yükleme kutusu: dosya seç → Supabase Storage'a yükle → adresi
 * yukarıdaki "Görsel adresi" alanına yaz.
 *
 * ### Adres alanı neden duruyor
 * Yükleme onun yerini almıyor, onu DOLDURUYOR. Görsel başka bir yerde
 * barındırılıyorsa (Instagram gönderisi, tasarımcının verdiği bağlantı)
 * adresi elle yapıştırmak hâlâ mümkün olmalı. Alanı gizleyip yalnızca yükleme
 * bırakmak, var olan bir görseli kullanmayı imkânsız kılardı.
 *
 * ### Yüklenen görsel neden herkese açık
 * Duyuru kartı açılış sayfasında, giriş yapılmadan gösteriliyor. Süreli imzalı
 * adres üretmek sunucu tarafında bir bileşen gerektirirdi ve burada öyle bir şey
 * yok. Bunun bedeli açık: bu kovaya **yalnızca** duyuru görseli konmalı — üye
 * fotoğrafı, sağlık belgesi gibi şeyler değil.
 */
function gorselYukleyici(adresAlani) {
  const kap = document.createElement("div");
  kap.style.marginBottom = "12px";

  const etiket = document.createElement("label");
  etiket.textContent = "…ya da bilgisayarınızdan yükleyin";
  const dosya = document.createElement("input");
  dosya.type = "file";
  dosya.accept = "image/*";
  etiket.appendChild(dosya);
  kap.appendChild(etiket);

  const dugme = document.createElement("button");
  // `type=button`: varsayılan `submit` olurdu ve düğme, duyuruyu yükleme
  // bitmeden kaydederdi.
  dugme.type = "button";
  dugme.className = "ikincil";
  dugme.textContent = "Görseli yükle";
  dugme.disabled = true;
  kap.appendChild(dugme);

  const durum = document.createElement("p");
  durum.className = "alt";
  kap.appendChild(durum);

  const onizleme = document.createElement("img");
  onizleme.hidden = true;
  onizleme.alt = "Yüklenen görsel";
  onizleme.style.maxHeight = "150px";
  onizleme.style.marginTop = "10px";
  onizleme.style.borderRadius = "8px";
  kap.appendChild(onizleme);

  dosya.addEventListener("change", () => {
    dugme.disabled = !dosya.files?.length;
    durum.textContent = "";
  });

  dugme.addEventListener("click", async () => {
    const secilen = dosya.files?.[0];
    if (!secilen) return;

    dugme.disabled = true;
    durum.textContent = "Yükleniyor…";

    const sonuc = await istemci.dosyaYukle(secilen, aktifTenant);

    if (sonuc.tur === "tamam") {
      adresAlani.value = sonuc.adres;
      onizleme.src = sonuc.adres;
      onizleme.hidden = false;
      durum.textContent = "Yüklendi. Adres yukarıdaki alana yazıldı.";
      // Aynı dosyanın ikinci kez yüklenmesini engellemek için seçim
      // temizleniyor; düğme yeni bir dosya seçilene kadar kapalı kalıyor.
      dosya.value = "";
      return;
    }

    dugme.disabled = false;
    if (sonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    durum.textContent = sonuc.mesaj ?? "Yüklenemedi.";
  });

  return kap;
}

/** Yayına alma / yayından kaldırma düğmesi. */
function yayinDugmesi(duyuru) {
  const dugme = document.createElement("button");
  dugme.className = "ikincil";
  dugme.textContent = duyuru.is_published ? "Yayından kaldır" : "Yayınla";
  dugme.addEventListener("click", async () => {
    dugme.disabled = true;
    const sonuc = await istemci.yaz(
      "announcements",
      { is_published: !duyuru.is_published, updated_at_ms: Date.now() },
      `id=eq.${encodeURIComponent(duyuru.id)}`,
    );
    if (sonuc.tur === "tamam") return sekmeYukle(aktifSekme);
    dugme.disabled = false;
    hataYaz("panel-hata", sonuc.mesaj ?? "Değiştirilemedi.");
  });
  return dugme;
}

/**
 * `<input type=date>` değerini epoch ms'ye çevirir.
 *
 * Bitiş tarihinde günün SONU alınıyor: kullanıcı "31 Aralık" yazdığında
 * etkinliğin 31 Aralık günü boyunca görünmesini bekliyor, o günün 00:00'ında
 * kaybolmasını değil.
 */
function tariheCevir(deger, gunSonu = false) {
  if (!deger) return null;
  const d = new Date(deger);
  if (Number.isNaN(d.getTime())) return null;
  if (gunSonu) d.setHours(23, 59, 59, 999);
  return d.getTime();
}

function turEtiketi(tur) {
  switch (tur) {
    case "EVENT": return "Etkinlik";
    case "AD": return "Kampanya";
    case "NOTICE": return "Duyuru";
    default: return tur ?? "—";
  }
}

// ─── Personel erişimi ───────────────────────────────────────────────────────

/**
 * Personele uygulama erişimi verir.
 *
 * ### Neden ayrı bir bölüm, `personel` sekmesinin içi değil
 * `personel` sekmesi üç role de açık; erişim vermek yalnızca ADMIN'in işi
 * (sunucudaki `personel-davet` fonksiyonu da öyle davranıyor). Panelin rol
 * kapısı sekme düzeyinde çalışıyor, sekme içi eleman gizleme deseni yok —
 * yani formu oraya koymak ya müdüre de göstermek ya da yeni bir gizleme
 * mekanizması icat etmek olurdu.
 *
 * ### Üç durum gösteriliyor, iki değil
 * "Hesabı var ama yetkisi yok" hâli ayrı duruyor ve bunun sebebi bu bölümün
 * var oluş sebebiyle aynı: o kişi giriş yapabiliyor, uygulama açılıyor, hiçbir
 * hata çıkmıyor ve HİÇBİR VERİ gelmiyor. İki hâlli bir liste onu "erişimi var"
 * tarafına yazar ve yönetici sorunu hiç göremezdi.
 */
async function personelErisimYukle(ad) {
  const [personelSonuc, yetkiSonuc] = await Promise.all([
    istemci.oku("staff", { order: "full_name.asc" }),
    istemci.oku("gym_users"),
  ]);

  for (const sonuc of [personelSonuc, yetkiSonuc]) {
    if (sonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (sonuc.tur !== "tamam") return hataYaz("panel-hata", sonuc.mesaj);
  }
  if (ad !== aktifSekme) return;

  const personeller = silinmemisler(personelSonuc.satirlar);
  const yetkiler = yetkiSonuc.satirlar;
  const durumlar = personeller.map((p) => ({ p, ...erisimDurumu(p, yetkiler) }));

  const say = (d) => durumlar.filter((x) => x.durum === d).length;

  const kap = document.createElement("div");
  kap.appendChild(kutular([
    ["Personel", String(personeller.length)],
    ["Erişimi var", String(say("erisim_var"))],
    ["Yetkisi eksik", String(say("yetki_yok"))],
    ["Hesabı yok", String(say("hesap_yok"))],
  ]));

  // Yetkisi eksik biri varsa bu bir ARIZA ve görünür olmalı: o kişi her gün
  // giriş yapıp boş ekran görüyor olabilir.
  if (say("yetki_yok") > 0) {
    const uyari = document.createElement("p");
    uyari.className = "hata";
    uyari.textContent = YETKI_YOK_ACIKLAMA;
    kap.appendChild(uyari);
  }

  kap.appendChild(davetFormu(durumlar));

  const baslik = document.createElement("h2");
  baslik.textContent = "Personel";
  kap.appendChild(baslik);

  // Kaldırma sonucu tablonun ÜSTÜNDE: satır içi bir mesaj, uzun listede
  // ekranın dışında kalabiliyor ve yönetici işlemin olup olmadığını göremezdi.
  const kaldirmaSonucu = document.createElement("div");
  kap.appendChild(kaldirmaSonucu);

  const benimKimligim = istemci.oturumOku()?.user_id ?? null;

  kap.appendChild(tabloYap(
    ["Ad Soyad", "Unvan", "Durum", "Uygulama yetkisi", ""],
    durumlar.map(({ p, durum, yetki }) => [
      p.full_name,
      p.title,
      durum === "erisim_var"
        ? { rozet: "aktif", metin: erisimEtiketi(durum) }
        : { rozet: "donduruldu", metin: erisimEtiketi(durum) },
      // `gym_users.role` — `staff.role` DEĞİL. İkisi ayrışabiliyor ve gerçek
      // yetkiyi belirleyen bu. `staff.role` gösterilseydi yönetici birine
      // ADMIN verdiğini sanırken kişi eğitmen yetkisiyle gezebilirdi.
      yetki ?? "—",
      kaldirmaDugmesi(p, durum, benimKimligim, kaldirmaSonucu),
    ]),
  ));

  $("icerik").appendChild(kap);
}

/**
 * Bir personelin "Erişimi kaldır" düğmesi.
 *
 * ### Neden satır içinde, ayrı bir form değil
 * Davet bir form: üç alan doldurulup gönderiliyor. Kaldırma tek bir seçim ve o
 * seçim zaten tabloda duruyor. Ayrı bir açılır liste, yöneticiyi aynı kişiyi
 * ikinci kez seçmeye zorlardı — ve yanlış satırı seçme ihtimalini yaratırdı.
 *
 * ### Kapalı düğme gizlenmiyor
 * Kaldırılamayan satırda düğme duruyor ama `disabled` ve sebebi `title`da.
 * Gizlenseydi yönetici kendi satırında düğmenin yokluğunu bir arıza sanabilirdi;
 * asıl bilgi, kaldırmanın neden mümkün olmadığı.
 */
function kaldirmaDugmesi(personel, durum, benimKimligim, sonucAlani) {
  const izin = erisimKaldirilabilirMi({
    durum,
    personelAuthId: personel.auth_user_id ?? null,
    oturumKullaniciId: benimKimligim,
  });

  const dugme = document.createElement("button");
  dugme.type = "button";
  dugme.className = "ikincil";
  dugme.textContent = "Erişimi kaldır";

  if (!izin.olur) {
    dugme.disabled = true;
    dugme.title = izin.sebep;
    return dugme;
  }

  dugme.addEventListener("click", async () => {
    // Onay ŞART: işlem tek tıkla ve geri alma düğmesi yok. Geri almanın yolu
    // yeniden davet etmek ve o, kişiye YENİ bir geçici şifre üretiyor —
    // yani yanlışlıkla basmak, karşı tarafı da ilgilendiren bir iş çıkarıyor.
    if (!globalThis.confirm(kaldirmaOnayMetni(personel.full_name))) return;

    sonucAlani.replaceChildren();
    dugme.disabled = true;
    dugme.textContent = "Kaldırılıyor…";

    const sonuc = await istemci.personelErisimKaldir({ personelId: personel.id });

    if (sonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (sonuc.tur !== "tamam") {
      // Düğme geri açılıyor: hataların çoğunda tekrar denemek doğru olan şey
      // (ağ hatası, yarıda kalmış işlem) ve akış tekrar edilebilir yazıldı.
      dugme.disabled = false;
      dugme.textContent = "Erişimi kaldır";
      sonucAlani.appendChild(
        mesajSatiri("hata", kaldirmaHataMesaji(sonuc.kod, sonuc.govde)),
      );
      return;
    }

    // Liste tazeleniyor: durum sütunu ve üstteki sayaçlar artık yanlış.
    // Davetteki gibi korunacak bir şey yok — kaldırma tek seferlik bir sır
    // üretmiyor, dolayısıyla baştan çizmenin bir bedeli de yok.
    //
    // `await` ŞART: `sekmeYukle` asenkron ve `#icerik`i baştan çiziyor.
    // Beklenmeseydi başarı mesajı çizimden ÖNCE eklenir ve saniyesinde
    // silinirdi — işlem başarılı olur, yönetici hiçbir şey görmezdi.
    await sekmeYukle(aktifSekme);
    $("icerik").prepend(mesajSatiri("alt", kaldirmaBasariMesaji(sonuc.yanit)));
  });

  return dugme;
}

/** Davet formu: personel seç, e-posta ve yetki gir, gönder. */
function davetFormu(durumlar) {
  const form = document.createElement("form");
  form.className = "kart";

  const baslik = document.createElement("h2");
  baslik.textContent = "Erişim ver";
  form.appendChild(baslik);

  const aciklama = document.createElement("p");
  aciklama.className = "alt";
  aciklama.textContent =
    "Hesap açılır, salon yetkisi yazılır ve personel kaydına bağlanır. " +
    "Geçici şifre bir kez gösterilir — kaydetmezseniz bir daha alınamaz.";
  form.appendChild(aciklama);

  // Erişimi zaten olanlar da listede: yetkisini değiştirmek (ör. eğitmenden
  // müdüre) aynı akışla yapılıyor. Listeden çıkarsalardı yetki yükseltmek
  // yine Supabase paneli gerektirirdi.
  const kisi = document.createElement("select");
  kisi.required = true;
  for (const { p, durum } of durumlar) {
    const secenek = document.createElement("option");
    secenek.value = p.id;
    secenek.textContent = `${p.full_name} — ${erisimEtiketi(durum)}`;
    kisi.appendChild(secenek);
  }
  form.appendChild(etiketli("Personel", kisi));

  const eposta = document.createElement("input");
  eposta.type = "email";
  eposta.required = true;
  eposta.placeholder = "personel@ornek.com";
  form.appendChild(etiketli("E-posta", eposta));

  const yetki = document.createElement("select");
  for (const y of DAVET_YETKILERI) {
    const secenek = document.createElement("option");
    secenek.value = y;
    secenek.textContent = YETKI_ACIKLAMA[y];
    yetki.appendChild(secenek);
  }
  form.appendChild(etiketli("Yetki", yetki));

  const dugme = document.createElement("button");
  dugme.type = "submit";
  dugme.textContent = "Erişim ver";
  form.appendChild(dugme);

  const sonucAlani = document.createElement("div");
  form.appendChild(sonucAlani);

  form.addEventListener("submit", async (olay) => {
    olay.preventDefault();
    sonucAlani.replaceChildren();

    const kontrol = davetiDogrula({
      personelId: kisi.value,
      eposta: eposta.value,
      yetki: yetki.value,
    });
    if (!kontrol.gecerli) {
      sonucAlani.appendChild(mesajSatiri("hata", kontrol.mesaj));
      return;
    }

    // Düğme kilitleniyor: davet tekrar edilebilir olsa da iki kez göndermek
    // yöneticiye iki farklı geçici şifre gösterir ve hangisinin geçerli
    // olduğu belirsizleşir.
    dugme.disabled = true;
    dugme.textContent = "Gönderiliyor…";

    const sonuc = await istemci.personelDavetEt(kontrol.deger);

    dugme.disabled = false;
    dugme.textContent = "Erişim ver";

    if (sonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (sonuc.tur !== "tamam") {
      sonucAlani.appendChild(
        mesajSatiri("hata", davetHataMesaji(sonuc.kod, sonuc.govde)),
      );
      return;
    }

    sonucAlani.appendChild(mesajSatiri("alt", davetBasariMesaji(sonuc.yanit)));

    if (sonuc.yanit?.gecici_sifre) {
      sonucAlani.appendChild(sifreKutusu(sonuc.yanit.gecici_sifre));
      // LİSTE TAZELENMİYOR ve bu bilinçli.
      //
      // İlk yazımda tazeleniyordu ve ekranın en kritik parçasını siliyordu:
      // `sekmeYukle` bölümü baştan çiziyor, geçici şifre kutusu da onun
      // içinde. Sonuç, hesabın açılması ama şifreyi KİMSENİN görememesiydi —
      // ve şifre bir daha alınamıyor. Tarayıcıda akış sürülene kadar
      // görünmedi; birim testleri, sözdizimi ve tip denetimi hepsi temizdi.
      //
      // Durum sütunu bu satır yüzünden eski kalıyor. Kabul edildi: bir kez
      // görülebilen şifreyi korumak, güncel bir tablodan önemli. Yönetici
      // sekmeye tekrar bastığında liste zaten tazeleniyor.
      const not = document.createElement("p");
      not.className = "alt";
      not.textContent =
        "Şifreyi kaydettikten sonra listeyi görmek için sekmeye tekrar basın.";
      sonucAlani.appendChild(not);
      return;
    }

    // Şifre yoksa (mevcut hesap bağlandı) korunacak bir şey de yok; liste
    // tazeleniyor ki durum sütunu doğru olsun.
    sekmeYukle(aktifSekme);
  });

  return form;
}

/**
 * Geçici şifreyi gösteren kutu.
 *
 * Şifre `<input readonly>` içinde, düz metin değil: yönetici tek dokunuşla
 * seçip kopyalayabilsin. Uzun ve belirsiz karakterler içermeyen bir şifreyi
 * ekrandan okuyup elle yazmak hata kaynağı.
 */
function sifreKutusu(sifre) {
  const kap = document.createElement("div");
  kap.className = "kart";
  kap.style.marginTop = "12px";

  const baslik = document.createElement("p");
  baslik.className = "alt";
  baslik.textContent = "Geçici şifre — bu kutu bir daha gösterilmeyecek:";

  const alan = document.createElement("input");
  alan.readOnly = true;
  alan.value = sifre;
  alan.style.fontFamily = "monospace";
  alan.addEventListener("focus", () => alan.select());

  const not = document.createElement("p");
  not.className = "alt";
  not.textContent =
    "Şifreyi personele siz iletin. Kendi şifresini değiştirebileceği ekran " +
    "henüz yok, yani bu şifre kalıcı — güvenli bir yerde saklayın.";

  kap.append(baslik, alan, not);
  return kap;
}

function etiketli(metin, alan) {
  const etiket = document.createElement("label");
  const yazi = document.createElement("span");
  yazi.textContent = metin;
  etiket.append(yazi, alan);
  return etiket;
}

function mesajSatiri(sinif, metin) {
  const p = document.createElement("p");
  p.className = sinif;
  p.textContent = metin;
  return p;
}

// ─── Üye hesapları ──────────────────────────────────────────────────────────

/**
 * Üye kaydını bir Supabase hesabına bağlar.
 *
 * Bağ olmadan üye giriş yapsa bile HİÇBİR veri göremiyor — erişim kuralları
 * `member_accounts` üzerinden çalışıyor (migrasyon 0005). Bu bilinçli: bağı
 * kurmak bir erişim kararı ve salon veriyor.
 *
 * ### Hesap kimliği artık elle girilmiyor
 * Üye `/uye/` üzerinden kayıt olurken KENDİSİ bir istek satırı yazıyor
 * (`member_link_requests`, migrasyon 0006) ve o satır hesap kimliğini taşıyor.
 * Personel yalnızca "bu istek şu üyelik kaydına ait" diyor.
 *
 * Eşleştirme yine de OTOMATİK DEĞİL ve olmayacak: e-postayla otomatik bağlamak
 * reddedildi çünkü `gym_members.email` hem boş olabiliyor hem de tekil değil —
 * bir yazım hatası başka birinin sağlık verisini açardı. Telefon eşleşmesi
 * yalnızca bir ÖNERİ olarak sunuluyor, kararı insan veriyor.
 */
async function uyeHesaplariYukle(ad) {
  const [bagSonuc, uyeSonuc, istekSonuc] = await Promise.all([
    istemci.oku("member_accounts", { order: "linked_at_ms.desc" }),
    istemci.oku("gym_members", { order: "full_name.asc" }),
    istemci.oku("member_link_requests", { order: "created_at_ms.asc" }),
  ]);

  for (const sonuc of [bagSonuc, uyeSonuc, istekSonuc]) {
    if (sonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (sonuc.tur !== "tamam") return hataYaz("panel-hata", sonuc.mesaj);
  }
  if (ad !== aktifSekme) return;

  const baglar = bagSonuc.satirlar;
  const uyeler = silinmemisler(uyeSonuc.satirlar);
  const bagliIdler = new Set(baglar.map((b) => b.member_id));
  const bekleyenler = istekSonuc.satirlar.filter((i) => i.state === "PENDING");

  const kap = document.createElement("div");
  kap.appendChild(kutular([
    ["Üye", String(uyeler.length)],
    ["Hesabı bağlı", String(bagliIdler.size)],
    ["Bağlı değil", String(uyeler.filter((u) => !bagliIdler.has(u.id)).length)],
    ["Bekleyen istek", String(bekleyenler.length)],
  ]));

  const aciklama = document.createElement("p");
  aciklama.className = "alt";
  aciklama.textContent =
    "Üye önce nonstopstudio.tr/uye/ adresinden hesap açıp bilgilerini bildirir; " +
    "istek aşağıda görünür. Siz bağlayana kadar hiçbir veri göremez.";
  kap.appendChild(aciklama);

  kap.appendChild(bekleyenIstekler(bekleyenler, uyeler, bagliIdler));

  const baslik = document.createElement("h2");
  baslik.textContent = "Üyeler";
  kap.appendChild(baslik);

  kap.appendChild(tabloYap(
    ["Ad Soyad", "Telefon", "E-posta", "Hesap durumu"],
    uyeler.map((u) => [
      u.full_name,
      u.phone,
      u.email,
      bagliIdler.has(u.id)
        ? { rozet: "aktif", metin: "Bağlı" }
        : { rozet: "donduruldu", metin: "Bağlı değil" },
    ]),
  ));

  kap.appendChild(salonKimligi());

  $("icerik").appendChild(kap);
}

/**
 * Salon kimliğini gösterir.
 *
 * Sitedeki kayıt formunun ayarı (`tenantId`) bu değer ve başka bir yerden
 * kolay bulunamıyor: giriş yapmamış ziyaretçi salon listesini OKUYAMIYOR
 * (okuyabilseydi bütün salonlar herkese açık olurdu), yani site kendi salonunu
 * çalışma zamanında çözemez. Değeri Supabase panelinden SQL yazarak bulmak
 * mümkün ama gereksiz — burada zaten oturumda duruyor.
 */
function salonKimligi() {
  const kap = document.createElement("details");
  kap.style.marginTop = "24px";

  const baslik = document.createElement("summary");
  baslik.textContent = "Site kayıt ayarı (salon kimliği)";
  baslik.className = "alt";
  kap.appendChild(baslik);

  const aciklama = document.createElement("p");
  aciklama.className = "alt";
  aciklama.textContent =
    "Sitedeki üye kaydının çalışması için bu değer depo gizli anahtarlarına " +
    "SUPABASE_TENANT_ID adıyla eklenmeli (Settings → Secrets → Actions):";
  kap.appendChild(aciklama);

  const deger = document.createElement("code");
  deger.textContent = aktifTenant ?? "—";
  deger.style.userSelect = "all";
  kap.appendChild(deger);

  return kap;
}

/**
 * Bekleyen kayıt istekleri listesi.
 *
 * Her satırda üye seçici + "Bağla" + "Reddet". Seçicide **yalnızca hesabı
 * bağlanmamış** üyeler var: bağlı bir üyeyi seçmek zaten sunucuda tekillik
 * kısıtına takılırdı, listede durması boşuna bir denemeye davet olurdu.
 */
function bekleyenIstekler(istekler, uyeler, bagliIdler) {
  const kap = document.createElement("div");

  const baslik = document.createElement("h2");
  baslik.textContent = "Bekleyen kayıt istekleri";
  baslik.style.marginTop = "28px";
  kap.appendChild(baslik);

  if (istekler.length === 0) {
    const bos = document.createElement("p");
    bos.className = "alt";
    bos.textContent = "Bekleyen istek yok.";
    kap.appendChild(bos);
    return kap;
  }

  const bagsizlar = uyeler.filter((u) => !bagliIdler.has(u.id));

  // Seçici ve düğmeler AYNI hücrede. Ayrı sütunlar olsaydı tablo yedi sütuna
  // çıkar ve "Bağla" düğmesi dizüstü genişliğinde yatay kaydırmanın ardında
  // kalırdı — ekranın tek eylemi görünmez olurdu.
  kap.appendChild(tabloYap(
    ["Ad Soyad", "Telefon", "E-posta", "Not", "İstek tarihi", "Üyelik kaydı ve işlem"],
    istekler.map((istek) => {
      const secici = uyeSecici(bagsizlar, istek);
      return [
        istek.full_name,
        istek.phone,
        istek.email,
        istek.note,
        tarihYaz(istek.created_at_ms),
        istekEylemleri(istek, secici),
      ];
    }),
  ));

  return kap;
}

/**
 * İsteği bir üyelik kaydıyla eşleştiren açılır liste.
 *
 * Telefon eşleşmesi önceden seçiliyor. `gym_members.phone` kiracı bazında tekil
 * olduğu için bu en güvenilir ipucu — ama yalnızca ipucu: personel değiştirebilir
 * ve eşleşme yoksa seçim boş kalıyor, kendiliğinden bir tahmin yapılmıyor.
 */
function uyeSecici(uyeler, istek) {
  const secici = document.createElement("select");

  const bos = document.createElement("option");
  bos.value = "";
  bos.textContent = "— üye seçin —";
  secici.appendChild(bos);

  const normal = (t) => String(t ?? "").replace(/\D/g, "");
  const istekTel = normal(istek.phone);

  for (const u of uyeler) {
    const o = document.createElement("option");
    o.value = u.id;
    o.textContent = `${u.full_name} — ${u.phone ?? "telefonsuz"}`;
    // Eşleşme boş telefonlar üzerinden kurulamaz: `normal("")` iki tarafta da
    // `""` döner ve telefonu olmayan her üye "eşleşmiş" görünürdü.
    if (istekTel && normal(u.phone) === istekTel) o.selected = true;
    secici.appendChild(o);
  }

  return secici;
}

/** Bir isteğin üye seçicisi ve "Bağla" / "Reddet" düğmeleri. */
function istekEylemleri(istek, secici) {
  const kap = document.createElement("div");
  kap.style.display = "flex";
  kap.style.flexWrap = "wrap";
  kap.style.alignItems = "center";
  kap.style.gap = "8px";
  kap.appendChild(secici);

  const durum = document.createElement("span");
  durum.className = "alt";

  const bagla = document.createElement("button");
  bagla.textContent = "Bağla";
  bagla.addEventListener("click", async () => {
    const uyeId = secici.value;
    if (!uyeId) {
      durum.textContent = "Önce üye seçin.";
      return;
    }

    bagla.disabled = true;
    durum.textContent = "Bağlanıyor…";

    const simdi = Date.now();

    // Sıra önemli: önce BAĞ kuruluyor, sonra istek işaretleniyor.
    //
    // Tersi yapılsaydı ve ikinci adım düşseydi, istek "bağlandı" görünüp
    // listeden kaybolur, üye ise hiçbir şey göremezdi — kimsenin fark
    // etmeyeceği bir kayıp. Bu sırayla yarım kalırsa istek listede DURUYOR,
    // yani hata görünür kalıyor.
    const bagSonuc = await istemci.yaz("member_accounts", {
      member_id: uyeId,
      tenant_id: aktifTenant,
      auth_user_id: istek.auth_user_id,
      linked_at_ms: simdi,
    });

    if (bagSonuc.tur !== "tamam" && bagSonuc.tur !== "cakisma") {
      bagla.disabled = false;
      durum.textContent = bagSonuc.mesaj ?? "Bağlanamadı.";
      return;
    }
    // `cakisma`: bağ zaten var — önceki yarım kalmış bir denemeden. İşaretleme
    // adımına devam etmek doğru olan, çünkü eksik olan tam da o.
    if (bagSonuc.tur === "cakisma") {
      durum.textContent = "Bağ zaten vardı; istek işaretleniyor…";
    }

    const isaretSonuc = await istemci.yaz(
      "member_link_requests",
      { state: "LINKED", updated_at_ms: simdi },
      `auth_user_id=eq.${encodeURIComponent(istek.auth_user_id)}`,
    );

    if (isaretSonuc.tur !== "tamam") {
      bagla.disabled = false;
      // Kullanıcının bilmesi gereken şey burada bağın KURULDUĞU: tekrar
      // denerse "zaten var" görecek ve neden olduğunu bilmezse paniğe kapılır.
      durum.textContent =
        `Bağ kuruldu ama istek işaretlenemedi: ${isaretSonuc.mesaj ?? "bilinmeyen hata"}`;
      return;
    }

    sekmeYukle(aktifSekme);
  });

  const reddet = document.createElement("button");
  reddet.className = "ikincil";
  reddet.textContent = "Reddet";
  reddet.addEventListener("click", async () => {
    // Reddetmek isteği listeden düşürüyor ama hesabı silmiyor — hesabı silmek
    // `service_role` gerektirir ve o anahtar buraya asla gelmiyor. Kişi tekrar
    // başvurmak isterse bilgilerini güncelleyebilir.
    if (!confirm(`"${istek.full_name}" isteği reddedilsin mi?`)) return;

    reddet.disabled = true;
    durum.textContent = "Reddediliyor…";

    const sonuc = await istemci.yaz(
      "member_link_requests",
      { state: "REJECTED", updated_at_ms: Date.now() },
      `auth_user_id=eq.${encodeURIComponent(istek.auth_user_id)}`,
    );

    if (sonuc.tur === "tamam") return sekmeYukle(aktifSekme);
    reddet.disabled = false;
    durum.textContent = sonuc.mesaj ?? "Reddedilemedi.";
  });

  kap.append(bagla, reddet, durum);
  return kap;
}

/**
 * Özet kutuları.
 *
 * Üçüncü eleman isteğe bağlı bir renk sınıfı (`deger-iyi`, `deger-hata`, …).
 * Renk tek başına bilgi TAŞIMIYOR — negatif tutar zaten eksi işaretiyle
 * yazılıyor — yalnızca gözü doğru kutuya götürüyor; renk körlüğünde de sayı
 * okunabilir kalıyor.
 */
function kutular(ciftler) {
  const kap = document.createElement("div");
  kap.className = "kutular";
  for (const [baslik, deger, sinif] of ciftler) {
    const kutu = document.createElement("div");
    kutu.className = "kutu";
    const b = document.createElement("p");
    b.className = "alt";
    b.textContent = baslik;
    const d = document.createElement("strong");
    if (sinif) d.className = sinif;
    d.textContent = deger;
    kutu.append(b, d);
    kap.appendChild(kutu);
  }
  return kap;
}

// ─── Tablolar ───────────────────────────────────────────────────────────────

function tabloYap(basliklar, satirlar) {
  const tablo = document.createElement("table");
  const ust = document.createElement("thead");
  const ustSatir = document.createElement("tr");
  for (const b of basliklar) {
    const th = document.createElement("th");
    th.textContent = b;
    ustSatir.appendChild(th);
  }
  ust.appendChild(ustSatir);
  tablo.appendChild(ust);

  const govde = document.createElement("tbody");
  for (const hucreler of satirlar) {
    const tr = document.createElement("tr");
    for (const hucre of hucreler) {
      const td = document.createElement("td");
      // `textContent`, `innerHTML` değil: sunucudan gelen isimler ve notlar
      // kullanıcı girdisi ve HTML olarak yorumlanmamalı.
      // Hazır bir DOM düğümü (ör. satır içi düğme) doğrudan yerleştiriliyor.
      if (hucre instanceof Node) {
        td.appendChild(hucre);
      } else if (hucre && typeof hucre === "object" && hucre.rozet) {
        const span = document.createElement("span");
        span.className = `rozet rozet-${hucre.rozet}`;
        span.textContent = hucre.metin;
        td.appendChild(span);
      } else {
        td.textContent = hucre ?? "—";
      }
      tr.appendChild(td);
    }
    govde.appendChild(tr);
  }
  tablo.appendChild(govde);
  return tablo;
}

function uyeleriCiz(satirlar) {
  const simdi = Date.now();
  return tabloYap(
    ["Ad Soyad", "Telefon", "Durum", "Bitiş", "Kalan seans", "Ödenen"],
    satirlar.map((u) => {
      const durum = uyelikDurumu(u, simdi);
      return [
        u.full_name,
        u.phone,
        { rozet: durum.toLowerCase(), metin: durumEtiketi(durum) },
        tarihYaz(u.end_date_ms),
        u.remaining_sessions ?? "Sınırsız",
        tutarYaz(u.price_paid_minor),
      ];
    }),
  );
}

function paketleriCiz(satirlar) {
  return tabloYap(
    ["Ad", "Tür", "Kategori", "Süre (gün)", "Seans", "Fiyat"],
    satirlar.map((p) => [
      p.name, p.type, p.category, p.validity_days,
      p.session_count ?? "Sınırsız", tutarYaz(p.base_price_minor),
    ]),
  );
}

function randevulariCiz(satirlar) {
  return tabloYap(
    ["Tarih", "Tür", "Durum", "Hakediş matrahı"],
    satirlar.map((r) => [
      tarihYaz(r.start_time_ms), r.training_type, r.state,
      tutarYaz(r.session_value_minor),
    ]),
  );
}

/**
 * Finans panosu: özet kutuları, aylık seyir, kırılımlar ve kayıt listesi.
 *
 * ### Neden düz bir tablo yetmiyordu
 * Bölüm yalnızca ham satırları listeliyordu: ne "bu dönemde ne kadar tahsilat",
 * ne "nereye gitti", ne de "geçen aya göre ne oldu" görülebiliyordu. Bu sayılar
 * defterde zaten duruyordu ama okumak için satırları elle toplamak gerekiyordu
 * — yani rapor vardı, raporun kendisi yoktu.
 *
 * ### Bütün sayılar SÜZGECE bağlı
 * Buraya gelen `satirlar` üstteki arama ve tarih aralığından geçmiş hâli.
 * Bu bilinçli: tarih aralığını daraltmak bütün kutuları, kırılımları ve
 * seyri birlikte değiştiriyor. Bazı sayıları süzgeçten muaf tutmak, aynı
 * ekranda iki farklı "dönem" tanımı yaratırdı ve hangi sayının neye ait
 * olduğu anlaşılmazdı. Kullanıcıya da yazıyor.
 *
 * ### İptal edilmiş kayıtlar
 * Listede duruyorlar (denetim izi) ama hiçbir toplama girmiyorlar ve
 * rozetle işaretleniyorlar. Uygulamadaki finans ekranı da aynısını yapıyor;
 * ikisi ayrışsaydı aynı defter iki yerde iki farklı ciro gösterirdi.
 */
function finansiCiz(satirlar, ek = {}) {
  const kap = document.createElement("div");
  const ozet = defterOzeti(satirlar);
  const iptaller = iptalEdilenKimlikler(satirlar);

  kap.appendChild(kutular([
    ["Tahsilat", tutarYaz(ozet.tahsilat), "deger-iyi"],
    ["Gider", tutarYaz(ozet.gider), "deger-hata"],
    ["Net", tutarYaz(ozet.net), ozet.net < 0 ? "deger-hata" : "deger-iyi"],
    // Tahakkuk ayrı kutuda: gelire eklenseydi ciro, kasaya hiç girmemiş
    // borçla şişerdi.
    ["Bekleyen tahsilat", tutarYaz(ozet.tahakkuk), "deger-uyari"],
    ["Kayıt", `${ozet.kayitSayisi}`],
    ["İptal edilen", `${ozet.iptalSayisi}`],
  ]));

  const not = document.createElement("p");
  not.className = "alt";
  not.textContent =
    "Bütün sayılar üstteki arama ve tarih süzgecine göre. " +
    "İptal edilen kayıtlar listede kalır ama hiçbir toplama girmez.";
  kap.appendChild(not);

  kap.appendChild(bolumBasligi("Aylık seyir (son 6 ay)"));
  kap.appendChild(seyirTablosu(aylikSeyir(satirlar, Date.now(), 6)));

  kap.appendChild(bolumBasligi("Kategoriye göre"));
  // Gider kategorileri etiket için geçiyor: panelden girilen her gider eski
  // enum'da `OTHER` yazıyor, liste olmasa hepsi tek "Diğer" satırında
  // toplanırdı.
  const kategoriler = kategoriKirilimi(satirlar, ek.expense_categories);
  kap.appendChild(kategoriler.length === 0 ? bosSatir() : tabloYap(
    ["Kategori", "Tahsilat", "Gider", "Bekleyen"],
    kategoriler.map((s) => [
      s.etiket, tutarYaz(s.tahsilat), tutarYaz(s.gider), tutarYaz(s.tahakkuk),
    ]),
  ));

  kap.appendChild(bolumBasligi("Tahsilat yöntemi"));
  const yontemler = yontemKirilimi(satirlar);
  kap.appendChild(yontemler.length === 0 ? bosSatir() : tabloYap(
    ["Yöntem", "Tahsilat", "Pay"],
    yontemler.map((s) => [
      s.etiket, tutarYaz(s.tahsilat), `%${Math.round(s.oran * 100)}`,
    ]),
  ));

  kap.appendChild(bolumBasligi("Kayıtlar"));
  kap.appendChild(tabloYap(
    ["Tarih", "Tür", "Kategori", "Tutar", "Yöntem", "Durum", "Açıklama"],
    satirlar.map((k) => {
      const durum = kayitIptalDurumu(k, iptaller);
      return [
        tarihYaz(k.occurred_at_ms),
        defterTuruEtiketi(k.type),
        kategoriEtiketi(k.category),
        // İptal edilmiş satırın tutarı solgun: rozet tek başına yeterli değil,
        // gözün ilk gittiği yer tutarın kendisi.
        durum === "normal" ? tutarYaz(k.amount_minor)
          : soluk(tutarYaz(k.amount_minor)),
        FINANS_YONTEM_ETIKETLERI[k.payment_method] ?? k.payment_method,
        finansDurumRozeti(durum),
        k.description,
      ];
    }),
  ));

  return kap;
}

/** Defter türünün Türkçe karşılığı; ham `PAYMENT` kullanıcıya bir şey anlatmıyor. */
function defterTuruEtiketi(tur) {
  switch (tur) {
    case "PAYMENT": return "Tahsilat";
    case "EXPENSE": return "Gider";
    case "CHARGE": return "Tahakkuk";
    default: return tur ?? "—";
  }
}

/** İptal durumunun tablo hücresi; yaşayan kayıtta rozet yok, tire var. */
function finansDurumRozeti(durum) {
  if (durum === "iptal") return { rozet: "finans-iptal", metin: "İptal edildi" };
  if (durum === "ters") return { rozet: "finans-ters", metin: "İptal kaydı" };
  return "—";
}

/** Solgun metin düğümü — `tabloYap` hazır DOM düğümlerini olduğu gibi yerleştiriyor. */
function soluk(metin) {
  const span = document.createElement("span");
  span.className = "deger-soluk";
  span.textContent = metin;
  return span;
}

// ─── Güncelleme: uygulamanın yeni sürümünü yayınlama ────────────────────────
//
// Kararların tamamı `guncelleme.js`te (saf, sınanmış); burada yalnızca DOM var.
// Sözleşme ve gerekçeler: `docs/uzaktan-guncelleme.md`.

async function guncellemeYukle(ad) {
  const sonuc = await istemci.surumManifestiOku();
  if (ad !== aktifSekme) return;

  // Üç durum ve üçü AYRI gösteriliyor:
  //   tamam + okunabilir → yayındaki sürüm
  //   yok               → ilk yayın; hata DEĞİL
  //   hata / bozuk      → uyarı, ama form yine açılıyor
  //
  // Son durumda formu kapatmak yanlış olurdu: bozuk ya da okunamayan bir
  // manifest tam olarak yeni bir yayınla düzeliyor. Kapatmak, kurtarma yolunu
  // kapatmak demekti.
  let mevcut = null;
  let uyari = null;
  if (sonuc.tur === "tamam") {
    mevcut = manifestiOku(sonuc.metin);
    if (!mevcut) {
      uyari =
        "Yayındaki sürüm dosyası okunamadı (bozuk olabilir). Yeni bir yayın " +
        "bunu düzeltir.";
    }
  } else if (sonuc.tur === "hata") {
    uyari = `Yayındaki sürüm okunamadı: ${sonuc.mesaj}`;
  }

  const kap = document.createElement("div");
  kap.appendChild(yayindakiSurum(mevcut, uyari));
  kap.appendChild(bolumBasligi("Yeni sürüm yayınla"));
  kap.appendChild(yayinFormu(mevcut));
  $("icerik").appendChild(kap);
}

/** Yayında ne olduğunu gösteren kutular. */
function yayindakiSurum(mevcut, uyari) {
  const kok = document.createElement("div");

  if (uyari) {
    const p = document.createElement("p");
    p.className = "hata";
    p.textContent = uyari;
    kok.appendChild(p);
  }

  if (!mevcut) {
    const p = document.createElement("p");
    p.className = "alt";
    p.textContent =
      "Henüz hiçbir sürüm yayınlanmadı. İlk yayından sonra telefonlar " +
      "güncellemeyi kendileri görecek.";
    kok.appendChild(p);
    return kok;
  }

  const kutular = document.createElement("div");
  kutular.className = "kutular";

  const kutu = (etiket, deger, sinif = null) => {
    const k = document.createElement("div");
    k.className = "kutu";
    k.appendChild(document.createTextNode(etiket));
    const g = document.createElement("strong");
    g.textContent = deger;
    if (sinif) g.className = sinif;
    k.appendChild(g);
    return k;
  };

  kutular.appendChild(
    kutu("Yayındaki sürüm", `${mevcut.surumAdi ?? "?"} (${mevcut.surumKodu})`),
  );
  kutular.appendChild(kutu("Boyut", boyutMetni(mevcut.apkBoyut)));

  // Zorunlu asgari sürüm: `1` "kimse zorlanmıyor" demek ve o bilgiyi "1"
  // olarak göstermek anlamsız olurdu — kullanıcı `enAzSurumKodu`nun ne
  // olduğunu bilmek zorunda kalırdı.
  const zorunluMu = Number(mevcut.enAzSurumKodu) > 1;
  kutular.appendChild(
    kutu(
      "Zorunlu asgari",
      zorunluMu ? String(mevcut.enAzSurumKodu) : "yok",
      zorunluMu ? "deger-uyari" : "deger-soluk",
    ),
  );

  const zaman = Date.parse(mevcut.yayinZamani ?? "");
  kutular.appendChild(
    kutu(
      "Yayın",
      Number.isFinite(zaman) ? new Date(zaman).toLocaleDateString("tr-TR") : "—",
    ),
  );

  kok.appendChild(kutular);

  // Notlar ve commit tek satırda, soluk: teşhis bilgisi, ekranın konusu değil.
  const alt = document.createElement("p");
  alt.className = "alt";
  const parcalar = [];
  if (mevcut.notlar) parcalar.push(mevcut.notlar);
  if (mevcut.derlemeCommit) parcalar.push(`commit ${mevcut.derlemeCommit}`);
  if (mevcut.apkDosyaAdi) parcalar.push(mevcut.apkDosyaAdi);
  alt.textContent = parcalar.join(" · ");
  if (parcalar.length > 0) kok.appendChild(alt);

  return kok;
}

/** Yayınlama formu. */
function yayinFormu(mevcut) {
  const form = document.createElement("form");
  form.className = "gider-giris guncelleme-form";

  // ─── Neden bir uyarı metni var ────────────────────────────────────────────
  // Panelin başka hiçbir düğmesi bu kadar geniş etkili değil: buradan
  // yayınlanan dosya bütün personelin telefonuna gidiyor. Düğmenin yanında
  // "kaydet" demek, yaptığı işi olduğundan küçük göstermek olurdu.
  const uyari = document.createElement("p");
  uyari.className = "alt guncelleme-uyari";
  uyari.textContent =
    "Burada yayınlanan APK bütün personelin telefonuna gider. Dosyaları " +
    `Actions → "Dağıtım sürümü üret" yapıtından alın; iki dosya (APK ve ` +
    `${BILGI_ADI}) aynı yapıttan olmak zorunda.`;
  form.appendChild(uyari);

  const apkAlan = alanli("APK dosyası", "file");
  apkAlan.girdi.accept = ".apk,application/vnd.android.package-archive";
  const bilgiAlan = alanli(BILGI_ADI, "file");
  bilgiAlan.girdi.accept = ".json,application/json";
  form.append(apkAlan.kok, bilgiAlan.kok);

  const durum = document.createElement("p");
  durum.className = "alt guncelleme-durum";
  durum.textContent = "İki dosyayı da seçin.";

  const notlar = document.createElement("textarea");
  notlar.rows = 2;
  notlar.maxLength = NOTLAR_SINIRI;
  notlar.placeholder = "Sürüm notu — telefonda güncelleme ekranında görünür (boş olabilir)";

  const zorunlu = document.createElement("input");
  zorunlu.type = "checkbox";
  zorunlu.id = "guncelleme-zorunlu";
  const zorunluEtiket = document.createElement("label");
  zorunluEtiket.htmlFor = zorunlu.id;
  zorunluEtiket.textContent = "Bu sürümü zorunlu kıl — eski sürümler kullanılamaz";
  const zorunluSatir = document.createElement("div");
  zorunluSatir.className = "guncelleme-onay";
  zorunluSatir.append(zorunlu, zorunluEtiket);

  const zorunluAlt = document.createElement("p");
  zorunluAlt.className = "alt";
  zorunluAlt.textContent =
    "İşaretlenmezse asgari sürüm olduğu gibi kalır; kimse güncellemeye " +
    "zorlanmaz. İşaretlenirse bu sürümden eski istemciler uygulamayı " +
    "açamaz — sunucu şeması eski istemciyi kıracak hâle geldiğinde kullanın.";

  const dugme = document.createElement("button");
  dugme.type = "submit";
  dugme.textContent = "Yayınla";
  dugme.disabled = true;

  const gunluk = document.createElement("p");
  gunluk.className = "alt";
  gunluk.hidden = true;

  // `gider-giris-alt` KULLANILMIYOR: o sınıf yatay bir satır (gider formunda
  // düğme ve durum yazısı yan yana duruyor). Burada beş öğe var ve dikey
  // yığılmaları gerekiyor — yatay sınıfı kullanmak, not alanının 20 piksere
  // sıkışması demekti.
  const alt = document.createElement("div");
  alt.className = "guncelleme-alt";
  alt.append(notlar, zorunluSatir, zorunluAlt, dugme, gunluk);
  form.append(durum, alt);

  // ─── Durum ────────────────────────────────────────────────────────────────
  let dogrulanan = null;
  // Doğrulama ASENKRON (dosya okuma + özet hesabı) ve kullanıcı o sırada
  // dosyayı değiştirebiliyor. Sayaç olmadan eski turun sonucu yenisinin
  // üzerine yazardı: ekranda "doğrulandı" yazar, `dogrulanan` ise başka bir
  // dosyayı gösterirdi — ve yayınlanan şey o olurdu.
  let tur = 0;

  const durumYaz = (metin, iyiMi) => {
    durum.textContent = metin;
    durum.classList.toggle("deger-hata", iyiMi === false);
    durum.classList.toggle("deger-iyi", iyiMi === true);
  };

  async function dogrula() {
    const benim = ++tur;
    dogrulanan = null;
    dugme.disabled = true;

    const apkDosya = apkAlan.girdi.files?.[0];
    const bilgiDosya = bilgiAlan.girdi.files?.[0];
    if (!apkDosya || !bilgiDosya) return durumYaz("İki dosyayı da seçin.", null);

    const bilgi = apkBilgisiniDogrula(await bilgiDosya.text());
    if (benim !== tur) return;
    if (!bilgi.gecerli) return durumYaz(bilgi.mesaj, false);

    const yayin = yayinlanabilirMi(bilgi.bilgi, mevcut);
    if (!yayin.gecerli) return durumYaz(yayin.mesaj, false);

    durumYaz("APK'nın özeti hesaplanıyor…", null);
    const ozet = await ozetHesapla(await apkDosya.arrayBuffer());
    if (benim !== tur) return;

    const eslesme = apkDosyasiniDogrula(bilgi.bilgi, {
      ad: apkDosya.name,
      boyut: apkDosya.size,
      ozet,
    });
    if (!eslesme.gecerli) return durumYaz(eslesme.mesaj, false);

    dogrulanan = bilgi.bilgi;
    durumYaz(
      `${bilgi.bilgi.surumAdi} (sürüm kodu ${bilgi.bilgi.surumKodu}) · ` +
        `${boyutMetni(bilgi.bilgi.apkBoyut)} · özet ve imza doğrulandı`,
      true,
    );
    dugme.disabled = false;
  }

  apkAlan.girdi.addEventListener("change", dogrula);
  bilgiAlan.girdi.addEventListener("change", dogrula);

  form.addEventListener("submit", async (olay) => {
    olay.preventDefault();
    if (!dogrulanan) return;

    const apkDosya = apkAlan.girdi.files?.[0];
    if (!apkDosya) return;

    // Manifesti ÖNCE kurmak bilinçli: geçersizse (ör. çok uzun not) hiçbir
    // şey yüklenmemiş olur. Sonra kurulsaydı APK kovaya çıkmış, manifest
    // yazılmamış olurdu.
    const m = manifestKur(dogrulanan, {
      zorunlu: zorunlu.checked,
      notlar: notlar.value,
      mevcut,
    });
    if (!m.gecerli) return durumYaz(m.mesaj, false);

    dugme.disabled = true;
    gunluk.hidden = false;
    gunluk.classList.remove("deger-hata", "deger-iyi");
    const yaz = (metin) => {
      gunluk.textContent = metin;
    };
    const bitti = (metin, iyiMi) => {
      yaz(metin);
      gunluk.classList.toggle("deger-hata", iyiMi === false);
      gunluk.classList.toggle("deger-iyi", iyiMi === true);
      dugme.disabled = iyiMi === true;
    };

    // ─── SIRA: APK ÖNCE, manifest SONRA ──────────────────────────────────
    // Tersi olsaydı manifest yayınlandığı anda bütün telefonlar güncellemeyi
    // görür ve HENÜZ YÜKLENMEMİŞ bir dosyayı indirmeye çalışırdı. Yani
    // yayının yarısı, en kötü yarısı.
    //
    // Bu sırada yarıda kalmak zararsız: kovada hiçbir şeyin işaret etmediği
    // bir APK kalır, telefonlar onu hiç görmez ve yayın yeniden denenebilir.
    yaz(`${dogrulanan.apkDosyaAdi} yükleniyor (${boyutMetni(dogrulanan.apkBoyut)})…`);
    const apkSonuc = await istemci.surumDosyasiYukle({
      yol: dogrulanan.apkDosyaAdi,
      govde: apkDosya,
      icerikTuru: "application/vnd.android.package-archive",
      // Yayınlanmış bir APK'nın üzerine YAZILMAZ: o dosyayı o anda indiren
      // telefon yarısı eski yarısı yeni bir dosya alırdı.
      uzerineYaz: false,
      // Dosya adı sürüm taşıyor, yani içeriği asla değişmiyor — bir yıl
      // önbelleklenebilir. Telefonun APK'yı ikinci kez indirmesi gerekmiyor.
      onbellek: 31_536_000,
    });

    if (apkSonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (apkSonuc.tur === "var") {
      return bitti(
        `${dogrulanan.apkDosyaAdi} kovada zaten var. Aynı sürüm numarası ikinci ` +
          "kez yayınlanamaz; yeni bir sürüm numarasıyla derleyin.",
        false,
      );
    }
    if (apkSonuc.tur !== "tamam") {
      return bitti(apkSonuc.mesaj ?? "APK yüklenemedi.", false);
    }

    yaz(`APK yüklendi, ${MANIFEST_ADI} yazılıyor…`);
    const manifestSonuc = await istemci.surumDosyasiYukle({
      yol: MANIFEST_ADI,
      govde: JSON.stringify(m.manifest, null, 2),
      icerikTuru: "application/json",
      // Tek değişken işaretçi: her yayında üzerine yazılıyor.
      uzerineYaz: true,
      // Kısa önbellek: CDN'in manifesti bir saat tutması, telefonların
      // güncellemeyi bir saat geç görmesi demek.
      onbellek: 60,
    });

    if (manifestSonuc.tur === "oturumsuz") {
      hataYaz("giris-hata", "Oturumunuzun süresi doldu, tekrar giriş yapın.");
      return goster("giris");
    }
    if (manifestSonuc.tur !== "tamam") {
      return bitti(
        `APK yüklendi ama ${MANIFEST_ADI} yazılamadı: ` +
          `${manifestSonuc.mesaj ?? "bilinmeyen hata"}. Telefonlar bu sürümü ` +
          "HENÜZ görmüyor; yayınlamayı tekrar deneyebilirsiniz.",
        false,
      );
    }

    bitti(
      `${dogrulanan.surumAdi} yayınlandı. Telefonlar sonraki açılışta görecek.`,
      true,
    );
    // Üstteki "yayındaki sürüm" kutusu artık eski; sekmeyi yeniden yüklemek
    // onu sunucudan okunmuş hâliyle gösteriyor. Elle güncellemek, ekranda
    // yazanın sunucuda olandan ayrışabileceği bir yol açardı.
    setTimeout(() => {
      if (aktifSekme === "guncelleme") sekmeYukle("guncelleme");
    }, 1500);
  });

  return form;
}

function bolumBasligi(metin) {
  const h = document.createElement("h2");
  h.textContent = metin;
  return h;
}

function bosSatir(metin = "Bu aralıkta kayıt yok.") {
  const p = document.createElement("p");
  p.className = "alt";
  p.textContent = metin;
  return p;
}

/**
 * Aylık seyir — çubuklu bir tablo.
 *
 * Ayrı bir grafik düzeni değil, `tabloYap` üzerine kurulu: çubuk yalnızca bir
 * hücrenin içeriği. Böylece sayılar okunur kalıyor ve dar ekranda tablo
 * düzeninin kendisi devreye giriyor.
 *
 * Çubuklar tek başına bir şey ANLATMIYOR — tutarlar yanlarında yazılı olarak
 * duruyor. Yalnızca çubuk çizilseydi rakamlar üstüne gelmeden okunamazdı ve
 * dokunmatik ekranda "üstüne gelmek" diye bir şey yok.
 */
function seyirTablosu(aylar) {
  // Ölçek: en yüksek tahsilat ya da gider. Sıfıra bölmemek için en az 1.
  const enBuyuk = Math.max(1, ...aylar.flatMap((a) => [a.tahsilat, a.gider]));

  return tabloYap(
    ["Ay", "Seyir", "Tahsilat", "Gider", "Net"],
    aylar.map((a) => [
      a.etiket,
      cubukHucresi(a, enBuyuk),
      tutarYaz(a.tahsilat),
      tutarYaz(a.gider),
      a.net < 0 ? renkli(tutarYaz(a.net), "deger-hata") : renkli(tutarYaz(a.net), "deger-iyi"),
    ]),
  );
}

function cubukHucresi(ay, enBuyuk) {
  const kap = document.createElement("span");
  kap.className = "seyir-cubuklar";
  for (const [deger, sinif, etiket] of [
    [ay.tahsilat, "seyir-gelir", "Tahsilat"],
    [ay.gider, "seyir-gider", "Gider"],
  ]) {
    // Sıfır tutarda çubuk HİÇ çizilmiyor. Çubukların en küçük bir genişliği
    // var (çok küçük tutarlar görünmez olmasın diye) ve sıfır da o genişlikte
    // çizilseydi hareketsiz ay, küçük bir gider varmış gibi görünürdü.
    // Ayın boş olduğu zaten komşu hücrelerdeki "₺0,00" ile yazılı.
    if (deger <= 0) continue;

    const cubuk = document.createElement("span");
    cubuk.className = `seyir-cubuk ${sinif}`;
    cubuk.style.width = `${(deger / enBuyuk) * 100}%`;
    // Ekran okuyucu için: görsel uzunluk tek başına bilgi taşımıyor.
    cubuk.title = `${etiket}: ${tutarYaz(deger)}`;
    kap.appendChild(cubuk);
  }
  return kap;
}

function renkli(metin, sinif) {
  const span = document.createElement("span");
  span.className = sinif;
  span.textContent = metin;
  return span;
}

// ─── Açılış ─────────────────────────────────────────────────────────────────

if (!istemci.yapilandirildiMi) {
  goster("ayar-eksik");
} else {
  const oturum = istemci.oturumOku();
  // Süresi dolmuş oturumla panel açılsaydı her sekme 401 alır ve kullanıcı
  // sebebini anlamadan boş ekranlar görürdü.
  if (oturum && Date.now() < oturum.expires_at_ms) {
    paneliAc(oturum);
  } else {
    istemci.oturumSil();
    goster("giris");
  }
}
