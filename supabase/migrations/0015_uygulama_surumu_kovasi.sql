-- ---------------------------------------------------------------------------
-- 0015 — Uygulama sürümü kovası (uzaktan güncellemenin dağıtım yüzeyi)
-- ---------------------------------------------------------------------------
-- Uygulama mağazada yayınlanmıyor (karar, 04.11.2026); telefonlara elden APK
-- kuruluyor. Yani her güncelleme, APK'yı indirip her cihaza USB ile kurmak
-- demek. Bu kova o zincirin yerine geçiyor: APK ve onu tarif eden küçük bir
-- manifest burada duruyor, uygulama kendisi bakıp indiriyor.
--
-- Sözleşmenin tamamı `docs/uzaktan-guncelleme.md` içinde. Buradaki iki dosya
-- adı bilinçli olarak sabittir ve hem panel hem uygulama aynı adları biliyor:
--
--   surum.json             → tek değişken işaretçi: hangi sürüm güncel
--   nonstop-<X.Y.Z>.apk    → sürüm başına bir dosya, ASLA üzerine yazılmıyor
--
-- APK'ların sürüm başına ayrı dosya olması bilinçli: tek bir `nonstop.apk`
-- üzerine yazılsaydı, bir telefon indirmeye başladıktan sonra yayınlanan yeni
-- bir sürüm indirmenin ortasında dosyayı değiştirir ve inen baytların SHA-256'sı
-- manifesttekiyle tutmazdı. Kullanıcı tarafında bunun görüntüsü "güncelleme
-- bozuk" olurdu ve sebebi hiçbir yerde görünmezdi.

