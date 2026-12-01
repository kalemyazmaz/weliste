// Albüm kataloğu (veritabanı bağımlılığı yok; istemci de kullanır): ölçüler, açılım yerleşimleri, cilt seçenekleri, DPI hesabı.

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

// Yerleşim kutuları açılıma göre oran (0–1): x, y, genişlik, yükseklik.
export interface Slot { x: number; y: number; w: number; h: number }
const G = 0.012; // kutular arası boşluk
export const LAYOUTS: Record<string, { label: string; slots: Slot[] }> = {
  tam: { label: "Tek panoramik", slots: [{ x: 0, y: 0, w: 1, h: 1 }] },
  ikili: { label: "İki sayfa", slots: [{ x: 0, y: 0, w: 0.5 - G / 2, h: 1 }, { x: 0.5 + G / 2, y: 0, w: 0.5 - G / 2, h: 1 }] },
  uclu: { label: "Büyük + iki", slots: [{ x: 0, y: 0, w: 0.5 - G / 2, h: 1 }, { x: 0.5 + G / 2, y: 0, w: 0.5 - G / 2, h: 0.5 - G / 2 }, { x: 0.5 + G / 2, y: 0.5 + G / 2, w: 0.5 - G / 2, h: 0.5 - G / 2 }] },
  dortlu: { label: "Dörtlü ızgara", slots: [0, 1].flatMap((r) => [0, 1].map((c) => ({ x: c * (0.5 + G / 2), y: r * (0.5 + G / 2), w: 0.5 - G / 2, h: 0.5 - G / 2 }))) },
  alti: { label: "Altılı ızgara", slots: [0, 1].flatMap((r) => [0, 1, 2].map((c) => ({ x: c * (1 / 3 + G / 3), y: r * (0.5 + G / 2), w: 1 / 3 - (2 * G) / 3, h: 0.5 - G / 2 }))) },
  sol: { label: "Sol tam, sağ boş", slots: [{ x: 0, y: 0, w: 0.5 - G / 2, h: 1 }] },
};
export const LAYOUT_KEYS = Object.keys(LAYOUTS);

export interface Spread { layout: string; photos: Array<string | null> }

export const MATERIALS = ["Deri", "Keten", "Kadife", "Fotoğraf baskılı", "Ahşap"] as const;
export const COLORS = ["Krem", "Petrol", "Siyah", "Bordo", "Gri", "Bej"] as const;
export interface Binding { material: string; color: string; coverText: string; box: boolean }
export const DEFAULT_BINDING: Binding = { material: "Keten", color: "Krem", coverText: "", box: false };

export const STATUS_LABEL: Record<string, string> = {
  taslak: "Taslak", musteride: "Müşteri onayında", degisiklik: "Değişiklik istendi", onaylandi: "Onaylandı", baskida: "Baskıda", teslim: "Teslim edildi",
};

// Kutunun baskı çözünürlüğü (DPI). Fotoğraf kutuyu tamamen doldurur (kırpılarak): etkin DPI,
// genişlik ve yükseklikteki piksel/inç oranlarının küçüğüdür.
export function slotDpi(size: AlbumSize, slot: Slot, px: { width: number; height: number }): number {
  const s = SIZES[size];
  const wIn = (s.spreadW * slot.w) / 2.54;
  const hIn = (s.spreadH * slot.h) / 2.54;
  return Math.round(Math.min(px.width / wIn, px.height / hIn));
}
export function dpiLevel(dpi: number): "iyi" | "orta" | "dusuk" {
  return dpi >= 250 ? "iyi" : dpi >= 150 ? "orta" : "dusuk";
}

// Gelen açılım verisini temizler (bilinmeyen yerleşim, fazla kutu, geçersiz kimlik).
export function cleanSpreads(raw: unknown, assetIds: Set<string>): Spread[] | null {
  if (!Array.isArray(raw) || raw.length > 60) return null;
  const out: Spread[] = [];
  for (const r of raw) {
    const x = (r ?? {}) as Record<string, unknown>;
    const layout = typeof x.layout === "string" && x.layout in LAYOUTS ? x.layout : null;
    if (!layout) return null;
    const n = LAYOUTS[layout].slots.length;
    const photos = Array.isArray(x.photos) ? x.photos.slice(0, n) : [];
    const clean = Array.from({ length: n }, (_, i) => { const v = photos[i]; return typeof v === "string" && assetIds.has(v) ? v : null; });
    out.push({ layout, photos: clean });
  }
  return out;
}
