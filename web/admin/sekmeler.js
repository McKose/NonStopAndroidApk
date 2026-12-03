// Sekmelerin veri tanımı: hangi tablo, hangi sıra, hangi kolonlarda aranıyor.
//
// Çizim işi burada değil (`app.js`), çünkü o DOM'a dokunuyor ve Node'da
// koşamıyor. Burada yalnızca **veri** var ve bu ayrımın tek sebebi test
// edilebilirlik: bu tanımlar 20'den fazla kolon adı taşıyor ve bir yazım hatası
// sessiz kalıyor.
//
//   - `order`da yazım hatası → sunucu 400 döndürür, sekme boş açılır
//   - `ara`da yazım hatası → arama o alanda çalışmaz, hiçbir hata görünmez
//   - `tarihAlani`nda yazım hatası → tarih süzgeci hiçbir şeyi süzmez
//
// Üçü de yalnızca o sekmeye basıp deneyerek fark edilir. `sekmeler.test.js` bu
// yüzden her kolon adını demo satırlarıyla karşılaştırıyor — demo verisi
// sunucudan gelen biçimin aynısı olduğu için kolon adları da aynı.

/**
 * Sekme → veri tanımı.
 *
 * `ozel: true` olanlar (özet, market) birden fazla tablo okuyup kendi düzenini
 * kuruyor; onların tablo/sıra bilgisi `app.js` içindeki yükleyicilerinde.
 *
 * `ara`: arama kutusunun baktığı kolonlar. Bilinçli olarak dar — her kolonda
 * aramak, "notlar" gibi uzun alanlar yüzünden alakasız eşleşmeler üretirdi.
 *
 * `tarihAlani`: tarih aralığının süzdüğü kolon. Tablo başına farklı ve anlamı da
 * farklı: randevuda "ne zaman yapıldı", defterde "ne zaman gerçekleşti", üyede
 * "ne zaman bitiyor", satışta "ne zaman satıldı".
 */
