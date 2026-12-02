-- ---------------------------------------------------------------------------
-- `anon` yüzeyi: yetki katmanı kural katmanından geniş olamaz
-- ---------------------------------------------------------------------------
-- `0013`ün sınandığı yer. Buradaki iddialar tek tek tablo saymıyor, KATALOGU
-- geziyor — ve bunun sebebi bu depoda beş kez kanıtlandı: elle sayılan bir
-- liste yeni tablo eklendiğinde sessizce eskiyor. `0011`in içindeki not
-- dördünü sayıyor, `0011` beşincisiydi.
--
-- Bir sonraki tablo bu testi geçmek zorunda ve testi geçmesi için
-- migrasyonda hiçbir şey yazmaya gerek yok: `0013` varsayılan yetkiden
-- `anon`u çıkardı. Yani test artık "unuttun mu" diye sormuyor, "kök hâlâ
-- kapalı mı" diye soruyor.
--
-- ÖNEMLİ: buradaki her iddia HEM boş bir PostgreSQL'de HEM de canlı Supabase
-- projesinde doğru olmak zorunda — `60`ın başında yazılı gerekçeyle.
-- ---------------------------------------------------------------------------

-- ─── 1. `anon` yalnızca `announcements` okuyabilir, başka hiçbir şey ──────
do $$
declare
    t record;
    yetkiler text[];
    bulunan text;
    fazlalar text := '';
begin
    for t in
        select c.relname as ad
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r'
         order by c.relname
    loop
        yetkiler := array[]::text[];
        foreach bulunan in array array[
            'select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'
        ]
        loop
            if has_table_privilege('anon', 'public.' || t.ad, bulunan) then
                yetkiler := yetkiler || bulunan;
            end if;
        end loop;

        if t.ad = 'announcements' then
            -- Ziyaretçinin görmesi gereken tek şey — ve yalnızca OKUMA.
            if yetkiler <> array['select'] then
                fazlalar := fazlalar || format(
                    E'\n  %s: `anon` yetkileri %s; yalnızca {select} olmalı',
                    t.ad, yetkiler);
            end if;
        elsif array_length(yetkiler, 1) is not null then
            fazlalar := fazlalar || format(
                E'\n  %s: `anon` %s yetkisine sahip; hiçbiri olmamalı',
                t.ad, yetkiler);
        end if;
    end loop;

    if fazlalar <> '' then
        -- Parçalar `||` ile birleştiriliyor: `E'...'` sabitlerinin örtük
        -- birleştirmesini ayrıştırıcı kabul etmiyor (düz `'...'` sabitlerinde
        -- çalışıyor, bu yüzden gözden kaçması kolay).
        raise exception '%', format(
            E'`anon` belgelenen niyetten geniş (`0005`: yalnızca duyurular):%s'
            || E'\n\nYeni bir tablo eklendiyse ELLE `revoke` yazmak gerekmiyor — '
            || E'`0013` varsayılan yetkiden `anon`u çıkardı. Bu hata görünüyorsa '
            || E'kök yeniden açılmış demektir.',
            fazlalar);
    end if;

    raise notice '`anon` yalnızca announcements okuyabiliyor — doğru.';
end
$$;

-- ─── 2. Genel değişmez: okuyabilen rolün o tabloda bir KURALI olmalı ──────
-- Bölüm 1 bugünkü doğru yanıtı sabitliyor; bu bölüm KURALI sabitliyor.
-- İkisi ayrı: biri "announcements" diye tablo adı biliyor, öteki hiçbir tablo
-- adı bilmiyor. Yarın ziyaretçiye ikinci bir tablo açılırsa bölüm 1
-- güncellenecek, ama bu bölüm o tabloda anon'u kapsayan bir kural olmasını
-- yine isteyecek — yetki verip kural yazmayı unutmak, tabloyu TAMAMEN açmak
-- demek (kuralsız tablo değil; kuralı olmayan rol hiçbir satır görmez, ama
-- yetkiyi verip kuralı `using (true)` yazan biri her şeyi açar).
do $$
declare
    t record;
    kuralsiz text := '';
