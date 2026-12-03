# Uzaktan güncelleme

Uygulama mağazada yayınlanmıyor (karar, 04.11.2026). Bugün bir düzeltme
dağıtmak şu zinciri gerektiriyor:

1. Actions'tan APK yapıtını indir,
2. telefonu USB ile bağla, geliştirici modunu aç,
3. `adb install -r` çalıştır,
4. **her telefon için 1–3'ü yeniden yap.**

Yani personelin telefonu elde olmadan hiçbir düzeltme ulaşmıyor. Bu belge, o
zincirin yerine geçen yapıyı tarif ediyor: APK bir kez yayınlanıyor, uygulama
kendisi bakıp indiriyor ve kullanıcı tek dokunuşla kuruyor.

> Buradaki her şey **`dagitim`** yapı tipi üzerine kurulu — telefonlara gerçekten
> kurulan yapı o. Yayın (`release`) yolu ayrı ve kullanılmıyor; gerekçesi
> [`yayin.md`](yayin.md) ve `ADB_DEPLOY_GUIDE.md` içinde.

---

## Parçalar

```
  CI (dagitim-yayin.yml)          Panel (ADMIN)                Telefon
  ───────────────────────         ─────────────                ───────
  sürümlü APK derle               APK + surum.json             surum.json'u oku
  imzayı DOĞRULA         ──yapıt──▶  seç, doğrula,    ──kova──▶  sürümü karşılaştır
  SHA-256'yı yaz                  yükle                        APK'yı indir
  surum.json'u üret                                            SHA-256'yı doğrula
                                                               kurulumu başlat
```

Dağıtım yüzeyi Supabase Storage'daki **`uygulama-surumu`** kovası
(migrasyon `0015`). İçinde iki tür dosya var:

| Dosya | Ne |
|---|---|
| `surum.json` | Tek değişken işaretçi: hangi sürüm güncel. Her yayında üzerine yazılıyor. |
| `nonstop-<X.Y.Z>.apk` | Sürüm başına bir dosya. **Asla üzerine yazılmıyor.** |

APK'ların sürüm başına ayrı dosya olması bilinçli. Tek bir `nonstop.apk`
üzerine yazılsaydı, indirmeye başlamış bir telefonun aldığı baytlar yayının
ortasında değişir ve SHA-256 doğrulaması düşerdi. Kullanıcı tarafındaki
görüntüsü "güncelleme bozuk" olur, sebebi hiçbir yerde görünmezdi.

Kovaya **yazma yalnızca ADMIN**; okuma herkese açık. Gerekçeleri migrasyonun
içinde yazılı.

---

## `surum.json` sözleşmesi

Panel bunu üretir, uygulama bunu okur. Alan adları ikisinde de sabit.

```json
{
  "bicim": 1,
  "surumKodu": 10200,
  "surumAdi": "1.2.0",
  "apkDosyaAdi": "nonstop-1.2.0.apk",
  "apkSha256": "3f786850e387550fdab836ed7e6dc881de23001b…",
  "apkBoyut": 21004412,
  "enAzSurumKodu": 10000,
  "notlar": "Gider kaydı kategoriye bağlandı.",
  "yayinZamani": "2026-12-03T12:34:56Z"
}
```

| Alan | Neden var |
|---|---|
| `bicim` | Sözleşme sürümü. İleride alanlar değişirse eski uygulama manifesti **yanlış okumak** yerine "anlamadım" diyebilsin. Tanımadığı bir `bicim` gören uygulama güncelleme göstermez. |
| `surumKodu` | Karşılaştırma **yalnızca** buna bakıyor. Tam sayı; `versionName` metninden sürüm karşılaştırmak ("1.10" < "1.9" mu?) sessiz hatalara açık. |
| `surumAdi` | Yalnızca ekranda göstermek için. Karara girmiyor. |
| `apkDosyaAdi` | Dosya **adı**, tam adres değil — aşağıdaki nota bakın. |
| `apkSha256` | İnen baytların doğrulaması. Yarım inen ya da bozulan bir APK kurulmadan önce burada yakalanıyor. |
| `apkBoyut` | İndirme ilerlemesini göstermek ve indirmeye başlamadan diskte yer olup olmadığını anlamak için. |
| `enAzSurumKodu` | Bu sürümden eski istemcilerin **kullanılmaması** gerekiyorsa. Aşağıya bakın. |
| `notlar` | Kullanıcıya "ne değişti" demek için. Boş olabilir. |
| `yayinZamani` | Teşhis için: telefonun gördüğü manifest ne zaman yayınlanmış. |

