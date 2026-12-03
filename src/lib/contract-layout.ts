// Düğün salonu sözleşmesi: şablon düzeni, değişkenler, hazır maddeler ve belge çözümleme.
// Veritabanı bağımlılığı yok: panel önizlemesi, müşteri imza sayfası ve PDF üretimi aynı çözümlemeyi kullanır.

export type BlockType = "heading" | "text" | "clause" | "parties" | "event_table" | "menu_table" | "payment_table" | "offer_table" | "signatures" | "page_break";
export interface Block { id: string; type: BlockType; title?: string; text?: string }
// Belge türü: sözleşme (rezervasyon başına tek açık), teklif (teklif aşamasında da hazırlanır), protokol / ek ve beyan (birden çok olabilir).
export type DocType = "sozlesme" | "teklif" | "protokol" | "beyan";
export const DOC_TYPES: Array<{ key: DocType; label: string; prefix: string }> = [
  { key: "sozlesme", label: "Sözleşme", prefix: "" }, { key: "teklif", label: "Teklif", prefix: "T" },
  { key: "protokol", label: "Protokol / ek", prefix: "P" }, { key: "beyan", label: "Beyan / onay metni", prefix: "B" },
];
export const docTypeLabel = (d: string | null | undefined) => DOC_TYPES.find((x) => x.key === (d || "sozlesme"))?.label ?? "Sözleşme";
export const isDocType = (v: unknown): v is DocType => typeof v === "string" && DOC_TYPES.some((x) => x.key === v);
export interface Layout { title: string; description: string; showLogo: boolean; showBusiness: boolean; blocks: Block[]; docType?: DocType }

export const BLOCK_TYPES: Array<{ type: BlockType; label: string; hint: string }> = [
  { type: "clause", label: "Madde", hint: "Numaralı sözleşme maddesi" },
  { type: "text", label: "Metin", hint: "Serbest paragraf" },
  { type: "heading", label: "Ara başlık", hint: "Bölüm başlığı" },
  { type: "parties", label: "Taraflar tablosu", hint: "İşletme ve müşteri bilgileri" },
  { type: "event_table", label: "Organizasyon bilgileri", hint: "Tarih, saat, salon, kişi, paket" },
  { type: "menu_table", label: "Menü ve hizmetler", hint: "Paket menüsü, ikame ve ekler" },
  { type: "payment_table", label: "Ücret ve ödeme tablosu", hint: "Tutar, kapora, ödemeler, taksitler" },
  { type: "offer_table", label: "Fiyat ve ödeme seçenekleri", hint: "Liste fiyatı, indirim, peşin ve kaporalı fiyat (teklif için)" },
  { type: "signatures", label: "İmza alanları", hint: "İşletme ve müşteri imzası" },
  { type: "page_break", label: "Sayfa sonu", hint: "Sonraki içerik yeni sayfada" },
];
export const blockLabel = (t: string) => BLOCK_TYPES.find((b) => b.type === t)?.label ?? t;

export const VARIABLES: Array<{ key: string; label: string }> = [
  { key: "musteri_adi", label: "Müşteri adı soyadı" },
  { key: "musteri_telefon", label: "Müşteri telefonu" },
  { key: "musteri_email", label: "Müşteri e-postası" },
  { key: "musteri_tc", label: "Müşteri T.C. kimlik no" },
  { key: "musteri_adres", label: "Müşteri adresi" },
  { key: "organizasyon_turu", label: "Organizasyon türü" },
  { key: "organizasyon_tarihi", label: "Organizasyon tarihi" },
  { key: "organizasyon_saati", label: "Organizasyon saati" },
  { key: "salon_adi", label: "Salon" },
  { key: "davetli_sayisi", label: "Davetli sayısı" },
  { key: "paket", label: "Paket" },
  { key: "toplam_tutar", label: "Toplam bedel" },
  { key: "kapora", label: "Kapora" },
  { key: "odenmis_tutar", label: "Ödenen toplam" },
  { key: "kalan_bakiye", label: "Kalan bakiye" },
  { key: "son_odeme_tarihi", label: "Son ödeme tarihi" },
  { key: "isletme_adi", label: "İşletme adı" },
  { key: "isletme_adresi", label: "İşletme adresi" },
  { key: "isletme_telefonu", label: "İşletme telefonu" },
  { key: "sozlesme_numarasi", label: "Sözleşme numarası" },
  { key: "sozlesme_tarihi", label: "Sözleşme tarihi" },
  { key: "teklif_gecerlilik_tarihi", label: "Teklif geçerlilik tarihi" },
  { key: "liste_fiyati", label: "Liste fiyatı" },
  { key: "indirim", label: "İndirim" },
  { key: "pesin_fiyat", label: "Peşin fiyat" },
  { key: "kaporali_fiyat", label: "Kaporalı fiyat" },
  { key: "on_odeme_tutari", label: "Ön ödeme (kapora) tutarı" },
];

