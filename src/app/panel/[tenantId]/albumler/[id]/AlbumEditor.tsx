"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import type { AlbumAsset, AlbumDetail } from "@/lib/albums";
import { spreadPixels, renderSpreadTiff } from "@/lib/album-render";
import { COLORS, dpiLevel, LAYOUTS, LAYOUT_KEYS, MATERIALS, SIZES, SIZE_KEYS, slotDpi, STATUS_LABEL, type AlbumSize, type Binding, type Spread } from "@/lib/album-catalog";

type Prepress = { issues: Array<{ spread: number; slot: number; kind: "bos" | "dusuk" | "orta"; dpi?: number; filename?: string }>; ready: boolean };
const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
const STATUS_FLOW: Array<{ key: string; label: string }> = [
  { key: "taslak", label: "Taslak" }, { key: "musteride", label: "Müşteriye gönder" }, { key: "onaylandi", label: "Onaylandı" }, { key: "baskida", label: "Baskıya gönderildi" }, { key: "teslim", label: "Teslim edildi" },
];

// Tarayıcıda boyut okuma ve küçük önizleme (en fazla 900 px, JPEG).
async function readImage(file: File): Promise<{ width: number; height: number; thumb: Blob }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * scale));
  c.height = Math.max(1, Math.round(bmp.height * scale));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const thumb = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("thumb"))), "image/jpeg", 0.82));
  const out = { width: bmp.width, height: bmp.height, thumb };
  bmp.close();
  return out;
}

