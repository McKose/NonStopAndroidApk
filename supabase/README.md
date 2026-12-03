# Sunucu tarafı

Uygulamanın verisinin tutulduğu ve web yönetim panelinin okuyacağı yer.

## Model

**Salon (kiracı).** Her satırda `tenant_id` var ve doğrudan `gyms.id`'yi
gösteriyor. Bugün tek salon var; şema baştan çok salonlu olduğu için ikinci salon
eklendiğinde hiçbir şey değişmiyor.

**Kimlik.** Her personelin kendi Supabase Auth hesabı var (e-posta + şifre).
Uygulama içine gömülen `anon` anahtarı tek başına hiçbir şeye erişemez; her sorgu
giriş yapan kişiye göre süzülür.

Uygulamadaki yerel `staff.password` alanı **sunucuya taşınmıyor**. Sunucudaki
`staff` tablosunda şifre kolonu yok; kimlik doğrulama tamamen Supabase Auth'a
ait. Düz metin şifreleri sunucuya kopyalamak çözmeye çalıştığımız sorunu
büyütmek olurdu.

**Erişim.** Her veri tablosunda tek bir kural var: *kullanıcı yalnızca bağlı
olduğu salonun satırlarına erişir.* Kuralın iki yarısı da gerekli —
`using` hangi satırların görüneceğini, `with check` hangi satırların
yazılabileceğini söyler. İkincisi olmasaydı bir istemci başka salonun
`tenant_id`'siyle satır yazabilirdi: okuyamayacağı ama bozabileceği veriye.

## Kurulum

