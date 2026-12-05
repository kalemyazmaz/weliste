import { SECTOR_KEYS } from "./sectors";

// Ana sayfa ön yüz düzeni: bölüm sırası/görünürlüğü, metin ve görsel değişiklikleri.
// Yalnızca değiştirilen değerler saklanır; olmayan anahtar varsayılanı kullanır. Veritabanı bağımlılığı yok.

export const HOME_SECTIONS = ["hero", "cats", "vendors", "planner", "stats", "cta"] as const;
export type HomeSectionId = (typeof HOME_SECTIONS)[number];
export const SECTION_LABEL: Record<HomeSectionId, string> = {
  hero: "Giriş ve arama", cats: "Kategoriler", vendors: "Öne çıkan firmalar", planner: "Planlayıcı", stats: "Sayılar ve yorumlar", cta: "İki yönlü çağrı",
};

// Ön yüz düzeni (ana sayfa ve işletme profil şablonu aynı biçimi kullanır).
export interface PageLayout<S extends string = string> {
  sections: Array<{ id: S; hidden: boolean }>;
  texts: Record<string, string>;
  images: Record<string, string>;
}
export type HomeLayout = PageLayout<HomeSectionId>;

export const DEFAULT_LAYOUT: HomeLayout = { sections: HOME_SECTIONS.map((id) => ({ id, hidden: false })), texts: {}, images: {} };

// Sabit varsayılan metinler. *kelime* vurgulu (italik) yazılır. Bazı varsayılanlar (giriş başlığı vb.) sayfada site ayarlarından gelir.
export const TEXT_DEFAULTS: Record<string, string> = {
  "hero.sideTitle": "En yüksek puanlılar", "hero.sideSub": "Müşteri yorumlarına göre",
  "cats.eyebrow": "Kategoriler", "cats.title": "Ne *arıyorsunuz?*", "cats.lead": "Kategorinin üzerine gelin; yayındaki firmaları ve sayısını görün.",
  "vendors.eyebrow": "Firmalar", "vendors.more": "Tüm firmalar →",
  "planner.eyebrow": "Planlayıcı", "planner.title": "Neye hâlâ *ihtiyacınız var?*", "planner.lead": "Aradığınız kategorileri işaretleyin; her biri için yayındaki firmaları tek tıkla açın.",
  "cta.eyebrow": "İki yol", "cta.title": "Siz *hangisisiniz?*",
  "cta.a.title": "Evleniyorum", "cta.a.text": "Tarihinizi, ilinizi ve bütçenizi seçin; uygun firmaları karşılaştırıp doğrudan teklif isteyin.",
  "cta.a.l1": "Ücretsiz, üyelik gerekmez", "cta.a.l2": "İl ve bütçeye göre filtreleme", "cta.a.l3": "Firmayla doğrudan iletişim", "cta.a.btn": "Firma aramaya başla",
  "cta.b.title": "Düğün firmasıyım", "cta.b.l1": "Bölgenizdeki çiftlere görünün", "cta.b.l2": "Randevu, sözleşme ve kasa tek panelde", "cta.b.l3": "Yorumlarınızı ve galerinizi sergileyin",
};
// Sayfada çalışma anında varsayılanı verilen anahtarlar.
const RUNTIME_KEYS = ["hero.title", "hero.text", "vendors.title", "cta.b.text", "cta.b.btn"];
const LONG = new Set(["hero.text", "cats.lead", "planner.lead", "cta.a.text", "cta.b.text"]);

export function isTextKey(k: string): boolean {
  if (k in TEXT_DEFAULTS || RUNTIME_KEYS.includes(k)) return true;
  const m = /^cat\.([a-z-]+)\.title$/.exec(k);
  return Boolean(m && (SECTOR_KEYS as readonly string[]).includes(m[1]));
}
export const textMax = (k: string) => (LONG.has(k) ? 300 : 120);

export function isImageKey(k: string): boolean {
  if (k === "hero.bg") return true;
  const m = /^cat\.([a-z-]+)$/.exec(k);
  return Boolean(m && (SECTOR_KEYS as readonly string[]).includes(m[1]));
}
// Görsel yalnızca sitenin kendi dosyası ya da yüklenen site görseli olabilir (dış adres yok).
export const IMAGE_SRC = /^\/(randevu\/[A-Za-z0-9._/-]{1,120}\.(jpg|jpeg|png|webp)|api\/site-image\/[0-9a-f-]{36})$/;

interface Spec { sections: readonly string[]; isText: (k: string) => boolean; max: (k: string) => number; isImage: (k: string) => boolean }