export function AlbumEditor({ tenantId, initial, initialPrepress, canDelete, storageReady }: { tenantId: string; initial: AlbumDetail; initialPrepress: Prepress; canDelete: boolean; storageReady: boolean }) {
  const router = useRouter();
  const base = `/api/tenants/${tenantId}/albums/${initial.id}`;
  const [album, setAlbum] = useState<AlbumDetail>(initial);
  const [pp, setPp] = useState<Prepress>(initialPrepress);
  const [title, setTitle] = useState(initial.title);
  const [clientName, setClientName] = useState(initial.clientName);
  const [size, setSize] = useState<AlbumSize>(initial.size);
  const [binding, setBinding] = useState<Binding>(initial.binding);
  const [spreads, setSpreads] = useState<Spread[]>(initial.spreads);
  const [cur, setCur] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [panel, setPanel] = useState<"foto" | "cilt" | "kontrol" | "baski">("foto");
  const [dpi, setDpi] = useState(300);
  const [bleed, setBleed] = useState(true);
  const [exporting, setExporting] = useState<{ spread: number; step: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const assets = useMemo(() => new Map(album.assets.map((a) => [a.id, a])), [album.assets]);
  const used = useMemo(() => { const m = new Map<string, number>(); spreads.forEach((s) => s.photos.forEach((p) => { if (p) m.set(p, (m.get(p) ?? 0) + 1); })); return m; }, [spreads]);
  const spread = spreads[cur];
  const dim = SIZES[size];
  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/album/${tenantId}/${album.shareToken}` : `/album/${tenantId}/${album.shareToken}`;

  function change<T>(set: (v: T) => void) { return (v: T) => { set(v); setDirty(true); }; }
  const editSpreads = (fn: (s: Spread[]) => Spread[]) => { setSpreads((s) => fn(s.map((x) => ({ ...x, photos: [...x.photos] })))); setDirty(true); };

  async function reload() {
    const res = await fetch(base);
    if (!res.ok) return;
    const data = (await res.json()) as { album: AlbumDetail; prepress: Prepress };
    setAlbum(data.album); setPp(data.prepress);
    return data.album;
  }

  async function save(extra: Record<string, unknown> = {}) {
    setBusy(true); setMsg(null);
    const res = await fetch(base, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, clientName, size, binding, spreads, ...extra }) });
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: "Kaydedilemedi. Alanları kontrol edin." }); return false; }
    setDirty(false);
    const a = await reload();
    if (a) setSpreads(a.spreads);
    setMsg({ ok: true, text: extra.status ? `Durum: ${STATUS_LABEL[String(extra.status)]}` : "Değişiklikler kaydedildi." });
    router.refresh();
    return true;
  }

  async function uploadOne(file: File) {
    const img = await readImage(file);
    const prep = await fetch(`${base}/upload`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mime: file.type, bytes: file.size }) });
    if (!prep.ok) throw new Error(String(prep.status));
    const p = (await prep.json()) as { key: string; thumbKey: string; put: { url: string; headers: Record<string, string> }; thumbPut: { url: string; headers: Record<string, string> } };
    const put = await fetch(p.put.url, { method: "PUT", headers: p.put.headers, body: file });
    if (!put.ok) throw new Error("put");
    const tput = await fetch(p.thumbPut.url, { method: "PUT", headers: p.thumbPut.headers, body: img.thumb });
    const done = await fetch(`${base}/assets`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: p.key, thumbKey: tput.ok ? p.thumbKey : undefined, filename: file.name, mime: file.type, width: img.width, height: img.height }) });
    if (!done.ok) throw new Error("confirm");
  }

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    const files = Array.from(list).filter((f) => ACCEPT.includes(f.type));
    const skipped = list.length - files.length;
    if (!files.length) { setMsg({ ok: false, text: "Yalnızca JPEG, PNG veya WebP fotoğraf yüklenebilir." }); return; }
    setMsg(null);
    const state = { done: 0, total: files.length, failed: 0 };
    setUpload({ ...state });
    const queue = [...files];
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        try { await uploadOne(f); } catch { state.failed++; }
        state.done++; setUpload({ ...state });
      }
    }));
    await reload();
    setUpload(null);
    if (fileRef.current) fileRef.current.value = "";
    const parts = [`${state.total - state.failed} fotoğraf yüklendi.`];
    if (state.failed) parts.push(`${state.failed} dosya yüklenemedi.`);
    if (skipped) parts.push(`${skipped} dosya desteklenmeyen biçimde olduğu için atlandı.`);
    setMsg({ ok: state.failed === 0, text: parts.join(" ") });
  }

  async function removeAsset(a: AlbumAsset) {
    if (!confirm(`${a.filename} silinsin mi? Yerleştirildiği açılımlardan da kaldırılır.`)) return;
    const res = await fetch(`${base}/assets/${a.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" } });
    if (!res.ok) { setMsg({ ok: false, text: "Fotoğraf silinemedi." }); return; }
    setSpreads((s) => s.map((x) => ({ ...x, photos: x.photos.map((p) => (p === a.id ? null : p)) })));
    if (picked === a.id) setPicked(null);
    await reload();
  }

  async function removeAlbum() {
    if (!confirm("Albüm ve yüklenen tüm fotoğrafları kalıcı olarak silinsin mi?")) return;
    const res = await fetch(base, { method: "DELETE", headers: { "Content-Type": "application/json" } });
    if (res.ok) router.push(`/panel/${tenantId}/albumler`);
    else setMsg({ ok: false, text: "Albüm silinemedi." });
  }

  function place(slot: number, assetId: string | null) {
    editSpreads((s) => { s[cur].photos[slot] = assetId; return s; });
  }
  function setLayout(layout: string) {
    editSpreads((s) => {
      const n = LAYOUTS[layout].slots.length;
      const keep = s[cur].photos.filter(Boolean);
      s[cur] = { layout, photos: Array.from({ length: n }, (_, i) => keep[i] ?? null) };
      return s;
    });
  }
  function autoFill() {
    const free = album.assets.filter((a) => !used.has(a.id)).map((a) => a.id);
    editSpreads((s) => { for (const x of s) x.photos = x.photos.map((p) => p ?? free.shift() ?? null); return s; });
  }
  const move = (d: -1 | 1) => { const j = cur + d; if (j < 0 || j >= spreads.length) return; editSpreads((s) => { [s[cur], s[j]] = [s[j], s[cur]]; return s; }); setCur(j); };
  const addSpread = () => { editSpreads((s) => [...s.slice(0, cur + 1), { layout: "ikili", photos: [null, null] }, ...s.slice(cur + 1)]); setCur(cur + 1); };
  const removeSpread = () => { if (spreads.length <= 1) return; editSpreads((s) => s.filter((_, i) => i !== cur)); setCur(Math.max(0, cur - 1)); };

  // Baskı dosyası: kaydedilmiş hâl ve taze imzalı adreslerle tarayıcıda TIFF üretilir.
  async function exportSpreads(indexes: number[]) {
    if (dirty) { setMsg({ ok: false, text: "Önce değişiklikleri kaydedin; baskı dosyası kaydedilmiş hâlden üretilir." }); return; }
    setMsg(null);
    const fresh = await reload();
    if (!fresh) { setMsg({ ok: false, text: "Albüm yüklenemedi." }); return; }
    const urls = new Map(fresh.assets.map((a) => [a.id, a.fullUrl]));
    const tr: Record<string, string> = { ğ: "g", ü: "u", ş: "s", ı: "i", ö: "o", ç: "c" };
    const slug = fresh.title.toLocaleLowerCase("tr-TR").replace(/[ğüşıöç]/g, (ch) => tr[ch]).normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "album";
    try {
      for (const i of indexes) {
        setExporting({ spread: i + 1, step: "Hazırlanıyor" });
        const blob = await renderSpreadTiff(fresh.size, fresh.spreads[i], (id) => urls.get(id), { dpi, bleedMm: bleed ? 3 : 0 }, (step) => setExporting({ spread: i + 1, step }));
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${slug}_acilim-${String(i + 1).padStart(2, "0")}_${dpi}dpi.tif`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
      }
      setMsg({ ok: true, text: indexes.length > 1 ? `${indexes.length} açılımın TIFF dosyası indirildi.` : "TIFF dosyası indirildi." });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message === "canvas" ? "Tarayıcı bu boyutta görüntü üretemedi. Daha düşük DPI seçin ya da masaüstü Chrome/Edge kullanın." : "Baskı dosyası üretilemedi. Bağlantıyı kontrol edip tekrar deneyin." });
    } finally {
      setExporting(null);
    }
  }
  const px = spreadPixels(size, { dpi, bleedMm: bleed ? 3 : 0 });

  const issuesHere = pp.issues.filter((x) => x.spread === cur + 1);
  const filled = spreads.reduce((n, s) => n + s.photos.filter(Boolean).length, 0);
  const slots = spreads.reduce((n, s) => n + LAYOUTS[s.layout].slots.length, 0);

  return (
    <div className="ae">
      <header className="ae-head">
        <div>
          <Link href={`/panel/${tenantId}/albumler`} className="ae-back">← Albümler</Link>
          <h1 className="ae-h1"><input className="ae-title" value={title} maxLength={120} aria-label="Albüm adı" onChange={(e) => change(setTitle)(e.target.value)} /></h1>
          <p className="ae-meta">
            <span className={`al-badge al-badge--${album.status}`}>{STATUS_LABEL[album.status]}</span>
            <span>{dim.label}</span><span>{spreads.length} açılım</span><span>{filled}/{slots} kutu dolu</span><span>{album.assets.length} fotoğraf</span>
          </p>
        </div>
        <div className="ae-actions">
          <button type="button" className="btn btn--primary" disabled={!dirty || busy} onClick={() => save()}>{busy ? "Kaydediliyor…" : dirty ? "Kaydet" : "Kaydedildi"}</button>
          {album.status !== "taslak" && <a className="btn btn--ghost" href={`/album/${tenantId}/${album.shareToken}`} target="_blank" rel="noreferrer">Önizlemeyi aç</a>}
        </div>
      </header>

      {msg && <p role="status" className={msg.ok ? "ae-ok" : "ae-err"}>{msg.text}</p>}
      {album.status === "degisiklik" && album.clientNote && (
        <div className="ae-note"><strong>Müşteri değişiklik istedi</strong><p>{album.clientNote}</p></div>
      )}

      <section className="ae-status" aria-label="Albüm durumu">
        <ol>
          {STATUS_FLOW.map((s) => {
            const on = album.status === s.key;
            return (
              <li key={s.key}>
                <button type="button" className={on ? "is-on" : ""} aria-pressed={on} disabled={busy || on} onClick={() => {
                  if (s.key === "musteride" && !pp.ready && !confirm("Baskı kontrolünde boş kutu veya düşük çözünürlük var. Yine de müşteriye gönderilsin mi?")) return;
                  void save({ status: s.key });
                }}>{s.label}</button>
              </li>
            );
          })}
        </ol>
        {album.status !== "taslak" && (
          <div className="ae-share">
            <input readOnly value={shareUrl} aria-label="Müşteri önizleme bağlantısı" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn--ghost" onClick={() => { void navigator.clipboard?.writeText(shareUrl); setMsg({ ok: true, text: "Bağlantı kopyalandı." }); }}>Kopyala</button>
          </div>
        )}
      </section>

      <div className="ae-grid">
        <section className="ae-stage" aria-label="Açılım düzenleyici">
          <div className="ae-toolbar">
            <div className="ae-nav">
              <button type="button" className="btn btn--ghost" disabled={cur === 0} onClick={() => setCur(cur - 1)} aria-label="Önceki açılım">‹</button>
              <strong>Açılım {cur + 1} / {spreads.length}</strong>
              <button type="button" className="btn btn--ghost" disabled={cur === spreads.length - 1} onClick={() => setCur(cur + 1)} aria-label="Sonraki açılım">›</button>
            </div>
            <label className="ae-layout">Yerleşim
              <select value={spread.layout} onChange={(e) => setLayout(e.target.value)}>{LAYOUT_KEYS.map((k) => <option key={k} value={k}>{LAYOUTS[k].label}</option>)}</select>
            </label>
          </div>

          <div className="ae-spread" style={{ aspectRatio: `${dim.spreadW} / ${dim.spreadH}` }}>
            <span className="ae-gutter" aria-hidden="true" />
            {LAYOUTS[spread.layout].slots.map((slot, i) => {
              const id = spread.photos[i];
              const a = id ? assets.get(id) : undefined;
              const dpi = a ? slotDpi(size, slot, a) : 0;
              const lvl = a ? dpiLevel(dpi) : null;
              return (
                <div
                  key={i}
                  className={`ae-slot${a ? " has-photo" : ""}${picked ? " is-target" : ""}`}
                  style={{ left: `${slot.x * 100}%`, top: `${slot.y * 100}%`, width: `${slot.w * 100}%`, height: `${slot.h * 100}%` }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); const v = e.dataTransfer.getData("text/album-asset"); if (v) place(i, v); }}
                >
                  {a ? <img src={a.thumbUrl} alt={a.filename} draggable={false} /> : null}
                  <button type="button" className="ae-slot__hit" onClick={() => { if (picked) { place(i, picked); setPicked(null); } }} aria-label={picked ? `Seçili fotoğrafı ${i + 1}. kutuya yerleştir` : a ? `${i + 1}. kutu: ${a.filename}` : `${i + 1}. kutu boş`}>
                    {!a && <span>{picked ? "Buraya yerleştir" : "Fotoğraf sürükleyin"}</span>}
                  </button>
                  {a && <span className={`ae-dpi ae-dpi--${lvl}`} title="Baskı çözünürlüğü">{dpi} DPI</span>}
                  {a && <button type="button" className="ae-slot__x" onClick={() => place(i, null)} aria-label={`${i + 1}. kutuyu boşalt`}>✕</button>}
                </div>
              );
            })}
          </div>

          <div className="ae-spread-actions">
            <button type="button" className="btn btn--ghost" onClick={addSpread}>+ Açılım ekle</button>
            <button type="button" className="btn btn--ghost" disabled={cur === 0} onClick={() => move(-1)}>← Öne al</button>
            <button type="button" className="btn btn--ghost" disabled={cur === spreads.length - 1} onClick={() => move(1)}>Arkaya al →</button>
            <button type="button" className="btn btn--ghost" disabled={spreads.length <= 1} onClick={removeSpread}>Açılımı sil</button>
            <button type="button" className="btn btn--ghost" disabled={!album.assets.length} onClick={autoFill}>Boş kutuları otomatik doldur</button>
          </div>
          {issuesHere.length > 0 && <p className="ae-hint">Bu açılımda {issuesHere.filter((x) => x.kind === "bos").length} boş kutu, {issuesHere.filter((x) => x.kind !== "bos").length} çözünürlük uyarısı var (kaydedilmiş hâle göre).</p>}

          <ol className="ae-strip" aria-label="Açılımlar">
            {spreads.map((s, si) => (
              <li key={si}>
                <button type="button" className={si === cur ? "is-on" : ""} aria-current={si === cur ? "true" : undefined} onClick={() => setCur(si)} style={{ aspectRatio: `${dim.spreadW} / ${dim.spreadH}` }}>
                  {LAYOUTS[s.layout].slots.map((slot, i) => {
                    const a = s.photos[i] ? assets.get(s.photos[i]!) : undefined;
                    return <span key={i} style={{ left: `${slot.x * 100}%`, top: `${slot.y * 100}%`, width: `${slot.w * 100}%`, height: `${slot.h * 100}%`, backgroundImage: a ? `url("${a.thumbUrl}")` : undefined }} />;
                  })}
                </button>
                <small>{si + 1}</small>
              </li>
            ))}
          </ol>
        </section>

        <aside className="ae-side">
          <div className="ae-tabs" role="tablist">
            {([["foto", "Fotoğraflar"], ["cilt", "Cilt ve kapak"], ["kontrol", "Kontrol"], ["baski", "Baskı dosyası"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={panel === k} className={panel === k ? "is-on" : ""} onClick={() => setPanel(k)}>{l}{k === "kontrol" && pp.issues.length > 0 ? ` (${pp.issues.length})` : ""}</button>
            ))}
          </div>

          {panel === "foto" && (
            <div className="ae-lib">
              <label className={`ae-drop${!storageReady ? " is-off" : ""}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (storageReady && !upload) void onFiles(e.dataTransfer.files); }}>
                <input ref={fileRef} type="file" accept={ACCEPT.join(",")} multiple disabled={!storageReady || Boolean(upload)} onChange={(e) => void onFiles(e.target.files)} />
                <strong>{upload ? `Yükleniyor ${upload.done}/${upload.total}` : "Fotoğraf yükle"}</strong>
                <small>{storageReady ? "Yüksek çözünürlüklü JPEG, PNG veya WebP · dosya başına en fazla 60 MB" : "Dosya deposu bağlı değil"}</small>
                {upload && <progress max={upload.total} value={upload.done} />}
              </label>
              {picked && <p className="ae-hint">Fotoğraf seçildi: açılımda bir kutuya dokunun. <button type="button" className="ae-link" onClick={() => setPicked(null)}>Vazgeç</button></p>}
              {album.assets.length === 0 ? <p className="ae-hint">Henüz fotoğraf yok.</p> : (
                <ul className="ae-thumbs">
                  {album.assets.map((a) => (
                    <li key={a.id} className={picked === a.id ? "is-picked" : ""}>
                      <button type="button" draggable onDragStart={(e) => e.dataTransfer.setData("text/album-asset", a.id)} onClick={() => setPicked(picked === a.id ? null : a.id)} aria-pressed={picked === a.id} title={`${a.filename} · ${a.width}×${a.height}`}>
                        <img src={a.thumbUrl} alt={a.filename} loading="lazy" />
                        {used.get(a.id) ? <span className="ae-used">{used.get(a.id)}×</span> : null}
                      </button>
                      <small>{a.width}×{a.height}</small>
                      <button type="button" className="ae-thumb-x" onClick={() => void removeAsset(a)} aria-label={`${a.filename} sil`}>✕</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {panel === "cilt" && (
            <div className="ae-form">
              <label>Müşteri<input value={clientName} maxLength={120} onChange={(e) => change(setClientName)(e.target.value)} /></label>
              <label>Ölçü<select value={size} onChange={(e) => change(setSize)(e.target.value as AlbumSize)}>{SIZE_KEYS.map((k) => <option key={k} value={k}>{SIZES[k].label}</option>)}</select></label>
              <fieldset><legend>Kapak malzemesi</legend>
                <div className="ae-chips">{MATERIALS.map((m) => <button key={m} type="button" aria-pressed={binding.material === m} className={binding.material === m ? "is-on" : ""} onClick={() => change(setBinding)({ ...binding, material: m })}>{m}</button>)}</div>
              </fieldset>
              <fieldset><legend>Renk</legend>
                <div className="ae-chips">{COLORS.map((c) => <button key={c} type="button" aria-pressed={binding.color === c} className={binding.color === c ? "is-on" : ""} onClick={() => change(setBinding)({ ...binding, color: c })}>{c}</button>)}</div>
              </fieldset>
              <label>Kapak yazısı<input value={binding.coverText} maxLength={60} placeholder="Örn. A & M · 14.06.2027" onChange={(e) => change(setBinding)({ ...binding, coverText: e.target.value })} /></label>
              <label className="ae-check"><input type="checkbox" checked={binding.box} onChange={(e) => change(setBinding)({ ...binding, box: e.target.checked })} />Albüm kutusu</label>
              <div className="ae-cover" data-color={binding.color} aria-label="Kapak önizlemesi"><span>{binding.coverText || title}</span><small>{binding.material} · {binding.color}{binding.box ? " · kutulu" : ""}</small></div>
            </div>
          )}

          {panel === "kontrol" && (
            <div className="ae-check-list">
              <p className={pp.ready ? "ae-ok" : "ae-err"}>{pp.ready ? "Baskıya hazır: boş kutu ve düşük çözünürlük yok." : "Baskıdan önce düzeltilmesi gerekenler var."}</p>
              <p className="ae-hint">Eşikler: 250 DPI ve üstü iyi, 150–249 kabul edilebilir, 150 altı baskıda bulanık görünür. {dirty ? "Kaydedilmemiş değişiklikler kontrol sonucuna yansımaz." : ""}</p>
              {pp.issues.length > 0 && (
                <ul>
                  {pp.issues.map((x, i) => (
                    <li key={i}>
                      <button type="button" onClick={() => { setCur(x.spread - 1); }}>
                        <b className={`ae-dot ae-dot--${x.kind}`} aria-hidden="true" />
                        Açılım {x.spread}, kutu {x.slot}: {x.kind === "bos" ? "boş" : `${x.dpi} DPI${x.kind === "dusuk" ? " (düşük)" : " (orta)"}`}{x.filename ? ` · ${x.filename}` : ""}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {panel === "baski" && (
            <div className="ae-form">
              <p className="ae-hint">Her açılım orijinal yüksek çözünürlüklü fotoğraflarla, sıkıştırmasız RGB TIFF olarak üretilir. Dosya tarayıcınızda hazırlanır.</p>
              <label>Çözünürlük
                <select value={dpi} onChange={(e) => setDpi(Number(e.target.value))} disabled={Boolean(exporting)}>
                  <option value={300}>300 DPI (önerilen)</option><option value={254}>254 DPI</option><option value={200}>200 DPI</option>
                </select>
              </label>
              <label className="ae-check"><input type="checkbox" checked={bleed} disabled={Boolean(exporting)} onChange={(e) => setBleed(e.target.checked)} />3 mm taşma payı ekle</label>
              <p className="ae-hint">Açılım: {px.width} × {px.height} px · yaklaşık {Math.round((px.width * px.height * 3) / 1048576)} MB / dosya</p>
              {!pp.ready && <p className="ae-err">Baskı kontrolünde boş kutu veya düşük çözünürlük var.</p>}
              {exporting && <p className="ae-ok" role="status">Açılım {exporting.spread}: {exporting.step}…</p>}
              <button type="button" className="btn btn--primary" disabled={Boolean(exporting) || !album.assets.length} onClick={() => void exportSpreads(spreads.map((_, i) => i))}>Tüm açılımları indir ({spreads.length})</button>
              <ul className="ae-exports">
                {spreads.map((s, i) => (
                  <li key={i}><span>Açılım {i + 1} · {LAYOUTS[s.layout].label}</span><button type="button" className="ae-link" disabled={Boolean(exporting)} onClick={() => void exportSpreads([i])}>TIFF indir</button></li>
                ))}
              </ul>
            </div>
          )}

          {canDelete && <button type="button" className="ae-danger" onClick={() => void removeAlbum()}>Albümü sil</button>}
        </aside>
      </div>
    </div>
  );
}