1. **Proje aç.** [supabase.com](https://supabase.com) üzerinden yeni bir proje
   oluşturun.

2. **Şemayı uygulayın.** `migrations/` altındaki dosyaların **hepsini, numara
   sırasıyla** SQL Editor'de çalıştırın.

   Sıra önemli: sonrakiler öncekilerin tablolarına dayanıyor. Dosyalar burada
   tek tek sayılmıyor ve son numara da yazılmıyor, çünkü sayılan bir liste yeni
   migrasyon eklendiğinde sessizce eskiyor. Bu iki kez yaşandı: önce `0005`–
   `0007` listede yoktu, sonra "bugün `0001`'den `0007`'ye kadar" diyen bu
   cümle `0012`ye gelindiğinde eskimişti — ikisinde de kuruluma yeni başlayan
   biri eksik şema kurardı. Dizindeki en büyük numara neyse, son dosya o.

   Hepsi tekrar çalıştırılabilir: emin değilseniz yeniden koşturun, zarar
   vermez. CI her koşuda hepsini **iki kez** uygulayarak bunu sınıyor.

   `tests/` altındaki dosyalar **yüklenmez**; onlar yalnızca CI içindir.

3. **Salonu oluşturun.**
   ```sql
   insert into public.gyms (name) values ('Salon adınız') returning id;
   ```
   Dönen `id` değerini not edin — uygulamadaki `tenantId` bu olacak.

4. **Personel hesaplarını açın.** Bu adım SQL değil: Authentication → Users →
   Add user → Create new user. Her personel için bir e-posta ve şifre.
   **Auto Confirm User** işaretlensin — işaretlenmezse hesap doğrulama e-postası
   bekler ve giriş `invalid_grant` ile reddedilir.

5. **Kullanıcıları salona bağlayın.** UUID kopyalamamak için e-posta ve salon
   adından çözen biçim:
   ```sql
   insert into public.gym_users (user_id, gym_id, role)
   select u.id, g.id, 'ADMIN'          -- ya da MANAGER / TRAINER
   from auth.users u, public.gyms g
   where u.email = '<personelin e-postası>'
     and g.name  = '<salon adı>';
   ```
   `INSERT 0 1` dönmeli. `INSERT 0 0` dönerse e-posta ya da salon adı tutmamıştır.

   Bu adım atlanırsa kullanıcı giriş yapar ama **hiçbir satır göremez** — kural
   "bağlı olduğun salonun satırları" dediği için bağlantısı olmayan kullanıcının
   sonucu boş olur. Beklenen davranış budur.

   **Rol seçimi önemli** (0004'ten sonra): rol yalnızca bilgi değil, ne
   yazabileceğini belirliyor. Kendi hesabınıza `ADMIN` verin — `MANAGER`
   verirseniz personel ekleyemez, `TRAINER` verirseniz fiyat da
   değiştiremezsiniz. Ayrıntı için "Kim neyi yazabilir" bölümüne bakın.

6. **Uçtan uca doğrulayın.** Aşağıdaki bölüm.

## Kurulumun doğrulanması (6. adım)

Bu adım panelde **yapılmaz**. Panelin SQL Editor'ü veritabanına tablo sahibi
olarak bağlanır; sahip satır bazlı güvenliği baypas eder, orada her sorgu her
satırı görür. Yani panelde çalışan bir `select` hiçbir şey kanıtlamaz. Sınanması
gereken şey uygulamanın gireceği kapı: giriş yapmış bir personel kimliğiyle,
kuralların gerçekten uygulandığı yoldan veri gelip gelmediği.

Tek bir sorgu üç ayrı katmanı aynı anda doğruluyor: kimlik doğrulama, tablo
yetkileri (`grant`) ve salon yalıtımı kuralları.

**6.1 — Anahtarları alın.** Project Settings → API: `Project URL` ve
`anon public` anahtarı (yeni arayüzde "Publishable key", aynı şey). Kopyala
düğmesini kullanın; elle seçilince sonu kesilir ve hata anlaşılmaz olur.
`service_role` / `secret` anahtarı hiçbir yere yapıştırılmaz — o anahtar tüm
kuralları baypas eder ve uygulamaya da **konulmaz**.

**6.2 — Giriş yapıp jetonu alın** (PowerShell):

```powershell
$url    = "https://<proje-ref>.supabase.co"
$anon   = "<anon anahtarı>"
$eposta = "<4. adımdaki personelin e-postası>"
$sifre  = "<o hesabın şifresi>"

$giris = Invoke-RestMethod -Method Post `
  -Uri "$url/auth/v1/token?grant_type=password" `
  -Headers @{ apikey = $anon } `
  -ContentType "application/json" `
  -Body (@{ email = $eposta; password = $sifre } | ConvertTo-Json)

$jeton = $giris.access_token
$jeton.Substring(0,16)      # "eyJhbGciOiJIUzI1" benzeri → giriş başarılı
```

Jeton değişkende tutuluyor: 800 karakterlik bir metni kopyalayıp yapıştırmak
hataya davetiye. Ömrü **1 saat**; sonra bu adım tekrarlanır.

Burada `invalid_grant` dönerse şifre yanlıştır **ya da** hesap onaylanmamıştır
(4. adımda "Auto Confirm User" işaretlenmemiş). İkincisi için: Authentication →
Users → kullanıcı → ⋯ → Confirm email.

**6.3 — Asıl sınav:**

```powershell
Invoke-RestMethod -Uri "$url/rest/v1/gyms?select=*" `
  -Headers @{ apikey = $anon; Authorization = "Bearer $jeton" }
```

Beklenen: **tam olarak bir satır** — kullanıcının bağlı olduğu salon.

| Ne döndü | Anlamı | Ne yapmalı |
|---|---|---|
| tek satır | kurulum doğru | — |
| boş liste | jeton geçerli, tablo erişilebilir, kullanıcı hiçbir salona bağlı değil | 5. adım |
| `permission denied for table gyms` (`42501`) | `grant`'lar yok, `0002`'nin son bloğu koşmamış | `0002`'yi tekrar uygulayın |
| `401` / `JWT expired` | jeton yok ya da süresi dolmuş | 6.2'yi tekrarlayın |
| `relation "public.gyms" does not exist` (`42P01`) | `0001` koşmamış | `0001`'i uygulayın |

Boş liste ile hata arasındaki fark önemli: boş liste bir erişim sorunu
**değildir**. Kural "bağlı olduğun salonun satırları" dediği için, bağlantısı
olmayan kullanıcının doğru cevabı boş kümedir.

**6.4 — İki ek kontrol.**

Bir veri tablosu (`/rest/v1/products?select=*`, aynı başlıklarla) **boş** dönmeli
— hata değil boş. Tablo var, izin var, henüz veri yok demektir.

Aynı sorgu `Authorization` başlığı olmadan, yalnızca `apikey` ile **hata**
dönmeli. Bu, `anon` anahtarının APK içine gömülebilmesinin dayanağı: anahtar tek
başına hiçbir veriye ulaşmıyor. Buradan veri gelseydi tasarımda ciddi bir hata
olurdu.

## Kuralların CI'da doğrulanması

Şema ve erişim kuralları her CI koşusunda gerçek bir PostgreSQL üzerinde
sınanıyor (`tests/run.sh`). Migrasyonlar **iki kez** uygulanıyor: tekrar
çalıştırılabilir olmaları şart, çünkü kurulum sırasında yarıda kalan bir dosya
yeniden koşturulacak.

`10_rls_test.sql` — salonlar arası yalıtım:

- kullanıcı yalnızca kendi salonunun satırlarını görüyor,
- başka salona yazma **reddediliyor**,
- silme hiç kimseye açık değil,
- kendi salonuna yazma çalışıyor (kural fazla kısıtlayıcı da olmamalı).

`20_role_test.sql` — salon içi rol ayrımı. Her rol için hem izin verilen hem
reddedilen yol ayrı ayrı kanıtlanıyor; yalnızca reddi sınamak "her şeyi reddet"
diye yazılmış bozuk bir kuralı da geçirirdi.

**Testlerin dişli olduğu tek tek sınandı.** Kural dosyasına altı ayrı bozma
uygulandı ve her birinde takım düştü: eski tek parçalı kuralın bırakılması,
`staff`'ın herkese açılması, `products`'ın herkese açılması, `DELETE` yetkisinin
bırakılması, güncellemede `with check`'in kaldırılması ve rol süzgecinin
kaldırılması.

Bunlardan biri ilk yazımda **yakalanmıyordu**: `with check` kaldırıldığında
testler geçmeye devam ediyordu, çünkü iddia tek salonlu bir kullanıcıyla
yazılmıştı ve satır taşıma zaten okuma kuralına takılıyordu — yani testin
düşmesinin sebebi sınamak istediği kural değildi. İddia, iki salonda farklı role
sahip bir kullanıcıyla yeniden yazıldı; ayırt edici olan bu.

Yerelde koşturmak için:

```bash
PGURL="postgres://postgres:postgres@localhost:5432/postgres" ./supabase/tests/run.sh
```

Yeni bir test dosyası eklemek için `tests/` altına `NN_ad.sql` koymak yeterli:
`run.sh` dosyaları dizinden okuyor. Elle sayılan bir listede yeni dosyayı
eklemeyi unutmak, o testin **hiç koşmaması** ama takımın yeşil kalması demekti.

## Uygulamayı bu projeye bağlama

Bu adım **kendi bilgisayarınızda**, projeyi derlediğiniz makinede yapılır.

Proje adresi ve `anon` anahtarı depoya işlenmiyor; `local.properties` dosyasından
okunuyor (o dosya `.gitignore`'da). Anahtarın kendisi gizli değil — istemcide
bulunması normaldir ve tek başına hiçbir veriye erişemez. Depoya konmamasının
sebebi başka: bu değerler kuruluma özgü, kaynak koda değil.

1. Projenin **kök dizinindeki** `local.properties` dosyasını açın (yoksa
   oluşturun; Android Studio genelde `sdk.dir` satırıyla zaten oluşturur).
2. Sonuna şu iki satırı ekleyin:
   ```properties
   supabase.url=https://<proje-ref>.supabase.co
   supabase.anonKey=<anon public anahtarı>
   ```
   İkisi de Project Settings → API altında.
3. Uygulamayı **yeniden derleyin** (Gradle sync + Run). Değerler derleme
   sırasında gömülüyor; sadece dosyayı kaydetmek yetmez.

Satırlar eksikse derleme düşmez — uygulama açılır ve giriş ekranında
"Sunucu ayarları eksik" der. Bilinçli: projeyi ilk kez klonlayan birinin hiçbir
şeyi derleyememesi daha kötü olurdu.

`service_role` anahtarı buraya da **konmaz**; o anahtar tüm erişim kurallarını
baypas eder.

## Personele uygulama erişimi verme

Bir personelin uygulamaya girebilmesi için ÜÇ şey gerekiyor ve üçü birden
olmadan sonuç sessiz bir arıza oluyor:

| Ne | Nerede | Olmazsa ne olur |
|---|---|---|
| Auth hesabı | `auth.users` | Giriş yapamaz |
| Salon yetkisi | `gym_users` | Giriş yapar, **hiçbir veri gelmez** |
| Personel bağı | `staff.auth_user_id` | Girer, veriyi görür, "benim derslerim"/"hakedişim" boş kalır |

İkincisi en sinsisi: uygulama açılıyor, hata yok, ekranlar boş. Sebebi hiçbir
yerde yazmıyor.

Bu üçünü tek adımda yapan bir Edge Function var: **`personel-davet`**. Kurulumu
ve kullanımı için [`functions/personel-davet/BENIOKU.md`](functions/personel-davet/BENIOKU.md).

Fonksiyon kurulmadıysa üçü elle de yapılabilir (Authentication → Users'tan
hesap açıp UID'yi `gym_users` ve `staff` satırlarına yazarak), ama elle
yapıldığında adımlardan biri atlanabiliyor — bu fonksiyon tam olarak o yüzden
var.

### Erişimi geri alma

İşten ayrılan biri için panelde **Personel Erişimi** sekmesindeki satırın
sonunda **"Erişimi kaldır"** düğmesi var. Arkasındaki Edge Function
**`personel-erisim-kaldir`**; `gym_users` satırını siliyor ve
`staff.auth_user_id`yi boşaltıyor.

Ne silinmediği, silindiği kadar önemli:

| Ne olur | Ne OLMAZ |
|---|---|
| Salona bağlılık (`gym_users`) silinir | `auth.users` hesabı silinmez — kişi başka bir salonda çalışıyor olabilir |
| Personel kaydının hesap bağı boşalır | `staff` satırı ve geçmişi (satış, randevu, hakediş) durur; raporlardan düşmez |

**Kendi erişiminizi kaldıramazsınız.** Salonun yöneticisiz kalmasını engelleyen
tek kontrol bu ve yeterli: düğmeyi yalnızca ADMIN görüyor, kendini
kaldıramadığına göre her zaman en az bir ADMIN kalıyor. "Son yönetici mi" diye
saymak daha kötü olurdu — sayım yarışa açık, iki yönetici aynı anda birbirini
kaldırırsa ikisi de "diğeri duruyor" görür.

Erişimi geri vermek yeniden davet etmekle oluyor. Hesap silinmediği için davet
onu bulup salona geri bağlıyor: **şifre değişmiyor**, kişi eski şifresiyle
giriyor ve yeni bir geçici şifre üretilmiyor (yanıt "mevcut hesap bağlandı"
diyor). Şifresini unutmuşsa çözüm davet değil, Supabase panelinden şifre
sıfırlama.

### Geçici şifreyi kişi kendisi değiştiriyor

Davet **geçici** bir şifre üretiyor ve yönetici onu bir kez görüp iletiyor.
Kişi ilk girişten sonra kendi şifresini belirliyor:

| Nerede | Yol |
|---|---|
| Uygulama | Ayarlar → **Şifre Değiştir** |
| Panel | Sağ üstte **Şifre değiştir** |

İkisi de mevcut şifreyi **soruyor**. Supabase'in şifre değiştirme ucu bunu
istemiyor — geçerli bir jeton yetiyor — ama sormamak açık bir kapı bırakırdı:
tezgâhta açık unutulmuş bir telefonu ya da paneli eline alan biri şifreyi
değiştirip hesap sahibini kilitleyebilirdi. Jeton "bu kişi giriş yapmıştı"
diyor, "bu kişi şu anda burada" demiyor. Doğrulama gerçek bir giriş denemesiyle
yapılıyor ve **yazmadan önce**: ters sırada, yanlış şifre girildiğinde şifre
çoktan değişmiş olurdu.

Yönetici başkasının şifresini **değiştiremiyor**; yalnızca yeni bir davet
gönderip yeni bir geçici şifre üretebiliyor.

#### Panelden açılabilecek ayarlar

İkisi de Supabase panelinde **Authentication → Sign In / Providers → Email**
altında ve kod tarafında yapılacak bir şey olmadığı için burada duruyorlar.
**İkincisi için karar verildi: değişmiyor.**

- **Prevent use of leaked passwords.** Sızmış şifre listelerinde
  (HaveIBeenPwned) geçen şifreleri reddediyor. **Canlıda ölçüldü (08.11.2026):
  kapalı** — proje danışmanı (`get_advisors`)
  `auth_leaked_password_protection` uyarısını veriyor. Personel şifresini
  kendisi değiştirebildiği için doğrudan bu akışı ilgilendiriyor: en olası
  zayıf şifre, kişinin başka bir sitede zaten kullandığı şifre.
  **Ücretli plan gerektiriyor** (Pro ve üstü); ücretsiz planda görünmüyor.

- **Minimum password length — OLDUĞU GİBİ KALIYOR** (salon sahibinin kararı,
  09.11.2026). Supabase'in varsayılanı 6, uygulama ve panel 8 dayatıyor
  (`SifreKurali.EN_AZ_UZUNLUK`, `SIFRE_EN_AZ_UZUNLUK`).

  ##### Açığın gerçek kapsamı: kodda izlendi, varsayılmadı

  Bu belge daha önce "7 karakterli bir şifre yalnızca istemci kontrolü
  atlanırsa geçer" diyordu. Doğru ama **eksik**, ve eksikliği açığı
  olduğundan büyük gösteriyordu. İnsanın şifre seçtiği her yol izlendi:

  | Yol | Şifreyi kim seçiyor | Kaç karakter |
  |---|---|---|
  | **Personel hesabı açılışı** (`personel-davet`) | kimse — sunucu üretiyor | **14**, `crypto.getRandomValues`, 57 karakterlik alfabe |
  | **Şifre değiştirme** (uygulama: `SettingsViewModel`; panel: `app.js`) | personel | **en az 8**, istemci dayatıyor |
  | Personelin kendi kaydı | **yok** — self-servis akış yok | — |
  | **Web'den üye kaydı** (`web/uye/index.html`) | üye | **en az 6** — `minlength="6"`; akış şu an KAPALI (`KAYIT_ACIK = false`) |

  **Personel tarafında** 8'in altına düşebilecek tek kişi, uygulamayı ve
  paneli atlayıp `PUT /auth/v1/user`a kendi jetonuyla istek atan personel —
  kendi hesabını kendi eliyle zayıflatan kişi. Orada sunucu minimumunun
  yedeklediği şey kullanıcının kendisine karşı korunması.

  **Üye tarafında durum farklı ve bu ilk yazımda atlanmıştı.** Kayıt formu
  31.10.2026'da kapatıldı ama o güne kadar AÇIKTI ve 6 karakter kabul
  ediyordu; etiketi de bunu yazıyor ("Şifre — en az 6 karakter"). Canlıda
  **2 bağlı üye hesabı** var ve ikisi o dönemden. Yani bugün 6–7 karakterlik
  bir üye şifresi mevcut OLABİLİR, ve üye alanında o üyenin sağlık beyanı
  duruyor. Bu, personel akışının aksine dışarıdan denenebilecek bir şey.

  **Ama sunucu minimumunu 8'e çekmek bunu DÜZELTMEZ.** Minimum, şifre
  belirlenirken ya da değiştirilirken uygulanıyor; geriye dönük çalışmıyor.
  Zaten var olan bir şifre, ayar ne olursa olsun olduğu gibi kalıyor. Yani
  "olduğu gibi kalsın" kararının o iki hesap için bir bedeli yok — ayarı
  değiştirmek de onları düzeltmeyecekti.

  Gerçekten etkisi olan şey **sunucu ayarı değil, formun kendisi**:
  `web/uye/index.html` içindeki `minlength="6"`. `KAYIT_ACIK` bir gün `true`
  yapılırsa insanın şifre seçtiği canlı bir yol 6'dan açılmış olur — ve bu,
  bu depodaki "istemci şifre kuralları uygulamayla aynı olmak zorunda"
  kuralına (`web/admin/sifre.js` başı: `SifreKurali.EN_AZ_UZUNLUK` ile aynı)
  aykırı. Panel 8, uygulama 8, üye formu 6.

  Karar bu ölçümle verildi ve **sunucu ayarı için geçerli.** Yeniden ele
  alınması gereken durumlar: üye kaydının açılması (`KAYIT_ACIK`), formun
  `minlength`i 8'e çekilmeden, ya da `personel-davet`in geçici şifre
  üretmeyi bırakıp şifreyi kullanıcıya seçtirmesi.

  Yan bulgu — **sunucu minimumunun bugünkü değeri muhtemelen 6**, ama bu
  ölçüm değil: `web/uye/uye.js` içindeki bir yorum sunucunun döndürdüğü
  "Password should be at least 6 characters" mesajını birebir aktarıyor,
  yani o mesajı bir zamanlar biri görmüş. Kesin değer yalnızca panelden
  okunur; `get_advisors` bu ayarı denetlemiyor ve GoTrue yapılandırması
  veritabanında durmuyor (`auth` şemasında `config` tablosu yok — bakıldı).

Üçüncü bir ayar var ama **açılmamalı**: *Require current password when changing
password*. Doğru fikir, ama açıldığında `PUT /auth/v1/user` isteği gövdesinde
`current_password` bekliyor ve uygulama/panel bunu göndermiyor — şifre
değiştirme akışının tamamı kırılırdı. Bugün aynı korumayı istemci sağlıyor
(yazmadan önce gerçek bir giriş denemesi). Sunucuya devretmek istenirse önce
`current_password` alanının gönderilmesi gerekiyor; sırası bu, tersi değil.

## Kim neyi yazabilir

Salona bağlı olmak artık tek başına yetmiyor; `gym_users.role` ne
yazabileceğinizi de belirliyor (migrasyon `0004`).

| Tablo | Okuma | Yazma (ekleme + güncelleme) |
|---|---|---|
| `staff` — personel, maaş, hakediş | salona bağlı herkes | **yalnızca ADMIN** |
| `gym_packages`, `products` — fiyat listesi | salona bağlı herkes | **ADMIN, MANAGER** |
| `gym_members`, `appointments`, `orders`, `measurements`, `ledger_entries`, `stock_movements` — günlük iş | salona bağlı herkes | ADMIN, MANAGER, TRAINER |
| `expense_categories`, `expense_items` — gider kategorileri | **ADMIN, MANAGER** | **ADMIN, MANAGER** |

**Okuma bilinçli olarak bölünmedi** — bir istisna dışında. Bir eğitmenin randevu
yazabilmesi için üye listesini, satış yapabilmesi için fiyatı görmesi zaten
gerekiyor; okumayı role göre daraltmak ekranları boş gösterirdi.

İstisna gider kategorileri (`0011`): orada OKUMA da ADMIN + MANAGER ile sınırlı,
çünkü eğitmen finans ekranını hiç görmüyor (`RoleAccess.FINANCE.visibleTo`).
Görmediği bir ekranın sözlüğünü ona açmanın karşılığı yok.

### Gider kategorileri: ana kategori + alt kalem

Salon sahibinin isteği (09.11.2026): liste **eklenebilir çıkarılabilir** olmalı,
çünkü ileride pazarlama ya da dış hizmet altında yeni bir kalem çıkabilir. Bu
yüzden kategoriler kod değil **veri**: `ledger_entries.category` kontrol
kısıtına beş değer eklemek ilk yaklaşımdı ve yanlış şekildi — her yeni kalem
migrasyon, Kotlin enum ve iki etiket sözlüğü değişikliği demek olurdu, yani
salon sahibinin kendi başına yapamayacağı bir iş.

İki tablo, iki seviye. `parent_id`li tek tablo yerine iki tablo seçildi çünkü
istenen şey tam olarak iki seviye: `expense_items` yalnızca bir ana kategoriyi
gösterebiliyor, üç seviye **yapısal olarak** imkânsız ve tetikleyici
gerekmiyor.

Üç şey korunuyor ve üçü de `tests/90_gider_kategorisi_test.sql`de mutasyonla
sınandı (korumayı kaldırıp testin düştüğü görüldü):

- **Kodun yazdığı kategoriler silinemiyor.** `system_code` dolu olan satır
  (`MEMBERSHIP`, `MARKET`, `COMMISSION`) arşivlenemiyor — düz bir `check`,
  tetikleyici değil. Çıkarılabilse hakediş kaydının gideceği yer kalmazdı.
  **Adı** değiştirilebiliyor: ekranda ne yazdığı salonun kendi dili.
- **Salonlar arası bağlama imkânsız.** `expense_items`in yabancı anahtarı
  BİLEŞİK (`category_id, tenant_id`). Satır bazlı güvenlik bunu yakalamıyor,
  çünkü iki satırın da `tenant_id`si kendi kuralından geçiyor.
- **Silme yumuşak** (`deleted_at_ms`, `products`ın deseni). Mart ayında "Mali
  müşavir" diye yazılmış bir gider, kalem Eylül'de çıkarıldığında raporda
  isimsiz kalmamalı. Teklik yalnızca AKTİF satırlarda, yani çıkarılan bir
  kalem aynı adla geri eklenebiliyor.

**`ledger_entries` bu kategorilere `0012` ile bağlandı.** İki kolon, çünkü iki
soru var: `category_id` raporun grupladığı başlık, `expense_item_id` satırın ne
olduğu. İkisi de `null` olabiliyor ve olmak zorunda — kodun yazdığı kayıtlar
(hakediş, market satışı, üyelik) bu listeden geçmiyor ve mevcut satırlar geriye
dönük doldurulmadı: hangi eski kaydın hangi kaleme ait olduğunu bilen kimse yok
ve tahminle doldurmak raporu yanlış yapardı. Rapor bu yüzden `category_id`
doluysa onu, değilse eski `category` enum'ını kullanıyor; eski kolon
kaldırılmadı, mevcut satırların tek etiketi o.

Yabancı anahtarlar burada da **bileşik**, aynı gerekçeyle. `expense_items`e
gereken `unique (id, tenant_id)` kısıtı `0011`de yoktu (o sırada ona bileşik
anahtarla bağlanan kimse yoktu) ve `0012`de eklendi.

İki kısıt daha geldi:

- **Boş açıklama reddediliyor** (`btrim(description) <> ''`). Bu kural bugüne
  kadar YALNIZCA Kotlin'de vardı (`LedgerRepository.record`); panel ikinci
  istemci olunca kopyalanması gerekecekti. Kopyalanmadı, veritabanına taşındı —
  artık iki istemci de aynı yerden alıyor ve ayrışacak bir kopya yok. Mevcut 34
  satırda ihlal olmadığı canlıda ölçüldü.
- **Alt kalem varsa ana kategori de zorunlu.** Tersi serbest (yalnızca ana
  başlığa yazılan gider normal), ama kalemi olup başlığı olmayan satır raporun
  hiçbir grubuna girmez ve toplamlar sessizce eksik çıkar.

Uygulama tarafının eşitliği aynı commit'te: `LedgerEntryEntity` iki alan,
Room sürümü 6→7, `MIGRATION_6_7`, `RowPayloads` ve `RowParsers`. Zorunlu,
çünkü `RowPayloadColumnsTest` gönderilen JSON'un sunucu kolonlarıyla **birebir
eşit** olmasını istiyor — kolonu ekleyip göndermemek de hata.

**Silme hiçbir istemci rolüne açık değil.** Uygulama zaten hiç `DELETE`
göndermiyor: silme mezar taşıyla yapılıyor (`deleted_at_ms` doldurulur), yani
sunucuya giden şey bir güncelleme. Yetkiyi tamamen geri almak bu yüzden hiçbir
şeye mal olmuyor ama kalıcı veri kaybını imkânsız kılıyor — ele geçirilmiş bir
jetonla bile satır silinemez, en fazla mezar taşı konur ve mezar taşı geri
alınabilir.

Yetki iki adımda geri alındı ve ikincisinin sebebi ilkinin eksik kalması:
`0004` yalnızca `authenticated` rolünden aldı, `0008` ise `anon` rolünden de
aldı — o rol **yayınlanmış anahtarla** çalışıyor, yani anahtarı uygulamanın
içinden ya da panelin kaynağından okuyan herkes o rolde istek atabiliyor.
Aradaki dönemde silmeyi kapatan tek şey RLS'ti (hiçbir tabloda `for delete`
kuralı yok). Yanlış değildi ama tek katmandı: ileride biri `for all` diye geniş
bir kural yazsa — `for all` `delete`i de kapsıyor — silme sessizce açılırdı.
`service_role` dışarıda bırakıldı; erişim geri alma akışı yazıldığında
`gym_users` satırını silecek olan o.

### Uygulama da aynı kuralı biliyor

Kural iki yerde yazılı ve bu bilinçli:

- **Sunucu** kuralı *zorunlu tutuyor*. Tek yetkili o; uygulama yanlış olsa bile
  sunucu yazmayı reddeder.
- **Uygulama** aynı kuralın bir kopyasını taşıyor (`SyncTable.writableBy`) ve
  yetkisi olmayan kullanıcıya ekleme/silme düğmelerini hiç göstermiyor. Kopya
  olmasaydı eğitmen fiyatı değiştirir, kayıt kuyruğa girer ve sonucu ancak
  senkronizasyon turunda 403 olarak öğrenirdi.

İkisinin ayrışması sessiz bir hata olurdu, bu yüzden `SyncTableRolesTest`
migrasyon dosyasını okuyup uygulamadaki tabloyla karşılaştırıyor: biri değişip
diğeri değişmezse CI düşüyor. **Migrasyon kaynak sayılıyor**, uygulama değil.

### Yetkisiz yazma denenirse ne oluyor

Sunucu `403` döner, uygulama bunu **kalıcı hata** sayar ve kayıt gönderim
kuyruğunda işaretli kalır — sonsuza kadar tekrar denenmez. Ayarlar ekranındaki
senkronizasyon durumu "reddedildi" der.

`403`'ün iki sebebi olabilir ve ayırt etmenin yolu sunucunun döndürdüğü
gövdedir:

| Sebep | Çözüm |
|---|---|
| Kullanıcı `gym_users`'a hiç eklenmemiş | Kurulum 5. adımı çalıştırın |
| Eklenmiş ama rolü bu tabloya yetmiyor | Rolü yükseltin ya da işlemi yetkili hesapla yapın |

Rolü değiştirmek için:
```sql
update public.gym_users
   set role = 'ADMIN'
 where user_id = (select id from auth.users where email = '<e-posta>');
```

## Depolama kovaları

Tablolardan ayrı iki kova var ve **ikisi de herkese açık**, yani içine konan her
şey adresini bilen herkese okunabilir. Korunan tek şey KİMİN yazabildiği.

| Kova | Migrasyon | Ne taşıyor | Yazma |
|---|---|---|---|
| `duyuru-gorselleri` | `0006` | Duyuru kartlarının görselleri | ADMIN + MANAGER |
| `uygulama-surumu` | `0015` | Dağıtılan APK ve `surum.json` | **yalnızca ADMIN** |

Kovaların herkese açık olması tercih değil, zorunluluk: ikisinin de içeriği
**oturum açılmadan** okunuyor — görseller açılış sayfasında, `surum.json` ise
uygulama henüz giriş yapamamışken (sebebi
[`../docs/uzaktan-guncelleme.md`](../docs/uzaktan-guncelleme.md) içinde).
İmzalı adres üretmek sunucu tarafı bir bileşen gerektirirdi.

`uygulama-surumu`da yazmanın MANAGER'a kapalı olması bilinçli: yanlış bir
duyuru görseli sitede çirkin görünür, yanlış bir APK bütün personelin
telefonundaki uygulamayı çalışmaz hâle getirebilir.

> Depolama kuralları **yerel testlerde sınanmıyor**: `storage` şeması yalnızca
> Supabase'de var, yerel test ortamı çıplak bir PostgreSQL. İki migrasyon da o
> bloğu şema yokken atlıyor ve bunu `notice` ile söylüyor. Doğrulaması Supabase
> üzerinde elle yapılmak zorunda.

## Senkronizasyon nasıl çalışıyor

**Ne zaman tetikleniyor.** Girişte, oturum geri yüklendiğinde, uygulama
önplandayken dakikada bir, Ayarlar'daki "Sunucuya Eşitle" ile ve **uygulama
kapalıyken en sık 15 dakikada bir** (WorkManager; ağ varsa). Arka plan turu
geçici bir engele takılırsa üstel geri çekilmeyle tekrar deneniyor; sunucunun
reddettiği kayıtlar için tekrar denenmiyor — aynı reddi alırdı.

**Yukarı (cihaz → sunucu).** Her yazma, satırı değiştiren işlemle aynı
transaction içinde gönderim kuyruğuna kayıt bırakıyor. Kuyruk sırayla
boşaltılıyor; başarısız kayıt kuyrukta kalıp üstel geri çekilmeyle tekrar
deneniyor.

**Aşağı (sunucu → cihaz).** Tablo başına bir su işareti tutuluyor: en son hangi
ana kadar okunduğu. Her turda o andan itibaren değişen satırlar iniyor.

**Çakışma kuralı:** yerelde gönderim bekleyen bir satır varsa sunucudaki hâli
**atlanıyor**. O satır için henüz yukarı çıkmamış bir değişiklik var demektir;
üzerine yazmak kullanıcının az önce yaptığı işi geri almak olurdu. Gönderim
tamamlandıktan sonra bir sonraki turda güncel hâli zaten iniyor.

**Sıra:** önce gönderim, sonra indirme. Ters sırada, bekleyen satırlar bir tur
boyunca atlanır ve indirme sürekli bir tur geriden gelirdi.

Silmeler de iniyor: silinen satır fiziksel olarak durmuyor, `deleted_at_ms` ile
işaretleniyor. Süzülseydi bir cihazda silinen üye diğerinde sonsuza kadar
görünmeye devam ederdi.

## Yapıldı: `anon` yetkileri daraltıldı ve KÖKÜ kapatıldı (`0013`, 02.12.2026)

> **İkisi de canlıya uygulandı ve ölçüldü (02.12.2026).** Sonuç: `anon` 18
> tablonun yalnızca birinde ve yalnızca okuma yetkisine sahip
> (`announcements:select`); hiçbir istemci rolünde `delete` ya da `truncate`
> yok; örnek bir tabloda `authenticated` tam olarak `insert, select, update`
> taşıyor. Varsayılan yetkiler artık
> `{postgres=arwdDxtm, authenticated=arwm, service_role=arwdDxtm}` — yani
> `anon` girdisi hiç yok ve `authenticated`ta ne `d` (delete) ne `D`
> (truncate) kaldı. Yeni bir tablo bu hâliyle doğuyor.

`0005`in niyeti şuydu: "`anon` YALNIZCA duyuruları okuyor." Canlıda ölçülen
durum farklıydı — `anon` 18 tablonun 15'inde `insert, select, update,
references, trigger` **ve `truncate`** yetkisine sahipti.

**Asıl bulgu `TRUNCATE`.** Satır bazlı güvenlik `select/insert/update/delete`i
süzüyor; `TRUNCATE`i süzmüyor. Yani "koruma RLS'te duruyor" cümlesi okuma ve
yazma için doğruydu ama `TRUNCATE` için hiç doğru değildi. Bugün oraya giden
bir yol yoktu (PostgREST'in `TRUNCATE` fiili yok; `public` şemasındaki dört
fonksiyonun hiçbiri `anon`a açık değil — ikisi de ölçüldü), ama "bugün yol
yok" bir güvenlik kuralı değil.

**Kök sebep bulundu ve kapatıldı.** Bu hata beş kez yapılmıştı (`0004`,
`0008`, `0009`, `0010`, `0011`) ve her seferinde "Supabase yeni tabloyu üç
role de açıyor, `revoke` yazmayı unutmuşuz" diye not düşülmüştü. Sebep bir
unutkanlık değil: `public` şemasında **varsayılan yetkiler** tanımlı
(`pg_default_acl`), `postgres`in yarattığı her tabloyu `anon`,
`authenticated` ve `service_role`a `arwdDxtm` ile açıyor. `0013` varsayılan
yetkiden `anon`u çıkardı, yani altıncı kez yazılması gereken `revoke` satırı
diye bir şey kalmadı. `authenticated` ve `service_role` varsayılanda kaldı:
onları çıkarmak, bu kez `grant` yazmayı unutma hatasını üretirdi.

`authenticated`tan da `truncate`, `references` ve `trigger` alındı.
`TRUNCATE` orada `anon`dakinden daha tehlikeliydi: `authenticated` gerçek
personelin jetonu.

**Neden daha önce "testlerle doğrulanamaz" deniyordu — ve ne değişti.** Bu
madde tam olarak şu gerekçeyle bekliyordu: testler boş bir PostgreSQL'de
koşuyor, orada `anon` o yetkilere hiç sahip olmuyor, dolayısıyla `revoke`
eklemek testleri hiç değiştirmiyor. Gerekçe doğruydu ve `00_auth_stub.sql`
artık Supabase'in varsayılan yetkilerini de taklit ederek onu ortadan
kaldırıyor: yerel veritabanı canlının yetki davranışını taşıyor.

Etkisi hemen görüldü. Stub eklenince `30_member_access_test.sql`in
"anonim `appointments` tablosunu sorgulayabiliyor" iddiası — yıllardır o
tehlikeyi yakalamak için yazılmış olan iddia — ilk kez gerçekten çalıştı.
Aynı koşuda ikinci bir şey de ortaya çıktı: sağlık beyanının
değiştirilemediğini sınayan iddia yalnızca `insufficient_privilege` hatasını
kabul ediyordu, yani "rolün yetkisi yok" diyordu. Bu yerelde doğru, canlıda
yanlıştı — canlıda koruyan şey `UPDATE` kuralının hiç olmaması. Veri her iki
durumda da güvendeydi ama test, gerçekte çalışan katmanı hiç sınamamıştı;
iddia artık hata sınıfına değil **sonuca** bakıyor (satır değişmemiş olmalı).

**`0014` bunun eksik kalan yarısını kapattı.** `0013` uygulandıktan SONRA
ölçüldüğünde varsayılan yetki `authenticated=arwdm` idi ve oradaki `d`
**DELETE**. Yani kök `anon` için kapanmıştı ama `authenticated` için değil:
`0008`in işi (istemci rollerinden silmeyi tamamen geri almak) her yeni
tabloda yeniden yazılmak zorundaydı — tam da `0013`ün bitirmeye çalıştığı
döngü. `delete`in varsayılandan çıkabilmesinin sebebi ölçülmüş bir durum,
tercih değil: uygulama hiçbir tabloda `DELETE` göndermiyor (silme mezar
taşıyla, yani `UPDATE` ile yapılıyor) ve canlıda 18 tablonun hiçbirinde
istemci rolünün `delete` yetkisi, `DELETE` kapsayan tek bir kural bile
yoktu. `insert`/`update` varsayılanda kaldı, çünkü onlar gerçekten
kullanılıyor; `service_role` da dokunulmadı (erişim kaldırma akışı
`gym_users` satırını siliyor).

Yüzeyin tamamı `tests/95_anon_yetki_test.sql`te, katalog gezilerek: tablo
adları elle sayılmıyor. İki ayna iddia var — "yetki varsa kural olmalı" ve
"kural varsa yetki olmalı" — ve ikincisi ölü kuralları yakalıyor.

## Henüz yapılmadı

Bütün yüzeylerin açık işleri için: [`../docs/kalan-isler.md`](../docs/kalan-isler.md).
Aşağıdakiler yalnızca **sunucu** tarafını ilgilendirenler.

> **Bu üç madde PLAN DIŞI** (salon sahibinin kararı, 08.11.2026: *"diğer
> kalanlar acil değil şimdilik bunları iş planından çıkart"*). Liste bir kuyruk
> değil; biri yeniden ele alınacaksa bu yeni bir karar. Gerekçeler silinmedi,
> çünkü yeniden açılırsa işin yarısı onlar.
>
> Dördüncü madde (**`anon` yetkileri**) 02.12.2026'da YAPILDI ve listeden
> çıktı; aşağıda "Yapıldı" başlığı altında duruyor.
>
> Panelden açılacak **sızmış şifre koruması** bu listede DEĞİL — planda
> duruyor (ücretli plana bağlı). **En az şifre uzunluğu** da bu listede değil:
> olduğu gibi bırakılmasına karar verildi (09.11.2026). İkisi de aşağıdaki
> "Panelden açılabilecek ayarlar" bölümünde.

- **Personel kaydını tamamen silme yolu yok.** Erişimi kaldırmak var (aşağıya
  bakın) ama `staff` satırının kendisi duruyor ve durması gerekiyor: geçmiş
  satışlar, randevular ve hakedişler ona bağlı. Gerçekten silinmesi gereken
  bir kayıt (ör. yanlışlıkla açılmış) için hâlâ Supabase paneli gerekiyor.
- **iOS tarafında oturum saklama yok.** Android'de oturum Keystore ile
  şifrelenip saklanıyor ve uygulama kapansa da korunuyor; iOS uygulaması
  yazıldığında Keychain karşılığı `SessionStore` arayüzünün arkasına eklenecek.
- **Room'un `MigrationTestHelper` aracı kullanılmıyor.** Bu, eskisi kadar
  büyük bir eksik değil: `shared/schemas` altında artık `4.json`, `5.json` ve
  `6.json` üçü birden duruyor, yani her geçiş **hedef** sürümün gerçek
  şemasıyla karşılaştırılıyor (`MigrationsTest`) ve hiçbir beklenti türetilmiş
  değil. Dosyanın depoda kalması da CI'da sınanıyor: derleme `@Database`
  sürümünün JSON'unu üretiyor, işlenmemişse iş düşüyor.

  Geriye kalan tek fark, Room'un kendi `TableInfo` karşılaştırmasından
  geçmemek. Testteki iddialar aynı soruları (kolonlar, indeksler, veri)
  doğrudan SQLite'a sorarak yanıtlıyor; gerekçesi `MigrationsTest` dosyasının
  başında yazılı.
