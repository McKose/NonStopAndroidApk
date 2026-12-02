-- ---------------------------------------------------------------------------
-- Varsayılan yetkilerden `delete` de çıkıyor — `0013`ün eksik kalan yarısı
-- ---------------------------------------------------------------------------
-- `0013` kökü `anon` için kapattı ve işe yaradı, ama ölçüm uygulandıktan
-- SONRA bir şey daha gösterdi: `public` şemasının varsayılan yetkisi artık
-- `authenticated=arwdm` ve oradaki `d` **DELETE**.
--
-- Yani `0013`ün ortadan kaldırdığını iddia ettiği şey yalnızca yarı yarıya
-- kalkmıştı: yeni bir tablo `anon`a hiçbir şey vermiyor ama `authenticated`a
-- hâlâ `delete` veriyor. `0008`in yaptığı iş (istemci rollerinden silmeyi
-- tamamen geri almak) her yeni tabloda yeniden yazılmak zorundaydı — tam da
-- `0013`ün bitirmeye çalıştığı döngü.
--
-- ### `delete` neden varsayılandan çıkabiliyor ama `insert`/`update` çıkamıyor
--
-- `0013`te şu yazılıydı: `authenticated`ı varsayılandan tamamen çıkarmak, bu
-- kez "grant yazmayı unutma" hatasını üretirdi. Doğru — ama yalnızca
-- uygulamanın GERÇEKTEN kullandığı yetkiler için.
--
-- `delete` o sınıfta değil ve bu bir tercih değil, ölçülmüş bir durum:
-- uygulama hiçbir tabloda `DELETE` göndermiyor, silme mezar taşıyla yapılıyor
-- (`deleted_at_ms` doldurulur, yani sunucuya giden şey bir `UPDATE`). Canlıda
-- ölçüldü (02.12.2026): mevcut 18 tablonun hiçbirinde istemci rollerinin
-- `delete` yetkisi yok ve `DELETE` kapsayan tek bir kural bile yok.
--
-- Yani varsayılandan `delete`i çıkarmak hiçbir akışı kırmıyor; kırabilecek
-- olsaydı bugün zaten kırık olurdu.
--
-- `service_role` dokunulmuyor: erişim kaldırma akışı `gym_users` satırını
-- siliyor ve onu silen rol o.
--
-- ### Bu dosya neden `0013`ün içine yazılmadı
--
-- `0013` birleşip canlıya uygulandıktan sonra ölçüldüğü için. Uygulanmış bir
-- migrasyonu geriye dönük düzenlemek, depodaki dosya ile canlıdaki şemanın
-- ayrışması demek — `supabase/README.md`deki "hepsi tekrar çalıştırılabilir"
-- güvencesi tam olarak buna dayanıyor.
-- ---------------------------------------------------------------------------

alter default privileges for role postgres in schema public
    revoke delete on tables from authenticated;

-- Mevcut tablolarda zaten yok (`0008`), ama bu satır olmadan dosya "varsayılanı
-- düzelttim" diyip mevcut durumu hiç doğrulamamış olurdu. Tekrar çalıştırmak
-- zararsız ve niyeti okunur yapıyor.
revoke delete on all tables in schema public from authenticated;
revoke delete on all tables in schema public from anon;
