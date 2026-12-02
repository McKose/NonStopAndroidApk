package com.gymapp.data.local.entity

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import com.gymapp.domain.LedgerCategory
import com.gymapp.domain.LedgerType
import com.gymapp.domain.PaymentMethod

/**
 * Append-only finans defteri.
 *
 * Kayıtlar **değiştirilemez ve silinemez**; düzeltme [reversesId] taşıyan bir
 * ters kayıtla yapılır. Bu tasarım üç sorunu birden çözer:
 *
 *  1. **Ödeme geri alma** mümkün olur — eski `transactions` tablosunda
 *     `updatePaymentStatus(false)` hiçbir şey yapmıyordu, çünkü geri alma yolu yoktu.
 *  2. **Denetim izi** bedavaya gelir; hangi kaydın neyi düzelttiği görülebilir.
 *  3. **Senkronizasyonda çakışma olmaz** — yalnızca `INSERT` var, dolayısıyla iki
 *     cihazın çevrimdışı kayıtları birleştirilirken karar vermek gerekmez.
 *
 * [amountMinor] her zaman **pozitif**tir; yön [type] ile ifade edilir.
 * Tutarlar kuruş cinsindendir; domain sınırında `Money`'ye dönüşür.
 */
@Entity(
    tableName = "ledger_entries",
    indices = [
        Index(value = ["tenantId", "occurredAtMs"]),
        Index(value = ["tenantId", "memberId"]),
        Index(value = ["tenantId", "type", "occurredAtMs"]),
        Index(value = ["reversesId"]),
    ]
)
data class LedgerEntryEntity(
    @PrimaryKey
    val id: String,

    val tenantId: String,

    /** `CHARGE` borç doğurur, `PAYMENT` tahsilat, `EXPENSE` gider. */
    val type: LedgerType,

    val category: LedgerCategory,

    /**
     * Salonun kendi gider listesindeki ana kategori (`expense_categories.id`).
     *
     * [category] sabit bir enum; bu ise salon sahibinin panelden düzenlediği
     * liste. İkisi birlikte duruyor çünkü farklı şeyler yapıyorlar: enum kodun
     * yazdığı kayıtları sınıflandırıyor (hakediş, market satışı, üyelik),
     * bu kolon ise raporun gruplayacağı başlığı taşıyor.
     *
     * `null` olabilir ve olmak zorunda: kodun yazdığı kayıtlar bu listeden
     * geçmiyor ve geçmiş kayıtlar geriye dönük doldurulmadı. Rapor doluysa
     * bunu, değilse [category]yi kullanıyor.
     */
    val categoryId: String? = null,

    /**
     * Ana kategorinin altındaki kalem (`expense_items.id`) — "Mali müşavir".
     *
     * [categoryId] doluyken boş kalabilir: salon sahibi gideri yalnızca ana
     * başlığa yazmak isteyebilir. Tersi — kalem dolu, ana kategori boş —
     * anlamsız: kalemin hangi başlık altında sayılacağı bilinmezdi. Sunucu
     * bunu kısıtla reddediyor (`ledger_entries_kalem_kategorisiz_olamaz`).
     */
    val expenseItemId: String? = null,

    /** Kuruş cinsinden, **daima pozitif**. */
    val amountMinor: Long,

    val paymentMethod: PaymentMethod = PaymentMethod.CASH,

    // ─── İzlenebilirlik: kaydın hangi işlemden doğduğu ──────────────────────
    val memberId: String? = null,
    val staffId: String? = null,
    val orderId: String? = null,
    val appointmentId: String? = null,

    val description: String,

    /** İşin gerçekleştiği an (kaydın yazıldığı an değil). */
    val occurredAtMs: Long,

    /** Doluysa bu kayıt, işaret ettiği kaydı iptal eden ters kayıttır. */
    val reversesId: String? = null,

    val createdAtMs: Long,
)

/**
 * Bu listede iptal edilmiş kayıtların kimlikleri.
 *
 * Ters kayıt neyi iptal ettiğini [reversesId] ile söylüyor; iptal edilmiş
 * kaydın kendisinde bunu gösteren hiçbir alan yok. Dolayısıyla "iptal edildi
 * mi" sorusu tek bir satıra bakarak yanıtlanamıyor, listenin tamamı gerekiyor.
 */
fun List<LedgerEntryEntity>.iptalEdilenKimlikler(): Set<String> =
    mapNotNullTo(HashSet()) { it.reversesId }

/**
 * Listedeki **yaşayan** kayıtlar: ne ters kayıt, ne de iptal edilmiş.
 *
 * Aynı kural veritabanında da var (bkz. `LedgerDao.activePaymentsForMember`)
 * ama oradaki sorgu tek bir üyenin tahsilatlarını süzüyor; elinde hazır liste
 * olan ekranlar onu tekrar sorgulayamaz ve süzgeci kendileri yazarsa iki kural
 * zamanla ayrışır.
 *
 * Süzgeç iki yönlü olmak zorunda: ters kaydın kendisi de listede duruyor.
 * Yalnızca `reversesId == null` bakılsaydı iptal edilmiş asıl kayıt hâlâ
 * "yaşıyor" görünür ve kullanıcıya ikinci kez iptal için sunulurdu.
 */
fun List<LedgerEntryEntity>.aktifKayitlar(): List<LedgerEntryEntity> {
    val iptalEdilenler = iptalEdilenKimlikler()
    return filter { it.reversesId == null && it.id !in iptalEdilenler }
}
