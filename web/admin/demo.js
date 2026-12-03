// Kurulumsuz deneme verisi.
//
// Panele `?demo` ekleyerek açıldığında sunucuya hiç gidilmiyor; buradaki örnek
// satırlar gösteriliyor. Amaç, ekranı değerlendirmek için Supabase ayarı,
// hesap ve internet gerekmesin — küçük değişikliklerde bakıp geri bildirim
// vermek kolay olsun.
//
// Veri **sunucudan gelen biçimin aynısı**: snake_case kolonlar, kuruş cinsinden
// tutarlar, epoch ms tarihler, tombstone alanı. Farklı olsaydı demo ekranı
// gerçekte hiç görülmeyecek bir şeyi gösterirdi — ve ekranı ona göre
// ayarlamak, gerçek veride bozuk görünmesine yol açardı.

// Dosya kontrolü gerçek istemciden alınıyor, kopyalanmıyor: demoda kabul edilip
// gerçekte reddedilen (ya da tersi) bir dosya, demonun amacını bozardı.
import { gorselKontrol } from "./supabase.js";
// Demo manifestindeki imza parmak izi SABİTTEN geliyor, elle yazılmıyor:
// uymayan bir değer paneli "yanlış anahtarla imzalı" demeye iter ve demo
// ekranı kırık görünürdü.
import { BEKLENEN_IMZA } from "./guncelleme.js";

const SAAT = 60 * 60 * 1000;
const GUN = 24 * SAAT;
const simdi = Date.now();

/** Tutarlı bir kimlik üreteci; demo verisinin sabit kalması için. */
const kimlik = (onEk, n) => `${onEk}-demo-${n}`;

const UYELER = [
  ["Ayşe Yılmaz", "+905321112233", 12 * GUN, 8, 240000, "ACTIVE", "ayse@ornek.com"],
  ["Mehmet Kaya", "+905321112244", 45 * GUN, null, 480000, "ACTIVE", "mehmet@ornek.com"],
  ["Zeynep Demir", "+905321112255", 3 * GUN, 2, 180000, "ACTIVE", "zeynep@ornek.com"],
  ["Ali Şahin", "+905321112266", -8 * GUN, 0, 180000, "ACTIVE", null],
  ["Elif Arslan", "+905321112277", 20 * GUN, 10, 300000, "FROZEN", "elif@ornek.com"],
  ["Burak Öztürk", "+905321112288", 6 * GUN, 4, 240000, "ACTIVE", null],
  ["Selin Aydın", "+905321112299", -30 * GUN, 0, 150000, "ARCHIVED", "selin@ornek.com"],
].map(([ad, tel, bitisFark, kalan, odenen, durum, eposta], i) => ({
  id: kimlik("uye", i),
  tenant_id: "demo",
  full_name: ad,
  phone: tel,
  // Panel bu alanda arama yapıyor ve şemada var (`gym_members.email`), ama demo
  // verisi taşımıyordu: önizlemede e-posta aramasını denemek mümkün değildi.
  // Bir kısmı bilinçli olarak `null` — alan şemada isteğe bağlı ve arama boş
  // değerde çökmemeli.
  email: eposta,
  status: durum,
  end_date_ms: simdi + bitisFark,
  start_date_ms: simdi + bitisFark - 90 * GUN,
  remaining_sessions: kalan,
  price_paid_minor: odenen,
  payment_status: i % 3 === 0 ? "PENDING" : "PAID",
  created_at_ms: simdi - 120 * GUN,
  updated_at_ms: simdi - GUN,
  deleted_at_ms: null,
}));

const PAKETLER = [
  ["Aylık Fitness", "FITNESS", "INDIVIDUAL", 30, 12, 240000],
  ["Reformer 8 Ders", "REFORMER", "DUET", 60, 8, 480000],
  ["Sınırsız Abonman", "FITNESS", "INDIVIDUAL", 365, null, 1800000],
  ["Fonksiyonel Grup", "FUNCTIONAL", "GROUP", 30, 16, 180000],
].map(([ad, tur, kat, gun, seans, fiyat], i) => ({
  id: kimlik("paket", i),
  tenant_id: "demo",
  name: ad,
  type: tur,
  category: kat,
  validity_days: gun,
  session_count: seans,
  base_price_minor: fiyat,
  is_active: true,
  created_at_ms: simdi - 200 * GUN,
  updated_at_ms: simdi - 30 * GUN,
  deleted_at_ms: null,
}));

