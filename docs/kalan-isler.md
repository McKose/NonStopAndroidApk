# Kalan işler

Projenin açık uçlarının **tek dizini**. Üç yüzey (Android uygulaması, web
sitesi, sunucu) ve birkaç belgeye dağılmış maddeleri bir arada görmek için.

Burası **dizin, kaynak değil**. Her maddenin gerekçesi ve ayrıntısı kendi
belgesinde duruyor; burada yalnızca tek satırlık durum ve nereye bakılacağı
var. Ayrıntıyı buraya kopyalamak, aynı bilginin iki yerde ayrışması demek
olurdu — bu depoda tam olarak o yaşandı: üç ayrı madde kapandığı hâlde
belgelerde "yapılacak" görünmeye devam etti (`0006` migrasyonu, Room şema
dosyaları, salon fotoğrafı).

Sapma ters yönde de oldu: `SUPABASE_TENANT_ID` "bekliyor" diye listeleniyordu
ama **tanımlıymış**. Bu daha sinsi bir hata — eksik sanılan bir ayar, aslında
çalışan bir akışı "zaten bozuk" sandırıyor. Bir maddenin durumu belgeden
değil, kaynağından doğrulanmalı.

Son gözden geçirme: 3 Aralık 2026, `master`.

---

## Devam eden: uzaktan güncelleme (salon sahibinin isteği, 03.12.2026)

Bugün bir düzeltme dağıtmak her telefona USB ile kurulum demek. Uygulama
sürümünü kendisi kontrol edip indirsin diye kurulan yapı:
[`uzaktan-guncelleme.md`](uzaktan-guncelleme.md) — sözleşme, imza kısıtı ve
güvenlik bedeli orada yazılı.

| Aşama | Durum |
|---|---|
| `uygulama-surumu` kovası ve kuralları (`0015`) | ✅ canlıda |
| Sürümlü `dagitim` APK'sı üreten iş akışı | ⏳ |
| Panelin yayınlama sekmesi (ADMIN) | ⏳ |
| Uygulamanın sürüm kontrolü (`:shared`) | ⏳ |
| İndirme + kurulum ve zorunlu sürüm kapısı (`:app`) | ⏳ |
| İmza döndürmesi (gerçek yayın anahtarına geçiş) | ❌ bu işten sonra |

---

## Tamamlandı: gider kategorileri (ana kategori + alt kalem)

Dört adımın dördü de bitti. Bölüm **dizinde kalıyor** çünkü burası projenin
tek dizini ve biten bir işin kaydı, yapılmamış bir işin kaydı kadar değerli:
bu belgenin başında yazılı olan hata (kapanan maddelerin "yapılacak"
görünmeye devam etmesi) tam da bunun tersiydi. Bir sonraki okuyan, gider
akışının bugün nereden nereye gittiğini buradan görüyor.

Salon sahibinin isteği (09.11.2026): sabit gider listesi **eklenebilir
çıkarılabilir** olmalı — "ileride pazarlama alanında ya da dış hizmet alanında
ek bir gider kalemi çıkabilir". Yani kategoriler kod değil **veri**.

| Adım | Ne | Durum |
|---|---|---|
| 1 | `expense_categories` + `expense_items` tabloları, erişim kuralları, testler | **yapıldı**, canlıya uygulandı |
| 2 | Panelde yönetim ekranı: ekle / yeniden adlandır / çıkar | **yapıldı** |
| 3a | `ledger_entries` kolonları + uygulama tarafı eşitliği | **yapıldı**, canlıya uygulandı |
| 3b | Panelde gider girişi formu + raporun yeni kategoriye göre kırılması | **yapıldı**, yayında |