-- `storage` şeması yalnızca Supabase'de var; yerel test ortamı çıplak bir
-- PostgreSQL. Gerekçe ve bedeli 0006'daki aynı blokta yazılı: depolama
-- kuralları yerel testlerde SINANMIYOR, Supabase üzerinde elle doğrulanmalı.
do $$
begin
    if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
        raise notice 'storage şeması yok (yerel test) — uygulama sürümü kovası atlandı.';
        return;
    end if;

    -- ------------------------------------------------------------------
    -- Kova
    -- ------------------------------------------------------------------
    -- `public = true` ZORUNLU, kolaylık değil: güncelleme kontrolü **oturum
    -- açılmadan** çalışmak zorunda. Sebebi döngüsel: sunucu şeması ilerleyip
    -- eski istemciyi kıracak hâle geldiğinde, kullanıcı giriş YAPAMAYABİLİR —
    -- ve tam o anda güncellemeye en çok ihtiyacı vardır. Manifest yalnızca
    -- oturumlu okunabilseydi, uygulamayı kurtaracak bilgi giriş yapamayan
    -- kullanıcıya kapalı olurdu.
    --
    -- Kovaya giren her şey HERKESE AÇIK. Buraya yalnızca dağıtılan APK ve onun
    -- manifesti giriyor; ikisi de zaten dağıtılmak için var.
    --
    -- `file_size_limit`: APK bugün ~20 MB. 100 MB sınırı bol ama sınırsız
    -- değil; herkese açık bir kovanın büyüklüğü sınırsız bırakılmamalı.
    --
    -- `allowed_mime_types`: kovanın ne taşıdığını sunucu tarafında da
    -- söylüyor. Panel içerik türünü tarayıcıdan değil KENDİSİ yazıyor
    -- (`guncelleme.js`); tarayıcının `.apk` için boş tür bildirdiği
    -- durumlarda yükleme burada reddedilirdi.
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
        'uygulama-surumu',
        'uygulama-surumu',
        true,
        104857600,
        array['application/vnd.android.package-archive', 'application/json']
    )
    on conflict (id) do update set
        public             = true,
        file_size_limit    = 104857600,
        allowed_mime_types = array['application/vnd.android.package-archive', 'application/json'];

    execute 'drop policy if exists uygulama_surumu_okuma on storage.objects';
    execute 'drop policy if exists uygulama_surumu_yazma on storage.objects';
    execute 'drop policy if exists uygulama_surumu_guncelleme on storage.objects';
    execute 'drop policy if exists uygulama_surumu_silme on storage.objects';

    -- ------------------------------------------------------------------
    -- Okuma
    -- ------------------------------------------------------------------
    -- Dosyaları gerçekten servis eden şey bu kural DEĞİL, kovanın
    -- `public = true` olması: Supabase `/object/public/<kova>/<yol>` ucunu
    -- hiçbir kimlik sormadan açıyor ve uygulama o ucu kullanıyor.
    --
    -- Kural yine de yazılıyor çünkü `/object/<kova>/<yol>` (kimlikli uç) ve
    -- listeleme ona bakıyor; panelin kovadaki eski sürümleri görebilmesi buna
    -- bağlı. 0006'daki duyuru görselleri kuralının aynısı.
    execute $k$
        create policy uygulama_surumu_okuma on storage.objects
            for select to anon, authenticated
            using (bucket_id = 'uygulama-surumu')
    $k$;

    -- ------------------------------------------------------------------
    -- Yazma: YALNIZCA ADMIN
    -- ------------------------------------------------------------------
    -- Duyuru görsellerinde yazma ADMIN + MANAGER; burada MANAGER bilinçli
    -- olarak YOK. Fark, yanlış dosyanın bedelinde: yanlış bir duyuru görseli
    -- sitede çirkin görünür ve değiştirilir. Buraya yanlış bir APK koymak,
    -- bütün personelin telefonundaki uygulamayı — kendi telefonu dahil —
    -- çalışmaz hâle getirebilir ve geri almanın tek yolu doğru APK'yı
    -- yayınlayıp herkesin tekrar güncellemesini beklemektir.
    --
    -- Bu, salon işletmesine ait bir iş değil; yazılımı dağıtma işi. Salon
    -- süzgeci de yok: dağıtılan APK tek ve bütün salonlar aynısını kullanıyor.
    execute $k$
        create policy uygulama_surumu_yazma on storage.objects
            for insert to authenticated
            with check (
                bucket_id = 'uygulama-surumu'
                and exists (
                    select 1 from public.user_gym_ids_with_role(array['ADMIN'])
                )
            )
    $k$;

    -- `surum.json` HER yayında üzerine yazılıyor — tek değişken işaretçi o.
    -- `insert` kuralı tek başına yetmiyor: var olan bir nesneyi yeniden
    -- yüklemek (`x-upsert`) UPDATE istiyor ve kural olmadan ikinci yayın
    -- "new row violates row-level security policy" ile düşerdi. Yani sistem
    -- İLK yayında çalışır, ikincisinde bozulurdu.
    execute $k$
        create policy uygulama_surumu_guncelleme on storage.objects
            for update to authenticated
            using (
                bucket_id = 'uygulama-surumu'
                and exists (
                    select 1 from public.user_gym_ids_with_role(array['ADMIN'])
                )
            )
            with check (
                bucket_id = 'uygulama-surumu'
                and exists (
                    select 1 from public.user_gym_ids_with_role(array['ADMIN'])
                )
            )
    $k$;

    -- Silme: eski APK'ları temizlemek için. Sürüm başına bir dosya biriktiği
    -- için kova zamanla büyüyor ve temizlik elle yapılıyor.
    --
    -- DİKKAT: `surum.json`un işaret ettiği APK'yı silmek, güncellemeyi gören
    -- ama indiremeyen telefonlar bırakır. Panel bunu engelliyor
    -- (`guncelleme.js` güncel sürümü silinebilir listesine koymuyor); burada
    -- engellenmedi çünkü SQL tarafında "güncel olan" bilgisi yok — o bilgi
    -- kovadaki bir JSON dosyasının içinde.
    execute $k$
        create policy uygulama_surumu_silme on storage.objects
            for delete to authenticated
            using (
                bucket_id = 'uygulama-surumu'
                and exists (
                    select 1 from public.user_gym_ids_with_role(array['ADMIN'])
                )
            )
    $k$;

    raise notice 'Uygulama sürümü kovası ve kuralları kuruldu.';
end
$$;
