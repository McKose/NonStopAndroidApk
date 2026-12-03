// Hangi rolün hangi sekmeyi göreceği.
//
// Bu tablo, uygulamadaki `AppDestination.visibleTo` kuralının **kopyası**
// (`shared/src/commonMain/kotlin/com/gymapp/data/access/RoleAccess.kt`).
// Kopya olması bir risk ve o risk bu projede bir kez gerçekleşti: aynı karar
// iki ekranda birbirinden habersiz duruyordu ve biri değişince kısıt gerçek bir
// kısıt olmaktan çıkmıştı.
//
// Bu yüzden kopya **sınanıyor**: `roller.test.js` Kotlin dosyasını okuyup
// buradaki tabloyla karşılaştırıyor. Kotlin tarafındaki kural değişirse panel
// testi düşüyor. Yani bu bir "umut edilen kopya" değil, kontrol edilen kopya.
//
// ### Bu bir güvenlik sınırı DEĞİL
// Sunucudaki okuma kuralları (migrasyon `0004`) salona bağlı **her** role bütün
// tabloları açıyor; rol yalnızca yazmayı kısıtlıyor. Buradaki gizleme arayüz
// kararı: eğitmenin işine yaramayan ve yanlış anlaşılması kolay bir ekranı
// yoluna koymamak. Paneli kandıran biri veriyi API'den yine okuyabilir — gerçek
// sınır yazma tarafında ve o sunucuda. Kotlin tarafındaki not da aynı şeyi
// söylüyor; ikisi aynı sebeple aynı kararı veriyor.

/**
 * Sekme → o sekmeyi görebilen roller.
 *
 * Anahtarlar panelin sekme adları, değerler Kotlin'deki `StaffRole` sabitleri.
 * Eşleme [SEKME_HEDEFI] üzerinden Kotlin'deki `AppDestination` adlarına bağlı.
 */
export const SEKME_ROLLERI = {
  ozet: ["ADMIN", "MANAGER", "TRAINER"],
  uyeler: ["ADMIN", "MANAGER", "TRAINER"],
  paketler: ["ADMIN", "MANAGER", "TRAINER"],
  randevular: ["ADMIN", "MANAGER", "TRAINER"],
  market: ["ADMIN", "MANAGER", "TRAINER"],
  satislar: ["ADMIN", "MANAGER", "TRAINER"],
  personel: ["ADMIN", "MANAGER", "TRAINER"],
  // Salonun tüm parası. Eğitmenin günlük işinde karşılığı yok ve tek ekranda
  // salonun tamamının cirosunu göstermek, göstermemekten çok soru doğuruyor.
  finans: ["ADMIN", "MANAGER"],

  // ─── Panele özgü bölümler ───────────────────────────────────────────────
  // Bu ikisinin uygulamada karşılığı YOK ve olması da gerekmiyor; ikisi de
  // web tarafına ait işler. Roller sunucudaki yazma kurallarıyla aynı seviyede
  // tutuluyor (migrasyon 0005: ADMIN + MANAGER) — panel sunucudan daha geniş
  // bir kapı açsaydı kullanıcı "kaydet" deyip sessizce reddedilirdi.
  duyurular: ["ADMIN", "MANAGER"],
  "uye-hesaplari": ["ADMIN", "MANAGER"],

  // ÜÇ ROLE DE AÇIK ve bu, sunucudaki OKUMA kuralıyla aynı seviye
  // (migrasyon `0010`: `tenant_id in (select user_gym_ids())`, yani salona
  // bağlı her rol). Eğitmene de açık olması bilinçli: talebi arayacak kişi
  // eğitmen olabilir ve listeyi görmeyen biri arayamaz.
  //
  // Bölüm şu an SALT OKUNUR. Durum değiştirme (arandı/kapandı) eklendiğinde
  // o denetimlerin yalnız ADMIN + MANAGER'a gösterilmesi gerekecek, çünkü
  // sunucudaki YAZMA kuralı onlara açık. Yukarıdaki not tam bu yüzden var:
  // panel sunucudan geniş bir kapı açarsa eğitmen "arandı" der ve sessizce
  // reddedilir.
  talepler: ["ADMIN", "MANAGER", "TRAINER"],

  // ADMIN + MANAGER, eğitmen YOK — ve `talepler`den tam bu noktada ayrılıyor.
  //
  // Sebebi sunucudaki kural: `0011` bu iki tabloda OKUMAYI da
  // `user_gym_ids_with_role(['ADMIN','MANAGER'])` ile sınırlıyor, çünkü
  // eğitmen finans ekranını hiç görmüyor (`RoleAccess.FINANCE.visibleTo`).
  // Depoda okuma normalde role göre bölünmüyor; bu bilinçli istisna ve
  // gerekçesi `supabase/README.md` → "Kim neyi yazabilir".
  //
  // Eğitmene gösterilseydi sekme BOŞ açılırdı: sunucu 0 satır döndürür,
  // panel "henüz kategori yok" der ve kullanıcı var olmayan bir arızayı
  // kovalardı.
  //
  // `TALEP_YAZMA_ROLLERI` gibi ayrı bir yazma kapısı BU SEKMEDE YOK ve bu da
  // bilinçli: burada görünürlük ile yazabilirlik AYNI küme. Ayrı bir sabit
  // eklemek, hiçbir şeyi ayırmayan bir dolaylılık olurdu.
  "gider-kategorileri": ["ADMIN", "MANAGER"],
  // Gider girişi finans işi; görünürlüğü `AppDestination.FINANCE` ile aynı.
  // Sunucu `ledger_entries`e eklemeyi üç role de açıyor (eğitmen uygulamada
  // satış kaydı yazıyor) ama panel daha dar: finans ekranı eğitmene kapalı ve
  // bu sekmenin ona görünmesi, kapalı bir ekranın yarısını açmak olurdu.
  "gider-girisi": ["ADMIN", "MANAGER"],

  // YALNIZCA ADMIN — duyurular/üye-hesapları gibi MANAGER'a da açılmadı.
  //
  // Bu bölüm kimin uygulamaya girebileceğine ve hangi yetkiyle gireceğine
  // karar veriyor; yetki verebilen kişi kendi yetkisini de yükseltebilir.
  // Sunucudaki Edge Function da tam olarak `ADMIN` istiyor (`personel-davet`).
  // Panel daha geniş bir kapı açsaydı müdür formu doldurur, "Davet et" der ve
  // sunucudan 403 alırdı — yapabileceği bir şey olmadan.
  "personel-erisim": ["ADMIN"],

  // YALNIZCA ADMIN — `personel-erisim` ile aynı seviye, aynı sebeple:
  // yapılan iş salon işletmesine değil, yazılımı dağıtmaya ait.
  //
  // Sunucudaki kural da tam olarak ADMIN istiyor (`0015` →
  // `uygulama_surumu_yazma`) ve `roller.test.js` ikisini karşılaştırıyor.
  // Panel MANAGER'a açsaydı müdür iki dosyayı seçer, "Yayınla" der ve
  // sunucudan 403 alırdı — yapabileceği bir şey olmadan.
  //
  // Daraltmanın asıl gerekçesi bedelin büyüklüğü: yanlış bir APK bütün
  // personelin telefonundaki uygulamayı — müdürün kendi telefonu dahil —
  // çalışmaz hâle getirebilir ve geri almanın tek yolu doğru APK'yı
  // yayınlayıp herkesin tekrar güncellemesini beklemek.
  guncelleme: ["ADMIN"],
};

