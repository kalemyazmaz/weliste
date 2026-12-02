// Albüm kataloğu (veritabanı bağımlılığı yok; istemci de kullanır): ölçüler, kolaj şablonları, cilt seçenekleri,
// açılım geometrisi (boşluk, köşe, serbest çerçeveler), fotoğrafın kutu içindeki yerleşimi ve DPI hesabı.

export type AlbumSize = "30x30" | "30x40" | "35x35" | "30x60" | "35x65";
// Açılım (iki sayfa yan yana) ölçüsü, cm: genişlik × yükseklik.
export const SIZES: Record<AlbumSize, { label: string; spreadW: number; spreadH: number }> = {
  "30x30": { label: "30×30 kare", spreadW: 60, spreadH: 30 },
  "30x40": { label: "30×40 yatay", spreadW: 80, spreadH: 30 },
  "35x35": { label: "35×35 kare", spreadW: 70, spreadH: 35 },
  "30x60": { label: "30×60 panoramik", spreadW: 60, spreadH: 30 },
  "35x65": { label: "35×65 panoramik", spreadW: 65, spreadH: 35 },
};
export const SIZE_KEYS = Object.keys(SIZES) as AlbumSize[];

// Şablon kutuları açılıma göre oran (0–1). Izgara kutuları boşluksuz döşenir; boşluk açılım ayarından eklenir.
// Serbest şablonlarda kutular üst üste binebilir ve eğik durabilir (r: derece).
export interface Slot { x: number; y: number; w: number; h: number; r?: number }
export interface Layout { label: string; kind: "grid" | "free"; slots: Slot[] }

const cols = (n: number, y = 0, h = 1, x0 = 0, w = 1): Slot[] => Array.from({ length: n }, (_, i) => ({ x: x0 + (i * w) / n, y, w: w / n, h }));
const rows = (n: number, x = 0, w = 1, y0 = 0, h = 1): Slot[] => Array.from({ length: n }, (_, i) => ({ x, y: y0 + (i * h) / n, w, h: h / n }));

