-- ---------------------------------------------------------------------------
-- Gider kategorileri: iki seviye, salon yalıtımı, sistem satırı silinemez
-- ---------------------------------------------------------------------------
-- `0011`in sınandığı yer. Bu tablolar salon sahibinin KENDİ düzenlediği bir
-- liste tutuyor ("eklenebilir çıkarılabilir") ve testin asıl işi, o
-- serbestliğin kırabileceği üç şeyi korumak:
--
--   1. Kodun yazdığı kategoriler (`COMMISSION`, `MARKET`, `MEMBERSHIP`)
--      listeden ÇIKARILAMAMALI. Çıkarılırsa seans tamamlandığında yazılacak
--      hakediş kaydının gideceği yer kalmaz — uygulamanın sessizce para
--      kaybetmesi demek.
--   2. Bir salonun alt kalemi BAŞKA salonun ana kategorisine bağlanamamalı.
--      Satır bazlı güvenlik bunu yakalamıyor: iki satırın da `tenant_id`si
--      kendi kuralından geçiyor. Yakalayan şey bileşik yabancı anahtar.
--   3. Silme GERÇEK silme olmamalı. Mart ayında "Mali müşavir" diye yazılmış
--      bir gider, kalem Eylül'de çıkarıldığında raporda isimsiz kalmamalı.
--
-- ÜÇ SEVİYE AYRICA SINANMIYOR, çünkü sınanacak bir şey yok: `expense_items`in
-- gösterebileceği tek şey bir ana kategori ve `expense_categories`te
-- `parent_id` diye bir kolon hiç yok. Üç seviye yapısal olarak imkânsız —
-- tetikleyiciyle değil, modelle. `parent_id`li tek tablo seçilseydi burada
-- bir test ve şemada bir tetikleyici gerekirdi.
--
-- ÖNEMLİ: buradaki her iddia HEM boş bir PostgreSQL'de (bu testin koştuğu
-- yer) HEM de canlı Supabase projesinde doğru olmak zorunda — `60`ın başında
-- yazılı gerekçeyle.
--
-- Buradaki korumalar MUTASYONLA sınandı — `0011`in dördü (30.11.2026),
-- `0012`nin altısı (01.12.2026): her biri migrasyondan tek tek kaldırıldı ve
-- testin düştüğü görüldü. Geçen bir test, koruduğunu sandığı şeyi gerçekten
-- koruduğunu kanıtlamıyor.
--
-- `0012`de bu tam olarak işe yaradı. Bölüm 5h ilk yazımında alt kalemleri olan
-- bir kategoriyi siliyordu ve geçiyordu; mutasyon, geçme sebebinin
-- `ledger_entries` değil `expense_items`in kendi yabancı anahtarı olduğunu
-- gösterdi. Test o yüzden alt kalemi olmayan bir kategoriye taşındı.
--
-- Mutasyonların ayrı ayrı TEMİZ veritabanlarında koşması şart: aynı veritabanı
-- yeniden kullanıldığında ilk test dosyası çift kayıt hatasıyla patlıyor, altı
-- mutasyon da "düştü" görünüyor ve hiçbiri sınanmamış oluyor.
-- ---------------------------------------------------------------------------

-- İki salon: tek salonla "yalnızca kendi salonunu görüyor" iddiası sınanamaz.
-- Üç personel: yönetici, eğitmen (görmemeli) ve öteki salonun yöneticisi.
-- Kimlik öneki dosya numarasıyla eşleşiyor (`90...`), öteki testlerle
-- çakışmasın.
insert into auth.users (id, email) values
    ('90000000-0000-0000-0000-0000000000a1', 'a90-admin@salon.test'),
    ('90000000-0000-0000-0000-0000000000a3', 'a90-egitmen@salon.test'),
    ('90000000-0000-0000-0000-0000000000b1', 'b90-admin@salon.test');

insert into public.gyms (id, name) values
    ('90000000-0000-0000-0000-000000000001', 'Gider Salonu A'),
    ('90000000-0000-0000-0000-000000000002', 'Gider Salonu B');

