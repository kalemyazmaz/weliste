import { DEFAULT_LAYOUT, DEFAULT_PROFILE_LAYOUT, sanitizeLayout, sanitizeProfileLayout, type HomeLayout, type ProfileLayout } from "./home-layout";

// Site içeriği ve ayarlarının tipleri, varsayılanları ve doğrulama kuralları (veritabanı bağımlılığı yok).

export const DISPLAY_FONTS = ["Fraunces", "Georgia", "Playfair Display", "Cormorant Garamond"] as const;
export const SANS_FONTS = ["Inter Tight", "Inter", "Manrope", "DM Sans", "Outfit", "system-ui"] as const;
export const BUTTON_RADII = ["square", "soft", "pill"] as const;
export const MODES = ["system", "light", "dark"] as const;
export const RADIUS_PX: Record<(typeof BUTTON_RADII)[number], string> = { square: "4px", soft: "12px", pill: "999px" };

export interface LinkItem { label: string; href: string }
export interface HomeContent {
  heroTitle: string; heroText: string; sectorsTitle: string; newTitle: string; featuredTitle: string; showFeatured: boolean;
  planningTitle: string; ctaTitle: string; ctaText: string; ctaButton: string;
}
export interface HeaderContent { showSectorLinks: boolean; links: LinkItem[]; ctaLabel: string; ctaHref: string }
export interface FooterContent { text: string; links: LinkItem[]; credit: string }
export interface ModePalette { primary: string; accent: string; bg: string; surface: string; text: string; muted: string }
export interface ThemeSettings {
  light: ModePalette; dark: ModePalette;
  displayFont: (typeof DISPLAY_FONTS)[number]; sansFont: (typeof SANS_FONTS)[number];
  buttonRadius: (typeof BUTTON_RADII)[number]; defaultMode: (typeof MODES)[number];
}

// Marka: masaüstü ve mobil logo (veri URL'si, PNG/JPEG/WebP), logo yüksekliği, logonun yanında ad gösterimi.
export interface BrandSettings { siteName: string; desktopLogo: string; mobileLogo: string; logoHeight: number; showName: boolean }
// Genel sistem ayarları.
export interface GeneralSettings { contactEmail: string; contactPhone: string; signupsOpen: boolean; requireApproval: boolean; maintenanceNote: string }

export const SETTING_KEYS = ["home", "header", "footer", "theme", "brand", "general", "homeLayout", "profileLayout"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

export const DEFAULTS: { home: HomeContent; header: HeaderContent; footer: FooterContent; theme: ThemeSettings; brand: BrandSettings; general: GeneralSettings; homeLayout: HomeLayout; profileLayout: ProfileLayout } = {
  homeLayout: DEFAULT_LAYOUT,
  profileLayout: DEFAULT_PROFILE_LAYOUT,
  brand: { siteName: "Weliste", desktopLogo: "", mobileLogo: "", logoHeight: 32, showName: true },
  general: { contactEmail: "", contactPhone: "", signupsOpen: true, requireApproval: true, maintenanceNote: "" },
  home: {
    heroTitle: "Düğün için doğru firmayı bulun.",
    heroText: "Düğün salonu, fotoğrafçı, organizasyon ve saç-makyaj firmalarını karşılaştırın, teklif isteyin ya da boş tarihe randevu alın.",
    sectorsTitle: "Ne arıyorsunuz?", newTitle: "Yeni firmalar", featuredTitle: "Öne çıkan firmalar", showFeatured: true,
    planningTitle: "Düğün planlarken",
    ctaTitle: "İşletmenizi ekleyin",
    ctaText: "Profilinizi açın, hizmetlerinizi ve boş tarihlerinizi yayınlayın. Müşteriler sizi bulup teklif isteyebilir.",
    ctaButton: "Ücretsiz başlayın",
  },
  header: { showSectorLinks: true, links: [], ctaLabel: "", ctaHref: "" },
  footer: {
    text: "Weliste · Düğün ve etkinlik firmaları için randevu ve teklif platformu.",
    links: [{ label: "Gizlilik", href: "/yasal/gizlilik" }, { label: "KVKK aydınlatma", href: "/yasal/kvkk" }, { label: "Veri silme", href: "/yasal/veri-silme" }],
    credit: "",
  },
  theme: {
    // "Warm Architectural Editorial" (Stitch): kum taşı zemin, porselen beyaz kartlar, derin petrol birincil renk.
    light: { primary: "#0E3A47", accent: "#0E3A47", bg: "#EDEAE5", surface: "#FFFFFF", text: "#1C1C19", muted: "#475569" },
    dark: { primary: "#1F5868", accent: "#A5CDDD", bg: "#141A1C", surface: "#1E2629", text: "#F3F0EB", muted: "#B4BCBF" },
    displayFont: "Fraunces", sansFont: "Inter Tight", buttonRadius: "pill", defaultMode: "system",
  },
};

const HEX = /^#[0-9A-Fa-f]{6}$/;
// Logo: yalnız raster görüntü (SVG betik taşıyabileceği için kabul edilmez), en fazla ~300 KB.
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_LOGO_CHARS = 400_000;
export type Fields = string[];

function str(v: unknown, max: number, min = 0): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (t.length < min || t.length > max) return null;
  return t;
}
function href(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (t === "") return "";
  if (t.startsWith("/") && !t.startsWith("//")) return t.slice(0, 300);
  if (t.startsWith("https://") && t.length <= 300) return t;
  return null;
}
function links(v: unknown, max: number, bad: Fields, field: string): LinkItem[] {
  if (!Array.isArray(v) || v.length > max) { bad.push(field); return []; }
  const out: LinkItem[] = [];
  for (const x of v) {
    const o = (x ?? {}) as Record<string, unknown>;
    const label = str(o.label, 30, 1); const h = href(o.href);
    if (!label || !h) { bad.push(field); return []; }
    out.push({ label, href: h });
  }
  return out;
}
function bool(v: unknown): boolean | null { return typeof v === "boolean" ? v : null; }

