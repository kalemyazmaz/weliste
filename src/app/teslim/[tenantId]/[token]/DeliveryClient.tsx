"use client";

import { useState } from "react";

interface Props {
  tenantId: string;
  token: string;
  data: {
    title: string; clientName: string; photoLimit: number; expiresAt: string;
    expired: boolean; closed: boolean; submitted: boolean;
    photos: Array<{ id: string; data: string; selected: boolean }>;
  };
}

// Müşteri seçim ekranı. Limit kadar fotoğraf seçilir ve tek seferde gönderilir.
export function DeliveryClient({ tenantId, token, data }: Props) {
  const locked = data.expired || data.closed || data.submitted;
  const [selected, setSelected] = useState<string[]>(data.photos.filter((p) => p.selected).map((p) => p.id));
  const [done, setDone] = useState(data.submitted);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function toggle(id: string) {
    if (locked) return;
    setErr(null);
    setSelected((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= data.photoLimit) { setErr(`En fazla ${data.photoLimit} fotoğraf seçebilirsiniz.`); return cur; }
      return [...cur, id];
    });
  }

  async function submit() {
    setBusy(true); setErr(null);
    const res = await fetch(`/api/public/tenants/${tenantId}/delivery/${token}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photoIds: selected }),
    });
    setBusy(false);
    if (res.ok) { setDone(true); return; }
    if (res.status === 410) setErr("Bu linkin süresi dolmuş.");
    else if (res.status === 409) setErr("Seçiminiz zaten gönderilmiş.");
    else setErr("Seçim gönderilemedi. Lütfen seçiminizi kontrol edin.");
  }

  const banner = data.expired ? "Bu linkin süresi doldu." : data.closed ? "Bu seçim artık kapalı." : done ? "Seçiminiz alındı. Teşekkür ederiz; stüdyo albüm çalışmasına başlayacak." : null;
  const [only, setOnly] = useState(false);
  const pct = Math.min(100, Math.round((selected.length / data.photoLimit) * 100));
  const list = only ? data.photos.filter((p) => selected.includes(p.id)) : data.photos;
  const until = new Date(data.expiresAt).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" });

  return (
    <div className="pv">
      <header className="pv-head">
        <div>
          <p className="pv-eyebrow">Galeri ve albüm seçimi{data.clientName ? ` · ${data.clientName}` : ""}</p>
          <h1>{data.title}</h1>
          <p className="pv-desc">Albümünüz için en sevdiğiniz {data.photoLimit} kareyi seçin. Kartın köşesindeki düğmeye dokunarak seçebilir, tekrar dokunarak kaldırabilirsiniz.{!locked && ` Son gün: ${until}.`}</p>
        </div>
        <div className="pv-progress">
          <span><b>{selected.length}</b> / {data.photoLimit} kare seçildi</span>
          <span className="pv-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
          <div className="pv-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={!only} onClick={() => setOnly(false)}>Tümü ({data.photos.length})</button>
            <button type="button" role="tab" aria-selected={only} onClick={() => setOnly(true)}>Seçtiklerim ({selected.length})</button>
          </div>
        </div>
      </header>

      {banner && <p role="status" className="pv-banner">{banner}</p>}
      {err && <p role="alert" className="pv-err">{err}</p>}

      {list.length === 0 ? (
        <p className="pv-empty">{only ? "Henüz seçim yapmadınız." : "Henüz fotoğraf eklenmemiş."}</p>
      ) : (
        <div className="pv-grid">
          {list.map((p) => {
            const on = selected.includes(p.id);
            const n = data.photos.indexOf(p) + 1;
            return (
              <figure key={p.id} className={`pv-card${on ? " is-on" : ""}`}>
                <button type="button" className="pv-img" onClick={() => toggle(p.id)} disabled={locked} aria-pressed={on} aria-label={`Fotoğraf ${n}${on ? ", seçili" : ""}`}>
                  <img src={p.data} alt="" loading="lazy" /> {/* eslint-disable-line @next/next/no-img-element */}
                  <span className="pv-check" aria-hidden="true">{on ? "✓" : "+"}</span>
                </button>
                <figcaption>
                  <span>#{String(n).padStart(3, "0")}</span>
                  {on ? <b className="pv-in">Albümde</b> : <small>{locked ? "Seçilmedi" : "Albüme eklemek için dokunun"}</small>}
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}

      {!locked && !done && (
        <div className="pv-bar-fixed">
          <span><strong>{selected.length} / {data.photoLimit}</strong> kare seçildi{selected.length === data.photoLimit ? " · seçim tamam" : ""}</span>
          <button type="button" onClick={submit} disabled={busy || selected.length === 0}>{busy ? "Gönderiliyor…" : "Seçimi gönder"}</button>
        </div>
      )}
    </div>
  );
}
