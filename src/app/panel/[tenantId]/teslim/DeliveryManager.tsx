"use client";

import { useState } from "react";
import { resizeToDataUrl } from "@/components/image-field";
import type { DeliverySummary } from "@/lib/delivery";

interface DeliveryPhoto { id: string; data: string; selected: boolean; favorite: boolean; note: string }



// Fotoğraf teslim yönetimi: oturum açma, fotoğraf yükleme, müşteri linki ve seçim sonuçları.
export function DeliveryManager({ tenantId, initialSessions }: { tenantId: string; initialSessions: DeliverySummary[] }) {
  const [sessions, setSessions] = useState<DeliverySummary[]>(initialSessions);
  const [openId, setOpenId] = useState<string | null>(null);
  const [photos, setPhotos] = useState<DeliveryPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [limit, setLimit] = useState("10");
  const current = sessions.find((s) => s.id === openId) ?? null;
  const base = `/api/tenants/${tenantId}/delivery`;

  async function reload() {
    const res = await fetch(base, { cache: "no-store" });
    if (res.ok) setSessions(((await res.json()) as { items: DeliverySummary[] }).items);
  }

  async function open(id: string) {
    setOpenId(id); setMsg(null);
    const res = await fetch(`${base}/${id}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { session: DeliverySummary; photos: DeliveryPhoto[] };
    setPhotos(data.photos);
    setLimit(String(data.session.photoLimit));
  }

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true); setMsg(null);
    const res = await fetch(base, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: f.get("title"), clientName: f.get("clientName"), photoLimit: Number(f.get("photoLimit")), days: Number(f.get("days")) }),
    });
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: "Oturum açılamadı. Başlığı ve sayıları kontrol edin." }); return; }
    const created = (await res.json()) as { id: string };
    form.reset();
    await reload();
    await open(created.id);
    setMsg({ ok: true, text: "Teslim oturumu açıldı. Linki müşterinize gönderin." });
  }

  async function patch(body: Record<string, unknown>, okText: string) {
    if (!current) return;
    setBusy(true); setMsg(null);
    const res = await fetch(`${base}/${current.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: "Güncellenemedi." }); return; }
    await reload(); await open(current.id);
    setMsg({ ok: true, text: okText });
  }

  async function remove() {
    if (!current || !window.confirm("Bu teslim oturumu ve fotoğrafları silinsin mi?")) return;
    setBusy(true);
    await fetch(`${base}/${current.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
    setBusy(false);
    setOpenId(null); setPhotos([]);
    await reload();
  }

  async function upload(files: FileList | null) {
    if (!current || !files) return;
    setBusy(true); setMsg(null);
    let failed = 0;
    for (const file of Array.from(files)) {
      const data = await resizeToDataUrl(file, 1400);
      if (!data) { failed++; continue; }
      const res = await fetch(`${base}/${current.id}/photos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: data }) });
      if (!res.ok) failed++;
    }
    setBusy(false);
    await open(current.id); await reload();
    setMsg(failed ? { ok: false, text: `${failed} fotoğraf eklenemedi (boyut veya oturum sınırı).` } : { ok: true, text: "Fotoğraflar eklendi." });
  }

  async function removePhoto(pid: string) {
    if (!current) return;
    setBusy(true);
    await fetch(`${base}/${current.id}/photos/${pid}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
    setBusy(false);
    await open(current.id); await reload();
  }

  function linkFor(s: DeliverySummary) {
    return `${typeof window !== "undefined" ? window.location.origin : ""}/teslim/${tenantId}/${s.token}`;
  }

  const [tab, setTab] = useState<"tumu" | "bekliyor" | "tamam" | "arsiv">("tumu");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [showSel, setShowSel] = useState(false);
  const archived = (s: DeliverySummary) => s.closed || new Date(s.expiresAt).getTime() < Date.now();
  const groups = {
    tumu: sessions,
    bekliyor: sessions.filter((s) => !archived(s) && !s.submittedAt),
    tamam: sessions.filter((s) => !archived(s) && s.submittedAt),
    arsiv: sessions.filter(archived),
  };
  const shown = groups[tab].filter((s) => !q.trim() || `${s.title} ${s.clientName}`.toLocaleLowerCase("tr-TR").includes(q.trim().toLocaleLowerCase("tr-TR")));
  const totalPhotos = sessions.reduce((a, s) => a + s.photoCount, 0);
  const code = (s: DeliverySummary) => `WL-${s.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
  const ini = (t: string) => t.split(/[\s&]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toLocaleUpperCase("tr-TR");
  const badge = (s: DeliverySummary) => archived(s) ? { t: s.closed ? "Arşiv" : "Süresi doldu", c: "muted" } : s.submittedAt ? { t: "Seçim tamamlandı ✓", c: "ok" } : { t: "Seçim devam ediyor", c: "warn" };
  const wa = (s: DeliverySummary) => `https://wa.me/?text=${encodeURIComponent(`Merhaba${s.clientName ? ` ${s.clientName}` : ""}, fotoğraflarınız hazır. Buradan seçiminizi yapabilirsiniz: ${linkFor(s)}`)}`;
  const shownPhotos = showSel ? photos.filter((p) => p.selected) : photos;

  return (
    <div className="dv">
      <header className="ap-head">
        <div className="ap-head__text">
          <p className="ap-eyebrow"><span className="cr-tag">Fotoğraf teslim</span><i aria-hidden="true" />{groups.bekliyor.length} galeri seçim bekliyor</p>
          <h1 className="ap-title">Teslim ve Galeri Seçim Portalı</h1>
          <p className="cr-desc">Müşterinize özel linkle fotoğraf gönderin; seçimlerini takip edin ve albüme aktarın.</p>
        </div>
        <div className="ap-head__actions"><button type="button" className="btn btn--primary ap-new cr-new" onClick={() => setCreating(true)}>+ Yeni galeri oluştur</button></div>
      </header>

      <section className="cr-kpis" aria-label="Özet">
        <div className="cr-kpi"><span className="cr-kpi__label">Aktif dijital galeriler</span><strong>{groups.bekliyor.length + groups.tamam.length}<small>galeri</small></strong><em className="cr-kpi__note">{groups.bekliyor.length} seçimde · {groups.arsiv.length} arşivde</em></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Seçimi tamamlananlar</span><strong>{groups.tamam.length}<small>müşteri</small></strong><em className="cr-kpi__note">Albüme aktarılmayı bekliyor</em></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Toplam kare</span><strong>{totalPhotos.toLocaleString("tr-TR")}<small>fotoğraf</small></strong><em className="cr-kpi__note">{sessions.reduce((a, s) => a + s.selectedCount, 0)} kare seçildi</em></div>
      </section>

      <section className="cr-tool">
        <div className="cr-tool__row">
          <div className="ap-tabs" role="tablist" aria-label="Galeri durumu">
            {([["tumu", "Tümü"], ["bekliyor", "Seçim bekleyen"], ["tamam", "Seçim tamamlandı"], ["arsiv", "Arşiv"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" className="ap-tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l} ({groups[k].length})</button>
            ))}
          </div>
          <div className="cr-search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input className="ap-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Çift adı veya galeri ara…" aria-label="Galeri ara" />
          </div>
        </div>
      </section>

      {msg && <p role="status" className={msg.ok ? "te-ok" : "ap-error"}>{msg.text}</p>}

      {shown.length === 0 ? (
        <div className="cr-empty"><p>{sessions.length === 0 ? "Henüz galeri yok. Yeni galeri oluşturup fotoğrafları yükleyin; müşteriniz linkten seçim yapsın." : "Bu filtrede galeri yok."}</p></div>
      ) : (
        <div className="dv-grid">
          {shown.map((s) => {
            const b = badge(s);
            const pct = s.photoLimit ? Math.min(100, Math.round((s.selectedCount / s.photoLimit) * 100)) : 0;
            return (
              <article key={s.id} className="dv-card">
                <div className="dv-cover">
                  <span className={`dv-badge is-${b.c}`}>{b.t}</span>
                  <span className="dv-cover__ini" aria-hidden="true">{ini(s.title)}</span>
                  <span className="dv-code">{code(s)}</span>
                </div>
                <div className="dv-body">
                  <strong>{s.title}</strong>
                  <small>{s.clientName || "Müşteri adı yok"}</small>
                  <div className="dv-prog"><span>Seçilen: <b>{s.selectedCount} / {s.photoLimit} kare</b>{s.favoriteCount ? ` · ♥ ${s.favoriteCount}` : ""}{s.noteCount ? ` · ${s.noteCount} not` : ""}</span><b>%{pct}</b></div>
                  <span className="cr-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                  <small className="dv-meta">{s.photoCount} yüklenen kare · {archived(s) ? "Kapalı" : `Son gün ${new Date(s.expiresAt).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })}`}</small>
                  <div className="dv-acts">
                    <button type="button" className="btn btn--primary btn--sm" onClick={() => { setShowSel(Boolean(s.submittedAt)); open(s.id); }}>{s.submittedAt ? "Seçimleri incele" : "Galeriyi yönet"}</button>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => { navigator.clipboard?.writeText(linkFor(s)); setMsg({ ok: true, text: `${s.title} linki kopyalandı.` }); }}>Linki kopyala</button>
                    {!archived(s) && <a className="btn btn--ghost btn--sm dv-wa" href={wa(s)} target="_blank" rel="noopener noreferrer">WhatsApp gönder</a>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {creating && (
        <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setCreating(false); }}>
          <div className="dr" role="dialog" aria-modal="true" aria-label="Yeni galeri">
            <header className="dr-head"><div><p className="dr-eyebrow"><span>Yeni galeri</span></p><h2>Galeri oluştur</h2><p className="dr-desc">Oluşturduktan sonra fotoğrafları yükleyip linki müşterinize gönderin.</p></div><button type="button" className="ap-icon-btn" onClick={() => setCreating(false)} aria-label="Kapat">✕</button></header>
            <div className="dr-body">
              <form className="dr-form" onSubmit={async (e) => { await create(e); setCreating(false); }}>
                <section className="dr-sec">
                  <label className="ap-field">Galeri başlığı<input className="ap-input" name="title" required minLength={2} maxLength={120} placeholder="Ayşe ve Mehmet düğün çekimi" /></label>
                  <label className="ap-field">Müşteri adı<input className="ap-input" name="clientName" maxLength={120} placeholder="İsteğe bağlı" /></label>
                  <div className="dr-grid">
                    <label className="ap-field">Seçim limiti (kare)<input className="ap-input" name="photoLimit" type="number" min={1} max={200} defaultValue={10} /></label>
                    <label className="ap-field">Geçerlilik (gün)<input className="ap-input" name="days" type="number" min={1} max={365} defaultValue={30} /></label>
                  </div>
                </section>
                <div className="ap-actions"><button type="submit" className="btn btn--primary" disabled={busy}>{busy ? "Oluşturuluyor…" : "Galeriyi oluştur"}</button><button type="button" className="btn btn--ghost" onClick={() => setCreating(false)}>Vazgeç</button></div>
              </form>
            </div>
          </div>
        </div>
      )}

      {current && (
        <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpenId(null); }}>
          <div className="dr dv-dr" role="dialog" aria-modal="true" aria-label={current.title}>
            <header className="dr-head">
              <div><p className="dr-eyebrow"><span>{code(current)}</span>{badge(current).t}</p><h2>{current.title}</h2><p className="dr-desc">{current.clientName || "Müşteri adı yok"} · son geçerlilik {new Date(current.expiresAt).toLocaleDateString("tr-TR")}</p></div>
              <button type="button" className="ap-icon-btn" onClick={() => setOpenId(null)} aria-label="Kapat">✕</button>
            </header>
            <div className="dr-body">
              <div className="dr-form">
                <section className="dr-sec">
                  <h3 className="dr-sec__title">Müşteri linki</h3>
                  <code className="dv-link">{linkFor(current)}</code>
                  <div className="ap-actions">
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => { navigator.clipboard?.writeText(linkFor(current)); setMsg({ ok: true, text: "Link kopyalandı." }); }}>Linki kopyala</button>
                    <a className="btn btn--ghost btn--sm" href={wa(current)} target="_blank" rel="noopener noreferrer">WhatsApp ile gönder</a>
                  </div>
                </section>
                <section className="dr-sec">
                  <h3 className="dr-sec__title">Ayarlar</h3>
                  <div className="ap-actions">
                    <label className="ap-field" style={{ maxWidth: 140 }}>Seçim limiti<input className="ap-input" type="number" min={1} max={200} value={limit} onChange={(e) => setLimit(e.target.value)} /></label>
                    <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => patch({ photoLimit: Number(limit) }, "Seçim limiti güncellendi.")}>Limiti kaydet</button>
                    <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => patch({ days: 30 }, "Geçerlilik 30 gün uzatıldı.")}>30 gün uzat</button>
                    <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => patch({ closed: !current.closed }, current.closed ? "Galeri yeniden açıldı." : "Galeri arşivlendi.")}>{current.closed ? "Yeniden aç" : "Arşivle"}</button>
                    <button type="button" className="btn btn--ghost btn--sm ap-danger" disabled={busy} onClick={remove}>Sil</button>
                  </div>
                </section>
                <section className="dr-sec">
                  <div className="dv-photos-head">
                    <h3 className="dr-sec__title">Fotoğraflar <small>{photos.length} kare · {photos.filter((p) => p.selected).length}/{current.photoLimit} seçildi · {photos.filter((p) => p.favorite).length} favori · {photos.filter((p) => p.note).length} not</small></h3>
                    <div className="ap-tabs" role="tablist">
                      <button type="button" role="tab" className="ap-tab" aria-selected={!showSel} onClick={() => setShowSel(false)}>Tümü</button>
                      <button type="button" role="tab" className="ap-tab" aria-selected={showSel} onClick={() => setShowSel(true)}>Seçilenler</button>
                    </div>
                  </div>
                  <label className={`btn btn--primary btn--sm dv-upload${busy || current.closed ? " is-off" : ""}`}>
                    + Fotoğraf yükle
                    <input type="file" accept="image/*" multiple disabled={busy || current.closed} onChange={(e) => { upload(e.target.files); e.currentTarget.value = ""; }} />
                  </label>
                  {shownPhotos.length === 0 ? <p className="ca-muted">{showSel ? "Müşteri henüz seçim yapmadı." : "Henüz fotoğraf yok."}</p> : (
                    <div className="dv-photos">
                      {shownPhotos.map((p, i) => (
                        <figure key={p.id} className={`${p.selected ? "is-sel" : ""}${p.note ? " has-note" : ""}`}>
                          <img src={p.data} alt={`Fotoğraf ${i + 1}`} /> {/* eslint-disable-line @next/next/no-img-element */}
                          {p.selected && <span className="dv-sel">✓ Seçildi</span>}
                          {p.favorite && <span className="dv-fav">♥ Favori</span>}
                          {p.note && <p className="dv-note"><b>Müşteri notu:</b> {p.note}</p>}
                          <button type="button" aria-label="Fotoğrafı sil" disabled={busy || current.closed} onClick={() => removePhoto(p.id)}>✕</button>
                        </figure>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