// Sözleşme anındaki verilerin değişmez görüntüsü.
export interface Snapshot {
  v: 1;
  business: { name: string; address: string; phone: string; logo: string | null };
  customer: { name: string; phone: string; email: string; address: string; tc: string };
  event: {
    type: string; typeLabel: string; date: string; slot: string; slotLabel: string; start: string; end: string; hall: string;
    guests: number | null; seating: string; packageName: string;
    menu: Array<{ category: string; name: string; mode: string; replaces: string }>; extras: Array<{ name: string; amountTl: number }>;
  };
  finance: {
    listTl: number; discountTl: number; pesinDiscountTl: number; totalTl: number; depositTl: number; paidTl: number; balanceTl: number;
    option: string; payments: Array<{ date: string; label: string; amountTl: number }>; installments: Array<{ title: string; dueDate: string; amountTl: number }>; lastDue: string | null;
    // Ödeme seçenekleri (teklif için): peşin indirimli ve kaporalı fiyat, önerilen ön ödeme.
    pesinTl?: number; pesinPct?: number; kaporaliTl?: number; kaporaliDepositTl?: number; depositPct?: number;
  };
  contract: { no: string; date: string; revision: number; docType?: DocType; validUntil?: string };
}

export type RBlock =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "clause"; no: number; title: string; text: string }
  | { type: "table"; title: string; rows: Array<[string, string]> }
  | { type: "grid"; title: string; head: string[]; rows: string[][]; foot: Array<[string, string]> }
  | { type: "signatures"; parties: Array<{ party: "isletme" | "musteri"; label: string; name: string; image: string | null; signedAt: string | null }> }
  | { type: "page_break" };
export interface RDoc { title: string; description: string; logo: string | null; business: { name: string; lines: string[] } | null; blocks: RBlock[]; no: string; date: string }

export const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
export const dateTr = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");
export const maskTc = (tc: string) => (tc && tc.length === 11 ? `${tc.slice(0, 3)}******${tc.slice(-2)}` : "");
const BLANK = "........................";

export function values(s: Snapshot): Record<string, string> {
  const time = s.event.start ? `${s.event.start}${s.event.end ? ` – ${s.event.end}` : ""}` : s.event.slotLabel;
  return {
    musteri_adi: s.customer.name, musteri_telefon: s.customer.phone, musteri_email: s.customer.email, musteri_tc: s.customer.tc, musteri_adres: s.customer.address,
    organizasyon_turu: s.event.typeLabel, organizasyon_tarihi: dateTr(s.event.date), organizasyon_saati: time, salon_adi: s.event.hall,
    davetli_sayisi: s.event.guests ? String(s.event.guests) : "", paket: s.event.packageName,
    toplam_tutar: TL(s.finance.totalTl), kapora: TL(s.finance.depositTl), odenmis_tutar: TL(s.finance.paidTl), kalan_bakiye: TL(s.finance.balanceTl),
    son_odeme_tarihi: dateTr(s.finance.lastDue),
    isletme_adi: s.business.name, isletme_adresi: s.business.address, isletme_telefonu: s.business.phone,
    sozlesme_numarasi: s.contract.no, sozlesme_tarihi: dateTr(s.contract.date),
    teklif_gecerlilik_tarihi: dateTr(s.contract.validUntil), liste_fiyati: TL(s.finance.listTl), indirim: TL(s.finance.discountTl),
    pesin_fiyat: s.finance.pesinTl !== undefined ? TL(s.finance.pesinTl) : "", kaporali_fiyat: s.finance.kaporaliTl !== undefined ? TL(s.finance.kaporaliTl) : "",
    on_odeme_tutari: s.finance.kaporaliDepositTl !== undefined ? TL(s.finance.kaporaliDepositTl) : "",
  };
}

