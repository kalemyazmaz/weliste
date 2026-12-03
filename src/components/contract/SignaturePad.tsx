"use client";

import { useEffect, useRef, useState } from "react";

// Ekranda imza çizimi (fare, kalem, dokunmatik). Boş bırakılırsa değer null'dır.
export function SignaturePad({ onChange, label = "İmzanızı bu alana çizin" }: { onChange: (png: string | null) => void; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const strokes = useRef(0);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = ref.current!;
    const fit = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
      const g = c.getContext("2d")!;
      g.scale(dpr, dpr); g.lineWidth = 2.2; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = "#111827";
      strokes.current = 0; setEmpty(true); onChange(null);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function down(e: React.PointerEvent) {
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    drawing.current = true;
    const g = ref.current!.getContext("2d")!, p = pos(e);
    g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x + 0.1, p.y + 0.1); g.stroke();
  }
  function move(e: React.PointerEvent) {
    if (!drawing.current) return;
    const g = ref.current!.getContext("2d")!, p = pos(e);
    g.lineTo(p.x, p.y); g.stroke();
  }
  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    strokes.current++;
    setEmpty(false);
    onChange(ref.current!.toDataURL("image/png"));
  }
  function clear() {
    const c = ref.current!, g = c.getContext("2d")!;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.restore();
    strokes.current = 0; setEmpty(true); onChange(null);
  }
  return (
    <div className="sigpad">
      <canvas ref={ref} className="sigpad__canvas" aria-label={label} role="img" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} />
      {empty && <span className="sigpad__hint" aria-hidden="true">{label}</span>}
      <button type="button" className="btn btn--ghost btn--sm sigpad__clear" onClick={clear} disabled={empty}>Temizle</button>
    </div>
  );
}