export const LAYOUTS: Record<string, Layout> = {
  tam: { label: "Tek panoramik", kind: "grid", slots: [{ x: 0, y: 0, w: 1, h: 1 }] },
  ikili: { label: "İki sayfa", kind: "grid", slots: cols(2) },
  yatay: { label: "Üst ve alt", kind: "grid", slots: rows(2) },
  uclu: { label: "Büyük + iki", kind: "grid", slots: [{ x: 0, y: 0, w: 0.5, h: 1 }, ...rows(2, 0.5, 0.5)] },
  uclusag: { label: "İki + büyük", kind: "grid", slots: [...rows(2, 0, 0.5), { x: 0.5, y: 0, w: 0.5, h: 1 }] },
  ucsutun: { label: "Üç sütun", kind: "grid", slots: cols(3) },
  dortlu: { label: "Dörtlü ızgara", kind: "grid", slots: [...cols(2, 0, 0.5), ...cols(2, 0.5, 0.5)] },
  dortsutun: { label: "Dört sütun", kind: "grid", slots: cols(4) },
  buyukdort: { label: "Büyük + dört", kind: "grid", slots: [{ x: 0, y: 0, w: 0.5, h: 1 }, ...cols(2, 0, 0.5, 0.5, 0.5), ...cols(2, 0.5, 0.5, 0.5, 0.5)] },
  ortabuyuk: { label: "Ortada büyük", kind: "grid", slots: [...rows(2, 0, 0.25), { x: 0.25, y: 0, w: 0.5, h: 1 }, ...rows(2, 0.75, 0.25)] },
  panoserit: { label: "Panorama + şerit", kind: "grid", slots: [{ x: 0, y: 0, w: 1, h: 0.62 }, ...cols(3, 0.62, 0.38)] },
  alti: { label: "Altılı ızgara", kind: "grid", slots: [...cols(3, 0, 0.5), ...cols(3, 0.5, 0.5)] },
  sekiz: { label: "Sekizli ızgara", kind: "grid", slots: [...cols(4, 0, 0.5), ...cols(4, 0.5, 0.5)] },
  sol: { label: "Sol tam, sağ boş", kind: "grid", slots: [{ x: 0, y: 0, w: 0.5, h: 1 }] },
  sag: { label: "Sol boş, sağ tam", kind: "grid", slots: [{ x: 0.5, y: 0, w: 0.5, h: 1 }] },
  // Serbest kolajlar
  egik: { label: "Tek eğik çerçeve", kind: "free", slots: [{ x: 0.22, y: 0.1, w: 0.56, h: 0.8, r: -3 }] },
  ciftegik: { label: "İki eğik çerçeve", kind: "free", slots: [{ x: 0.07, y: 0.14, w: 0.4, h: 0.7, r: -4 }, { x: 0.53, y: 0.16, w: 0.4, h: 0.7, r: 5 }] },
  daginik: { label: "Dağınık üçlü", kind: "free", slots: [{ x: 0.05, y: 0.1, w: 0.42, h: 0.5, r: -5 }, { x: 0.47, y: 0.06, w: 0.46, h: 0.62, r: 4 }, { x: 0.28, y: 0.5, w: 0.36, h: 0.44, r: -2 }] },
  buyukiki: { label: "Büyük + iki küçük", kind: "free", slots: [{ x: 0.05, y: 0.07, w: 0.6, h: 0.86, r: 0 }, { x: 0.6, y: 0.1, w: 0.33, h: 0.42, r: 6 }, { x: 0.62, y: 0.5, w: 0.31, h: 0.42, r: -5 }] },
  dortegik: { label: "Dört eğik", kind: "free", slots: [{ x: 0.05, y: 0.08, w: 0.42, h: 0.42, r: -4 }, { x: 0.52, y: 0.06, w: 0.42, h: 0.42, r: 3 }, { x: 0.06, y: 0.52, w: 0.42, h: 0.42, r: 3 }, { x: 0.53, y: 0.5, w: 0.42, h: 0.42, r: -3 }] },
  serit: { label: "Şerit dörtlü", kind: "free", slots: [0, 1, 2, 3].map((i) => ({ x: 0.03 + i * 0.24, y: 0.22 + (i % 2) * 0.08, w: 0.22, h: 0.5, r: i % 2 ? 4 : -4 })) },
  yigin: { label: "Yığın beşli", kind: "free", slots: [{ x: 0.04, y: 0.08, w: 0.34, h: 0.46, r: -6 }, { x: 0.33, y: 0.04, w: 0.34, h: 0.46, r: 3 }, { x: 0.62, y: 0.1, w: 0.34, h: 0.46, r: -3 }, { x: 0.16, y: 0.5, w: 0.34, h: 0.46, r: 4 }, { x: 0.5, y: 0.5, w: 0.34, h: 0.46, r: -4 }] },
  kartpostal: { label: "Panorama + iki kart", kind: "free", slots: [{ x: 0, y: 0, w: 1, h: 1, r: 0 }, { x: 0.06, y: 0.52, w: 0.24, h: 0.4, r: -5 }, { x: 0.7, y: 0.52, w: 0.24, h: 0.4, r: 5 }] },
};
export const LAYOUT_KEYS = Object.keys(LAYOUTS);

// Fotoğrafın kutu içindeki yerleşimi: z yakınlaştırma (1–4), x/y kaydırma (-1…1, kenara kadar), rot 0/90/180/270.
export interface Crop { z: number; x: number; y: number; rot: number }
export const NO_CROP: Crop = { z: 1, x: 0, y: 0, rot: 0 };

export interface Spread {
  layout: string;
  photos: Array<string | null>;
  crops?: Array<Crop | null>;
  gap?: number; // mm, ızgara kutuları arası ve kenar boşluğu
  radius?: number; // mm, köşe yuvarlaklığı
  bg?: string; // zemin rengi
  border?: number; // mm, serbest çerçevelerin beyaz kenarı
  frames?: Slot[]; // serbest kolajda kullanıcının taşıdığı/boyutladığı çerçeveler
}