// {{degisken}} ve eski {degisken} biçimi desteklenir. Bilinmeyen değişken olduğu gibi kalır; boş değer çizgiyle doldurulur.
export function fill(text: string, vals: Record<string, string>): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}|\{([a-z_]+)\}/g, (m, a: string | undefined, b: string | undefined) => {
    const k = (a ?? b)!;
    return k in vals ? vals[k] || BLANK : m;
  });
}

export function renderDoc(layout: Layout, s: Snapshot, sigs: Array<{ party: "isletme" | "musteri"; name: string; image: string; signedAt: string }> = []): RDoc {
  const vals = values(s);
  let n = 0;
  const blocks: RBlock[] = [];
  for (const b of layout.blocks) {
    if (b.type === "heading") blocks.push({ type: "heading", text: fill(b.text ?? "", vals) });
    else if (b.type === "text") blocks.push({ type: "text", text: fill(b.text ?? "", vals) });
    else if (b.type === "clause") blocks.push({ type: "clause", no: ++n, title: fill(b.title ?? "", vals), text: fill(b.text ?? "", vals) });
    else if (b.type === "page_break") blocks.push({ type: "page_break" });
    else if (b.type === "parties") {
      blocks.push({ type: "table", title: b.title || "Taraflar", rows: [
        ["Hizmet veren", s.business.name], ["Adres", s.business.address || BLANK], ["Telefon", s.business.phone || BLANK],
        ["Hizmet alan", s.customer.name || BLANK], ["T.C. kimlik no", s.customer.tc || BLANK], ["Telefon", s.customer.phone || BLANK],
        ["E-posta", s.customer.email || BLANK], ["Adres", s.customer.address || BLANK],
      ] });
    } else if (b.type === "event_table") {
      blocks.push({ type: "table", title: b.title || "Organizasyon bilgileri", rows: [
        ["Organizasyon türü", s.event.typeLabel], ["Tarih", dateTr(s.event.date)], ["Saat", vals.organizasyon_saati || BLANK],
        ["Salon", s.event.hall || BLANK], ["Davetli sayısı", s.event.guests ? `${s.event.guests} kişi` : BLANK],
        ["Oturma düzeni", s.event.seating || BLANK], ["Paket", s.event.packageName || "Paketsiz"],
      ] });
    } else if (b.type === "menu_table") {
      const rows = s.event.menu.map((m) => [m.category, m.mode === "ikame" ? `${m.name} (${m.replaces} yerine)` : m.name, m.mode === "paket" ? "Paket" : m.mode === "ikame" ? "İkame" : "Ek"]);
      for (const e of s.event.extras) rows.push(["Özel kalem", e.name, TL(e.amountTl)]);
      blocks.push({ type: "grid", title: b.title || "Menü ve hizmetler", head: ["Kategori", "Kalem", "Durum"], rows: rows.length ? rows : [["—", "Menü seçilmedi", ""]], foot: [] });
    } else if (b.type === "payment_table") {
      const f = s.finance;
      const rows: string[][] = [
        ...f.payments.map((p) => [dateTr(p.date), p.label, TL(p.amountTl), "Ödendi"]),
        ...f.installments.map((i) => [dateTr(i.dueDate), i.title, TL(i.amountTl), "Vade"]),
      ];
      const foot: Array<[string, string]> = [["Liste fiyatı", TL(f.listTl)]];
      if (f.discountTl > 0) foot.push(["İndirim", `− ${TL(f.discountTl)}`]);
      if (f.pesinDiscountTl > 0) foot.push(["Peşin ödeme indirimi", `− ${TL(f.pesinDiscountTl)}`]);
      foot.push(["Toplam sözleşme bedeli", TL(f.totalTl)], ["Kapora", TL(f.depositTl)], ["Ödenen toplam", TL(f.paidTl)], ["Kalan bakiye", TL(f.balanceTl)]);
      if (f.lastDue) foot.push(["Son ödeme tarihi", dateTr(f.lastDue)]);
      blocks.push({ type: "grid", title: b.title || "Ücret ve ödeme planı", head: ["Tarih", "Açıklama", "Tutar", "Durum"], rows, foot });
    } else if (b.type === "offer_table") {
      const f = s.finance;
      const rows: Array<[string, string]> = [["Liste fiyatı", TL(f.listTl)]];
      if (f.discountTl > 0) rows.push(["Özel indirim", `− ${TL(f.discountTl)}`]);
      if (f.pesinTl !== undefined) rows.push([`Peşin ödemede${f.pesinPct ? ` (%${f.pesinPct} indirimli)` : ""}`, TL(f.pesinTl)]);
      if (f.kaporaliTl !== undefined) rows.push([`Kaporalı ödemede${f.depositPct ? ` (%${f.depositPct} ön ödeme)` : ""}`, `${TL(f.kaporaliTl)}${f.kaporaliDepositTl ? ` · ön ödeme ${TL(f.kaporaliDepositTl)}` : ""}`]);
      if (s.contract.validUntil) rows.push(["Teklif geçerlilik tarihi", dateTr(s.contract.validUntil)]);
      blocks.push({ type: "table", title: b.title || "Fiyat ve ödeme seçenekleri", rows });
    } else if (b.type === "signatures") {
      const find = (p: "isletme" | "musteri") => sigs.find((x) => x.party === p) ?? null;
      blocks.push({ type: "signatures", parties: [
        { party: "isletme", label: "Hizmet veren", name: find("isletme")?.name ?? s.business.name, image: find("isletme")?.image ?? null, signedAt: find("isletme")?.signedAt ?? null },
        { party: "musteri", label: "Hizmet alan", name: find("musteri")?.name ?? s.customer.name, image: find("musteri")?.image ?? null, signedAt: find("musteri")?.signedAt ?? null },
      ] });
    }
  }
  return {
    title: fill(layout.title, vals), description: fill(layout.description, vals), logo: layout.showLogo ? s.business.logo : null,
    business: layout.showBusiness ? { name: s.business.name, lines: [s.business.address, s.business.phone].filter(Boolean) } : null,
    blocks, no: s.contract.no, date: dateTr(s.contract.date),
  };
}