// Ham değeri doğrular ve temizler. Hatalı alanlar `bad` listesine eklenir.
export function sanitizeSetting(key: SettingKey, raw: unknown, bad: Fields): unknown {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (key === "homeLayout") return sanitizeLayout(raw, bad);
  if (key === "profileLayout") return sanitizeProfileLayout(raw, bad);
  if (key === "home") {
    const t = (name: string, max: number, min = 0) => { const v = str(o[name], max, min); if (v === null) { bad.push(name); return ""; } return v; };
    const showFeatured = bool(o.showFeatured); if (showFeatured === null) bad.push("showFeatured");
    return {
      heroTitle: t("heroTitle", 90, 2), heroText: t("heroText", 240), sectorsTitle: t("sectorsTitle", 60), newTitle: t("newTitle", 60),
      featuredTitle: t("featuredTitle", 60), showFeatured: showFeatured ?? true, planningTitle: t("planningTitle", 60),
      ctaTitle: t("ctaTitle", 60), ctaText: t("ctaText", 240), ctaButton: t("ctaButton", 40),
    };
  }
  if (key === "header") {
    const sh = bool(o.showSectorLinks); if (sh === null) bad.push("showSectorLinks");
    const ctaLabel = str(o.ctaLabel ?? "", 30) ?? ""; const ctaHref = href(o.ctaHref ?? "") ?? "";
    if (ctaLabel && !ctaHref) bad.push("ctaHref");
    if (ctaLabel === null) bad.push("ctaLabel");
    return { showSectorLinks: sh ?? true, links: links(o.links ?? [], 6, bad, "links"), ctaLabel, ctaHref };
  }
  if (key === "footer") {
    return { text: str(o.text ?? "", 200) ?? (bad.push("text"), ""), links: links(o.links ?? [], 8, bad, "links"), credit: str(o.credit ?? "", 300) ?? (bad.push("credit"), "") };
  }
  if (key === "brand") {
    const logo = (name: string) => { const v = o[name] ?? ""; if (v === "") return ""; if (typeof v !== "string" || v.length > MAX_LOGO_CHARS || !LOGO.test(v)) { bad.push(name); return ""; } return v; };
    const h = Number(o.logoHeight);
    if (!Number.isInteger(h) || h < 20 || h > 64) bad.push("logoHeight");
    const showName = bool(o.showName); if (showName === null) bad.push("showName");
    return { siteName: str(o.siteName, 40, 2) ?? (bad.push("siteName"), "Weliste"), desktopLogo: logo("desktopLogo"), mobileLogo: logo("mobileLogo"), logoHeight: Number.isInteger(h) ? h : 32, showName: showName ?? true };
  }
  if (key === "general") {
    const email = str(o.contactEmail ?? "", 120);
    if (email === null || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) bad.push("contactEmail");
    const phone = str(o.contactPhone ?? "", 30);
    if (phone === null) bad.push("contactPhone");
    const signupsOpen = bool(o.signupsOpen); if (signupsOpen === null) bad.push("signupsOpen");
    const requireApproval = bool(o.requireApproval); if (requireApproval === null) bad.push("requireApproval");
    const note = str(o.maintenanceNote ?? "", 300); if (note === null) bad.push("maintenanceNote");
    return { contactEmail: email ?? "", contactPhone: phone ?? "", signupsOpen: signupsOpen ?? true, requireApproval: requireApproval ?? true, maintenanceNote: note ?? "" };
  }
  // theme
  const pal = (name: string): ModePalette => {
    const p = (o[name] ?? {}) as Record<string, unknown>;
    const pick = (f: keyof ModePalette) => { const v = p[f]; if (typeof v !== "string" || !HEX.test(v)) { bad.push(`${name}.${f}`); return "#000000"; } return v; };
    return { primary: pick("primary"), accent: pick("accent"), bg: pick("bg"), surface: pick("surface"), text: pick("text"), muted: pick("muted") };
  };
  const pick = <T extends readonly string[]>(v: unknown, list: T, field: string): T[number] => {
    if (typeof v !== "string" || !(list as readonly string[]).includes(v)) { bad.push(field); return list[0]; }
    return v as T[number];
  };
  return {
    light: pal("light"), dark: pal("dark"),
    displayFont: pick(o.displayFont, DISPLAY_FONTS, "displayFont"), sansFont: pick(o.sansFont, SANS_FONTS, "sansFont"),
    buttonRadius: pick(o.buttonRadius, BUTTON_RADII, "buttonRadius"), defaultMode: pick(o.defaultMode, MODES, "defaultMode"),
  };
}