/**
 * Uygulamada karşılığı olmayan bölümleri işaretler.
 *
 * [SEKME_HEDEFI] normalde her sekmeyi Kotlin'deki bir `AppDestination`a
 * bağlıyor ve test bu eşleşmeyi zorunlu tutuyor. Panele özgü bir bölüm o
 * kontrolden **gerekçesiyle** muaf tutuluyor: sessizce muaf tutmak, yarın
 * gerçekten unutulmuş bir eşleşmeyi de görünmez yapardı.
 */
export const PANEL_OZEL = "PANEL_OZEL";

/** Panele özgü her bölümün neden uygulamada karşılığı olmadığı. */
export const PANEL_OZEL_GEREKCE = {
  duyurular:
    "Herkese açık sitenin içeriği. Uygulama duyuru göstermiyor ve göstermesi " +
    "için sebep yok — bu bölüm siteyi besliyor.",
  "uye-hesaplari":
    "Üye kaydını bir Supabase hesabına bağlama. Uygulamada üye girişi diye bir " +
    "şey yok; bağ yalnızca web'deki üye alanı için anlamlı.",
  "personel-erisim":
    "Personele Auth hesabı açıp salon yetkisi verme. Uygulamada karşılığı yok " +
    "ve olmamalı: iş sunucudaki `service_role` anahtarıyla yapılıyor ve o " +
    "anahtar hiçbir istemciye — telefona da — konulamaz.",
  talepler:
    "Siteden gelen deneme dersi talepleri. Uygulamada karşılığı yok çünkü " +
    "kaynağı web: formu dolduran kişinin hesabı bile yok. Uygulamaya " +
    "eklenebilir ama ayrı bir karar; bugün talebi gören ve arayan kişi " +
    "panelin başında duruyor.",
  guncelleme:
    "Uygulamanın yeni sürümünü yayınlama. Uygulamada karşılığı olamaz: " +
    "yayınlanan şeyin kendisi uygulama. Telefondaki taraf yalnızca yayınlanmış " +
    "sürümü GÖRÜYOR ve kuruyor; yayınlama kararı ve dosyaları seçmek klavye, " +
    "geniş ekran ve CI yapıtına erişim isteyen bir iş.",
  "gider-kategorileri":
    "Gider kategorilerinin DÜZENLENDİĞİ yer. Listeyi kurmak ayda bir yapılan, " +
    "klavye ve geniş ekran isteyen bir iş, telefonda yapılacak bir şey değil. " +
    "Yani ayrı bir ekran değil, ayrı bir YER — ve bu, `uye-hesaplari` ile aynı " +
    "gerekçe. (Bu gerekçe önce 'uygulama bu listeyi gider girişinde kullanacak' " +
    "diyordu; salon sahibi 01.12.2026'da girişin de panelden yapılmasına karar " +
    "verdi, bkz. `gider-girisi`. Listeyi düzenlemenin panele ait olması o " +
    "karardan bağımsız ve değişmedi.)",
};

