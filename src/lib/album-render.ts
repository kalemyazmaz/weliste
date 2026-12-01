// Tarayıcıda baskı dosyası üretimi: açılımı orijinal fotoğraflarla seçilen DPI'da çizer ve TIFF'e dönüştürür.
// Ekrandaki kolajla aynı geometri kullanılır: zemin rengi, boşluk, köşe, serbest çerçeveler, yakınlaştırma/kaydırma/döndürme.
// İsteğe bağlı taşma payı: kenara dayanan ızgara kutuları dışa uzatılır, zemin rengi tüm taşma alanını doldurur.
import { borderOf, isFree, innerSize, placeImage, SIZES, spreadRects, NO_CROP, type AlbumSize, type Spread } from "./album-catalog";
import { createTiff } from "./tiff";

export interface RenderOptions { dpi: number; bleedMm: number }

export function spreadPixels(size: AlbumSize, o: RenderOptions): { width: number; height: number } {
  const s = SIZES[size];
  const b = o.bleedMm / 10;
  return { width: Math.round(((s.spreadW + 2 * b) / 2.54) * o.dpi), height: Math.round(((s.spreadH + 2 * b) / 2.54) * o.dpi) };
}

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr > 0 && typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, rr);
  else ctx.rect(x, y, w, h);
}

export async function renderSpreadTiff(size: AlbumSize, spread: Spread, fullUrl: (id: string) => string | undefined, o: RenderOptions, onStep?: (t: string) => void): Promise<Blob> {
  const s = SIZES[size];
  const { width, height } = spreadPixels(size, o);
  const k = o.dpi / 25.4; // piksel / mm
  const bleed = o.bleedMm * k;
  const W = s.spreadW * 10, H = s.spreadH * 10;
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = spread.bg ?? "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  const rects = spreadRects(size, spread);
  const border = borderOf(spread);
  const radius = spread.radius ?? 0;
  const free = isFree(spread);
  for (let i = 0; i < rects.length; i++) {
    const id = spread.photos[i];
    const url = id ? fullUrl(id) : undefined;
    const rc = rects[i];
    const isFreeFrame = free;
    // Mm → piksel; kenara dayanan ızgara kutusu taşma payına uzar.
    let x = bleed + rc.x * k, y = bleed + rc.y * k, w = rc.w * k, h = rc.h * k;
    if (!isFreeFrame && bleed > 0) {
      if (rc.x <= 0.01) { x -= bleed; w += bleed; }
      if (rc.y <= 0.01) { y -= bleed; h += bleed; }
      if (rc.x + rc.w >= W - 0.01) w += bleed;
      if (rc.y + rc.h >= H - 0.01) h += bleed;
    }
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    if (rc.r) ctx.rotate((rc.r * Math.PI) / 180);
    if (isFreeFrame) {
      // Beyaz çerçeve ve hafif gölge
      ctx.shadowColor = "rgba(0,0,0,0.28)"; ctx.shadowBlur = 3 * k; ctx.shadowOffsetY = 1.2 * k;
      ctx.fillStyle = "#ffffff";
      rounded(ctx, -w / 2, -h / 2, w, h, radius * k);
      ctx.fill();
      ctx.shadowColor = "transparent";
    }
    const inner = isFreeFrame ? innerSize({ ...rc, w: w / k, h: h / k }, border) : { w: w / k, h: h / k };
    const iw = inner.w * k, ih = inner.h * k;
    rounded(ctx, -iw / 2, -ih / 2, iw, ih, Math.max(0, radius - (isFreeFrame ? border : 0)) * k);
    ctx.clip();
    if (url) {
      onStep?.(`Fotoğraf ${i + 1}/${rects.length} indiriliyor`);
      const res = await fetch(url);
      if (!res.ok) throw new Error("download");
      const bmp = await createImageBitmap(await res.blob());
      const crop = spread.crops?.[i] ?? NO_CROP;
      const p = placeImage(iw, ih, bmp.width, bmp.height, crop);
      // Döndürülmüş görüntünün merkezine taşı, döndür, döndürülmemiş boyutlarla çiz.
      ctx.translate(-iw / 2 + p.left + p.width / 2, -ih / 2 + p.top + p.height / 2);
      if (crop.rot) ctx.rotate((crop.rot * Math.PI) / 180);
      const dw = p.swap ? p.height : p.width, dh = p.swap ? p.width : p.height;
      ctx.drawImage(bmp, -dw / 2, -dh / 2, dw, dh);
      bmp.close();
    }
    ctx.restore();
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