begin
    for t in
        select c.relname as ad
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r'
           and has_table_privilege('anon', c.oid, 'select')
    loop
        if not exists (
            select 1 from pg_policies p
             where p.schemaname = 'public' and p.tablename = t.ad
               and p.cmd in ('SELECT', 'ALL')
               and ('anon' = any (p.roles) or 'public' = any (p.roles))
        ) then
            kuralsiz := kuralsiz || ' ' || t.ad;
        end if;
    end loop;

    if kuralsiz <> '' then
        raise exception
            '`anon` şu tabloları okuyabiliyor ama onları kapsayan bir SELECT '
            'kuralı yok:%. Yetki katmanı kural katmanından geniş.', kuralsiz;
    end if;

    raise notice '`anon`un okuyabildiği her tablonun onu kapsayan kuralı var — doğru.';
end
$$;

-- ─── 3. `TRUNCATE` hiçbir istemci rolünde olamaz ──────────────────────────
-- Ayrı bölüm, çünkü sınadığı şey ötekilerden FARKLI bir sınıf: `TRUNCATE`
-- satır bazlı güvenliğe tabi değil. `DELETE`i `0008` geri aldı ve `60` onu
-- koruyor, ama `DELETE` yetkisi olsaydı bile kurallar süzecekti — `TRUNCATE`i
-- hiçbir kural süzmüyor. Yani burada kaybedilen şey "ikinci katman" değil,
-- katmanın kendisi.
do $$
declare
    t record;
    r text;
    bulunan text := '';
begin
    for t in
        select c.relname as ad
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r'
    loop
        foreach r in array array['anon', 'authenticated'] loop
            if has_table_privilege(r, 'public.' || t.ad, 'truncate') then
                bulunan := bulunan || format(' %s.%s', r, t.ad);
            end if;
        end loop;
    end loop;

    if bulunan <> '' then
        raise exception
            'İstemci rolünde `TRUNCATE` yetkisi var:%. `TRUNCATE` satır bazlı '
            'güvenliğe TABİ DEĞİL — tabloyu boşaltır ve hiçbir kural araya '
            'girmez.', bulunan;
    end if;

    raise notice 'Hiçbir istemci rolünde TRUNCATE yok — doğru.';
end
$$;

-- ─── 4. Daraltma FAZLA ileri gitmedi: her KURALIN yetkisi olmalı ──────────
-- `0013` geniş bir `revoke ... on all tables` çalıştırıyor. Yanlışlıkla
-- `authenticated`ın okuma/yazmasını da almış olsaydı uygulama ve panel
-- çalışmaz hâle gelirdi — ve bu, öteki testlerin çoğunda "0 satır görüyor"
-- biçiminde, sanki erişim kuralı çalışıyormuş gibi görünürdü.
--
-- İddia bölüm 2'nin AYNASI: orada "yetki varsa kural olmalı", burada "kural
-- varsa yetki olmalı". Kuralı olup yetkisi olmayan rol o işi hiç yapamıyor ve
-- kural ÖLÜ — kimse fark etmiyor, çünkü ölü kural da sessiz.
--
-- Beklenen yetkiler ELLE SAYILMIYOR, kurallardan türetiliyor: elle sayılan bir
-- liste bu depoda beş kez eskidi. İlk yazımda "her tabloda select+insert+update
-- olmalı" diye sayılmıştı ve test düştü — `gyms`, `gym_users` ve
-- `member_health_updates`te `authenticated`ın ekleme yetkisi zaten yoktu.
-- Düşen şey migrasyon değil, varsayımdı.
do $$
declare
    k record;
    gerekli text;
    olu text := '';