const RANDEVULAR = Array.from({ length: 8 }, (_, i) => ({
  id: kimlik("randevu", i),
  tenant_id: "demo",
  member_id: kimlik("uye", i % UYELER.length),
  staff_id: kimlik("personel", 0),
  training_type: ["FITNESS", "REFORMER", "FUNCTIONAL"][i % 3],
  start_time_ms: simdi - i * GUN,
  end_time_ms: simdi - i * GUN + 60 * 60 * 1000,
  state: ["COMPLETED", "COMPLETED", "SCHEDULED", "NO_SHOW"][i % 4],
  // Panel randevu notlarında arama yapıyor; alan şemada isteğe bağlı, o yüzden
  // bir kısmı bilinçli olarak `null` — arama boş değerde çökmemeli.
  notes: [null, "Sakatlık sonrası dönüş", null, "Haber vermeden gelmedi"][i % 4],
  session_value_minor: 20000,
  settled_at_ms: i % 4 < 2 ? simdi - i * GUN : null,
  created_at_ms: simdi - (i + 5) * GUN,
  updated_at_ms: simdi - i * GUN,
  deleted_at_ms: null,
}));

/**
 * Örnek defter.
 *
 * Birkaç aya YAYILMIŞ olması bilinçli: finans panosundaki aylık seyir tek aya
 * sıkışmış veriyle hiçbir şey göstermez ve grafiğin çalışıp çalışmadığı
 * anlaşılmaz. Aynı sebeple bir de **iptal edilmiş çift** var (son iki satır):
 * "İptal edildi / İptal kaydı" rozetleri ve iptal edilen tutarın toplamlara
 * girmemesi ancak böyle bir çiftle görülebiliyor.
 *
 * Yedinci sütun `terslenenSira`: dolu olduğunda satır bir ters kayıt ve değer,
 * iptal ettiği satırın bu dizideki sırası. Kimliği elle yazmak yerine sıradan
 * türetiliyor: kimlik biçimi (`kimlik()`) değişirse elle yazılmış bir dize
 * sessizce boşa düşer ve iptal çifti kopardı.
 */
const DEFTER = [
  ["PAYMENT", "MEMBERSHIP", 240000, "CASH", "Ayşe Yılmaz — aylık paket", 2],
  ["PAYMENT", "MARKET", 4500, "CARD", "Su + protein bar", 1],
  ["EXPENSE", "RENT", 1500000, "CARD", "Salon kirası", 5],
  ["PAYMENT", "MEMBERSHIP", 480000, "CARD", "Mehmet Kaya — reformer", 8],
  ["EXPENSE", "COMMISSION", 96000, "CASH", "Eğitmen hakedişi", 3],
  ["CHARGE", "MEMBERSHIP", 180000, "CASH", "Zeynep Demir — paket borcu", 10],

  // Önceki aylar: seyir grafiğinin karşılaştıracağı bir şey olsun. Aylardan
  // biri bilinçli olarak ZARARDA (kira + maaş aynı aya denk geliyor); grafiğin
  // eksi neti kırmızı gösterdiği ancak böyle görülüyor.
  ["PAYMENT", "MEMBERSHIP", 2620000, "CARD", "Geçen ay üyelikleri", 38],
  ["EXPENSE", "RENT", 1500000, "CARD", "Geçen ay kirası", 36],
  ["PAYMENT", "MEMBERSHIP", 150000, "MULTISPORT", "Multisport girişleri", 34],
  ["PAYMENT", "MEMBERSHIP", 1890000, "CASH", "İki ay önceki üyelikler", 68],
  ["EXPENSE", "SALARY", 900000, "CASH", "Eğitmen maaşı", 66],
  ["EXPENSE", "BILL", 320000, "CARD", "Elektrik + doğalgaz", 64],

  // İptal edilmiş çift: yanlış girilen bir tahsilat ve onu iptal eden kayıt.
  ["PAYMENT", "MEMBERSHIP", 300000, "CASH", "Hatalı kayıt — deneme üyesi", 12],
  ["PAYMENT", "MEMBERSHIP", 300000, "CASH", "İPTAL — hatalı kayıt silindi", 4, 12],
].map(([tur, kat, tutar, yontem, aciklama, gunOnce, terslenenSira], i) => ({
  id: kimlik("defter", i),
  tenant_id: "demo",
  type: tur,
  category: kat,
  amount_minor: tutar,
  payment_method: yontem,
  description: aciklama,
  occurred_at_ms: simdi - gunOnce * GUN,
  created_at_ms: simdi - gunOnce * GUN,
  reverses_id: terslenenSira == null ? null : kimlik("defter", terslenenSira),
}));