export const BACKGROUNDS = ["#ffffff", "#f4efe6", "#efdcdc", "#dfe7dc", "#1f2a3a", "#111111"] as const;
export const LIMITS = { gap: 30, radius: 40, border: 15, zoom: 4 };
export const DEFAULT_BORDER = 6;

export const MATERIALS = ["Deri", "Keten", "Kadife", "Fotoğraf baskılı", "Ahşap"] as const;
export const COLORS = ["Krem", "Petrol", "Siyah", "Bordo", "Gri", "Bej"] as const;
// coverAssetId: kapak görseli (albüm fotoğraflarından biri); albüm listesinde, cilt önizlemesinde ve müşteri albümünün kapağında görünür.
export interface Binding { material: string; color: string; coverText: string; box: boolean; coverAssetId: string | null }
export const DEFAULT_BINDING: Binding = { material: "Keten", color: "Krem", coverText: "", box: false, coverAssetId: null };

export const STATUS_LABEL: Record<string, string> = {
  taslak: "Taslak", musteride: "Müşteri onayında", degisiklik: "Değişiklik istendi", onaylandi: "Onaylandı", baskida: "Baskıda", teslim: "Teslim edildi",
};

// ---------- Geometri ----------
export const isFree = (sp: Pick<Spread, "layout">) => LAYOUTS[sp.layout]?.kind === "free";
export function frameSlots(sp: Pick<Spread, "layout" | "frames">): Slot[] {
  const L = LAYOUTS[sp.layout];
  if (!L) return [];
  return L.kind === "free" && sp.frames?.length === L.slots.length ? sp.frames : L.slots;
}
export const borderOf = (sp: Spread) => (isFree(sp) ? sp.border ?? DEFAULT_BORDER : 0);

// Kutunun açılımdaki yeri (mm, sol üst köşe) ve dönüşü. Izgarada dış kenarlara tam, iç kenarlara yarım boşluk verilir.
export interface Rect { x: number; y: number; w: number; h: number; r: number }
export function spreadRects(size: AlbumSize, sp: Spread): Rect[] {
  const W = SIZES[size].spreadW * 10, H = SIZES[size].spreadH * 10;
  if (isFree(sp)) return frameSlots(sp).map((s) => ({ x: s.x * W, y: s.y * H, w: s.w * W, h: s.h * H, r: s.r ?? 0 }));
  const g = sp.gap ?? 0;
  const e = (v: number) => (v <= 0.0001 || v >= 0.9999 ? g : g / 2);
  return frameSlots(sp).map((s) => {
    const x0 = s.x * W + e(s.x), x1 = (s.x + s.w) * W - e(s.x + s.w);
    const y0 = s.y * H + e(s.y), y1 = (s.y + s.h) * H - e(s.y + s.h);
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), r: 0 };
  });
}
// Fotoğrafın görünen alanı (çerçevenin beyaz kenarı düşülmüş).
export const innerSize = (r: Rect, border: number) => ({ w: Math.max(1, r.w - 2 * border), h: Math.max(1, r.h - 2 * border) });

// Fotoğraf kutuyu kaplar (kırpılarak); yakınlaştırma ve kaydırma uygulanır. Dönen kutu (width × height) döndürülmüş görüntüyü kapsar.
export function placeImage(fw: number, fh: number, iw: number, ih: number, c: Crop = NO_CROP) {
  const swap = ((c.rot % 360) + 360) % 180 !== 0;
  const bw = swap ? ih : iw, bh = swap ? iw : ih;
  const scale = Math.max(fw / bw, fh / bh) * Math.max(1, c.z);
  const width = bw * scale, height = bh * scale;
  return { left: (fw - width) / 2 + (c.x * (width - fw)) / 2, top: (fh - height) / 2 + (c.y * (height - fh)) / 2, width, height, scale, swap };
}

