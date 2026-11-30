-- ---------------------------------------------------------------------------
-- Gider kategorileri: ana kategori + alt kalem, salon sahibi düzenliyor
-- ---------------------------------------------------------------------------
-- Salon sahibinin isteği (09.11.2026): "bunları ana kategori ve alt liste
-- olarak eklenebilir çıkarılabilir yapman gerekiyor, mesela ileride pazarlama
-- alanında ya da dış hizmet alanında ek bir gider kalemi çıkabilir."
--
-- ### Neden ENUM değil, TABLO
--
-- İlk yaklaşım `ledger_entries.category` kontrol kısıtına beş değer daha
-- eklemekti (`SERVICE`, `SUBSCRIPTION`, `TAX`, `MAINTENANCE`, `MARKETING`).
-- Yanlış şekil ve sebebi tam olarak yukarıdaki cümle: o liste kod olduğu
-- sürece "ileride bir kalem çıkabilir" isteği karşılanmıyor. Yeni bir kalem
-- her seferinde migrasyon + Kotlin enum + iki ayrı etiket sözlüğü + sürüm
-- çıkarmak demekti — yani salon sahibinin kendi başına yapamayacağı bir iş.
--
-- Kategoriler VERİ olunca ekleme/çıkarma panelden yapılıyor ve yanlış bir
-- isimlendirme kararı da kod değişikliği gerektirmiyor. Bu, ilk tasarımdaki
-- "doğru taksonomiyi şimdi bulmak" baskısını da kaldırıyor: tohum liste
-- makul olmak zorunda, mükemmel olmak zorunda değil.
--
-- ### Neden İKİ TABLO, kendine referans veren tek tablo değil
--
-- Akla gelen ilk model tek tabloda `parent_id` idi. İstenen şey tam olarak
-- İKİ seviye ("ana kategori ve alt liste"); `parent_id` ise sınırsız derinlik
-- modeli. Üç seviyeyi engellemek için TETİKLEYİCİ gerekiyordu (bir `check`
-- alt sorgu yapamıyor, yani "ebeveynimin ebeveyni yok" kısıtı `check` ile
-- yazılamıyor) — ve bu depoda hiç tetikleyici yok.
--
-- İki tabloda üç seviye YAPISAL OLARAK imkânsız: `expense_items`in
-- gösterebileceği tek şey bir ana kategori. Tetikleyici yok, kısıt yok,
-- yanlış veri yok.
--
-- ### `ledger_entries` bu migrasyonda DEĞİŞMİYOR
--
-- Kayıtların bu kategorilere bağlanması (`category_id`) ayrı bir adım ve
-- sebebi teknik: `RowPayloadColumnsTest` gönderilen JSON'un sunucu
-- kolonlarıyla BİREBİR eşit olmasını istiyor. `ledger_entries`e kolon
-- eklendiği an Kotlin tarafı (`RowPayloads`, Room varlığı, ayrıştırıcı) aynı
-- commit'te değişmek zorunda, yoksa CI kırmızı. Yeni bir tablo ise
-- `SyncTable` listesine girmediği sürece o testi hiç ilgilendirmiyor.
--
-- Bu yüzden sıra: (1) tablolar + kurallar + testler — burası, (2) panelde
-- yönetim ekranı, (3) `ledger_entries.category_id` + uygulama tarafı. İlk iki
-- adım salon sahibinin istediği "eklenebilir çıkarılabilir" listeyi zaten
-- veriyor; üçüncüsü uygulamanın o listeyi kullanmasını sağlıyor.
--
-- ### SİLME = ARŞİVLEME (`deleted_at_ms`)
--
-- "Çıkarılabilir" olması, geçmişin etiketini kaybetmesi demek olamaz: Mart
-- ayında "Mali müşavir" diye yazılmış bir gider, kalem Eylül'de listeden
-- çıkarıldığında raporda isimsiz kalmamalı. Bu yüzden silme yumuşak ve kolon
-- adı deponun kendi deseni (`products.deleted_at_ms`). Seçim listeleri
-- `deleted_at_ms is null` süzüyor, raporlar süzmüyor.
--
-- Depodaki aynı gerekçenin ikinci örneği: personel kaydı tamamen silinemiyor
-- çünkü geçmiş satışlar ve hakedişler o satıra bağlı.
-- ---------------------------------------------------------------------------