const URUNLER = [
  ["Su 0.5L", "DRINK", 1500],
  ["Protein Bar", "SNACK", 4500],
  ["Shaker", "EQUIPMENT", 12000],
  ["Havlu", "EQUIPMENT", 8000],
  ["İzotonik", "DRINK", 3000],
].map(([ad, kat, fiyat], i) => ({
  id: kimlik("urun", i),
  tenant_id: "demo",
  name: ad,
  category: kat,
  price_minor: fiyat,
  image_url: null,
  is_active: true,
  created_at_ms: simdi - 150 * GUN,
  updated_at_ms: simdi - 10 * GUN,
  deleted_at_ms: null,
}));

/**
 * Stok hareketleri: her ürün farklı bir duruma denk geliyor.
 *
 * Bilinçli olarak "hepsi bol" değil — ekranın tükenen, azalan ve **negatif**
 * durumları nasıl gösterdiği demo üzerinden görülebilsin. Negatif stok gerçek
 * bir veri sorunu (fazla satış ya da eksik alım kaydı) ve panelin onu gizlemek
 * yerine göstermesi bilinçli bir karar; demoda karşılığı olmasa o karar hiç
 * görünmezdi.
 *
 * `İzotonik`in hiç hareketi yok: hiç hareketi olmayan ürün sıfır sayılıyor.
 */
const STOK_HAREKETLERI = [
  ["urun-demo-0", 48, "PURCHASE", 20],
  ["urun-demo-0", -6, "SALE", 3],
  ["urun-demo-0", -2, "SALE", 1],
  ["urun-demo-1", 24, "PURCHASE", 30],
  ["urun-demo-1", -21, "SALE", 5],
  ["urun-demo-2", 6, "PURCHASE", 40],
  ["urun-demo-2", -6, "SALE", 2],
  ["urun-demo-3", 2, "PURCHASE", 60],
  ["urun-demo-3", -5, "SALE", 4],
].map(([urun, delta, sebep, gunOnce], i) => ({
  id: kimlik("stok", i),
  tenant_id: "demo",
  product_id: urun,
  quantity_delta: delta,
  reason: sebep,
  order_id: sebep === "SALE" ? kimlik("siparis", i % 4) : null,
  note: null,
  occurred_at_ms: simdi - gunOnce * GUN,
  created_at_ms: simdi - gunOnce * GUN,
}));

const SIPARISLER = [
  [0, 9000, 0, "CASH", "PAID", "POST_DELIVERY", 1],
  [1, 4500, 500, "CARD", "PAID", "POST_DELIVERY", 2],
  [2, 12000, 0, "CARD", "PENDING", "PRE_DELIVERY", 4],
  [null, 3000, 0, "CASH", "PAID", "POST_DELIVERY", 6],
].map(([uyeIndex, tutar, indirim, yontem, odeme, teslim, gunOnce], i) => ({
  id: kimlik("siparis", i),
  tenant_id: "demo",
  // Üyesiz satış gerçek bir durum: salona gelen misafir de ürün alıyor.
  member_id: uyeIndex === null ? null : kimlik("uye", uyeIndex),
  total_price_minor: tutar,
  discount_minor: indirim,
  final_price_minor: tutar - indirim,
  payment_method: yontem,
  payment_status: odeme,
  delivery_status: teslim,
  date_ms: simdi - gunOnce * GUN,
  notes: i === 2 ? "Sipariş edildi, gelince teslim" : null,
  created_at_ms: simdi - gunOnce * GUN,
  updated_at_ms: simdi - gunOnce * GUN,
  deleted_at_ms: null,
}));

// Son alan: Auth hesabı kimliği (`null` = hesabı yok).
//
// İkisi bağlı, ikisi değil — bilerek KARIŞIK. Hepsi bağlı olsaydı önizlemede
// "davet et" akışı hiç görünmezdi; hiçbiri bağlı olmasaydı "zaten erişimi var"
// hâli görünmezdi. Bölümün asıl işi bu iki durumu ayırt ettirmek.
const PERSONEL = [
  ["Cağatay Köse", "Salon sahibi", "ADMIN", "Merkez", 0, 0, "cagatay", "auth-demo-0"],
  ["Deniz Yıldız", "Müdür", "MANAGER", "Merkez", 500, 3500000, "deniz", "auth-demo-1"],
  ["Emre Tan", "Eğitmen", "TRAINER", "Merkez", 4000, 0, "emre", null],
  ["Naz Kılıç", "Reformer eğitmeni", "TRAINER", "Merkez", 3500, 1200000, "naz", null],
].map(([ad, unvan, rol, sube, hakedis, maas, takma, hesap], i) => ({
  id: kimlik("personel", i),
  tenant_id: "demo",
  full_name: ad,
  title: unvan,
  role: rol,
  branch: sube,
  commission_basis_points: hakedis,
  monthly_salary_minor: maas,
  phone: `+90532999${String(i).padStart(4, "0")}`,
  nickname: takma,
  auth_user_id: hesap,
  is_active: true,
  created_at_ms: simdi - 300 * GUN,
  updated_at_ms: simdi - 20 * GUN,
  deleted_at_ms: null,
}));