// Baskı çözünürlüğü (DPI): kutu ölçüsü mm, fotoğraf piksel. Yakınlaştırma DPI'ı düşürür.
export function photoDpi(fwMm: number, fhMm: number, px: { width: number; height: number }, c: Crop = NO_CROP): number {
  return Math.round(25.4 / placeImage(fwMm, fhMm, px.width, px.height, c).scale);
}
// Eski imza: şablon kutusu için (boşluksuz, yakınlaştırmasız).
export function slotDpi(size: AlbumSize, slot: Slot, px: { width: number; height: number }): number {
  const s = SIZES[size];
  return photoDpi(s.spreadW * 10 * slot.w, s.spreadH * 10 * slot.h, px);
}
export function dpiLevel(dpi: number): "iyi" | "orta" | "dusuk" {
  return dpi >= 250 ? "iyi" : dpi >= 150 ? "orta" : "dusuk";
}

// ---------- Doğrulama ----------
const num = (v: unknown, min: number, max: number, round = 1000): number | undefined => {
  const n = Number(v);
  if (v === undefined || v === null || !Number.isFinite(n)) return undefined;
  return Math.round(Math.min(max, Math.max(min, n)) * round) / round;
};
function cleanCrop(raw: unknown): Crop | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const rot = [0, 90, 180, 270].includes(Number(c.rot)) ? Number(c.rot) : 0;
  const out = { z: num(c.z, 1, LIMITS.zoom) ?? 1, x: num(c.x, -1, 1) ?? 0, y: num(c.y, -1, 1) ?? 0, rot };
  return out.z === 1 && out.x === 0 && out.y === 0 && out.rot === 0 ? null : out;
}
function cleanFrame(raw: unknown): Slot | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  const w = num(f.w, 0.05, 1.2), h = num(f.h, 0.05, 1.2), x = num(f.x, -0.5, 1), y = num(f.y, -0.5, 1);
  if (w === undefined || h === undefined || x === undefined || y === undefined) return null;
  return { x, y, w, h, r: num(f.r, -45, 45, 10) ?? 0 };
}

// Gelen açılım verisini temizler (bilinmeyen şablon, fazla kutu, geçersiz kimlik, aralık dışı değerler).
export function cleanSpreads(raw: unknown, assetIds: Set<string>): Spread[] | null {
  if (!Array.isArray(raw) || raw.length > 60) return null;
  const out: Spread[] = [];
  for (const r of raw) {
    const x = (r ?? {}) as Record<string, unknown>;
    const layout = typeof x.layout === "string" && Object.prototype.hasOwnProperty.call(LAYOUTS, x.layout) ? x.layout : null;
    if (!layout) return null;
    const L = LAYOUTS[layout];
    const n = L.slots.length;
    const photos = Array.isArray(x.photos) ? x.photos.slice(0, n) : [];
    const clean = Array.from({ length: n }, (_, i) => { const v = photos[i]; return typeof v === "string" && assetIds.has(v) ? v : null; });
    const sp: Spread = { layout, photos: clean };
    const crops = Array.isArray(x.crops) ? Array.from({ length: n }, (_, i) => (clean[i] ? cleanCrop((x.crops as unknown[])[i]) : null)) : [];
    if (crops.some(Boolean)) sp.crops = crops;
    const gap = num(x.gap, 0, LIMITS.gap, 10), radius = num(x.radius, 0, LIMITS.radius, 10), border = num(x.border, 0, LIMITS.border, 10);
    if (gap) sp.gap = gap;
    if (radius) sp.radius = radius;
    if (L.kind === "free" && border !== undefined) sp.border = border;
    if (typeof x.bg === "string" && (BACKGROUNDS as readonly string[]).includes(x.bg) && x.bg !== "#ffffff") sp.bg = x.bg;
    if (L.kind === "free" && Array.isArray(x.frames) && x.frames.length === n) {
      const frames = x.frames.map(cleanFrame);
      if (frames.every(Boolean)) sp.frames = frames as Slot[];
    }
    out.push(sp);
  }
  return out;
}
