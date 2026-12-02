"use client";

import { useRef, useState } from "react";

// Profil fotoğrafı: seçilen görsel kare çerçevede sürüklenip yakınlaştırılarak konumlandırılır,
// 256×256 JPEG data URL olarak tutulur. Böylece yuvarlak avatarlarda yüz kaymaz.
const OUT = 256;
const VIEW = 220;

type Crop = { img: HTMLImageElement; url: string; zoom: number; x: number; y: number };

export function PhotoField({ value, onChange, disabled }: { value: string | null; onChange: (v: string | null) => void; disabled?: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  const [crop, setCrop] = useState<Crop | null>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  // Görselin çerçeveyi tamamen kapladığı en küçük ölçek.
  const baseScale = (img: HTMLImageElement) => VIEW / Math.min(img.width, img.height);
  // Kaydırma sınırları: görsel çerçevenin dışında boşluk bırakmaz.
  const clamp = (c: Crop, x: number, y: number) => {
    const s = baseScale(c.img) * c.zoom;
    const w = c.img.width * s, h = c.img.height * s;
    return { x: Math.min(0, Math.max(VIEW - w, x)), y: Math.min(0, Math.max(VIEW - h, y)) };
  };

  async function pick(file: File) {
    setErr(null);
    if (!file.type.startsWith("image/")) { setErr("Yalnızca görsel dosyası seçin."); return; }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("load"));
        i.src = url;
      });
      const s = baseScale(img);
      const w = img.width * s, h = img.height * s;
      // Yatayda ortala; dikey fotoğrafta yüzler genelde üstte olduğu için üst üçte bire yasla.
      const c: Crop = { img, url, zoom: 1, x: (VIEW - w) / 2, y: h > w ? (VIEW - h) * 0.25 : (VIEW - h) / 2 };
      setCrop(c);
    } catch {
      URL.revokeObjectURL(url);
      setErr("Fotoğraf okunamadı.");
    }
  }

  function setZoom(z: number) {
    if (!crop) return;
    // Yakınlaştırma çerçevenin ortasına göre yapılır.
    const s0 = baseScale(crop.img) * crop.zoom, s1 = baseScale(crop.img) * z;
    const cx = (VIEW / 2 - crop.x) / s0, cy = (VIEW / 2 - crop.y) / s0;
    const next = { ...crop, zoom: z };
    setCrop({ ...next, ...clamp(next, VIEW / 2 - cx * s1, VIEW / 2 - cy * s1) });
  }

  function apply() {
    if (!crop) return;
    const canvas = document.createElement("canvas");
    canvas.width = OUT; canvas.height = OUT;
    const k = OUT / VIEW;
    const s = baseScale(crop.img) * crop.zoom * k;
    canvas.getContext("2d")!.drawImage(crop.img, crop.x * k, crop.y * k, crop.img.width * s, crop.img.height * s);
    let data = canvas.toDataURL("image/jpeg", 0.88);
    if (data.length > 190000) data = canvas.toDataURL("image/jpeg", 0.6);
    URL.revokeObjectURL(crop.url);
    setCrop(null);
    if (data.length > 190000) { setErr("Fotoğraf çok büyük. Daha küçük bir görsel deneyin."); return; }
    onChange(data);
  }

  function cancel() { if (crop) URL.revokeObjectURL(crop.url); setCrop(null); }

  if (crop) {
    const s = baseScale(crop.img) * crop.zoom;
    return (
      <div className="pf-crop">
        <div
          className="pf-crop__view" style={{ width: VIEW, height: VIEW }}
          onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); drag.current = { px: e.clientX, py: e.clientY, x: crop.x, y: crop.y }; }}
          onPointerMove={(e) => { const d = drag.current; if (!d) return; setCrop({ ...crop, ...clamp(crop, d.x + e.clientX - d.px, d.y + e.clientY - d.py) }); }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
          role="img" aria-label="Fotoğrafı konumlandırmak için sürükleyin"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={crop.url} alt="" draggable={false} style={{ width: crop.img.width * s, height: crop.img.height * s, transform: `translate(${crop.x}px, ${crop.y}px)` }} />
          <span className="pf-crop__ring" aria-hidden="true" />
        </div>
        <label className="pf-crop__zoom">Yakınlaştır
          <input type="range" min={1} max={3} step={0.01} value={crop.zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        <p className="pf-crop__hint">Yüzü daire içine alacak şekilde sürükleyin.</p>
        <div className="pf-crop__acts">
          <button type="button" className="btn btn--ghost btn--sm" onClick={cancel}>Vazgeç</button>
          <button type="button" className="btn btn--primary btn--sm" onClick={apply}>Fotoğrafı kullan</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={value} alt="Profil fotoğrafı" width={72} height={72} style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover", objectPosition: "center 22%", border: "1px solid var(--line)" }} />
      ) : (
        <div aria-hidden="true" style={{ width: 72, height: 72, borderRadius: "50%", display: "grid", placeItems: "center", background: "var(--subtle)", color: "var(--muted)", fontSize: 24 }}>+</div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1 }}>
          {value ? "Fotoğrafı değiştir" : "Fotoğraf seç"}
          <input type="file" accept="image/*" disabled={disabled} onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.currentTarget.value = ""; }} style={{ display: "none" }} />
        </label>
        {value && !disabled && <button type="button" onClick={() => onChange(null)} style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "#b42318", cursor: "pointer" }}>Kaldır</button>}
      </div>
      {err && <p role="alert" style={{ margin: 0, color: "#b42318", width: "100%" }}>{err}</p>}
    </div>
  );
}