// Düz metin (arama ve eski görünümler için).
export function docText(d: RDoc): string {
  const out: string[] = [d.title, d.description];
  for (const b of d.blocks) {
    if (b.type === "heading" || b.type === "text") out.push(b.text);
    else if (b.type === "clause") out.push(`${b.no}. ${b.title}\n${b.text}`);
    else if (b.type === "table") out.push(b.title, ...b.rows.map((r) => `${r[0]}: ${r[1]}`));
    else if (b.type === "grid") out.push(b.title, ...b.rows.map((r) => r.join(" · ")), ...b.foot.map((r) => `${r[0]}: ${r[1]}`));
  }
  return out.filter(Boolean).join("\n\n");
}

// Hazır madde kütüphanesi (işletmeler kendi maddelerini de ekler).
export const CLAUSE_LIBRARY: Array<{ category: string; title: string; body: string }> = [
  { category: "Genel", title: "Sözleşmenin konusu", body: "İşbu sözleşme, {{isletme_adi}} (Hizmet veren) ile {{musteri_adi}} (Hizmet alan) arasında, {{organizasyon_tarihi}} tarihinde {{isletme_adi}} – {{salon_adi}} mekânında yapılacak {{organizasyon_turu}} organizasyonuna ilişkin hizmetlerin kapsamını, bedelini ve tarafların hak ve yükümlülüklerini düzenler." },
  { category: "Ödeme", title: "Ücret ve ödeme", body: "Organizasyonun toplam bedeli {{toplam_tutar}} olup sözleşme imzasında {{kapora}} kapora alınır. Kalan bakiye ({{kalan_bakiye}}) ödeme planındaki vadelerde ve en geç {{son_odeme_tarihi}} tarihine kadar ödenir. Ödenmeyen bakiye bulunması hâlinde Hizmet veren organizasyonu başlatmama hakkını saklı tutar." },
  { category: "Ödeme", title: "Kapora", body: "Alınan kapora, rezervasyon tarihinin başka müşterilere kapatılmasının karşılığıdır. Hizmet alanın kendi isteğiyle sözleşmeden dönmesi hâlinde kapora iade edilmez." },
  { category: "İptal", title: "İptal ve iade", body: "Hizmet alan, organizasyon tarihinden en az 90 gün önce yazılı bildirimle sözleşmeyi feshedebilir; bu durumda kapora dışında ödenen tutarlar iade edilir. 90 günden az süre kala yapılan iptallerde ödenen tutarların tamamı Hizmet verende kalır." },
  { category: "İptal", title: "Erteleme", body: "Hizmet alan, salonun müsait olması koşuluyla organizasyon tarihini bir defaya mahsus erteleyebilir. Yeni tarihte geçerli fiyat farkı Hizmet alan tarafından ödenir." },
  { category: "Genel", title: "Mücbir sebepler", body: "Doğal afet, salgın, resmî makamların yasak ve kısıtlamaları gibi tarafların kontrolü dışındaki hâllerde taraflar, organizasyonu karşılıklı mutabakatla ileri bir tarihe erteler. Bu durumda ödenen tutarlar yeni tarihe aktarılır." },
  { category: "Organizasyon", title: "Davetli sayısı ve menü", body: "Garanti edilen davetli sayısı {{davetli_sayisi}} kişidir. Kesin davetli sayısı ve menü seçimleri organizasyondan en az 15 gün önce bildirilir. Garanti sayısının üzerindeki her kişi için kişi başı menü bedeli ayrıca ücretlendirilir." },
  { category: "Organizasyon", title: "Saat ve kullanım", body: "Organizasyon {{organizasyon_tarihi}} günü {{organizasyon_saati}} saatleri arasında yapılır. Belirtilen saatin aşılması hâlinde ek süre ücreti uygulanır." },
  { category: "Organizasyon", title: "Dış hizmetler", body: "Salon dışından getirilecek müzik, fotoğraf, süsleme ve benzeri hizmetler Hizmet verenin önceden yazılı onayına tabidir. Dışarıdan yiyecek ve içecek getirilemez." },
  { category: "Sorumluluk", title: "Hasar ve sorumluluk", body: "Organizasyon süresince Hizmet alan ve davetlilerinin salona, demirbaşlara ve ekipmana verdiği zararlar Hizmet alan tarafından karşılanır. Davetlilerin kişisel eşyalarının kaybından Hizmet veren sorumlu değildir." },
  { category: "Hukuk", title: "Kişisel verilerin korunması", body: "Taraflar, bu sözleşme kapsamında paylaşılan kişisel verilerin 6698 sayılı Kişisel Verilerin Korunması Kanunu'na uygun olarak yalnızca sözleşmenin ifası amacıyla işleneceğini kabul eder." },
  { category: "Hukuk", title: "Uyuşmazlıkların çözümü", body: "İşbu sözleşmeden doğabilecek uyuşmazlıklarda Tüketici Hakem Heyetleri ve Tüketici Mahkemeleri yetkilidir." },
  { category: "Hukuk", title: "Yürürlük", body: "İşbu sözleşme {{sozlesme_tarihi}} tarihinde iki nüsha olarak düzenlenmiş, taraflarca okunarak imza altına alınmış ve imza tarihinde yürürlüğe girmiştir." },
];