/**
 * Salon yetkileri — kimin uygulamaya girebildiği.
 *
 * `staff.auth_user_id` ile `gym_users` AYRI şeyler ve bu bölüm tam da farkı
 * göstermek için var: birincisi "bu personel hangi hesaba ait", ikincisi "o
 * hesap salona girebilir mi ve hangi yetkiyle". Demo verisinde ikisi tutarlı
 * tutuluyor, çünkü tutarsız hâli (hesabı bağlı ama yetkisi yok) gerçek bir
 * arıza ve önizlemede normalmiş gibi görünmemeli.
 *
 * `role` alanı `staff.role`u DEĞİL kendi değerini taşıyor; gerçek yetkiyi
 * belirleyen bu tablo.
 */
const YETKILER = [
  { user_id: "auth-demo-0", gym_id: "demo", role: "ADMIN" },
  { user_id: "auth-demo-1", gym_id: "demo", role: "MANAGER" },
];

const DUYURULAR = [
  ["Açık Ders: Reformer Tanışma", "Reformer pilatesi hiç denemediyseniz bu seans sizin için. Kontenjan sınırlı.", "EVENT", 3, 10, true],
  ["Yeni Üyelere %20", "Ağustos ayı boyunca ilk üyeliğinizde geçerli.", "AD", 0, 25, true],
  ["Salon Bakımı", "Cumartesi 09:00-12:00 arası fitness alanı kapalı olacak.", "NOTICE", 5, 6, false],
].map(([baslik, metin, tur, baslarGun, biterGun, yayinda], i) => ({
  id: kimlik("duyuru", i),
  tenant_id: "demo",
  title: baslik,
  body: metin,
  kind: tur,
  image_url: null,
  starts_at_ms: simdi + baslarGun * GUN,
  ends_at_ms: simdi + biterGun * GUN,
  is_published: yayinda,
  sort_order: i,
  created_at_ms: simdi - 5 * GUN,
  updated_at_ms: simdi - GUN,
  deleted_at_ms: null,
}));

// İki üyenin hesabı bağlı, kalanların değil: "Bağlı / Bağlı değil" ayrımı
// demoda da görünsün.
const UYE_HESAPLARI = [0, 2].map((uyeIndex) => ({
  member_id: kimlik("uye", uyeIndex),
  tenant_id: "demo",
  auth_user_id: `00000000-0000-0000-0000-00000000000${uyeIndex}`,
  linked_by: null,
  linked_at_ms: simdi - 20 * GUN,
}));

// Bekleyen kayıt istekleri. Biri üyelik kaydıyla telefonu TUTUYOR (eşleştirme
// önerisi görünsün), biri tutmuyor (personelin elle seçtiği hâl de görünsün).
const KAYIT_ISTEKLERI = [
  {
    auth_user_id: "00000000-0000-0000-0000-0000000000f1",
    tenant_id: "demo",
    full_name: UYELER[1].full_name,
    phone: UYELER[1].phone,
    email: UYELER[1].email,
    note: "Salı akşam grubundayım.",
    state: "PENDING",
    created_at_ms: simdi - 2 * GUN,
    updated_at_ms: simdi - 2 * GUN,
  },
  {
    auth_user_id: "00000000-0000-0000-0000-0000000000f2",
    tenant_id: "demo",
    full_name: "Yeni Başvuran",
    phone: "+905320000777",
    email: "yeni@ornek.test",
    note: null,
    state: "PENDING",
    created_at_ms: simdi - 4 * GUN,
    updated_at_ms: simdi - 4 * GUN,
  },
];

