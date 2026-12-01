// Tarayıcıda baskı dosyası üretimi: açılımı orijinal fotoğraflarla seçilen DPI'da çizer ve TIFF'e dönüştürür.
// Fotoğraf kutuyu kırpılarak doldurur (ekrandaki önizlemeyle aynı). İsteğe bağlı taşma payı kenardaki kutuları dışa uzatır.
import { LAYOUTS, SIZES, type AlbumSize, type Spread } from "./album-catalog";
import { createTiff } from "./tiff";

export interface RenderOptions { dpi: number; bleedMm: number }

export function spreadPixels(size: AlbumSize, o: RenderOptions): { width: number; height: number } {
  const s = SIZES[size];
  const b = o.bleedMm / 10;
  return { width: Math.round(((s.spreadW + 2 * b) / 2.54) * o.dpi), height: Math.round(((s.spreadH + 2 * b) / 2.54) * o.dpi) };
}

export async function renderSpreadTiff(size: AlbumSize, spread: Spread, fullUrl: (id: string) => string | undefined, o: RenderOptions, onStep?: (t: string) => void): Promise<Blob> {
  const s = SIZES[size];
  const { width, height } = spreadPixels(size, o);
  const pxPerCm = o.dpi / 2.54;
  const bleed = (o.bleedMm / 10) * pxPerCm;
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  const slots = LAYOUTS[spread.layout]?.slots ?? [];
  for (let i = 0; i < slots.length; i++) {
    const id = spread.photos[i];
    const url = id ? fullUrl(id) : undefined;
    if (!url) continue;
    onStep?.(`Fotoğraf ${i + 1}/${slots.length} indiriliyor`);
    const res = await fetch(url);
    if (!res.ok) throw new Error("download");
    const bmp = await createImageBitmap(await res.blob());
    const sl = slots[i];
    let x = bleed + sl.x * s.spreadW * pxPerCm, y = bleed + sl.y * s.spreadH * pxPerCm;
    let w = sl.w * s.spreadW * pxPerCm, h = sl.h * s.spreadH * pxPerCm;
    if (sl.x <= 0.001) { x -= bleed; w += bleed; }
    if (sl.y <= 0.001) { y -= bleed; h += bleed; }
    if (sl.x + sl.w >= 0.999) w += bleed;
    if (sl.y + sl.h >= 0.999) h += bleed;
    const scale = Math.max(w / bmp.width, h / bmp.height);
    const sw = w / scale, sh = h / scale;
    ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    bmp.close();
  }
  onStep?.("TIFF hazırlanıyor");
  const tiff = createTiff(width, height, o.dpi);
  const band = 256;
  for (let r = 0; r < height; r += band) {
    const rows = Math.min(band, height - r);
    tiff.addRows(ctx.getImageData(0, r, width, rows).data, rows);
  }
  canvas.width = 1; canvas.height = 1;
  return new Blob([tiff.done() as BlobPart], { type: "image/tiff" });
}