let seq = 0;
export const newBlockId = () => `b${Date.now().toString(36)}${(seq++).toString(36)}`;

// Organizasyon türüne göre hazır şablon.
export function defaultLayout(title: string): Layout {
  const clause = (t: string) => { const c = CLAUSE_LIBRARY.find((x) => x.title === t)!; return { id: newBlockId(), type: "clause" as const, title: c.title, text: c.body }; };
  return {
    title, description: "Sözleşme No: {{sozlesme_numarasi}} · Düzenlenme tarihi: {{sozlesme_tarihi}}", showLogo: true, showBusiness: true,
    blocks: [
      { id: newBlockId(), type: "parties", title: "Taraflar" },
      { id: newBlockId(), type: "event_table", title: "Organizasyon bilgileri" },
      clause("Sözleşmenin konusu"),
      { id: newBlockId(), type: "menu_table", title: "Menü ve hizmetler" },
      { id: newBlockId(), type: "payment_table", title: "Ücret ve ödeme planı" },
      clause("Ücret ve ödeme"), clause("Kapora"), clause("İptal ve iade"), clause("Erteleme"), clause("Davetli sayısı ve menü"),
      clause("Saat ve kullanım"), clause("Dış hizmetler"), clause("Hasar ve sorumluluk"), clause("Mücbir sebepler"),
      clause("Kişisel verilerin korunması"), clause("Uyuşmazlıkların çözümü"), clause("Yürürlük"),
      { id: newBlockId(), type: "signatures" },
    ],
  };
}