-- ─── Ana kategoriler ───────────────────────────────────────────────────────
create table if not exists public.expense_categories (
    -- Kimliği İSTEMCİ üretiyor (`contact_requests`in aksine): burada istemci
    -- giriş yapmış personel ve kayıt çevrimdışı açılabiliyor. Depodaki
    -- senkronize tabloların tamamında bu desen var.
    id            text primary key,
    tenant_id     uuid not null references public.gyms (id) on delete cascade,

    name          text not null check (length(btrim(name)) between 1 and 60),

    -- Kodun yazdığı kategoriler. Doluysa satır SİLİNEMEZ, adı değiştirilebilir.
    --
    -- Gerekçe: `COMMISSION` satırını `AppointmentRepository`, `MARKET`ı
    -- `ProductRepository`, `MEMBERSHIP`ı `LedgerRepository` kendiliğinden
    -- yazıyor. Salon sahibi "Hakediş"i listeden çıkarsa seans tamamlandığında
    -- yazılacak hakediş kaydının gideceği yer kalmazdı — ve bu, uygulamanın
    -- sessizce para kaybetmesi demek. Adını değiştirmek serbest: ekranda ne
    -- yazdığı salonun kendi dili.
    system_code   text check (system_code is null
                              or system_code in ('MEMBERSHIP', 'MARKET',
                                                 'COMMISSION')),

    -- Seçim listesindeki sıra. Alfabetik sıralamak, en sık kullanılan
    -- kategoriyi listenin ortasına gömerdi.
    sort_order    integer not null default 0,

    created_at_ms bigint not null,
    updated_at_ms bigint not null,
    deleted_at_ms bigint,

    -- `system_code` dolu olan satır arşivlenemiyor. Tetikleyici gerekmiyor:
    -- iki kolon da aynı satırda, yani düz bir `check` yetiyor.
    constraint expense_categories_sistem_silinmez
        check (system_code is null or deleted_at_ms is null),

    -- Alt kalemlerin bileşik yabancı anahtarı buna dayanıyor (aşağıda).
    constraint expense_categories_id_tenant_uniq unique (id, tenant_id)
);

-- Aynı salonda aynı sistem kategorisi iki kez olamaz. `null` değerler
-- PostgreSQL'de çakışmadığı için sistem olmayan satırları hiç ilgilendirmiyor.
create unique index if not exists expense_categories_sistem_kodu_uniq
    on public.expense_categories (tenant_id, system_code)
    where system_code is not null;

-- Aynı salonda aynı adı taşıyan iki AKTİF ana kategori olamaz. Arşivlenmişler
-- dışarıda: bir kalemi çıkarıp aynı adla yeniden eklemek engellenmemeli.
create unique index if not exists expense_categories_ad_uniq
    on public.expense_categories (tenant_id, lower(btrim(name)))
    where deleted_at_ms is null;

create index if not exists expense_categories_tenant_idx
    on public.expense_categories (tenant_id, sort_order);

-- ─── Alt kalemler ──────────────────────────────────────────────────────────
create table if not exists public.expense_items (
    id            text primary key,
    tenant_id     uuid not null references public.gyms (id) on delete cascade,

    -- BİLEŞİK yabancı anahtar ve `tenant_id`yi içermesi bilinçli: tek başına
    -- `category_id` olsaydı bir salonun alt kalemi BAŞKA salonun ana
    -- kategorisine bağlanabilirdi. Satır bazlı güvenlik bunu yakalamazdı,
    -- çünkü iki satırın da `tenant_id`si kendi kuralından geçiyor.
    category_id   text not null,

    name          text not null check (length(btrim(name)) between 1 and 60),
    sort_order    integer not null default 0,

    created_at_ms bigint not null,
    updated_at_ms bigint not null,
    deleted_at_ms bigint,

    -- `on delete restrict`: ana kategori silinmeye çalışıldığında alt kalemleri
    -- sessizce götürmüyor. Zaten `delete` yetkisi `authenticated`te yok
    -- (`0008`), yani bu yol yalnızca `service_role` için anlamlı — ve orada da
    -- kazara bir silmenin alt kalemleri uçurmaması doğru davranış.
    constraint expense_items_kategori_fk
        foreign key (category_id, tenant_id)
        references public.expense_categories (id, tenant_id)
        on delete restrict
);