// Siteden gelen deneme dersi talepleri.
//
// Üçü birden var çünkü sekmenin anlatacağı şey DURUM AKIŞI: yeni gelen,
// aranmış ve kapanmış. Yalnız biri konsa önizleme rozetlerin üçünü de
// göstermez ve renk sırasının (uyarı → iyi → nötr) okunup okunmadığı
// anlaşılmazdı.
//
// Numaralar KANONİK biçimde (`+90` + 10 hane), çünkü gerçekte sunucu başka
// bir biçimi kabul etmiyor (`0010`, `iletisim-formu.js`). Demo gerçekte hiç
// görülmeyecek bir biçimi gösterirse, `tel:` bağlantısının doğruluğu
// önizlemeye bakarak doğrulanamaz.
//
// Biri e-postasız ve mesajsız: ikisi de isteğe bağlı ve "—" hâlinin de
// görünmesi gerekiyor.
const TALEPLER = [
  {
    id: "00000000-0000-0000-0000-0000000000c1",
    tenant_id: "demo",
    full_name: "Zeynep Kaya",
    phone: "+905320000111",
    email: "zeynep@ornek.test",
    message: "Reformer pilates denemek istiyorum, hafta içi akşam uygun.",
    source: "WEB",
    state: "NEW",
    staff_note: null,
    created_at_ms: simdi - 3 * SAAT,
    updated_at_ms: simdi - 3 * SAAT,
  },
  {
    id: "00000000-0000-0000-0000-0000000000c2",
    tenant_id: "demo",
    full_name: "Murat Demir",
    phone: "+905320000222",
    email: null,
    message: null,
    source: "WEB",
    state: "CONTACTED",
    staff_note: "Cumartesi 11.00 deneme dersine geliyor.",
    created_at_ms: simdi - 2 * GUN,
    updated_at_ms: simdi - GUN,
  },
  {
    id: "00000000-0000-0000-0000-0000000000c3",
    tenant_id: "demo",
    full_name: "Elif Şahin",
    phone: "+905320000333",
    email: "elif@ornek.test",
    message: "Fiyat bilgisi alabilir miyim?",
    source: "WEB",
    state: "CLOSED",
    staff_note: "Arandı, şimdilik düşünecek.",
    created_at_ms: simdi - 9 * GUN,
    updated_at_ms: simdi - 7 * GUN,
  },
];

// Gider kategorileri — önizlemenin GÖSTERMESİ GEREKEN dört hâl:
//
//   1. sistem kategorisi (çıkarma düğmesi YOK, yeniden adlandırma var),
//   2. alt kalemi olan normal kategori (çıkarma düğmesi engelli, sebebini
//      söylüyor),
//   3. BOŞ kategori (çıkarma düğmesi gerçekten çalışıyor),
//   4. arşivlenmiş kalem (listede GÖRÜNMEMELİ).
//
// Dördüncüsü olmadan önizleme, arşiv süzgecinin çalıştığını gösteremezdi —
// ve o süzgecin kırılması sessiz: çıkarılmış kalem listeye geri gelir.
const GIDER_KATEGORILERI = [
  {
    id: "gk-hakedis", tenant_id: "demo", name: "Hakediş",
    system_code: "COMMISSION", sort_order: 10,
    created_at_ms: simdi - 30 * GUN, updated_at_ms: simdi - 30 * GUN,
    deleted_at_ms: null,
  },
  {
    id: "gk-personel", tenant_id: "demo", name: "Personel ve yasal",
    system_code: null, sort_order: 20,
    created_at_ms: simdi - 30 * GUN, updated_at_ms: simdi - 30 * GUN,
    deleted_at_ms: null,
  },
  {
    id: "gk-pazarlama", tenant_id: "demo", name: "Pazarlama",
    system_code: null, sort_order: 30,
    created_at_ms: simdi - 30 * GUN, updated_at_ms: simdi - 30 * GUN,
    deleted_at_ms: null,
  },
];

const GIDER_KALEMLERI = [
  {
    id: "gi-maaslar", tenant_id: "demo", category_id: "gk-personel",
    name: "Maaşlar", sort_order: 10,
    created_at_ms: simdi - 30 * GUN, updated_at_ms: simdi - 30 * GUN,
    deleted_at_ms: null,
  },
  {
    id: "gi-musavir", tenant_id: "demo", category_id: "gk-personel",
    name: "Mali müşavir", sort_order: 20,
    created_at_ms: simdi - 30 * GUN, updated_at_ms: simdi - 30 * GUN,
    deleted_at_ms: null,
  },
  // Çıkarılmış: önizlemede görünmemeli.
  {
    id: "gi-eski", tenant_id: "demo", category_id: "gk-personel",
    name: "Eski danışmanlık", sort_order: 30,
    created_at_ms: simdi - 60 * GUN, updated_at_ms: simdi - 5 * GUN,
    deleted_at_ms: simdi - 5 * GUN,
  },
];

const TABLOLAR = {
  gym_members: UYELER,
  gym_packages: PAKETLER,
  appointments: RANDEVULAR,
  ledger_entries: DEFTER,
  products: URUNLER,
  stock_movements: STOK_HAREKETLERI,
  orders: SIPARISLER,
  staff: PERSONEL,
  gym_users: YETKILER,
  contact_requests: TALEPLER,
  announcements: DUYURULAR,
  member_accounts: UYE_HESAPLARI,
  member_link_requests: KAYIT_ISTEKLERI,
  expense_categories: GIDER_KATEGORILERI,
  expense_items: GIDER_KALEMLERI,
};

