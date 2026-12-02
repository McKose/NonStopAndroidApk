-- ---------------------------------------------------------------------------
-- `anon` yetkileri belgelenen niyete daraltıldı — ve KÖKÜ kapatıldı
-- ---------------------------------------------------------------------------
-- `0005` şunu söylüyor: ziyaretçi yalnızca duyuruları görür. Canlıda ölçüldü
-- (02.12.2026) ve durum bu değildi: `anon` 18 tablonun 15'inde
-- `INSERT, SELECT, UPDATE, REFERENCES, TRIGGER, TRUNCATE` yetkisine sahipti.
--
-- ### Veri sızmıyordu — ama sebebi yetki katmanı değildi
--
-- Ölçülerek doğrulandı: satır bazlı güvenlik 18 tablonun hepsinde açık, her
-- tablonun en az bir kuralı var ve `anon`u hedefleyen TEK kural
-- `announcements_public_select`. `gym_users_select` kuralı `to public` yazılı
-- (yani anon'u da kapsıyor) ama koşulu `user_id = auth.uid()` ve anon için
-- `auth.uid()` boş — sıfır satır. Yani okuma tarafında sızıntı yoktu.
--
-- Tehlike başka yerdeydi: **`TRUNCATE` satır bazlı güvenliğe TABİ DEĞİL.**
-- RLS yalnızca `SELECT/INSERT/UPDATE/DELETE`i süzüyor; `TRUNCATE` yetkisi
-- olan rol tabloyu boşaltır ve hiçbir kural araya girmez. Bugün oraya giden
-- bir yol yok (PostgREST'in `TRUNCATE` fiili yok ve `public` şemasındaki dört
-- fonksiyonun hiçbiri `anon`a açık değil — ikisi de ölçüldü), ama "bugün yol
-- yok" bir güvenlik kuralı değil, bir tesadüf.
--
-- ### Asıl mesele: bu hata beşinci kez yapıldı
--
-- `0011`in içinde şu not duruyor: "Supabase her yeni tabloyu üç role bütün
-- ayrıcalıklarla açıyor — `0004`/`0008`/`0009`/`0010`da dört kez yaşanan
-- hatanın aynısı." `0011` beşincisiydi.
--
-- Sebebi bulundu ve bir unutkanlık değil: `public` şemasında VARSAYILAN
-- YETKİLER tanımlı (`pg_default_acl`, nesne türü `r`), `postgres`in yarattığı
-- her tabloyu `anon`, `authenticated` ve `service_role`a `arwdDxtm` ile
-- açıyor. Yani her migrasyon yazarı aynı tuzağa düşüyor ve her seferinde elle
-- `revoke` yazması gerekiyor — yazmazsa sessizce geniş bir tablo doğuyor.
--
-- Bu dosya tek tablonun yetkisini düzeltmiyor, KÖKÜ kapatıyor: varsayılan
-- yetkiden `anon` çıkarılıyor. Bundan sonra yeni bir tablo `anon`a hiçbir şey
-- vermiyor ve altıncı kez yazılması gereken `revoke` satırı diye bir şey
-- kalmıyor.
--
-- `authenticated` ve `service_role` varsayılandan ÇIKARILMIYOR: uygulamanın ve
-- panelin yazdığı her tablo onlara dayanıyor ve varsayılanı kaldırmak, bu kez
-- `grant` yazmayı unutma hatasını üretirdi — aynı tuzağın aynası.
-- ---------------------------------------------------------------------------

-- ─── 1. Kök: yeni tablolar artık `anon`a açılmıyor ─────────────────────────
-- `for role postgres`: varsayılan yetkiler onu KİMİN yarattığına bağlı ve
-- migrasyonlar `postgres` olarak koşuyor. Platformun kendi girdisi
-- (`supabase_admin`) bilerek ellenmiyor — orada doğan tablolar Supabase'in
-- kendi iç tabloları ve onları daraltmak platformu bozabilir.
alter default privileges for role postgres in schema public
    revoke all on tables from anon;

-- ─── 2. Mevcut 18 tablo ────────────────────────────────────────────────────
revoke all on all tables in schema public from anon;

-- Ziyaretçinin görmesi GEREKEN tek şey. `0005`in niyeti buydu; artık yetki
-- katmanı da bunu söylüyor, yalnızca kural katmanı değil.
grant select on public.announcements to anon;

-- ─── 3. `authenticated`: `TRUNCATE` ve tasarım yetkileri fazlalık ──────────
-- `TRUNCATE` burada `anon`dakinden DAHA tehlikeli: `authenticated` gerçek
-- personelin jetonu, yani elde edilmesi için kimsenin bir şey kırması
-- gerekmiyor — eğitmenin telefonundaki oturum yeter. Silme `0008`de zaten
-- geri alındı ve `60_silme_yetkisi_test.sql` onu koruyor; `TRUNCATE` ise
-- gözden kaçmıştı, üstelik `DELETE`in aksine hiçbir kural onu süzmüyor.
--
-- `REFERENCES`/`TRIGGER` tablo tasarımı yetkileri; istemci rolleri tablo
-- yaratamadığı için işe yaramıyorlar. Zararsızlar ama yetki listesini
-- okunamaz yapıyorlar: "authenticated bu tabloda ne yapabilir" sorusunun
-- yanıtı altı kelime yerine üç olmalı.
revoke truncate, references, trigger on all tables in schema public from authenticated;

alter default privileges for role postgres in schema public
    revoke truncate, references, trigger on tables from authenticated;