insert into public.gym_users (user_id, gym_id, role) values
    ('90000000-0000-0000-0000-0000000000a1', '90000000-0000-0000-0000-000000000001', 'ADMIN'),
    ('90000000-0000-0000-0000-0000000000a3', '90000000-0000-0000-0000-000000000001', 'TRAINER'),
    ('90000000-0000-0000-0000-0000000000b1', '90000000-0000-0000-0000-000000000002', 'ADMIN');

-- Salon A: bir sistem kategorisi, bir de salon sahibinin kendi eklediği.
insert into public.expense_categories
    (id, tenant_id, name, system_code, sort_order, created_at_ms, updated_at_ms)
values ('90-a-hakedis', '90000000-0000-0000-0000-000000000001',
        'Hakediş', 'COMMISSION', 10, 10, 10),
       ('90-a-dis-hizmet', '90000000-0000-0000-0000-000000000001',
        'Dış hizmet', null, 20, 10, 10),
       -- Salon B'nin kendi kategorisi: yalıtım bunun üzerinden sınanıyor.
       ('90-b-pazarlama', '90000000-0000-0000-0000-000000000002',
        'Pazarlama', null, 10, 10, 10);

insert into public.expense_items
    (id, tenant_id, category_id, name, sort_order, created_at_ms, updated_at_ms)
values ('90-a-musavir', '90000000-0000-0000-0000-000000000001',
        '90-a-dis-hizmet', 'Mali müşavir', 10, 10, 10),
       ('90-a-ilaclama', '90000000-0000-0000-0000-000000000001',
        '90-a-dis-hizmet', 'İlaçlama', 20, 10, 10);

-- ─── 1. Yetki katmanı ──────────────────────────────────────────────────────
do $$
declare
    t text;
begin
    foreach t in array array['expense_categories', 'expense_items'] loop
        -- `anon`: hiçbir yetki. Bu tablolar salonun iç muhasebesi.
        if has_table_privilege('anon', 'public.' || t, 'select')
           or has_table_privilege('anon', 'public.' || t, 'insert')
           or has_table_privilege('anon', 'public.' || t, 'update')
           or has_table_privilege('anon', 'public.' || t, 'delete') then
            raise exception '`anon` % üzerinde yetkili; hiçbir yetkisi olmamalı', t;
        end if;

        -- `authenticated`: okur, yazar, günceller — ama SİLEMEZ.
        if not has_table_privilege('authenticated', 'public.' || t, 'select') then
            raise exception '`authenticated` % okuyamıyor; liste gösterilemez', t;
        end if;
        if not has_table_privilege('authenticated', 'public.' || t, 'insert') then
            raise exception '`authenticated` % tablosuna yazamıyor; kalem EKLENEMEZ', t;
        end if;
        if not has_table_privilege('authenticated', 'public.' || t, 'update') then
            raise exception '`authenticated` % tablosunu güncelleyemiyor; kalem ÇIKARILAMAZ (silme yumuşak)', t;
        end if;
        if has_table_privilege('authenticated', 'public.' || t, 'delete') then
            raise exception
                '`authenticated` % üzerinde silebiliyor; silme yumuşak olmalı, '
                'yoksa geçmiş gider kayıtları etiketini kaybeder', t;
        end if;
    end loop;

    raise notice 'Gider kategorisi yetkileri doğru: anon kapalı, authenticated okur/yazar/günceller, silemez.';
end
$$;

-- ─── 2. `delete` KURALI olmamalı ───────────────────────────────────────────
-- Yetki katmanının yedeği: geniş bir kural yazan biri (ör. `for all`) silmeyi
-- sessizce açabilir, çünkü `for all` `delete`i de kapsıyor.
do $$
declare
    bulunan text;
begin
    select string_agg(tablename || '.' || policyname || ' (' || cmd || ')', ', ')
      into bulunan
      from pg_policies
     where schemaname = 'public'
       and tablename in ('expense_categories', 'expense_items')
       and cmd in ('DELETE', 'ALL');
    if bulunan is not null then
        raise exception
            'Gider kategorilerinde silmeyi kapsayan kural var (%); silme yumuşak olmalı',
            bulunan;
    end if;
