"use client";

import { useEffect, useState } from "react";
import { isFree, STATUS_LABEL, type AlbumSize, type Spread } from "@/lib/album-catalog";
import { SpreadCanvas } from "@/components/album-spread";

interface Data {
  firm: string; title: string; clientName: string; status: string; size: AlbumSize;
  binding: { material: string; color: string; coverText: string; box: boolean; coverAssetId?: string | null };
  spreads: Spread[];
  photos: Record<string, { src: string; width: number; height: number }>;
  spreadW: number; spreadH: number;
}

// Sayfa çevirmeli albüm: kapak + açılımlar. Ok tuşları, kaydırma ve düğmelerle gezinilir; müşteri onaylar ya da değişiklik ister.
export function AlbumViewer({ tenantId, token, data }: { tenantId: string; token: string; data: Data }) {
  const pages = data.spreads.length + 1; // 0 = kapak
  const [page, setPage] = useState(0);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [status, setStatus] = useState(data.status);
  const [mode, setMode] = useState<null | "changes">(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = (p: number) => { if (p < 0 || p >= pages) return; setDir(p > page ? "next" : "prev"); setPage(p); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (e.key === "ArrowRight") go(page + 1);
      if (e.key === "ArrowLeft") go(page - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  let touchX = 0;

  async function decide(decision: "approve" | "changes") {
    setBusy(true); setError(null);
    const res = await fetch(`/api/public/tenants/${tenantId}/albums/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, note }) });
    setBusy(false);
    if (res.ok) { const r = await res.json(); setStatus(r.decision); setMode(null); }
    else setError(res.status === 409 ? "Bu albüm için yanıt zaten verilmiş." : "Gönderilemedi. Değişiklik notunu kontrol edin.");
  }

  const s = page > 0 ? data.spreads[page - 1] : null;
  return (
    <div className="av">
      <div className="av-intro">
        <h1>{data.title}</h1>
        <p>{data.clientName ? `${data.clientName} için hazırlandı · ` : ""}{data.spreads.length} açılım · {data.binding.material}, {data.binding.color}{data.binding.box ? ", kutulu" : ""}</p>
      </div>

      <div className="av-book" onTouchStart={(e) => { touchX = e.touches[0].clientX; }} onTouchEnd={(e) => { const d = e.changedTouches[0].clientX - touchX; if (Math.abs(d) > 40) go(page + (d < 0 ? 1 : -1)); }}>
        <div key={page} className={`av-page av-page--${dir}${page === 0 ? " av-page--cover" : ""}`} style={{ aspectRatio: page === 0 ? `${data.spreadW / 2} / ${data.spreadH}` : `${data.spreadW} / ${data.spreadH}` }}>
          {page === 0 ? (
            <div className={`av-cover${data.binding.coverAssetId && data.photos[data.binding.coverAssetId] ? " has-photo" : ""}`} data-color={data.binding.color}>{data.binding.coverAssetId && data.photos[data.binding.coverAssetId] && <img className="av-cover__img" src={data.photos[data.binding.coverAssetId].src} alt="" />}<span>{data.binding.coverText || data.title}</span><small>{data.firm}</small></div>
          ) : (
            <SpreadCanvas size={data.size} spread={s!} photo={(id) => { const p = data.photos[id]; return p ? { ...p, alt: `Açılım ${page}` } : undefined; }} className="av-spread">
              {!isFree(s!) && <span className="av-gutter" aria-hidden="true" />}
            </SpreadCanvas>
          )}
        </div>
      </div>

      <nav className="av-nav" aria-label="Sayfalar">
        <button type="button" className="btn btn--ghost" disabled={page === 0} onClick={() => go(page - 1)}>‹ Önceki</button>
        <span aria-live="polite">{page === 0 ? "Kapak" : `Açılım ${page} / ${data.spreads.length}`}</span>
        <button type="button" className="btn btn--ghost" disabled={page === pages - 1} onClick={() => go(page + 1)}>Sonraki ›</button>
      </nav>
      <ol className="av-dots">
        {Array.from({ length: pages }, (_, i) => <li key={i}><button type="button" className={i === page ? "is-on" : ""} aria-label={i === 0 ? "Kapak" : `Açılım ${i}`} aria-current={i === page ? "true" : undefined} onClick={() => go(i)} /></li>)}
      </ol>

      <section className="av-decide" aria-label="Onay">
        {status === "musteride" ? (
          mode === "changes" ? (
            <>
              <label>Hangi değişiklikleri istiyorsunuz?
                <textarea rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Örn. 3. açılımdaki büyük fotoğrafı değiştirelim, kapak yazısı…" />
              </label>
              <div className="av-row">
                <button type="button" className="btn btn--ghost" onClick={() => setMode(null)}>Vazgeç</button>
                <button type="button" className="btn btn--primary" disabled={busy || note.trim().length < 3} onClick={() => decide("changes")}>{busy ? "Gönderiliyor…" : "Değişiklik isteğini gönder"}</button>
              </div>
            </>
          ) : (
            <>
              <p>Albümü inceledikten sonra onaylayın ya da değişiklik isteyin. Onaydan sonra albüm baskıya hazırlanır.</p>
              <div className="av-row">
                <button type="button" className="btn btn--ghost" onClick={() => setMode("changes")}>Değişiklik iste</button>
                <button type="button" className="btn btn--primary" disabled={busy} onClick={() => { if (confirm("Albüm tasarımını onaylıyor musunuz?")) void decide("approve"); }}>Albümü onayla</button>
              </div>
            </>
          )
        ) : (
          <p className="av-state"><strong>{STATUS_LABEL[status] ?? status}</strong>{status === "onaylandi" ? " — teşekkürler, albümünüz baskıya hazırlanıyor." : status === "degisiklik" ? " — isteğiniz iletildi; güncellenen albüm hazır olduğunda bu bağlantıdan görebilirsiniz." : ""}</p>
        )}
        {error && <p role="alert" className="ae-err">{error}</p>}
      </section>
    </div>
  );
}
