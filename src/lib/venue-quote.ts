// Düğün salonu fiyat hesabı ve sabitler (veritabanı bağımlılığı yok; istemci ve sunucu aynı hesabı kullanır).

export type Stage = "teklif" | "on_rezervasyon" | "kesin" | "tamamlandi";
export type EventType = "dugun" | "nisan" | "kina" | "soz" | "sunnet" | "kurumsal" | "diger";
export type Seating = "" | "yuvarlak" | "uzun" | "tiyatro" | "kokteyl";
export type PaymentOption = "pesin" | "kaporali";
export type ItemMode = "paket" | "ikame" | "ekleme";

export const STAGES: Array<{ key: Stage; label: string; locks: boolean }> = [
  { key: "teklif", label: "Teklif", locks: false },
  { key: "on_rezervasyon", label: "Ön rezervasyon", locks: true },
  { key: "kesin", label: "Kesin rezervasyon", locks: true },
  { key: "tamamlandi", label: "Tamamlandı", locks: true },
];
export const EVENT_TYPES: Array<{ key: EventType; label: string }> = [
  { key: "dugun", label: "Düğün" }, { key: "nisan", label: "Nişan" }, { key: "kina", label: "Kına" }, { key: "soz", label: "Söz" },
  { key: "sunnet", label: "Sünnet" }, { key: "kurumsal", label: "Kurumsal" }, { key: "diger", label: "Diğer" },
];
export const SEATINGS: Array<{ key: Seating; label: string }> = [
  { key: "", label: "Belirtilmedi" }, { key: "yuvarlak", label: "Yuvarlak masa" }, { key: "uzun", label: "Uzun masa" },
  { key: "tiyatro", label: "Tiyatro düzeni" }, { key: "kokteyl", label: "Kokteyl (ayakta)" },
];
export const stageLabel = (s: string) => STAGES.find((x) => x.key === s)?.label ?? s;
export const eventTypeLabel = (s: string) => EVENT_TYPES.find((x) => x.key === s)?.label ?? s;
export const isStage = (v: unknown): v is Stage => typeof v === "string" && STAGES.some((x) => x.key === v);
export const isEventType = (v: unknown): v is EventType => typeof v === "string" && EVENT_TYPES.some((x) => x.key === v);
export const isSeating = (v: unknown): v is Seating => typeof v === "string" && SEATINGS.some((x) => x.key === v);

export interface QuoteInput {
  hallFeeTl: number;
  ppPriceTl: number;
  guests: number;
  items: Array<{ mode: ItemMode; extraPpTl: number }>;
  extras: Array<{ amountTl: number }>;
  discountTl: number;
  paymentOption: PaymentOption;
  pesinPct: number;
  depositPct: number;
}
export interface Quote {
  menuTl: number;          // kişi başı paket fiyatı × kişi
  menuExtraTl: number;     // eklenen menü kalemleri × kişi
  extrasTl: number;        // özel kalemler
  listTl: number;          // liste fiyatı
  discountTl: number;      // uygulanan indirim (liste fiyatını aşamaz)
  pesinDiscountTl: number; // peşin ödeme indirimi
  totalTl: number;         // ödenecek toplam
  depositTl: number;       // önerilen ön ödeme (peşinde toplamın tamamı)
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const pos = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

export function computeQuote(q: QuoteInput): Quote {
  const guests = Math.max(0, Math.floor(pos(q.guests)));
  const menuTl = r2(pos(q.ppPriceTl) * guests);
  const menuExtraTl = r2(q.items.filter((i) => i.mode === "ekleme").reduce((a, i) => a + pos(i.extraPpTl), 0) * guests);
  const extrasTl = r2(q.extras.reduce((a, e) => a + pos(e.amountTl), 0));
  const listTl = r2(pos(q.hallFeeTl) + menuTl + menuExtraTl + extrasTl);
  const discountTl = r2(Math.min(pos(q.discountTl), listTl));
  const base = r2(listTl - discountTl);
  const pesinDiscountTl = q.paymentOption === "pesin" ? r2((base * Math.min(50, pos(q.pesinPct))) / 100) : 0;
  const totalTl = r2(base - pesinDiscountTl);
  const depositTl = q.paymentOption === "pesin" ? totalTl : r2((totalTl * Math.min(100, pos(q.depositPct))) / 100);
  return { menuTl, menuExtraTl, extrasTl, listTl, discountTl, pesinDiscountTl, totalTl, depositTl };
}

// Kaporalı ödeme planı: ön ödeme bugün, kalanı eşit taksitlerle etkinlik tarihinden önceki aylara yayılır (son taksit etkinlikten en az 7 gün önce).
export function buildPaymentPlan(totalTl: number, depositTl: number, count: number, today: string, eventDate: string): Array<{ title: string; dueDate: string; amountTl: number }> {
  const out: Array<{ title: string; dueDate: string; amountTl: number }> = [];
  const dep = r2(Math.min(pos(depositTl), pos(totalTl)));
  if (dep > 0) out.push({ title: "Kapora", dueDate: today, amountTl: dep });
  const rest = r2(pos(totalTl) - dep);
  const n = Math.max(1, Math.min(12, Math.floor(count) || 1));
  if (rest <= 0) return out;
  const last = new Date(`${eventDate}T12:00:00Z`);
  last.setUTCDate(last.getUTCDate() - 7);
  const start = new Date(`${today}T12:00:00Z`);
  const lastIso = last > start ? last.toISOString().slice(0, 10) : today;
  const each = Math.floor((rest / n) * 100) / 100;
  for (let i = 0; i < n; i++) {
    // Taksitler son vadeden geriye birer ay aralıkla; bugünden önceye düşen bugüne çekilir.
    const d = new Date(`${lastIso}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - (n - 1 - i));
    const due = d < start ? today : d.toISOString().slice(0, 10);
    const amountTl = i === n - 1 ? r2(rest - each * (n - 1)) : each;
    out.push({ title: n === 1 ? "Kalan ödeme" : `${i + 1}. taksit`, dueDate: due, amountTl });
  }
  return out;
}