end
$$;

-- ─── 3. Davranış: salon yalıtımı ve rol kapısı ─────────────────────────────
set role authenticated;

set test.uid = '90000000-0000-0000-0000-0000000000a1';   -- Salon A yöneticisi
do $$
declare k int; a int;
begin
    select count(*) into k from public.expense_categories;
    select count(*) into a from public.expense_items;
    if k <> 2 then
        raise exception 'Salon A yöneticisi % ana kategori görüyor; yalnız kendi salonunun 2 kategorisini görmeli', k;
    end if;
    if a <> 2 then
        raise exception 'Salon A yöneticisi % alt kalem görüyor; 2 görmeli', a;
    end if;
    raise notice 'Yönetici yalnızca kendi salonunun kategorilerini görüyor — doğru.';
end
$$;

set test.uid = '90000000-0000-0000-0000-0000000000a3';   -- Salon A eğitmeni
do $$
declare k int; a int;
begin
    -- Eğitmen HİÇBİR ŞEY görmemeli ve bu, finans ekranının görünürlüğüyle aynı
    -- karar: `RoleAccess.FINANCE.visibleTo` eğitmeni dışarıda tutuyor. Gider
    -- kategorilerini ona okutmak, görmediği bir ekranın sözlüğünü açmak olurdu.
    -- `contact_requests`ten BİLEREK farklı: orada eğitmen görüyor, çünkü
    -- talebi arayacak kişi o olabilir.
    select count(*) into k from public.expense_categories;
    select count(*) into a from public.expense_items;
    if k <> 0 or a <> 0 then
        raise exception
            'Eğitmen % kategori ve % alt kalem görüyor; finans ekranını göremediği için 0 görmeli',
            k, a;
    end if;
    raise notice 'Eğitmen gider kategorilerini görmüyor — finans görünürlüğüyle tutarlı.';
end
$$;

set test.uid = '90000000-0000-0000-0000-0000000000b1';   -- Salon B yöneticisi
do $$
declare k int;
begin
    select count(*) into k from public.expense_categories;
    if k <> 1 then
        raise exception 'Salon B yöneticisi % kategori görüyor; yalnız kendi 1 kategorisini görmeli', k;
    end if;
    raise notice 'Salon B kendi kategorisini görüyor, A''nınkileri görmüyor — doğru.';
end
$$;

reset role;