// Sunucu ve istemci için doğrulama: bilinmeyen alanlar atılır.
export function parseLayout(raw: unknown): Layout | null {
  const b = (raw ?? {}) as Record<string, unknown>;
  const title = typeof b.title === "string" ? b.title.trim().slice(0, 160) : "";
  if (title.length < 2 || !Array.isArray(b.blocks) || b.blocks.length > 80) return null;
  const types = new Set(BLOCK_TYPES.map((x) => x.type));
  const blocks: Block[] = [];
  for (const x of b.blocks as unknown[]) {
    const o = (x ?? {}) as Record<string, unknown>;
    if (typeof o.type !== "string" || !types.has(o.type as BlockType)) return null;
    const text = typeof o.text === "string" ? o.text.slice(0, 5000) : undefined;
    const t = typeof o.title === "string" ? o.title.slice(0, 160) : undefined;
    blocks.push({ id: typeof o.id === "string" && o.id.length <= 40 ? o.id : newBlockId(), type: o.type as BlockType, ...(t !== undefined ? { title: t } : {}), ...(text !== undefined ? { text } : {}) });
  }
  return {
    title, description: typeof b.description === "string" ? b.description.slice(0, 300) : "",
    showLogo: b.showLogo !== false, showBusiness: b.showBusiness !== false, blocks,
    ...(isDocType(b.docType) ? { docType: b.docType } : {}),
  };
}

// Önizleme için örnek veri.
export function sampleSnapshot(business: { name: string; address: string; phone: string; logo: string | null }): Snapshot {
  return {
    v: 1, business,
    customer: { name: "Ayşe Yılmaz & Mehmet Kaya", phone: "+90 532 111 22 33", email: "ayse@ornek.com", address: "Çiçek Sok. No: 4, Nilüfer / Bursa", tc: "12345678901" },
    event: { type: "dugun", typeLabel: "Düğün", date: "2027-06-12", slot: "gece", slotLabel: "Gece", start: "19:00", end: "23:30", hall: "Ana salon", guests: 300, seating: "Yuvarlak masa", packageName: "Altın paket",
      menu: [{ category: "Ana yemek", name: "Tavuk şinitzel", mode: "ikame", replaces: "Izgara köfte" }, { category: "Tatlı", name: "Profiterol", mode: "paket", replaces: "" }], extras: [{ name: "Havai fişek", amountTl: 7500 }] },
    finance: { listTl: 230000, discountTl: 10000, pesinDiscountTl: 0, totalTl: 220000, depositTl: 66000, paidTl: 66000, balanceTl: 154000, option: "kaporali",
      pesinTl: 198000, pesinPct: 10, kaporaliTl: 220000, kaporaliDepositTl: 66000, depositPct: 30,
      payments: [{ date: "2026-12-03", label: "Kapora", amountTl: 66000 }], installments: [{ title: "1. taksit", dueDate: "2027-02-05", amountTl: 77000 }, { title: "2. taksit", dueDate: "2027-06-05", amountTl: 77000 }], lastDue: "2027-06-05" },
    contract: { no: "2026-001", date: new Date().toISOString().slice(0, 10), revision: 1, validUntil: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) },
  };
}