**İSTEK KARŞILANDI.** Salon sahibi listeyi bugün panelden düzenleyebiliyor:
**Gider Kategorileri** sekmesi (Finans'ın yanında, ADMIN + MANAGER). Canlıda
11 ana kategori, 24 alt kalem duruyor — verdiği listenin tamamı. Üçü sistem
kategorisi (Üyelik, Market, Hakediş): silinemiyor çünkü kodun yazdığı kayıtlar
oraya gidiyor, adları değiştirilebiliyor. Gerekçeler `supabase/README.md` →
"Gider kategorileri".

**Giriş de PANELDEN** (salon sahibinin kararı, 01.12.2026). Soru "ayda bir
girilen 25 sabit gideri kim nereden yazacak" diye sorulmuştu; telefondan
yazılacak olsaydı iş tabloların senkronizasyona girmesi olurdu. Panelden
yazılması `kararlar.md` → "Panelin finans bölümü rapor, kayıt dökümü değil"
kararını daraltıyor: rapor hâlâ rapor, ama sabit gider girişi istisna.

**3a yapıldı** (`0012`): `ledger_entries`e `category_id` ve `expense_item_id`
geldi, ikisi de `null` kabul ediyor. Yanında iki kısıt: boş açıklama
reddediliyor ve alt kalem varsa ana kategori zorunlu. Gerekçeler
`supabase/README.md` → "Gider kategorileri".

**3a ile 3b'nin ayrılmasının sebebi teknik:** `RowPayloadColumnsTest`
gönderilen JSON'un sunucu kolonlarıyla birebir eşit olmasını istiyor, yani
`ledger_entries`e kolon eklendiği an Kotlin tarafı (payload, Room varlığı,
ayrıştırıcı, şema sürümü) aynı commit'te değişmek zorunda. Kotlin bu ortamda
derlenemiyor (Android eklentisi Google'ın Maven deposundan çözülemiyor, ağ
izni yok) — tek derleyici CI. O yüzden kolonlar ve Kotlin eşitliği tek başına
yeşile alınıyor, panel formu temiz zemine kuruluyor.

**3b yapıldı:** **Gider Girişi** sekmesi (Finans ile Gider Kategorileri
arasında, ADMIN + MANAGER). Tarih, iki seviyeli seçim, tutar, açıklama ve
yöntem; altında son girilenlerin dökümü. Form yazdıktan sonra kapanmıyor —
ayda 25 satır giriliyor ve tarih/kategori/yöntem seçimini her satırda
sıfırlamak işin yarısını gereksiz kılardı.

Finans raporu da `category_id`ye göre kırılıyor; boş olan satırlarda eski
`category` enum'ı kullanılmaya devam ediyor, çünkü mevcut kayıtların tek
etiketi o. Çıkarılmış kategori raporda "(çıkarılmış)" diye işaretleniyor.

Sekme `PANEL_OZEL` **değil**, `FINANCE`a bağlı: elle gider yazmak
uygulamanın finans alanının parçası ve panelde ayrı sekme olması yalnızca
bir gösterim kararı (`satislar` → `MARKET` ile aynı gerekçe). Böylece
görünürlüğü Kotlin'deki `RoleAccess` ile makineyle karşılaştırılıyor.

---

## Panelden açılacak tek ayar (ve o da ücretli plana bağlı)

Salon sahibinin kararı (08.11.2026): **geri kalan her şey plandan çıktı**
(aşağıdaki bölüm). 09.11.2026'da bir madde daha karara bağlandı, aşağıda.

| # | Ne | Neyi açar | Plan |
|---|---|---|---|
| 1 | **Prevent use of leaked passwords** (Supabase paneli → Authentication → Sign In / Providers → Email) | Sızmış şifreleri eler | **Pro ve üstü**; ücretsiz planda görünmez |

**Neden var:** personel şifresini kendisi değiştirebiliyor ve en olası zayıf
şifre, kişinin başka bir sitede zaten kullandığı şifre. Supabase bunu
HaveIBeenPwned listesine karşı denetliyor. **Canlıda ölçüldü (08.11.2026):
kapalı** — proje danışmanı `auth_leaked_password_protection` uyarısını hâlâ
veriyor. Ücretsiz plandaysan seçenek görünmez, yani bu madde fiilen kapalı ve
**planda yapılacak iş kalmıyor.**

### En az şifre uzunluğu: OLDUĞU GİBİ KALIYOR (karar, 09.11.2026)

Bu madde listenin başındaydı ("sunucuyu istemciyle aynı kurala getirir") ve
**plandan çıktı.** Karar, kodda izlenen bir ölçümle verildi — insanın şifre
seçtiği her yol tarandı:

| Yol | Şifreyi kim seçiyor | Kaç karakter |
|---|---|---|
| Personel hesabı açılışı (`personel-davet`) | kimse — sunucu üretiyor | **14**, kriptografik rastgele |
| Şifre değiştirme (uygulama + panel) | personel | **en az 8**, istemci dayatıyor |
| Personelin kendi kaydı | **yok** | — |
| Web'den üye kaydı (`web/uye/index.html`) | üye | **en az 6** (`minlength="6"`); akış kapalı |

**Personel tarafında** 8'in altına düşebilecek tek kişi, uygulamayı ve paneli
atlayıp Auth API'sine kendi jetonuyla istek atan personel — kendi hesabını
kendi eliyle zayıflatan kişi.

**Üye tarafında durum farklı.** Kayıt 31.10.2026'da kapatıldı ama o güne kadar
açıktı ve form 6 karakter kabul ediyordu; canlıdaki **2 üye hesabı** o
dönemden. Yani 6–7 karakterlik bir üye şifresi mevcut olabilir.
**Sunucu minimumunu 8 yapmak bunu düzeltmezdi** — minimum geriye dönük
çalışmıyor, var olan şifre olduğu gibi kalıyor. Yani kararın o hesaplar için
bedeli yok.

Etkisi olan şey sunucu ayarı değil, **formun kendisi**: `minlength="6"`.
`KAYIT_ACIK` bir gün açılırsa 6'dan insan şifresi girilen canlı bir yol
doğar — ve bu, depodaki "istemci şifre kuralları uygulamayla aynı" kuralına
aykırı (panel 8, uygulama 8, üye formu 6).

> **RAFA KALDIRILDI (salon sahibinin talimatı, 02.12.2026):** "şifre
> sınırlarıyla uğraşma, ben ikinci bir emir verene kadar bu üye kayıt şifresi
> olayını rafa kaldır."
>
> Madde **kapatılmadı, ertelendi**: `minlength="6"` olduğu yerde duruyor ve
> yukarıdaki ölçüm hâlâ geçerli. Silinmemesinin sebebi `KAYIT_ACIK`: bugün
> kapalı olduğu için zararsız, ama kayıt yeniden açıldığında bu satır
> karşılanması gereken bir koşula dönüşüyor. O gün bakılacak yer burası.
>
> Salon sahibi açıkça istemedikçe bu madde gündeme **getirilmiyor** — yeniden
> sorulması da "uğraşma" talimatına aykırı olurdu.

Bu belge daha önce yalnızca "istemci kontrolü atlanırsa 7 karakterli şifre
geçer" diyordu; doğru ama eksikti. Tam ölçüm: `supabase/README.md` →
"Panelden açılabilecek ayarlar".

> **Aynı ekrandaki üçüncü ayarı AÇMA:** *Require current password when
> changing password*. Doğru fikir ama açıldığında `PUT /auth/v1/user` isteği
> gövdesinde `current_password` bekliyor; uygulama ve panel bunu göndermiyor,
> yani **şifre değiştirme akışının tamamı kırılır.** Aynı korumayı bugün
> istemci sağlıyor. Ayrıntı: `supabase/README.md` → "Panelden açılabilecek
> ayarlar".

Panelde ayrıca **4 adet "Signed-In Users Can Execute SECURITY DEFINER
Function"** uyarısı göreceksin. Bunlar yeni iş değil, **bilinçli**: o dört
fonksiyon satır bazlı güvenlik kurallarının içinde çağrılıyor, yani
`authenticated` rolünün onları çalıştırabilmesi zorunlu. `anon` erişimi
`0009` ile kapatıldı. Gerekçe `supabase/README.md`de.

---

## Plan dışı — ertelendi (salon sahibinin kararı, 08.11.2026)

> "diğer kalanlar acil değil şimdilik bunları iş planından çıkart"

Aşağıdakiler **kapanmadı, plandan çıktı.** Aradaki fark önemli: hiçbiri
"yarım kalmış iş" değil ve yeniden ele alınması **yeni bir karar**
gerektiriyor. Gerekçeleri ve ölçümleri kendi belgelerinde **silinmedi**,
çünkü yeniden açılırsa işin yarısı o analiz.

| Ne | Nerede duruyor |
|---|---|
| **KVKK aydınlatma metni için bilgiler** (ticari unvan, adres, saklama süresi) | `docs/site-plani-kalanlar.md` md. 1 |
| **MX kaydı** (Turhost panelinde) — kurumsal e-posta | `docs/site-yonetimi.md` → "E-posta" |
| **Karşılama videosu** (`kahraman.mp4`) — dosyayı sen veriyorsun | `web/varliklar/BENIOKU.md` |
| Web sitesinin kalan altı maddesi (künye, arama motoru kayıtları, içerik bölümleri, **video**, ölçüm, görsel ağırlığı) | `docs/site-plani-kalanlar.md` |

Listedeki **video iki satırda görünüyor ve bu bir kopya değil**: aynı işin iki
yarısı. Dosyayı salon veriyor (üçüncü satır), siteye bağlamak kod işi
(dördüncü satırın içindeki "video"). Dosya gelmeden kod yarısının yapılacak
bir şeyi yok.
| Sunucunun üç maddesi (personel silme, iOS oturumu, `MigrationTestHelper`) | `supabase/README.md` → "Henüz yapılmadı" |

**Bu notun sebebi:** karar salon sahibinin, ama "acil değil" her madde için
"bedelsiz" demiyordu. İkisi işaretlenmişti; ikincisi bu arada yapıldı.

- **KVKK.** Canlıda ölçüldü (04.11.2026): **girilmiş 1 sağlık beyanı** var ve
  aydınlatma metni yok. Beyan formunda açık rıza kutusu var ama açık rıza
  aydınlatmanın yerini tutmuyor. Yani bu, ileride doğabilecek bir risk değil,
  bir kez olmuş bir veri toplama.
- **`anon` rolünün tablo yetkileri — 02.12.2026'da YAPILDI, bu listeden
  çıktı.** Ölçüm belgede yazandan bir adım öteye gitti: `anon`un `TRUNCATE`
  yetkisi de vardı ve `TRUNCATE` satır bazlı güvenliğe **tabi değil**, yani
  "koruma RLS'te duruyor" cümlesi onun için hiç geçerli değildi. `0013` hem
  mevcut tabloları daralttı hem de kökü kapattı (varsayılan yetkilerden
  `anon` çıkarıldı), böylece aynı hatanın altıncı kez yapılması yapısal
  olarak imkânsız. Ayrıntı: `supabase/README.md` → "Yapıldı: `anon`
  yetkileri".

Ötekiler (MX, video, künye, arama motoru, içerik, ölçüm, görsel ağırlığı,
personel silme, iOS, `MigrationTestHelper`) gerçekten bedelsiz bekliyor.

**Daha önce bu listeden çıkanlar** (kayıt olarak duruyor): **yayın anahtarı +
4 gizli anahtar** — uygulama mağazada yayınlanmayacağı için *gereksizleşti*
(04.11.2026, `docs/kararlar.md` → "Mağazada yayınlanmayacak").
**`SUPABASE_TENANT_ID`** — zaten tanımlıydı, "bekliyor" diye listelenmesi
yanlıştı.

---

## Android uygulaması

**Kodda açık iş yok.** 13 ekranın 13'ünün de görüntü testi var, `TODO`/`FIXME`
yok, CI `master`ta yeşil.

**Dağıtımda var:** uzaktan güncelleme yapılıyor — yukarıdaki "Devam eden"
bölümüne bakın. Bu satır önceden "ne kodda ne dağıtımda açık iş yok" diyordu
ve o, dağıtımın *çalıştığı* anlamında doğruydu: uygulama **mağazada
yayınlanmayacak** (karar, 04.11.2026) ve kurulabilir APK her koşuda üretiliyor
— 90 gün saklanıyor, indirme bağlantısı koşu özetinin başında, kurulumu
`docs/deneme.md` md. 2'de. Eksik olan şey başkaydı ve bu belgede hiç
yazılmamıştı: o APK'nın her telefona **elden** kurulması gerekiyor.

Dağıtılan APK `dagitim` yapı tipinden geliyor ve hata ayıklamaya **kapalı**
(05.11.2026). Önceden `debug` yapısı dağıtılıyordu; o `debuggable` olduğu için
telefona fiziksel erişimi olan biri üye verisini okuyabiliyordu. Her koşu bunu
APK'nın içinden doğruluyor. Gerekçe: `docs/kararlar.md` → "Dağıtım yapısı hata
ayıklamaya kapalı".

Bir uyarı: "imzasız APK" diye bir dağıtım yolu **yok**. Android imzası
olmayan bir paketi kurmuyor (`INSTALL_PARSE_FAILED_NO_CERTIFICATES`), yani
`:app:assembleRelease`in anahtar yokken ürettiği `app-release-unsigned.apk`
telefona kurulamaz. Mağazasız dağıtımın doğru karşılığı hata ayıklama
anahtarıyla imzalı APK ve zaten üretilen o.

Yalnızca panelde olan üç bölüm (Duyurular, Üye Hesapları, Personel Erişimi)
eksik değil, **bilinçli kapsam kararı** — gerekçesi `docs/site-yonetimi.md`
"Faz 5" ve `supabase/README.md`.

## Web sitesi

**Web'den üye kaydı KAPALI** (bilinçli karar) ve bu **canlıda yayında**:
`nonstopstudio.tr` 31.10.2026'da `e6a0d8d` ile güncellendi. Üye alanına giriş
çalışıyor; kapanan tek şey ziyaretçinin kendi kendine hesap açması. Geri
açmak `web/uye/kayit.js` içindeki `KAYIT_ACIK` değerini `true` yapmak;
ayrıntı `docs/site-yonetimi.md` → "3b. Üye kayıtları".

**Sitede planda duran iş kalmadı** (08.11.2026 kararı). Sekiz madde
`docs/site-plani-kalanlar.md` içinde duruyor ama hepsi **plan dışı**; liste
bir kuyruk değil, yeniden açılırsa okunacak bir kayıt. İlk ikisinin durumu
burada, çünkü ikisi de "yapılacak iş" değil birer karar:

1. **KVKK aydınlatma metni** — **ertelendi** (salon sahibinin kararı,
   04.11.2026, 08.11.2026'da yeniden onaylandı) ama **kapanmadı**.
   Gerekçe "web'den üyelik almayacağız" idi;
   o gerekçe kayıt formu için doğru, bu madde için değil. Sağlık verisini
   toplayan yer kayıt formu DEĞİL, giriş yapmış üyenin panosundaki beyan
   formu — ve orası açık. Canlıda ölçüldü (04.11.2026): 2 bağlı hesap ve
   **girilmiş 1 sağlık beyanı**. Formda açık rıza var ama aydınlatma yok;
   açık rıza onun yerini tutmuyor.
2. **İletişim / deneme dersi formu** — **yapıldı**, ama canlıya açılması
   1. maddeye bağlı. Form `contact_requests` tablosuna `iletisim-istegi`
   Edge Function'ı üzerinden yazıyor; tabloya doğrudan `anon` yazma yetkisi
   verilmedi (gerekçe `0010`da). Panel ekranı da **yapıldı** (Talepler
   sekmesi: liste, tıkla-ara, durum değiştirme).

   **Form KAPALI KALACAK — salon sahibinin kararı (04.11.2026).** Bekleyen
   bir iş değil; açılması yeni bir karar gerektiriyor. Açmak tek satır
   (`FORM_ACIK`) ve o gün zincirin tamamı hazır.

**WhatsApp ile temas kapandı** (02.11.2026) ve **canlıda yayında**:
iletişim bölümünde kutu, sayfanın her yerinde sabit düğme, hazır mesajı
deneme dersini soruyor. `nonstopstudio.tr` `cea85a6` ile güncellendi —
yayın günlüğünden doğrulandı (`index.html` ve `site.css` paketlendi,
`Özel alan adı etkin`).

**Lighthouse hedefi kapandı** (02.11.2026): plan mobil performans ≥ 90,
SEO ≥ 95, erişilebilirlik ≥ 90 istiyordu; ölçüldü ve üçü de karşılandı
(91–92 / 100 / 100 / 100). Erişilebilirliği 95'te tutan kontrast ihlali de
düzeltildi. Yerine daha dar bir madde girdi: **görsel ağırlığı** —
`reformer.jpg`ın %70'i boşa gidiyor ve LCP 3.5 s'nin sebebi o.

Kalan altı madde (künye, arama motoru kayıtları, içerik bölümleri, video,
ölçüm, görsel ağırlığı) **plan dışı**.

## Sunucu

Planda duran iş yok. Supabase panelindeki **sızmış şifre koruması** (en üstteki
bölüm) sunucu tarafı ama kod işi değil ve ücretli plana bağlı; en az şifre
uzunluğu ise karara bağlandı, olduğu gibi kalıyor.

Dört madde `supabase/README.md` → "Henüz yapılmadı" içinde duruyor ve hepsi
**plan dışı** (08.11.2026). Yalnızca ilki bedelsiz değil:

- **`anon` rolünün tablo yetkileri belgelenen niyetten geniş.** `0005`
  "yalnızca duyurular" diyor, canlıda ise `anon` 15 tablonun hepsinde
  `select`/`insert`/`update` yetkisine sahip (`delete` kapalı — `0008`).
  Veri sızmıyor: kurallar `{authenticated}` kapsamlı, `anon` 0 satır alıyor.
  Hemen yapılmadı çünkü **bu depodaki testlerle doğrulanamıyor** — testler
  boş PostgreSQL'de koşuyor ve orada o yetkiler hiç yok, yani revoke
  eklemek testleri hiç değiştirmez. Gerekçe ve doğru sıra README'de.
- Personel kaydını **tamamen silme** yolu yok (erişimi kaldırma var). Bilinçli:
  geçmiş satışlar ve hakedişler o satıra bağlı.
- iOS tarafında oturum saklama yok — iOS uygulaması yazılmadığı için sırası
  gelmedi.
- Room'un `MigrationTestHelper` aracı kullanılmıyor; kalan fark küçük ve
  gerekçesi `MigrationsTest` başında yazılı.

---

## Temizlik

`master`a merge edilmiş ama silinmemiş uzak dallar var
(`claude/...`). Zararsız; silinmeleri geçmişi etkilemiyor.