-- ─── 4. Kısıtlar: listeyi düzenlemenin kıramayacağı şeyler ────────────────
-- Tablo sahibi olarak koşuyor; sınanan şey satır bazlı güvenlik değil, ŞEMA.
-- Bu bölüm en sonda, çünkü satırları değiştiriyor ve yukarıdaki sayımları
-- bozmaması gerekiyor.
do $$
begin
    -- 4a. Sistem kategorisi ARŞİVLENEMEZ.
    begin
        update public.expense_categories
           set deleted_at_ms = 99
         where id = '90-a-hakedis';
        raise exception
            'Sistem kategorisi (`COMMISSION`) arşivlenebildi; kodun yazdığı '
            'kategori listeden çıkarılamamalı';
    exception when check_violation then
        raise notice 'Sistem kategorisi arşivlenemiyor — doğru.';
    end;

    -- 4b. Ama ADI değiştirilebilir: ekranda ne yazdığı salonun kendi dili.
    update public.expense_categories
       set name = 'Eğitmen hakedişi', updated_at_ms = 100
     where id = '90-a-hakedis';
    if not exists (select 1 from public.expense_categories
                    where id = '90-a-hakedis' and name = 'Eğitmen hakedişi') then
        raise exception 'Sistem kategorisinin adı değiştirilemedi; ad serbest olmalı';
    end if;
    raise notice 'Sistem kategorisinin adı değiştirilebiliyor — doğru.';

    -- 4c. Bir salonun alt kalemi BAŞKA salonun kategorisine bağlanamaz.
    begin
        insert into public.expense_items
            (id, tenant_id, category_id, name, created_at_ms, updated_at_ms)
        values ('90-sizma', '90000000-0000-0000-0000-000000000001',
                '90-b-pazarlama', 'Sızdırılmış kalem', 10, 10);
        raise exception
            'Salon A''nın alt kalemi salon B''nin kategorisine bağlandı; '
            'bileşik yabancı anahtar bunu engellemeliydi';
    exception when foreign_key_violation then
        raise notice 'Salonlar arası bağlama engellendi — bileşik yabancı anahtar çalışıyor.';
    end;

    -- 4d. Aynı kategori altında aynı adlı İKİ AKTİF kalem olamaz.
    begin
        insert into public.expense_items
            (id, tenant_id, category_id, name, created_at_ms, updated_at_ms)
        values ('90-musavir-2', '90000000-0000-0000-0000-000000000001',
                '90-a-dis-hizmet', 'mali müşavir', 10, 10);
        raise exception 'Aynı adlı ikinci aktif kalem eklendi; liste çift kayıt tutmamalı';
    exception when unique_violation then
        raise notice 'Aynı adlı ikinci aktif kalem engellendi (büyük/küçük harf duyarsız) — doğru.';
    end;

    -- 4e. Kalem ÇIKARILIP aynı adla yeniden eklenebilir.
    --
    -- Tekliğin "aktif satırlar" ile sınırlı olmasının sebebi bu: salon sahibi
    -- bir kalemi çıkarıp fikrini değiştirdiğinde geri ekleyemiyor olsaydı,
    -- "çıkarılabilir" özelliği tek yönlü bir kapı olurdu.
    update public.expense_items
       set deleted_at_ms = 200, updated_at_ms = 200
     where id = '90-a-musavir';

    insert into public.expense_items
        (id, tenant_id, category_id, name, created_at_ms, updated_at_ms)
    values ('90-musavir-yeni', '90000000-0000-0000-0000-000000000001',
            '90-a-dis-hizmet', 'Mali müşavir', 210, 210);

    raise notice 'Çıkarılan kalem aynı adla yeniden eklenebiliyor — doğru.';

    -- 4f. Arşivlenen kalem KAYBOLMUYOR: geçmiş raporu onun adını okuyacak.
    if not exists (select 1 from public.expense_items
                    where id = '90-a-musavir' and deleted_at_ms is not null) then
        raise exception
            'Arşivlenen kalem satırı yok; gerçekten silinmişse geçmiş gider '
            'kayıtları etiketini kaybeder';
    end if;
    raise notice 'Arşivlenen kalem satır olarak duruyor — geçmişin etiketi korunuyor.';
end
$$;

