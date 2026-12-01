"use client";

import { useEffect, useState } from "react";

interface Props {
  tenantId: string;
  token: string;
  data: {
    title: string; clientName: string; photoLimit: number; expiresAt: string;
    expired: boolean; closed: boolean; submitted: boolean;
    photos: Array<{ id: string; data: string; selected: boolean; favorite: boolean; note: string }>;
  };
}

// Müşteri seçim ekranı. Limit kadar fotoğraf seçilir ve tek seferde gönderilir.
export function DeliveryClient({ tenantId, token, data }: Props) {
  const locked = data.expired || data.closed || data.submitted;
  const [selected, setSelected] = useState<string[]>(data.photos.filter((p) => p.selected).map((p) => p.id));
  const [done, setDone] = useState(data.submitted);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [favs, setFavs] = useState<string[]>(data.photos.filter((p) => p.favorite).map((p) => p.id));
  const [notes, setNotes] = useState<Record<string, string>>(Object.fromEntries(data.photos.filter((p) => p.note).map((p) => [p.id, p.note])));
  const [noteOpen, setNoteOpen] = useState<string | null>(null);
  const draftKey = `weliste-teslim-${token}`;

  // Gönderilmemiş seçim, favori ve notlar bu tarayıcıda saklanır; sayfa yenilense de kaybolmaz.
  useEffect(() => {
    if (locked) return;
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) ?? "null") as { s?: string[]; f?: string[]; n?: Record<string, string> } | null;
      const ids = new Set(data.photos.map((p) => p.id));
      if (d?.s) setSelected(d.s.filter((x) => ids.has(x)).slice(0, data.photoLimit));
      if (d?.f) setFavs(d.f.filter((x) => ids.has(x)));
      if (d?.n) setNotes(Object.fromEntries(Object.entries(d.n).filter(([k]) => ids.has(k))));
    } catch { /* depolama kapalı olabilir */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (locked) return;
    try { localStorage.setItem(draftKey, JSON.stringify({ s: selected, f: favs, n: notes })); } catch { /* yok say */ }
  }, [locked, draftKey, selected, favs, notes]);

  const toggleFav = (id: string) => { if (!locked) setFavs((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id])); };
  const setNote = (id: string, v: string) => setNotes((n) => { const x = { ...n }; if (v) x[id] = v.slice(0, 300); else delete x[id]; return x; });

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
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photoIds: selected, favorites: favs, notes: Object.fromEntries(Object.entries(notes).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)) }),
    });
    setBusy(false);
    if (res.ok) { setDone(true); try { localStorage.removeItem(draftKey); } catch { /* yok say */ } return; }
    if (res.status === 410) setErr("Bu linkin süresi dolmuş.");
    else if (res.status === 409) setErr("Seçiminiz zaten gönderilmiş.");
    else setErr("Seçim gönderilemedi. Lütfen seçiminizi kontrol edin.");
  }

  const banner = data.expired ? "Bu linkin süresi doldu." : data.closed ? "Bu seçim artık kapalı." : done ? "Seçiminiz alındı. Teşekkür ederiz; stüdyo albüm çalışmasına başlayacak." : null;
  const [only, setOnly] = useState<"all" | "sel" | "fav">("all");
  const pct = Math.min(100, Math.round((selected.length / data.photoLimit) * 100));
  const list = only === "sel" ? data.photos.filter((p) => selected.includes(p.id)) : only === "fav" ? data.photos.filter((p) => favs.includes(p.id)) : data.photos;
  const noteCount = Object.values(notes).filter((v) => v.trim()).length;
  const until = new Date(data.expiresAt).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "Europe/Istanbul" });

  return (
    <div className="pv">
      <header className="pv-head">
        <div>
          <p className="pv-eyebrow">Galeri ve albüm seçimi{data.clientName ? ` · ${data.clientName}` : ""}</p>
          <h1>{data.title}</h1>
          <p className="pv-desc">Albümünüz için en sevdiğiniz {data.photoLimit} kareyi seçin. Fotoğrafa dokunarak seçebilir, tekrar dokunarak kaldırabilirsiniz. Kalp ile favorilerinizi işaretleyin (sınıra sayılmaz), not ile rötuş veya özel isteğinizi yazın.{!locked && ` Son gün: ${until}.`}</p>
        </div>
        <div className="pv-progress">
          <span><b>{selected.length}</b> / {data.photoLimit} kare seçildi</span>
          <span className="pv-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
          <div className="pv-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={only === "all"} onClick={() => setOnly("all")}>Tümü ({data.photos.length})</button>
            <button type="button" role="tab" aria-selected={only === "sel"} onClick={() => setOnly("sel")}>Seçtiklerim ({selected.length})</button>
            <button type="button" role="tab" aria-selected={only === "fav"} onClick={() => setOnly("fav")}>Favoriler ({favs.length})</button>
          </div>
        </div>
      </header>

      {banner && <p role="status" className="pv-banner">{banner}</p>}
      {err && <p role="alert" className="pv-err">{err}</p>}

      {list.length === 0 ? (
        <p className="pv-empty">{only === "sel" ? "Henüz seçim yapmadınız." : only === "fav" ? "Henüz favori işaretlemediniz." : "Henüz fotoğraf eklenmemiş."}</p>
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
                  {on ? <b className="pv-in">Albümde</b> : <small>{locked ? "Seçilmedi" : "Seçmek için dokunun"}</small>}
                  <span className="pv-acts">
                    <button type="button" className={`pv-fav${favs.includes(p.id) ? " is-on" : ""}`} onClick={() => toggleFav(p.id)} disabled={locked} aria-pressed={favs.includes(p.id)} aria-label={`Fotoğraf ${n} favori`}>{favs.includes(p.id) ? "♥" : "♡"}</button>
                    <button type="button" className={`pv-note-btn${notes[p.id] ? " is-on" : ""}`} onClick={() => setNoteOpen(noteOpen === p.id ? null : p.id)} disabled={locked && !notes[p.id]} aria-expanded={noteOpen === p.id} aria-label={`Fotoğraf ${n} not`}>Not</button>
                  </span>
                </figcaption>
                {noteOpen === p.id && (
                  <textarea className="pv-note" rows={2} maxLength={300} value={notes[p.id] ?? ""} readOnly={locked} autoFocus onChange={(e) => setNote(p.id, e.target.value)} placeholder="Örn. rötuş: arka plandaki kişiyi silelim" aria-label={`Fotoğraf ${n} için not`} />
                )}
                {noteOpen !== p.id && notes[p.id] && <p className="pv-note-text">“{notes[p.id]}”</p>}
              </figure>
            );
          })}
        </div>
      )}

      {!locked && !done && (
        <div className="pv-bar-fixed">
          <span><strong>{selected.length} / {data.photoLimit}</strong> kare seçildi{selected.length === data.photoLimit ? " · seçim tamam" : ""}{favs.length ? ` · ${favs.length} favori` : ""}{noteCount ? ` · ${noteCount} not` : ""}</span>
          <button type="button" onClick={submit} disabled={busy || selected.length === 0}>{busy ? "Gönderiliyor…" : "Seçimi gönder"}</button>
        </div>
      )}
    </div>
  );
}