/**
 * `order` seçeneğini uygular — sunucunun yaptığının karşılığı.
 *
 * ### Neden gerekli
 * Demo bu seçeneği yok sayıyordu ve satırları dizideki sırayla döndürüyordu.
 * Sonuç, bu dosyanın başındaki kuralın ihlaliydi: demo ekranı gerçekte hiç
 * görülmeyecek bir şeyi gösteriyordu. Finans kayıtları önizlemede tarihe göre
 * karışık, gerçek panelde sıralı görünüyordu — ve sıralamanın bozuk olduğu bir
 * ekranı önizlemeye bakarak fark etmek imkânsızdı.
 *
 * Biçim PostgREST'inki: `"kolon.asc"` / `"kolon.desc"`, yön isteğe bağlı.
 * Sıralama kopya üzerinde: `TABLOLAR` sabit kalmalı, aksi hâlde bir sekmenin
 * açılışı başka bir sekmenin verisini kalıcı olarak yeniden dizerdi.
 */
function sirala(satirlar, order) {
  if (typeof order !== "string" || order === "") return satirlar;

  const [kolon, yon] = order.split(".");
  if (!kolon) return satirlar;
  const carpan = yon === "desc" ? -1 : 1;

  return [...satirlar].sort((a, b) => {
    const x = a?.[kolon];
    const y = b?.[kolon];
    // `null` her zaman sona: sunucu da `NULLS LAST` davranıyor ve boş bitiş
    // tarihli (süresiz) üyeler listenin başını kapatmamalı.
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    if (typeof x === "number" && typeof y === "number") return (x - y) * carpan;
    return String(x).localeCompare(String(y), "tr") * carpan;
  });
}

/**
 * Sunucu yerine örnek veri döndüren istemci.
 *
 * `SupabaseClient` ile **aynı yüzeyi** taşıyor; app.js hangisiyle çalıştığını
 * bilmiyor. Ayrı bir kod yolu olsaydı demo ekranı gerçek ekrandan sapabilir ve
 * demoda düzgün görünen bir şey gerçekte bozuk olabilirdi.
 */