-- ─── 5. Defter kaydının kategoriye bağlanması (`0012`) ─────────────────────
-- `0012`nin sınandığı yer. Buradaki iddialar iki şeyi koruyor:
--
--   1. Panel artık deftere yazıyor; yazdığı satır BAŞKA salonun kategorisine
--      bağlanamamalı. Bölüm 4c'nin aynısı, ama bu kez `ledger_entries`ten.
--   2. Boş açıklama. Bu kural bugüne kadar YALNIZCA Kotlin'de vardı
--      (`LedgerRepository.record`); panel ikinci istemci olunca kuralın
--      kopyalanması gerekiyordu. Kopyalanmadı, veritabanına taşındı — bu test
--      kuralın gerçekten orada olduğunu söylüyor.
--
-- Bölüm 4'ten SONRA, çünkü o bölüm `90-a-musavir`i arşivliyor ve 5f tam olarak
-- arşivlenmiş bir kaleme bağlanabildiğini sınıyor.
do $$
begin
    -- 5a. Kendi salonunun kategorisi ve kalemi: kabul.
    insert into public.ledger_entries
        (id, tenant_id, type, category, amount_minor, payment_method,
         category_id, expense_item_id, description, occurred_at_ms, created_at_ms)
    values ('90-defter-1', '90000000-0000-0000-0000-000000000001', 'EXPENSE', 'OTHER',
            450000, 'CASH', '90-a-dis-hizmet', '90-a-ilaclama',
            'Eylül ilaçlama', 300, 300);
    raise notice 'Defter kaydı kendi salonunun kategori ve kalemine bağlanıyor — doğru.';

    -- 5b. Salon A'nın defter kaydı salon B'nin kategorisine bağlanamaz.
    --
    -- Satır bazlı güvenlik bunu YAKALAMIYOR: kaydın `tenant_id`si A ve A'nın
    -- kuralından geçiyor, hedef kategori de B'nin kuralından. Yakalayan şey
    -- yabancı anahtarın bileşik olması.
    begin
        insert into public.ledger_entries
            (id, tenant_id, type, category, amount_minor, payment_method,
             category_id, description, occurred_at_ms, created_at_ms)
        values ('90-defter-sizma', '90000000-0000-0000-0000-000000000001', 'EXPENSE', 'OTHER',
                1000, 'CASH', '90-b-pazarlama', 'Sızdırılmış gider', 300, 300);
        raise exception
            'Salon A''nın defter kaydı salon B''nin kategorisine bağlandı; '
            'bileşik yabancı anahtar bunu engellemeliydi';
    exception when foreign_key_violation then
        raise notice 'Defterde salonlar arası bağlama engellendi — doğru.';
    end;

    -- 5c. Olmayan kategori: kabul edilmemeli. Elle yazılmış bir kimlik ya da
    -- panelin eski bir listeden gönderdiği kimlik sessizce yazılmasın.
    begin
        insert into public.ledger_entries
            (id, tenant_id, type, category, amount_minor, payment_method,
             category_id, description, occurred_at_ms, created_at_ms)
        values ('90-defter-hayalet', '90000000-0000-0000-0000-000000000001', 'EXPENSE', 'OTHER',
                1000, 'CASH', 'boyle-bir-kategori-yok', 'Hayalet', 300, 300);
        raise exception 'Olmayan kategoriye bağlı defter kaydı yazıldı';
    exception when foreign_key_violation then
        raise notice 'Olmayan kategoriye bağlanmak engellendi — doğru.';
    end;

    -- 5d. Boş açıklama: kabul edilmemeli. Sadece boşluk da boş sayılıyor,
    -- çünkü `btrim` sonrası ikisi de aynı şey ve raporda ikisi de isimsiz
    -- satır olarak görünür.
    begin
        insert into public.ledger_entries
            (id, tenant_id, type, category, amount_minor, payment_method,
             description, occurred_at_ms, created_at_ms)
        values ('90-defter-bos', '90000000-0000-0000-0000-000000000001', 'EXPENSE', 'OTHER',
                1000, 'CASH', '   ', 300, 300);
        raise exception
            'Boşluktan oluşan açıklamayla defter kaydı yazıldı; kural '
            '(`LedgerRepository.record`''ta vardı) veritabanında da olmalı';
    exception when check_violation then
        raise notice 'Boş açıklama engellendi — kural artık iki istemci için de tek yerde.';
    end;

    -- 5e. Kategorisiz kayıt HÂLÂ yazılabilir.
    --
    -- Kolonlar `null` olabilir olmak zorunda: mevcut 34 satırda yok ve kodun
    -- yazdığı kayıtlar (hakediş, market satışı) alt kalem taşımıyor. Kolonları
    -- `not null` yapmak, uygulamanın seans tamamlayamaması demekti.
    insert into public.ledger_entries
        (id, tenant_id, type, category, amount_minor, payment_method,
         description, occurred_at_ms, created_at_ms)
    values ('90-defter-kategorisiz', '90000000-0000-0000-0000-000000000001', 'PAYMENT',
            'MEMBERSHIP', 240000, 'CASH', 'üyelik tahsilatı', 300, 300);
    raise notice 'Kategorisiz defter kaydı hâlâ yazılabiliyor — uygulama akışı bozulmadı.';

    -- 5f. ARŞİVLENMİŞ kaleme bağlanabilir.
    --
    -- Bu bir kaçak değil, amacın kendisi: salon sahibi "Mali müşavir"i Eylül'de
    -- çıkardığında Mart'ta yazılmış kayıt ona bağlı kalıyor ve rapor adını
    -- okumaya devam ediyor. Kısıt konsaydı eski kayıtlar etiketsiz kalırdı.
    insert into public.ledger_entries
        (id, tenant_id, type, category, amount_minor, payment_method,
         category_id, expense_item_id, description, occurred_at_ms, created_at_ms)
    values ('90-defter-arsiv', '90000000-0000-0000-0000-000000000001', 'EXPENSE', 'OTHER',
            500000, 'CASH', '90-a-dis-hizmet', '90-a-musavir',
            'Mart müşavirlik', 310, 310);
    raise notice 'Arşivlenmiş kaleme bağlanabiliyor — geçmişin etiketi korunuyor.';

    -- 5f-2. Kalem dolu, ana kategori boş: kabul edilmemeli.
    --
    -- Rapor `category_id`ye göre gruplayacak; kalemi olup kategorisi olmayan
    -- satır hiçbir grupta sayılmaz ve toplamlar sessizce eksik çıkar.
    begin
        insert into public.ledger_entries
            (id, tenant_id, type, category, amount_minor, payment_method,
             expense_item_id, description, occurred_at_ms, created_at_ms)
        values ('90-defter-yetim', '90000000-0000-0000-0000-000000000001', 'EXPENSE', 'OTHER',
                1000, 'CASH', '90-a-ilaclama', 'Başlıksız kalem', 300, 300);
        raise exception
            'Ana kategorisi olmayan alt kalem kaydı yazıldı; rapor onu hiçbir '
            'başlık altında sayamaz';
    exception when check_violation then
        raise notice 'Kategorisiz kalem kaydı engellendi — doğru.';
    end;

    -- 5g. Bağlı bir KALEM gerçekten silinemez.
    --
    -- `authenticated`te `delete` yetkisi yok (bölüm 1), ama `service_role` ve
    -- SQL Editor için yol açık. `on delete restrict` olmasaydı oradan gelen
    -- kazara bir silme defter satırını sessizce koparırdı.
    begin
        delete from public.expense_items where id = '90-a-ilaclama';
        raise exception
            'Defter kaydının bağlı olduğu kalem silinebildi; '
            '`on delete restrict` bunu engellemeliydi';
    exception when foreign_key_violation then
        raise notice 'Bağlı kalem silinemiyor — defter satırı kopmuyor.';
    end;

    -- 5h. Bağlı bir KATEGORİ de silinemez — ve bu, ALT KALEMİ OLMAYAN bir
    -- kategoriyle sınanıyor.
    --
    -- Detay önemli: ilk yazımda alt kalemleri olan `90-a-dis-hizmet`
    -- siliniyordu ve test geçiyordu, ama `ledger_entries` yüzünden değil —
    -- `expense_items`in `0011`den gelen yabancı anahtarı silmeyi zaten
    -- engelliyordu. MUTASYON bunu ortaya çıkardı: `ledger_entries`in
    -- `restrict`i `set null`a çevrildiğinde test yine geçmişti, yani
    -- koruduğunu sandığı şeyi hiç sınamıyordu.
    --
    -- Alt kalemi olmayan bir kategoriyle tek engel `ledger_entries`in kendi
    -- yabancı anahtarı kalıyor. `90-b-pazarlama` salon B'nin ve alt kalemi yok;
    -- ona bağlanan defter kaydı da salon B'nin olmak zorunda (5b).
    insert into public.ledger_entries
        (id, tenant_id, type, category, amount_minor, payment_method,
         category_id, description, occurred_at_ms, created_at_ms)
    values ('90-defter-b', '90000000-0000-0000-0000-000000000002', 'EXPENSE', 'OTHER',
            120000, 'CARD', '90-b-pazarlama', 'Instagram reklamı', 320, 320);

    begin
        delete from public.expense_categories where id = '90-b-pazarlama';
        raise exception
            'Defter kaydının bağlı olduğu kategori silinebildi; '
            '`on delete restrict` bunu engellemeliydi';
    exception when foreign_key_violation then
        raise notice 'Bağlı kategori silinemiyor (alt kalemi olmasa bile) — doğru.';
    end;
end
$$;