### Adres neden manifestte değil

`apkDosyaAdi` bir dosya adı; tam indirme adresini **uygulama kendisi** kuruyor:

```
<BuildConfig.SUPABASE_URL>/storage/v1/object/public/uygulama-surumu/<apkDosyaAdi>
```

Manifeste tam bir URL konsaydı, manifesti değiştirebilen biri uygulamaya
**herhangi bir adresten** APK indirtebilirdi. Dosya adı olarak tutmak o yüzeyi
tamamen kaldırıyor: uygulama yalnızca kendi derlemesine gömülü sunucudan,
yalnızca tek bir kovadan indiriyor. Dosya adındaki `/` ve `..` gibi
karakterler ayrıca reddediliyor, yoksa dosya adı bir yol hâline gelip kovanın
dışına çıkabilirdi.

### Zorunlu asgari sürüm

`enAzSurumKodu`, uzaktan güncellemenin asıl kazancı. Sunucu şeması ilerleyip
eski bir istemciyi kıracak hâle geldiğinde, o istemcileri **kullanım dışı
bırakmanın** yolu bu: kurulu sürüm bundan küçükse uygulama normal ekranlarını
açmıyor, yalnızca güncelleme ekranını gösteriyor.

Olmasaydı seçenekler şunlar olurdu: eski istemcileri kırmamak için sunucuda
hiçbir şeyi değiştirmemek, ya da kırıp kullanıcının "uygulama bozuldu" demesini
beklemek.

İki kural:

- `enAzSurumKodu` ≤ `surumKodu` olmalı. Büyük olsaydı, yayınlanan sürümün
  kendisi "çok eski" sayılır ve uygulama güncelledikten sonra da kilitli
  kalırdı — kurtuluşu olmayan bir durum. Panel bunu reddediyor.
- Zorlamak için bir sebep yoksa `enAzSurumKodu` olduğu yerde bırakılır.
  Her yayında yükseltmek, hiç gerekmediği hâlde herkesi anında güncellemeye
  zorlamak olur.

---

## İmza: değişmez kısıt

Android, bir APK'nın üzerine **yalnızca aynı anahtarla imzalanmış** bir APK'nın
kurulmasına izin veriyor. Farklı anahtar →
`INSTALL_FAILED_UPDATE_INCOMPATIBLE`, ve tek çıkış yolu kaldırıp yeniden
kurmak — o da **uygulama verisini siliyor**.

Telefonlardaki APK `dagitim` yapısı, yani depodaki `app/debug.keystore` ile
imzalı. Dolayısıyla uzaktan dağıtılan APK da **sonsuza kadar** aynı anahtarla
imzalanmak zorunda. `dagitim-yayin.yml` bunu her koşuda doğruluyor: imzanın
SHA-256 parmak izi beklenenle tutmazsa iş düşüyor.

O kontrol olmasa hatanın görünme şekli şu olurdu: iş akışı başarıyla geçer,
APK yayınlanır, telefonlar güncellemeyi görür, indirir — ve kurulum son anda
anlaşılmaz bir hatayla düşer. Herkeste. Geri alma yolu da yok: yayınlanan APK
yanlış değil, telefondaki uygulama "yanlış".

### Bunun açıkça yazılması gereken bedeli

`app/debug.keystore` **depoda** ve şifresi Android'in varsayılanı (`android`).
Yani o anahtar gizli değil ve gizli olması da hiç amaçlanmadı — amacı CI'ın her
koşuda farklı imza üretmesini önlemekti (`ADB_DEPLOY_GUIDE.md`).

Uzaktan güncelleme bu gerçeği daha önemli hâle getiriyor: anahtar gizli
olmadığı için "bu APK'yı bizim dışımızda kimse üretemez" diyemiyoruz.
Güncellemenin güvenliği tek bir şeye dayanıyor: **kovaya kimin yazabildiği**
(ADMIN oturumu). SHA-256 doğrulaması inen baytların bozulmadığını kanıtlıyor,
*kim tarafından yazıldığını* kanıtlamıyor — çünkü hash de aynı manifestin
içinde.