export function demoIstemcisi() {
  // Demo **çıkış yapmış** başlıyor: giriş ekranı da değerlendirilecek şeyin
  // parçası. Doğrudan panele girseydi giriş ekranındaki alan adları, hata
  // mesajları ve düğme durumları hiç görülmezdi.
  let oturum = null;

  /**
   * Erişimi kaldırılan personel kimlikleri.
   *
   * Bu dosyadaki diğer yazmalar kalıcı DEĞİL ("kaydedildi" der, listeye
   * dokunmaz) ve gerekçesi geçerli: demo verisi sabit kalsın, ekranı
   * değerlendiren kişi her açtığında aynı şeyi görsün.
   *
   * Kaldırma bir istisna ve sebebi dosyanın başındaki daha güçlü kural:
   * demo, gerçekte olmayacak bir şeyi göstermemeli. Kalıcı olmasaydı ekran
   * KENDİ İÇİNDE çelişirdi — üstte "artık bu salonun verilerini göremiyor"
   * yazarken hemen altındaki satır "Erişimi var" derdi. Davette bu çelişki
   * yok (yeni satır eklenmiyor, var olan bir satır yalanlanmıyor).
   *
   * Kapsam istemci örneğine ait, `TABLOLAR`a değil: sayfayı yenilemek demoyu
   * baştaki hâline döndürüyor ve `TABLOLAR` sabit kalıyor.
   */
  const erisimiKaldirilanlar = new Set();

  /**
   * Kaldırılan erişimleri okunan satırlara yansıtır.
   *
   * Gerçek sunucunun yaptığı İKİ şeyin karşılığı ve ikisi de gerekli:
   *  - `staff.auth_user_id` boşalıyor → personel "Hesabı yok" görünüyor
   *  - `gym_users` satırı siliniyor → yetki sütunu boşalıyor
   *
   * Yalnızca biri yapılsaydı demo, gerçekte oluşmayan bir ara duruma düşerdi:
   * yalnızca ilki "hesabı yok ama yetkisi duruyor", yalnızca ikincisi ise
   * "hesabı var, yetkisi yok" gösterirdi — ki ikincisi panelde bir ARIZA
   * uyarısı bastırıyor ve kasıtlı bir kaldırmadan sonra o uyarı yanlış olurdu.
   *
   * Kopya üzerinde çalışıyor: `TABLOLAR` sabit kalmalı.
   */
  function kaldirmaUygula(tablo, satirlar) {
    if (erisimiKaldirilanlar.size === 0) return satirlar;

    if (tablo === "staff") {
      return satirlar.map((s) =>
        erisimiKaldirilanlar.has(s.id) ? { ...s, auth_user_id: null } : s,
      );
    }
    if (tablo === "gym_users") {
      const dusenHesaplar = new Set(
        PERSONEL.filter((p) => erisimiKaldirilanlar.has(p.id))
          .map((p) => p.auth_user_id),
      );
      return satirlar.filter((y) => !dusenHesaplar.has(y.user_id));
    }
    return satirlar;
  }

  const yeniOturum = (eposta) => ({
    access_token: "demo",
    expires_at_ms: Date.now() + 60 * 60 * 1000,
    email: eposta || "demo@nonstopstudio.tr",
    gym_id: "demo",
    gym_name: "NonStop Studio (demo)",
    role: "ADMIN",
    // Gerçek oturumda da var (`supabase.js`) ve burada bulunması ŞART:
    // "erişimi kaldır" düğmesi kişinin KENDİ satırında kapalı olmalı ve panel
    // bunu `user_id` karşılaştırarak anlıyor. Eksik olsaydı önizlemede o
    // koruma hiç görünmez, üstelik salon sahibinin kendi satırındaki düğme
    // açık görünürdü — yani demo, gerçekte olmayan bir şeyi gösterirdi.
    //
    // Değer `PERSONEL` listesindeki salon sahibinin `auth_user_id`si.
    user_id: "auth-demo-0",
  });

  return {
    yapilandirildiMi: true,

    oturumOku: () => oturum,
    oturumYaz: (yeni) => { oturum = yeni; },
    oturumSil: () => { oturum = null; },

    /** Demo modda şifre kontrolü yok; her deneme kabul ediliyor. */
    async girisYap(eposta) {
      oturum = yeniOturum(eposta);
      return { tur: "tamam", oturum };
    },

    async oku(tablo, secenekler = {}) {
      if (!oturum) return { tur: "oturumsuz" };
      // `kesildi` gerçek istemcideki alanın karşılığı ve demoda her zaman
      // `false`: örnek veri sınıra dayanmıyor. Alanın burada da bulunması
      // gerekiyor çünkü app.js iki istemciyi ayırt etmiyor; eksik olsaydı
      // `undefined` gelir ve stok sekmesi demoda gerçekte olmayan bir yoldan
      // geçerdi.
      return {
        tur: "tamam",
        satirlar: sirala(kaldirmaUygula(tablo, TABLOLAR[tablo] ?? []), secenekler.order),
        kesildi: false,
      };
    },

    /**
     * Demo modda yazma **kabul ediliyor ama kalıcı değil**.
     *
     * Gerçek istemciyle aynı yüzeyi taşıması şart: app.js hangisiyle
     * çalıştığını bilmiyor ve eksik bir yöntem demoda çökmeye yol açardı.
     *
     * Satır listeye eklenmiyor: demo verisi sabit kalmalı ki ekranı
     * değerlendiren kişi her açtığında aynı şeyi görsün. Formun çalıştığı,
     * "kaydedildi" mesajının görünmesinden anlaşılıyor.
     */
    /**
     * Demoda şifre değiştirme **denenebiliyor ama kalıcı değil**.
     *
     * Gerçek istemciyle aynı yüzeyi taşıması şart: app.js hangisiyle
     * çalıştığını bilmiyor ve eksik bir yöntem demoda çökmeye yol açardı.
     *
     * "Mevcut şifre" demo girişinde herhangi bir değer kabul edildiği için
     * burada da doğrulanmıyor; formun ve mesajların çalıştığı görülebiliyor.
     */
    async sifreDegistir() {
      if (!oturum) return { tur: "oturumsuz" };
      return { tur: "tamam" };
    },

    async yaz() {
      if (!oturum) return { tur: "oturumsuz" };
      return { tur: "tamam" };
    },

    /**
     * Demo modda yükleme yapılmıyor, sahte bir adres dönüyor.
     *
     * Gerçek istemcideki yöntemin karşılığı olması şart — app.js iki istemciyi
     * ayırt etmiyor ve eksik bir yöntem demoyu çökertirdi. Dönen adres
     * depodaki bir dosyaya değil, depoda **bulunmayan** bir yola işaret
     * ediyor: demo ekranını değerlendiren kişi görselin yüklenmediğini görsün,
     * yüklendiğini sanmasın.
     */
    /**
     * Demo modda davet **kabul ediliyor ama kalıcı değil**.
     *
     * Gerçek istemciyle aynı yüzeyi taşıması şart: app.js hangisiyle
     * çalıştığını bilmiyor ve eksik bir yöntem demoyu çökertirdi.
     *
     * Sahte bir geçici şifre dönüyor — ekranın en kritik parçası o kutu
     * (bir kez görünüyor, bir daha alınamıyor) ve önizlemeyi değerlendiren
     * kişinin onu görmesi gerekiyor. Şifre sabit değil, `crypto` ile
     * üretiliyor: sabit olsaydı ekran görüntüsü alan biri onu gerçek bir
     * şifre sanabilirdi.
     */
    async personelDavetEt({ personelId, yetki }) {
      if (!oturum) return { tur: "oturumsuz" };

      const kisi = PERSONEL.find((p) => p.id === personelId);
      const harfler = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
      const rastgele = Array.from(
        crypto.getRandomValues(new Uint8Array(14)),
        (b) => harfler[b % harfler.length],
      ).join("");

      return {
        tur: "tamam",
        yanit: {
          durum: "hesap_acildi",
          personel: kisi?.full_name ?? "Personel",
          yetki,
          gecici_sifre: rastgele,
        },
      };
    },

    /**
     * Demo modda erişim kaldırma **çalışıyor ve ekranda görünüyor**.
     *
     * Gerçek istemciyle aynı yüzeyi taşıması şart: app.js hangisiyle
     * çalıştığını bilmiyor ve eksik bir yöntem demoyu çökertirdi.
     *
     * Bu dosyadaki diğer yazmaların aksine sonucu listeye YANSIYOR; gerekçesi
     * `erisimiKaldirilanlar`ın başında. Kalıcılık sayfa yenilenene kadar.
     */
    async personelErisimKaldir({ personelId }) {
      if (!oturum) return { tur: "oturumsuz" };

      const kisi = PERSONEL.find((p) => p.id === personelId);
      // Zaten kaldırılmışsa gerçek sunucu da `zaten_yok` dönüyor; tekrar
      // çalıştırmanın hata olmaması akışın tasarım kararı.
      const vardi = Boolean(kisi?.auth_user_id) && !erisimiKaldirilanlar.has(personelId);
      if (kisi) erisimiKaldirilanlar.add(personelId);

      return {
        tur: "tamam",
        yanit: {
          durum: vardi ? "kaldirildi" : "zaten_yok",
          personel: kisi?.full_name ?? "Personel",
        },
      };
    },

    /**
     * Demo modda yayında bir sürüm GÖRÜNÜYOR, yayınlama ise yapılmıyor.
     *
     * Gerçek istemciyle aynı yüzeyi taşıması şart: app.js hangisiyle
     * çalıştığını bilmiyor ve eksik bir yöntem demoyu çökertirdi.
     *
     * `yok` yerine gerçek bir manifest dönüyor, çünkü ekranın
     * değerlendirilecek asıl parçası "yayında ne var" kutusu — boş dönseydi
     * önizlemeyi açan kişi ekranın yarısını hiç görmezdi. Değerler
     * `guncelleme.js`in sözleşmesine uyuyor; uymasaydı panel onları
     * "yayındaki manifest bozuk" diye gösterirdi ve demo kırık görünürdü.
     */
    async surumManifestiOku() {
      return {
        tur: "tamam",
        metin: JSON.stringify({
          bicim: 1,
          surumKodu: 10100,
          surumAdi: "1.1.0",
          apkDosyaAdi: "nonstop-1.1.0.apk",
          apkSha256: "de".repeat(32),
          apkBoyut: 20_815_432,
          imzaSha256: BEKLENEN_IMZA,
          derlemeCommit: "0000000",
          enAzSurumKodu: 1,
          notlar: "Gider kaydı kategoriye bağlandı.",
          yayinZamani: "2026-11-28T09:12:00.000Z",
        }),
      };
    },

    /**
     * Demo modda yükleme yapılmıyor ve bu AÇIKÇA söyleniyor.
     *
     * `tamam` dönmek daha "çalışıyor" görünürdü ama önizlemeyi değerlendiren
     * kişiye yayın yaptığını sandırırdı — ve bu bölümde o yanlış izlenim
     * ötekilerden pahalı: gerçekte yayın olmadığı ancak telefonlar
     * güncellemeyi görmeyince anlaşılır.
     */
    async surumDosyasiYukle() {
      if (!oturum) return { tur: "oturumsuz" };
      return {
        tur: "hata",
        mesaj: "Demo modda sürüm yayınlanmıyor — bu ekran yalnızca önizleme.",
      };
    },

    async dosyaYukle(dosya) {
      if (!oturum) return { tur: "oturumsuz" };
      const hata = gorselKontrol(dosya);
      if (hata) return { tur: "hata", mesaj: hata };
      return { tur: "tamam", adres: `https://ornek.test/demo/${encodeURIComponent(dosya.name)}` };
    },
  };
}

/** Adres çubuğunda `?demo` var mı. */
export function demoMu() {
  return new URLSearchParams(globalThis.location?.search ?? "").has("demo");
}