begin
    for k in
        select p.tablename, p.policyname, p.cmd, p.roles
          from pg_policies p
         where p.schemaname = 'public'
    loop
        gerekli := case k.cmd
            when 'SELECT' then 'select'
            when 'INSERT' then 'insert'
            when 'UPDATE' then 'update'
            when 'DELETE' then 'delete'
            else null
        end;
        continue when gerekli is null;   -- `ALL` kuralı yok (`60` koruyor)

        -- `public` rolü herkesi kapsıyor; onu `authenticated` üzerinden
        -- sınamak yeterli (anon tarafı bölüm 1 ve 2'de).
        if 'authenticated' = any (k.roles) or 'public' = any (k.roles) then
            if not has_table_privilege('authenticated', 'public.' || k.tablename, gerekli) then
                olu := olu || format(' %s.%s(%s)', k.tablename, k.policyname, k.cmd);
            end if;
        end if;
    end loop;

    if olu <> '' then
        raise exception
            'Şu kuralların arkasında YETKİ yok, yani ölüler:%. Kural '
            '`authenticated`a izin veriyor ama rol o işi tablo düzeyinde '
            'yapamıyor — erişim sessizce çalışmıyor.', olu;
    end if;

    raise notice 'Her kuralın arkasında yetkisi var — daraltma hedefi aşmadı.';
end
$$;

-- ─── 5. Kök kapalı mı: varsayılan yetkilerde `anon` olmamalı ──────────────
-- DİKKAT: bu iddia YEREL veritabanında boş geçiyor, çünkü varsayılan
-- yetkileri Supabase platformu kuruyor ve boş bir PostgreSQL'de hiç yok.
-- Yine de burada duruyor ve silinmemeli: canlıda anlamlı olan tek iddia bu.
-- Yerelde boş geçmesi onu yanlış yapmıyor, yalnızca yerelde sınanamaz
-- yapıyor — canlıdaki karşılığı uygulamadan sonra elle ölçüldü (02.12.2026).
do $$
declare
    bulunan text;
begin
    select string_agg(d.defaclacl::text, ' ')
      into bulunan
      from pg_default_acl d
      join pg_namespace n on n.oid = d.defaclnamespace
     where n.nspname = 'public'
       and d.defaclobjtype = 'r'
       and pg_get_userbyid(d.defaclrole) = 'postgres'
       and d.defaclacl::text like '%anon=%';

    if bulunan is not null then
        raise exception
            'Varsayılan yetkilerde `anon` hâlâ var (%). Yeni tablolar yine '
            'ziyaretçiye açılacak — `0013`ün kapattığı kök yeniden açılmış.',
            bulunan;
    end if;

    raise notice 'Varsayılan yetkilerde `anon` yok — yeni tablolar kapalı doğuyor.';
end
$$;

-- ─── 6. Kökte `delete` de olmamalı (`0014`) ───────────────────────────────
-- `0013` kökü yalnızca `anon` için kapattı; ölçüm sonradan gösterdi ki
-- varsayılan `authenticated`a hâlâ `delete` veriyordu (`arwdm` içindeki `d`).
-- Yani `0008`in işi her yeni tabloda yeniden yazılmak zorundaydı — tam da
-- `0013`ün bitirmeye çalıştığı döngü.
--
-- Bölüm 5'teki uyarının aynısı geçerli: bu iddia YEREL veritabanında anlamlı,
-- çünkü `00_auth_stub.sql` varsayılanı kuruyor ve migrasyonlar onu
-- daraltıyor. Canlıdaki karşılığı uygulamadan sonra elle ölçüldü.
do $$
declare
    acl text;
begin
    select d.defaclacl::text
      into acl
      from pg_default_acl d
      join pg_namespace n on n.oid = d.defaclnamespace
     where n.nspname = 'public'
       and d.defaclobjtype = 'r'
       and pg_get_userbyid(d.defaclrole) = 'postgres';

    if acl is null then
        raise notice 'Varsayılan yetki girdisi yok — sınanacak bir şey yok.';
        return;
    end if;

    -- ACL harfleri: a=insert r=select w=update d=DELETE D=truncate
    -- x=references t=trigger. Aranan şey istemci rollerinin `d`si.
    if acl ~ 'anon=[^/]*d' or acl ~ 'authenticated=[^/]*d' then
        raise exception
            'Varsayılan yetkilerde istemci rolüne `delete` veriliyor (%). '
            'Yeni her tabloda `0008`in iptali elle yazılmak zorunda kalır.',
            acl;
    end if;

    raise notice 'Varsayılan yetkilerde istemci rolüne `delete` yok — doğru.';
end
$$;