Bunu kapatmanın yolu Android'in anahtar döndürmesi (APK Signature Scheme v3
`--lineage`): kurulu APK'lara gerçek bir yayın anahtarına geçiş izni veren bir
soy kütüğü gömmek. Bugün yapılmadı ve sebebi şu: döndürme ancak kurulu
sürümlerin TAMAMI soy kütüğünü taşıyan bir sürüme güncellendikten sonra işe
yarıyor — yani önce uzaktan güncellemenin kendisi çalışmak zorunda. Doğru sıra
bu; kalan iş olarak yazıldı.

---

## Yayınlama: adım adım

1. **Sürümlü APK üret.** Actions → "Dağıtım sürümü üret" → `surum` alanına
   `X.Y.Z` yazıp çalıştır. İş akışı APK'yı derler, imzayı ve
   `isDebuggable = false` olduğunu doğrular, SHA-256'yı hesaplar ve yapıt
   olarak **iki dosya** bırakır: APK ve ona ait `surum.json`.
2. **Yapıtı indir** ve zip'i aç. İçinde `nonstop-X.Y.Z.apk` ve `surum.json`.
3. **Panelden yayınla.** Panel → Güncelleme sekmesi (ADMIN). İki dosyayı seç.
   Panel, `surum.json` içindeki SHA-256'yı **APK'nın baytlarından kendisi
   hesapladığıyla** karşılaştırır; tutmazsa yüklemez. Yani birbirine ait
   olmayan iki dosya yayınlanamıyor.
4. Telefonlar sonraki açılışta görür.

Sürüm numarası elle verilmek zorunda ve CI onu doğruluyor: `versionCode`,
`X*10000 + Y*100 + Z` olarak türüyor (`app/build.gradle.kts`).

> **İlk yayında dikkat:** bugün telefonlarda kurulu APK'ların `versionCode`u
> **1** (etiketsiz derlemelerin sürümü `0.0.0-gelistirme`). Yani ilk uzaktan
> sürüm en az `0.0.2` olmalı; `0.0.1` de `versionCode = 1` üretir ve hiçbir
> telefon güncellemeyi görmez. Pratikte `1.0.0` ile başlamak en temizi.

---

## Durum

### `0015` canlıda — ölçüm (03.12.2026)

Depolama kuralları yerel testlerde sınanamıyor (`storage` şeması yok), bu yüzden
canlı ölçülüyor:

```
storage.buckets:
  uygulama-surumu | public = true | file_size_limit = 104857600
                  | allowed_mime_types = {application/vnd.android.package-archive,
                                          application/json}

storage.objects kuralları:
  uygulama_surumu_okuma       | select | {anon, authenticated}
  uygulama_surumu_yazma       | insert | {authenticated}
  uygulama_surumu_guncelleme  | update | {authenticated}
  uygulama_surumu_silme       | delete | {authenticated}
```

İki şey **henüz ölçülmedi** ve ikisi de bu oturumdan ölçülemez:

- **Oturumsuz okuma (HTTP).** `/object/public/...` ucuna istek atmak gerekiyor;
  bu geliştirme oturumunun ağ kuralları Supabase adresine çıkmıyor. Mekanizma
  yine de kanıtlı: açılış sayfası `duyuru-gorselleri` kovasındaki görselleri
  tam olarak aynı uçtan, kimliksiz çekiyor ve bu üretimde çalışıyor. Kovaya
  özgü olan tek şey `public = true` ve o yukarıda ölçüldü.
- **ADMIN yazması.** ADMIN oturumu gerektiriyor; panelin yayınlama sekmesi
  geldiğinde ilk gerçek yükleme bunu doğrulayacak. Kural, bugün çalışan
  `duyuru_gorsel_yazma`nın aynısı; tek farkı MANAGER'ı dışarıda bırakması.

| Aşama | Durum |
|---|---|
| Kova ve kuralları (`0015`) | ✅ canlıda |
| Sürümlü `dagitim` APK'sı üreten iş akışı | ⏳ |
| Panelin yayınlama sekmesi | ⏳ |
| Uygulamanın sürüm kontrolü (`:shared`) | ⏳ |
| İndirme + kurulum ve zorunlu sürüm kapısı (`:app`) | ⏳ |
| İmza döndürmesi (gerçek yayın anahtarına geçiş) | ❌ kalan iş |
