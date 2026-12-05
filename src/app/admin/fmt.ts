// Yönetim paneli biçimlendirme yardımcıları (sunucu ve istemci).
export const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
export const NUM = (n: number) => new Intl.NumberFormat("tr-TR").format(n);
export const DAY = (iso: string | null) => (iso ? new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Istanbul" }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso)) : "—");
export const DT = (iso: string) => new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" }).format(new Date(iso));
export const MONTH = (ym: string) => new Intl.DateTimeFormat("tr-TR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${ym}-15T00:00:00Z`));
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
export const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const addMonths = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };

export const FIELD_LABEL: Record<string, string> = {
  status: "Durum", note: "Not", plan: "Paket", planStatus: "Abonelik durumu", planStartedAt: "Başlangıç", planEndsAt: "Bitiş", isAdmin: "Yönetici", disabled: "Devre dışı",
  name: "Ad", priceTl: "Fiyat", modules: "Modüller", active: "Aktif", commissionPct: "Komisyon %", enabled: "Açık", label: "Ad", intro: "Açıklama", listingNoun: "Liste başlığı", sort: "Sıra",
  title: "Başlık", body: "İçerik", level: "Tür", audience: "Hedef", startsAt: "Başlangıç", endsAt: "Bitiş", slug: "Adres", description: "Açıklama", published: "Yayında",
  code: "Kod", discountType: "İndirim türü", discountValue: "İndirim", packages: "Paketler", startsOn: "Başlangıç", endsOn: "Bitiş", usageLimit: "Kullanım sınırı", showPublic: "Sitede göster",
  tenantId: "Firma", packageId: "Paket", customerName: "Müşteri", rating: "Puan", tenant_id: "Firma", customer_name: "Müşteri",
  amountTl: "Tutar", listTl: "Liste fiyatı", discountTl: "İndirim", commissionTl: "Komisyon", method: "Yöntem", paidOn: "Ödeme tarihi", periodStart: "Dönem başı", periodEnd: "Dönem sonu", campaign: "Kampanya", via: "Kaynak", reply: "Yanıt",
  ownerName: "Firma yetkilisi", ownerEmail: "Sahip e-postası", city: "İl", district: "İlçe", sector: "Kategori", email: "E-posta", role: "Rol", tenant: "İşletme",
  approvalStatus: "Onay durumu", newAccount: "Yeni hesap", temporary: "Geçici şifre", self: "Kendi hesabınız",
};

// İşlem kaydında görünen değerler.
export const VALUE_LABEL: Record<string, string> = {
  open: "açık", answered: "yanıtlandı", waiting: "yanıt bekleniyor", closed: "kapatıldı", pending: "bekliyor", approved: "onaylı", rejected: "reddedildi", suspended: "askıda",
  trial: "deneme", active: "aktif", past_due: "ödeme gecikti", cancelled: "iptal", shown: "yayında", hidden: "gizli", paid: "ödendi", refunded: "iade",
  percent: "yüzde", amount: "tutar", info: "bilgi", warning: "uyarı", success: "müjde", all: "tüm işletmeler", havale: "havale/EFT", kart: "kart", nakit: "nakit", diger: "diğer", payment: "ödeme",
};