export const SEKME_VERISI = {
  ozet: { ozel: true, okunanTablolar: ["gym_members", "ledger_entries"] },

  uyeler: {
    tablo: "gym_members",
    order: "full_name.asc",
    ara: ["full_name", "phone", "email"],
    tarihAlani: "end_date_ms",
    tarihEtiketi: "Üyelik bitişi",
  },

  paketler: {
    tablo: "gym_packages",
    order: "name.asc",
    ara: ["name", "type", "category"],
  },

  randevular: {
    tablo: "appointments",
    order: "start_time_ms.desc",
    ara: ["training_type", "state", "notes"],
    tarihAlani: "start_time_ms",
    tarihEtiketi: "Randevu tarihi",
  },

  market: { ozel: true, okunanTablolar: ["products", "stock_movements"] },

  satislar: {
    tablo: "orders",
    order: "date_ms.desc",
    ara: ["payment_method", "payment_status", "delivery_status", "notes"],
    tarihAlani: "date_ms",
    tarihEtiketi: "Satış tarihi",
  },

  personel: {
    tablo: "staff",
    order: "full_name.asc",
    ara: ["full_name", "title", "role", "branch", "nickname", "phone"],
  },

  // Finans — tek SÜZÜLEN tablo (`ledger_entries`) ama iki OKUNAN tablo.
  //
  // `expense_categories` kategori kırılımının etiketleri için gerekiyor:
  // `0012`den beri gider kaydı salonun kendi kategorisine bağlanabiliyor ve
  // panelden girilen her gider eski enum'da `OTHER` yazıyor. Liste olmasa
  // bütün sabit giderler raporda tek bir "Diğer" satırında toplanırdı.
  //
  // `tablo` yine `ledger_entries`: arama, tarih süzgeci ve sıralama ona ait.
  // Genel yol ek tabloları süzmüyor, çizime bağlam olarak geçiriyor.
  finans: {
    tablo: "ledger_entries",
    okunanTablolar: ["ledger_entries", "expense_categories"],
    order: "occurred_at_ms.desc",
    ara: ["description", "type", "category", "payment_method"],
    tarihAlani: "occurred_at_ms",
    tarihEtiketi: "İşlem tarihi",
  },

  // ─── Panele özgü bölümler ───────────────────────────────────────────────
  // Bu ikisi uygulamada karşılığı olmayan, web'e ait işler (bkz. roller.js).
  // İkisi de YAZMA yapıyor — panelin geri kalanı salt okunur, ve bu ayrımın
  // gerekçesi `supabase.js` içindeki `yaz` yönteminde yazılı: bu iki tabloda
  // ortak Kotlin modülünde tanımlı hiçbir iş kuralı yok.
  duyurular: { ozel: true, okunanTablolar: ["announcements"] },
  "uye-hesaplari": { ozel: true, okunanTablolar: ["member_accounts", "gym_members"] },

  // Siteden gelen deneme dersi talepleri. TEK TABLOLU ve `ozel` DEĞİL, yani
  // listeyi genel yol çiziyor; arama, tarih süzgeci ve rol kapısı oradan
  // bedavaya geliyor.
  //
  // `order` EN YENİ ÜSTTE: bu bir iş listesi, arşiv değil. Alfabetik ya da
  // en eski üstte sıralamak, salonun bugün gelen talebi görmek için aşağı
  // inmesi demekti.
  //
  // `ara` içinde `message` DE var — öteki sekmelerde uzun metin alanları
  // bilinçli olarak dışarıda bırakılmış (alakasız eşleşme üretiyorlar) ama
  // burada mesaj kısa (en çok 500 karakter) ve aranacak şeyin kendisi:
  // "reformer" yazan talepleri bulmak günlük bir iş.
  talepler: {
    tablo: "contact_requests",
    order: "created_at_ms.desc",
    ara: ["full_name", "phone", "email", "message"],
    tarihAlani: "created_at_ms",
    tarihEtiketi: "Talep tarihi",
  },

  // Gider kategorileri — salon sahibinin kendi düzenlediği liste (`0011`).
  //
  // `ozel: true` ve sebebi genel yolun yapamadığı şey: liste İKİ SEVİYELİ ve
  // DÜZENLENEBİLİR. Genel yol tek tablodan düz bir tablo çiziyor; burada her
  // ana kategorinin altında kendi kalemleri, her satırda "yeniden adlandır"
  // ve "çıkar" var.
  //
  // `ara` ve `tarihAlani` YOK, bilinçli: arama genel yolun özelliği ve bu
  // sekmede karşılığı olmayan bir şey (11 kategori, 24 kalem — hepsi tek
  // ekranda). Tarih süzgeci ise anlamsız: liste bir ayın kayıtları değil,
  // salonun kalıcı sözlüğü.
  "gider-kategorileri": {
    ozel: true,
    okunanTablolar: ["expense_categories", "expense_items"],
  },

  // Gider girişi — ayda bir girilen sabit giderlerin yazıldığı yer (`0012`).
  //
  // `ozel: true`, çünkü genel yolun yapacağı şey bir LİSTE çizmek; burada
  // yapılacak iş bir FORM ve formun iki seçimi birbirine bağlı (alt kalem
  // listesi seçilen ana kategoriye göre daralıyor).
  //
  // Üç tablo okuyor: iki seçim listesi ve altta "son girilenler" dökümü.
  // `ledger_entries` o döküm için — yazdıktan sonra kaydın gerçekten
  // düştüğünü görmek, "kaydedildi" yazısına inanmaktan iyi.
  //
  // `ara`/`tarihAlani` yok: form süzülecek bir liste değil. Dökümün süzgece
  // ihtiyacı olursa yeri finans sekmesi — o zaten orada var.
  "gider-girisi": {
    ozel: true,
    okunanTablolar: ["expense_categories", "expense_items", "ledger_entries"],
  },

  // Uygulama güncellemesi yayınlama (`0015`).
  //
  // `okunanTablolar` BOŞ ve bu, bu dosyadaki ilk örnek. Sebebi: bu bölüm
  // hiçbir tablo okumuyor — okuduğu şey Storage kovasındaki `surum.json` ve o
  // bir tablo değil. Boş liste yazmak, sekmeyi tanımın dışında bırakmaktan
  // iyi: `sekmeler.test.js` her sekmenin burada olmasını zorunlu tutuyor ve
  // atlanan bir sekme sessizce rol kapısından da düşerdi.
  //
  // `ozel: true`: yapılacak iş bir liste değil, iki dosya seçip doğrulayan bir
  // form.
  guncelleme: { ozel: true, okunanTablolar: [] },

  // Personel erişimi. Okuduğu iki tablo: kimlere hesap açılabileceği (`staff`)
  // ve kimin hâlihazırda yetkisi olduğu (`gym_users`).
  //
  // YAZMAYI bu bölüm yapmıyor — diğer ikisinden farkı bu. Yazma sunucudaki
  // `personel-davet` Edge Function'ında, çünkü `gym_users` bütün erişim
  // kurallarının dayanağı ve ona istemciden yazma açılamaz. Panel yalnızca
  // formu topluyor ve sonucu gösteriyor.
  "personel-erisim": { ozel: true, okunanTablolar: ["staff", "gym_users"] },
};

/** `order` değerinin kolon kısmı: `"full_name.asc"` → `"full_name"`. */
export function siraKolonu(order) {
  if (typeof order !== "string" || order === "") return null;
  // PostgREST biçimi: `kolon.yon` (yön isteğe bağlı).
  return order.split(".")[0] || null;
}

/**
 * Bir sekmenin ekranda gösterdiği tabloların adı.
 *
 * Tek tablolu sekmelerde `tablo`, çok tablolu (`ozel`) sekmelerde
 * `okunanTablolar`. İkisini tek yerde toplamak, testin sekme türüne göre
 * dallanmasını gereksiz kılıyor.
 */
export function tablolari(tanim) {
  if (tanim.okunanTablolar) return tanim.okunanTablolar;
  return tanim.tablo ? [tanim.tablo] : [];
}