function sanitizeWith(spec: Spec, raw: unknown, bad: string[]): PageLayout {
  const o = (raw ?? {}) as Record<string, unknown>;
  const sections: PageLayout["sections"] = [];
  if (!Array.isArray(o.sections)) bad.push("sections");
  else for (const s of o.sections) {
    const x = (s ?? {}) as Record<string, unknown>;
    if (typeof x.id !== "string" || !spec.sections.includes(x.id) || sections.some((y) => y.id === x.id)) { bad.push("sections"); break; }
    sections.push({ id: x.id, hidden: x.hidden === true });
  }
  for (const id of spec.sections) if (!sections.some((s) => s.id === id)) sections.push({ id, hidden: false });
  const texts: Record<string, string> = {};
  const t = (o.texts ?? {}) as Record<string, unknown>;
  if (typeof t !== "object" || Array.isArray(t)) bad.push("texts");
  else for (const [k, v] of Object.entries(t)) {
    const s = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : null;
    if (!spec.isText(k) || s === null || s.length > spec.max(k)) { bad.push("texts"); break; }
    if (s) texts[k] = s;
  }
  const images: Record<string, string> = {};
  const im = (o.images ?? {}) as Record<string, unknown>;
  if (typeof im !== "object" || Array.isArray(im)) bad.push("images");
  else for (const [k, v] of Object.entries(im)) {
    if (!spec.isImage(k) || typeof v !== "string" || !IMAGE_SRC.test(v)) { bad.push("images"); break; }
    images[k] = v;
  }
  return { sections, texts, images };
}

export const sanitizeLayout = (raw: unknown, bad: string[]) => sanitizeWith({ sections: HOME_SECTIONS, isText: isTextKey, max: textMax, isImage: isImageKey }, raw, bad) as HomeLayout;

// ---------- İşletme profil sayfası şablonu (tüm firma sayfaları için ortak) ----------
// Firma adı, açıklama, hizmetler, fotoğraflar firmanın kendi verisidir; burada yalnız başlıklar, sabit yazılar ve bölüm düzeni vardır.
export const PROFILE_SECTIONS = ["about", "team", "services", "gallery", "reviews", "amenities", "hours", "location"] as const;
export type ProfileSectionId = (typeof PROFILE_SECTIONS)[number];
export const PROFILE_LABEL: Record<ProfileSectionId, string> = {
  about: "İşletme hakkında", amenities: "Olanaklar", services: "Hizmetler", team: "Ekip", hours: "Çalışma saatleri", gallery: "Fotoğraflar", reviews: "Yorumlar", location: "Konum",
};
export const PROFILE_TEXTS: Record<string, string> = {
  "pf.about": "İşletme hakkında", "pf.amenities": "Olanaklar", "pf.services": "Hizmetler ve paketler", "pf.team": "Ekip", "pf.hours": "Çalışma saatleri",
  "pf.gallery": "Fotoğraflar", "pf.location": "Konum ve ulaşım", "pf.directions": "Haritada aç", "pf.noAddress": "Adres henüz eklenmedi",
  "pf.booking": "Randevu al", "pf.bookingSub": "Hizmetlerden + ile seçin, ardından uygun saati seçin.", "pf.inquiry": "Teklif al", "pf.inquirySub": "Hizmet seçin; tarih ve iletişim bilgilerinizi bırakın, firma size dönsün.",
  "pf.whatsapp": "WhatsApp'tan hızlı sor", "pf.instagram": "Instagram", "pf.instagramBtn": "Profili Instagram'da aç",
  "pf.reviews": "Müşteri değerlendirmeleri", "pf.noReviews": "Henüz değerlendirme yok. İlk yorumu siz yazın.",
};
export type ProfileLayout = PageLayout<ProfileSectionId>;
export const DEFAULT_PROFILE_LAYOUT: ProfileLayout = { sections: PROFILE_SECTIONS.map((id) => ({ id, hidden: false })), texts: {}, images: {} };
export const sanitizeProfileLayout = (raw: unknown, bad: string[]) =>
  sanitizeWith({ sections: PROFILE_SECTIONS, isText: (k) => k in PROFILE_TEXTS, max: () => 120, isImage: () => false }, raw, bad) as ProfileLayout;

// *kelime* → vurgulu parçalar (sunucu ve istemci aynı kuralı kullanır).
export function richParts(raw: string): Array<{ em: boolean; text: string }> {
  const out: Array<{ em: boolean; text: string }> = [];
  const re = /\*([^*]+)\*/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    if (m.index > last) out.push({ em: false, text: raw.slice(last, m.index) });
    out.push({ em: true, text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < raw.length) out.push({ em: false, text: raw.slice(last) });
  return out;
}