-- Aynı ana kategori altında aynı adı taşıyan iki AKTİF alt kalem olamaz.
-- Farklı kategoriler altında aynı ad serbest: "Su" hem Fatura hem İkram
-- altında anlamlı.
create unique index if not exists expense_items_ad_uniq
    on public.expense_items (tenant_id, category_id, lower(btrim(name)))
    where deleted_at_ms is null;

create index if not exists expense_items_kategori_idx
    on public.expense_items (tenant_id, category_id, sort_order);

-- ─── Satır bazlı güvenlik ──────────────────────────────────────────────────
alter table public.expense_categories enable row level security;
alter table public.expense_items enable row level security;

-- `create policy`nin `if not exists` biçimi yok; migrasyon tekrar
-- çalıştırılabilir olmalı (bkz. `0001`de yaşanan "already exists" hatası).
drop policy if exists expense_categories_staff_select on public.expense_categories;
drop policy if exists expense_categories_staff_insert on public.expense_categories;
drop policy if exists expense_categories_staff_update on public.expense_categories;
drop policy if exists expense_items_staff_select on public.expense_items;
drop policy if exists expense_items_staff_insert on public.expense_items;
drop policy if exists expense_items_staff_update on public.expense_items;

-- Seviye ADMIN + MANAGER, eğitmen DAHİL DEĞİL — ve bu finans ekranının
-- görünürlüğüyle aynı karar: `RoleAccess.FINANCE.visibleTo` eğitmeni
-- dışarıda tutuyor ("salonun tüm parası: ciro, gider, hakediş"). Gider
-- kategorilerini eğitmene okutmak, görmediği bir ekranın sözlüğünü açmak
-- olurdu.
create policy expense_categories_staff_select on public.expense_categories
    for select to authenticated
    using (tenant_id in (select public.user_gym_ids_with_role(array['ADMIN', 'MANAGER'])));

create policy expense_categories_staff_insert on public.expense_categories
    for insert to authenticated
    with check (tenant_id in (select public.user_gym_ids_with_role(array['ADMIN', 'MANAGER'])));

create policy expense_categories_staff_update on public.expense_categories
    for update to authenticated
    using (tenant_id in (select public.user_gym_ids_with_role(array['ADMIN', 'MANAGER'])))
    with check (tenant_id in (select public.user_gym_ids_with_role(array['ADMIN', 'MANAGER'])));

create policy expense_items_staff_select on public.expense_items
    for select to authenticated
    using (tenant_id in (select public.user_gym_ids_with_role(array['ADMIN', 'MANAGER'])));

create policy expense_items_staff_insert on public.expense_items
    for insert to authenticated
    with check (tenant_id in (select public.user_gym_ids_with_role(array['ADMIN', 'MANAGER'])));

create policy expense_items_staff_update on public.expense_items
    for update to authenticated
    using (tenant_id in (select public.user_gym_ids_with_role(array['ADMIN', 'MANAGER'])))
    with check (tenant_id in (select public.user_gym_ids_with_role(array['ADMIN', 'MANAGER'])));

-- `delete` KURALI YOK: satır bazlı güvenlik altında kuralı olmayan işlem
-- tamamen reddediliyor. Silme yumuşak (`deleted_at_ms`), yani gerçek `delete`
-- bir hata olurdu — geçmiş gider kayıtlarının etiketini götürürdü.
grant select, insert, update on public.expense_categories to authenticated;
grant select, insert, update on public.expense_items to authenticated;

-- `insert`/`update` verildi ama `delete` AÇIKÇA geri alınıyor: `grant` yalnız
-- ekliyor, var olanı kaldırmıyor. Boş bir PostgreSQL'de fark yok ama canlıda
-- Supabase her yeni tabloyu üç role bütün ayrıcalıklarla açıyor — yani bu
-- satır olmadan `authenticated` `delete` yetkisini korur. `0004`/`0008`/
-- `0009`/`0010`da dört kez yaşanan hatanın aynısı.
revoke delete on public.expense_categories from authenticated;
revoke delete on public.expense_items from authenticated;

-- `anon`a hiçbir yetki yok. Bu tablolar salonun iç muhasebesi; ziyaretçinin
-- göreceği hiçbir şey taşımıyor.
revoke all on public.expense_categories from anon;
revoke all on public.expense_items from anon;

grant select, insert, update, delete on public.expense_categories to service_role;
grant select, insert, update, delete on public.expense_items to service_role;
