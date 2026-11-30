"use client";

// Raporu yazdırma / PDF olarak kaydetme (tarayıcının yazdırma penceresi).
export function PrintReport() {
  return <button type="button" className="btn btn--ghost btn--sm" onClick={() => window.print()}>Raporu yazdır / PDF</button>;
}
