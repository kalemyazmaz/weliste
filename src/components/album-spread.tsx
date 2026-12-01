import type { CSSProperties, ReactNode } from "react";
import { borderOf, innerSize, isFree, placeImage, SIZES, spreadRects, NO_CROP, type AlbumSize, type Crop, type Rect, type Spread } from "@/lib/album-catalog";

// Kolaj açılımının ekrandaki çizimi. Düzenleyici, açılım şeridi ve müşteri önizlemesi aynı geometriyi kullanır;
// ölçüler açılım genişliğine göre (cqw) verildiği için her boyutta baskıyla aynı oranda görünür.

export interface PhotoRef { src: string; width: number; height: number; alt?: string }

const pct = (v: number, of: number) => `${(v / of) * 100}%`;
const cqw = (mm: number, W: number) => `${(mm / W) * 100}cqw`;

// Kutu içindeki fotoğraf: kaplama + yakınlaştırma + kaydırma + döndürme.
export function PhotoIn({ fw, fh, photo, crop }: { fw: number; fh: number; photo: PhotoRef; crop?: Crop | null }) {
  const c = crop ?? NO_CROP;
  const p = placeImage(fw, fh, photo.width, photo.height, c);
  return (
    <span className="asp-img" style={{ left: pct(p.left, fw), top: pct(p.top, fh), width: pct(p.width, fw), height: pct(p.height, fh) }}>
      <img
        src={photo.src}
        alt={photo.alt ?? ""}
        draggable={false}
        style={{ width: p.swap ? pct(p.height, p.width) : "100%", height: p.swap ? pct(p.width, p.height) : "100%", transform: `translate(-50%, -50%)${c.rot ? ` rotate(${c.rot}deg)` : ""}` }}
      />
    </span>
  );
}

export interface FrameRenderArgs { index: number; rect: Rect; inner: { w: number; h: number }; photoNode: ReactNode }

// Açılımın tamamı. renderFrame verilirse her kutunun içeriği (etkileşim katmanları) ona bırakılır.
export function SpreadCanvas({ size, spread, photo, className, style, children, renderFrame, frameClass }: {
  size: AlbumSize; spread: Spread; photo: (id: string) => PhotoRef | undefined;
  className?: string; style?: CSSProperties; children?: ReactNode;
  renderFrame?: (a: FrameRenderArgs) => ReactNode; frameClass?: (index: number) => string;
}) {
  const W = SIZES[size].spreadW * 10, H = SIZES[size].spreadH * 10;
  const rects = spreadRects(size, spread);
  const free = isFree(spread);
  const border = borderOf(spread);
  const radius = spread.radius ?? 0;
  return (
    <div className={`asp${free ? " asp--free" : ""}${className ? ` ${className}` : ""}`} style={{ aspectRatio: `${W} / ${H}`, background: spread.bg ?? "#ffffff", ...style }}>
      {children}
      {rects.map((rc, i) => {
        const id = spread.photos[i];
        const ph = id ? photo(id) : undefined;
        const inner = free ? innerSize(rc, border) : { w: rc.w, h: rc.h };
        const photoNode = ph ? <PhotoIn fw={inner.w} fh={inner.h} photo={ph} crop={spread.crops?.[i]} /> : null;
        return (
          <div
            key={i}
            className={`asp-frame${ph ? " has-photo" : ""}${frameClass ? ` ${frameClass(i)}` : ""}`}
            style={{
              left: pct(rc.x, W), top: pct(rc.y, H), width: pct(rc.w, W), height: pct(rc.h, H),
              transform: rc.r ? `rotate(${rc.r}deg)` : undefined, borderRadius: cqw(radius, W), padding: free ? cqw(border, W) : undefined, zIndex: i + 1,
            }}
          >
            <div className="asp-photo" style={{ borderRadius: cqw(Math.max(0, radius - border), W) }}>
              {photoNode}
            </div>
            {renderFrame?.({ index: i, rect: rc, inner, photoNode })}
          </div>
        );
      })}
    </div>
  );
}