/**
 * Panel sekmesi → uygulamadaki `AppDestination` sabiti.
 *
 * Testin iki tarafı eşleştirebilmesi için gerekli. Adların birebir aynı olmasını
 * beklemek yerine eşleme açık yazılıyor: panelin sekme adları Türkçe ve
 * kullanıcıya görünüyor, Kotlin sabitleri ise kod adı.
 *
 * `satislar` bilinçli olarak `MARKET`e bağlı: satış market işinin parçası ve
 * uygulamada ayrı bir ekranı yok — market ekranının içinde. Panelde ayrı sekme
 * olması yalnızca liste uzunluğuyla ilgili bir gösterim kararı; görünürlük
 * kuralı market ile aynı olmalı, aksi hâlde panel uygulamanın vermediği bir
 * kararı vermiş olurdu.
 */
export const SEKME_HEDEFI = {
  ozet: "DASHBOARD",
  uyeler: "MEMBERS",
  paketler: "PACKAGES",
  randevular: "CALENDAR",
  market: "MARKET",
  satislar: "MARKET",
  personel: "PERSONNEL",
  finans: "FINANCE",

  // Gider girişi de FINANCE'a bağlı ve PANEL_OZEL DEĞİL: elle gider yazmak
  // uygulamanın finans alanının bir parçası (`LedgerRepository` zaten orada),
  // panelde ayrı sekme olması yalnızca bir gösterim kararı — `satislar`ın
  // `MARKET`e bağlanmasıyla birebir aynı gerekçe. PANEL_OZEL sayılsaydı panel,
  // uygulamanın vermediği bir görünürlük kararını kendi başına vermiş olurdu.
  "gider-girisi": "FINANCE",

  // Uygulamada karşılığı yok; gerekçeleri PANEL_OZEL_GEREKCE içinde.
  duyurular: PANEL_OZEL,
  "uye-hesaplari": PANEL_OZEL,
  "personel-erisim": PANEL_OZEL,
  talepler: PANEL_OZEL,
  "gider-kategorileri": PANEL_OZEL,
  guncelleme: PANEL_OZEL,
};

/**
 * `contact_requests` üzerinde DURUM DEĞİŞTİREBİLEN roller.
 *
 * Sekme görünürlüğünden AYRI tutuluyor ve bu ayrım bu dosyada ilk kez
 * gerekiyor. Sebebi somut: `talepler` sekmesini üç rol de görüyor (okuma
 * kuralı role bakmıyor, `0010`) ama YAZMA kuralı yalnız ADMIN + MANAGER'a
 * açık. İkisi tek listeye sıkıştırılamaz:
 *
 *   - Rolleri daraltmak eğitmenin listeyi TAMAMEN kaybetmesi demek, oysa
 *     talebi arayacak kişi eğitmen olabilir.
 *   - Daraltmamak ve düğmeyi herkese göstermek ise eğitmenin "Arandı"ya
 *     basıp sunucudan SESSİZCE reddedilmesi demek.
 *
 * Doğru olan üçüncü yol: sekme açık, düğme role bağlı. `talepYazabilir`
 * tam o kararı taşıyor ve `0010`daki yazma kuralıyla makineyle
 * karşılaştırılıyor (`roller.test.js`).
 */
export const TALEP_YAZMA_ROLLERI = ["ADMIN", "MANAGER"];

/** Bu rol talebin durumunu değiştirebilir mi? */
export function talepYazabilir(rol) {
  return TALEP_YAZMA_ROLLERI.includes(rol);
}

/** Bu rol bu sekmeyi görebilir mi? */
export function sekmeGorunur(sekme, rol) {
  const roller = SEKME_ROLLERI[sekme];
  // Tanımsız sekme **gizleniyor**, gösterilmiyor. Yeni bir sekme eklenip
  // buraya yazılmazsa sessizce herkese açılmasın: eksiklik görünür olsun.
  if (!roller) return false;
  return roller.includes(rol);
}

/** Bu rolün görebildiği sekmeler, tanımdaki sırayla. */
export function gorunurSekmeler(rol) {
  return Object.keys(SEKME_ROLLERI).filter((s) => sekmeGorunur(s, rol));
}
