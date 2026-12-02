-- ---------------------------------------------------------------------------
-- Defter kaydı gider kategorisine bağlanıyor
-- ---------------------------------------------------------------------------
-- `0011` listeyi kurdu, panel (`#111`) onu düzenlenebilir yaptı; burada gider
-- KAYDI o listeye bağlanıyor. Salon sahibinin kararı (01.12.2026): sabit
-- giderler **panelden** girilecek, telefondan değil.
--
-- ### İki kolon, çünkü iki soru var
--
-- `category_id` raporun grupladığı şey ("Personel ve yasal ne kadar tuttu"),
-- `expense_item_id` ise satırın ne olduğu ("Mali müşavir"). İkisi de
-- `null` olabiliyor:
--
--   - Mevcut 34 satırın hiçbirinde yok (ölçüldü) ve geriye dönük
--     doldurulmuyor: hangi eski kaydın hangi kaleme ait olduğunu bilen
--     kimse yok, tahminle doldurmak raporu yanlış yapardı.
--   - Kodun yazdığı kayıtlar (hakediş, market satışı, üyelik) alt kalem
--     taşımıyor; onların yeri sistem kategorisi.
--
-- Rapor bu yüzden `category_id` doluysa onu, değilse eski `category`
-- enum'ını kullanıyor. Eski kolon KALDIRILMADI: 34 satırın tek etiketi o.
--
-- ### Yabancı anahtarlar neden BİLEŞİK
--
-- `0011`deki gerekçenin aynısı: tek başına `category_id` olsaydı bir salonun
-- defter kaydı BAŞKA salonun kategorisine bağlanabilirdi ve satır bazlı
-- güvenlik bunu yakalamazdı — iki satırın da `tenant_id`si kendi kuralından
-- geçiyor. `expense_items` için gereken `unique (id, tenant_id)` kısıtı
-- `0011`de yoktu (o sırada kimse ona bileşik anahtarla bağlanmıyordu);
-- aşağıda ekleniyor.
--
-- ### `description` artık boş olamaz — ve bu asıl mesele
--
-- Bu kuralın bugüne kadar TEK YERDE, Kotlin'de olduğu ortaya çıktı
-- (`LedgerRepository.record`: `require(description.isNotBlank())`). SQL
-- tarafında yalnızca `not null` vardı ve o boş dizeyi kabul ediyor.
--
-- Panel artık deftere yazacağı için bu kural ikinci bir yere kopyalanmak
-- zorunda kalacaktı. Kopyalamak yerine kural VERİTABANINA taşınıyor: iki
-- istemci de aynı yerden alıyor ve ayrışacak bir kopya kalmıyor. `0010`un
-- uzunluk kısıtlarındaki gerekçenin aynısı ("son durak").
--
-- Mevcut satırlarda ihlal yok; canlıda ölçüldü (34 satır, 0 boş açıklama).
-- ---------------------------------------------------------------------------

-- ### Aşağıdaki sıra keyfi değil
--
-- Migrasyonlar tekrar çalıştırılabilir olmak zorunda (CI hepsini iki kez
-- uyguluyor). İkinci koşuda `expense_items`in teklik kısıtını düşürmek, ona
-- dayanan yabancı anahtar yüzünden reddedilir ("other objects depend on it").
-- O yüzden: önce yabancı anahtarlar düşüyor, sonra teklik; eklerken sıra
-- tersine dönüyor.
--
-- `if not exists` ile atlamak da olurdu ama o zaman kısıtın tanımı değişse
-- ikinci koşuda sessizce eski tanım kalırdı.

alter table public.ledger_entries
    drop constraint if exists ledger_entries_kategori_fk;
alter table public.ledger_entries
    drop constraint if exists ledger_entries_kalem_fk;

-- Bileşik yabancı anahtarın dayanağı. `0011`de `expense_categories`te vardı,
-- `expense_items`te yoktu.
alter table public.expense_items
    drop constraint if exists expense_items_id_tenant_uniq;
alter table public.expense_items
    add constraint expense_items_id_tenant_uniq unique (id, tenant_id);

alter table public.ledger_entries
    add column if not exists category_id text;
alter table public.ledger_entries
    add column if not exists expense_item_id text;

-- `on delete restrict`: kategori zaten silinemiyor (`authenticated`te `delete`
-- yetkisi yok, çıkarma yumuşak) ama `service_role` ve SQL Editor için bu yol
-- açık. Oradan gelen kazara bir silme defter satırını koparmasın.
--
-- `set null` yerine `restrict` seçilmesinin sebebi mutasyonla ölçüldü: düz
-- `set null` bileşik anahtarın BÜTÜN kolonlarını boşaltmaya çalışıyor,
-- `tenant_id` de `not null` — yani silme reddediliyor ama "null value in
-- column tenant_id" gibi, sebebiyle ilgisiz görünen bir hatayla. Kolonu
-- daraltan `set null (category_id)` biçimi ise gerçekten sessizce koparırdı.
-- `restrict` ikisinden de iyi: açık hata veriyor ve niyeti okunuyor.
alter table public.ledger_entries
    add constraint ledger_entries_kategori_fk
    foreign key (category_id, tenant_id)
    references public.expense_categories (id, tenant_id)
    on delete restrict;

alter table public.ledger_entries
    add constraint ledger_entries_kalem_fk
    foreign key (expense_item_id, tenant_id)
    references public.expense_items (id, tenant_id)
    on delete restrict;

-- Raporun kategori kırılımı için. Mevcut `ledger_entries_tenant_occurred_idx`
-- kategoriyi kapsamıyor.
create index if not exists ledger_entries_kategori_idx
    on public.ledger_entries (tenant_id, category_id, occurred_at_ms);

alter table public.ledger_entries
    drop constraint if exists ledger_entries_aciklama_dolu;
alter table public.ledger_entries
    add constraint ledger_entries_aciklama_dolu
    check (btrim(description) <> '');

-- Alt kalem varsa ana kategori de olmak zorunda. Tersi serbest: salon sahibi
-- gideri yalnızca ana başlığa yazmak isteyebilir ("Pazarlama", kalem yok).
--
-- Ama kalem dolu, ana kategori boş olursa raporun o satırı hangi başlık
-- altında sayacağı bilinmez — kalemden kategoriye çıkmak için `expense_items`e
-- bakmak gerekirdi ve o zaman iki kolonun ikincisinin varlık sebebi kalmazdı.
alter table public.ledger_entries
    drop constraint if exists ledger_entries_kalem_kategorisiz_olamaz;
alter table public.ledger_entries
    add constraint ledger_entries_kalem_kategorisiz_olamaz
    check (expense_item_id is null or category_id is not null);
