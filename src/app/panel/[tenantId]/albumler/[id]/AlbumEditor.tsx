"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import type { AlbumAsset, AlbumDetail, DeliveryOption, ImportWhich } from "@/lib/albums";
import { spreadPixels, renderSpreadTiff } from "@/lib/album-render";
import {
  BACKGROUNDS, borderOf, COLORS, innerSize, spreadRects, DEFAULT_BORDER, dpiLevel, frameSlots, isFree, LAYOUTS, LAYOUT_KEYS, LIMITS, MATERIALS, NO_CROP, photoDpi, placeImage, SIZES, SIZE_KEYS, STATUS_LABEL,
  type AlbumSize, type Binding, type Crop, type Slot, type Spread,
} from "@/lib/album-catalog";
import { SpreadCanvas, type PhotoRef } from "@/components/album-spread";
import { CustomerPicker, type CustomerOption } from "@/components/customer-picker";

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

const BG_LABEL: Record<string, string> = { "#ffffff": "Beyaz", "#f4efe6": "Krem", "#efdcdc": "Pudra", "#dfe7dc": "Adaçayı", "#1f2a3a": "Lacivert", "#111111": "Siyah" };
const fold = (v: string) => v.toLocaleLowerCase("tr-TR");
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const copySpread = (x: Spread): Spread => ({ ...x, photos: [...x.photos], crops: x.crops ? [...x.crops] : undefined, frames: x.frames ? x.frames.map((f) => ({ ...f })) : undefined });

// Şablon küçük resmi: kutuların yeri ve eğimi.
function TemplateThumb({ layout }: { layout: string }) {
  const L = LAYOUTS[layout];
  return (
    <span className={`ae-tpl__art${L.kind === "free" ? " is-free" : ""}`} aria-hidden="true">
      {L.slots.map((sl, i) => <i key={i} style={{ left: `${sl.x * 100}%`, top: `${sl.y * 100}%`, width: `${sl.w * 100}%`, height: `${sl.h * 100}%`, transform: sl.r ? `rotate(${sl.r}deg)` : undefined }} />)}
    </span>
  );
}

export function AlbumEditor({ tenantId, initial, initialPrepress, canDelete, storageReady, customers }: { tenantId: string; initial: AlbumDetail; initialPrepress: Prepress; canDelete: boolean; storageReady: boolean; customers: CustomerOption[] }) {
  const router = useRouter();
  const base = `/api/tenants/${tenantId}/albums/${initial.id}`;
  const [album, setAlbum] = useState<AlbumDetail>(initial);
  const [pp, setPp] = useState<Prepress>(initialPrepress);
  const [title, setTitle] = useState(initial.title);
  const [clientName, setClientName] = useState(initial.clientName);
  const [clientPhone, setClientPhone] = useState(initial.clientPhone);
  const [sel, setSel] = useState<number | null>(null);
  const [tplKind, setTplKind] = useState<"grid" | "free">(isFree(initial.spreads[0] ?? { layout: "tam" }) ? "free" : "grid");
  const [imp, setImp] = useState<null | { loading: boolean; available: boolean; items: DeliveryOption[]; which: ImportWhich; busy: string | null }>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<null | { kind: "pan" | "move"; slot: number; sx: number; sy: number; moved: boolean; crop: Crop; frame: Slot; fw: number; fh: number; rot: number }>(null);
  const suppressClick = useRef(false);
  const [size, setSize] = useState<AlbumSize>(initial.size);
  const [binding, setBinding] = useState<Binding>(initial.binding);
  const [spreads, setSpreads] = useState<Spread[]>(initial.spreads);
  const [cur, setCur] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [panel, setPanel] = useState<"kolaj" | "foto" | "cilt" | "kontrol" | "baski">("foto");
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
  const editSpreads = (fn: (s: Spread[]) => Spread[]) => { setSpreads((s) => fn(s.map(copySpread))); setDirty(true); };
  const editCur = (fn: (x: Spread) => void) => editSpreads((s) => { fn(s[cur]); return s; });
  const photoRef = (id: string): PhotoRef | undefined => { const a = assets.get(id); return a ? { src: a.thumbUrl, width: a.width, height: a.height, alt: a.filename } : undefined; };

  async function reload() {
    const res = await fetch(base);
    if (!res.ok) return;
    const data = (await res.json()) as { album: AlbumDetail; prepress: Prepress };
    setAlbum(data.album); setPp(data.prepress);
    return data.album;
  }

  async function save(extra: Record<string, unknown> = {}) {
    setBusy(true); setMsg(null);
    const res = await fetch(base, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, clientName, clientPhone, size, binding, spreads, ...extra }) });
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
    setBinding((b) => (b.coverAssetId === a.id ? { ...b, coverAssetId: null } : b));
    await reload();
  }

  async function removeAlbum() {
    if (!confirm("Albüm ve yüklenen tüm fotoğrafları kalıcı olarak silinsin mi?")) return;
    const res = await fetch(base, { method: "DELETE", headers: { "Content-Type": "application/json" } });
    if (res.ok) router.push(`/panel/${tenantId}/albumler`);
    else setMsg({ ok: false, text: "Albüm silinemedi." });
  }

  // Yerleştirme: fotoğraf aynı açılımda başka kutudaysa iki kutu yer değiştirir.
  function place(slot: number, assetId: string | null) {
    editCur((x) => {
      const n = x.photos.length;
      const crops = Array.from({ length: n }, (_, i) => x.crops?.[i] ?? null);
      const from = assetId ? x.photos.indexOf(assetId) : -1;
      if (from >= 0 && from !== slot) {
        [x.photos[from], x.photos[slot]] = [x.photos[slot], x.photos[from]];
        [crops[from], crops[slot]] = [crops[slot], crops[from]];
      } else if (from !== slot) {
        x.photos[slot] = assetId;
        crops[slot] = null;
      }
      x.crops = crops;
    });
  }
  function fillSelected(assetId: string) {
    if (sel === null) return false;
    place(sel, assetId);
    // Sıradaki boş kutuya geç
    const next = spread.photos.findIndex((p, i) => i > sel && !p);
    setSel(next >= 0 ? next : sel);
    return true;
  }
  function setLayout(layout: string) {
    editCur((x) => {
      const n = LAYOUTS[layout].slots.length;
      const keep = x.photos.map((p, i) => ({ p, c: x.crops?.[i] ?? null })).filter((v) => v.p);
      const y: Spread = { ...x, layout, photos: Array.from({ length: n }, (_, i) => keep[i]?.p ?? null), crops: Array.from({ length: n }, (_, i) => keep[i]?.c ?? null), frames: undefined };
      if (LAYOUTS[layout].kind === "free") { if (y.border === undefined) y.border = DEFAULT_BORDER; } else delete y.border;
      Object.assign(x, y);
      if (!y.frames) delete x.frames;
    });
    setSel(null);
  }
  const setCrop = (i: number, c: Crop) => editCur((x) => { x.crops = Array.from({ length: x.photos.length }, (_, k) => (k === i ? c : x.crops?.[k] ?? null)); });
  const setFrame = (i: number, f: Partial<Slot>) => editCur((x) => { const fr = frameSlots(x).map((v) => ({ ...v })); fr[i] = { ...fr[i], ...f }; x.frames = fr; });
  function bringFront(i: number) {
    editCur((x) => {
      const fr = frameSlots(x).map((v) => ({ ...v }));
      const crops = Array.from({ length: x.photos.length }, (_, k) => x.crops?.[k] ?? null);
      const mv = <T,>(a: T[]) => { const [v] = a.splice(i, 1); a.push(v); };
      mv(fr); mv(x.photos); mv(crops);
      x.frames = fr; x.crops = crops;
    });
    setSel(spread.photos.length - 1);
  }
  function applyStyleToAll() {
    editSpreads((s) => s.map((x) => {
      const y = { ...x, gap: spread.gap, radius: spread.radius, bg: spread.bg };
      if (isFree(x)) y.border = borderOf(spread) || (isFree(spread) ? 0 : DEFAULT_BORDER);
      return y;
    }));
    setMsg({ ok: true, text: "Zemin, boşluk ve köşe ayarı tüm açılımlara uygulandı." });
  }
  function autoFill() {
    const free = album.assets.filter((a) => !used.has(a.id)).map((a) => a.id);
    editSpreads((s) => { for (const x of s) x.photos = x.photos.map((p) => p ?? free.shift() ?? null); return s; });
  }
  const move = (d: -1 | 1) => { const j = cur + d; if (j < 0 || j >= spreads.length) return; editSpreads((s) => { [s[cur], s[j]] = [s[j], s[cur]]; return s; }); setCur(j); setSel(null); };
  const addSpread = () => { editSpreads((s) => [...s.slice(0, cur + 1), { layout: "ikili", photos: [null, null], gap: spread.gap, radius: spread.radius, bg: spread.bg }, ...s.slice(cur + 1)]); setCur(cur + 1); setSel(null); };
  const removeSpread = () => { if (spreads.length <= 1) return; editSpreads((s) => s.filter((_, i) => i !== cur)); setCur(Math.max(0, cur - 1)); setSel(null); };
  const goSpread = (i: number) => { setCur(i); setSel(null); };

  // Sürükleme: seçili fotoğrafı kutu içinde kaydırır ya da serbest çerçeveyi taşır.
  function startDrag(e: React.PointerEvent<HTMLElement>, slot: number, kind: "pan" | "move") {
    const frameEl = (e.currentTarget as HTMLElement).closest(".asp-frame");
    const photoEl = frameEl?.querySelector<HTMLElement>(".asp-photo");
    if (!photoEl) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, slot, sx: e.clientX, sy: e.clientY, moved: false, crop: spread.crops?.[slot] ?? NO_CROP, frame: { ...frameSlots(spread)[slot] }, fw: photoEl.offsetWidth, fh: photoEl.offsetHeight, rot: frameSlots(spread)[slot]?.r ?? 0 };
  }
  function onDrag(e: React.PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d) return;
    let dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (d.kind === "move") {
      const st = stageRef.current?.getBoundingClientRect();
      if (!st) return;
      setFrame(d.slot, { x: clamp(d.frame.x + dx / st.width, -d.frame.w / 2, 1 - d.frame.w / 2), y: clamp(d.frame.y + dy / st.height, -d.frame.h / 2, 1 - d.frame.h / 2) });
      return;
    }
    const id = spread.photos[d.slot];
    const a = id ? assets.get(id) : undefined;
    if (!a) return;
    // Eğik çerçevede ekran hareketini çerçevenin eksenine çevir.
    if (d.rot) { const t = (-d.rot * Math.PI) / 180; [dx, dy] = [dx * Math.cos(t) - dy * Math.sin(t), dx * Math.sin(t) + dy * Math.cos(t)]; }
    const p = placeImage(d.fw, d.fh, a.width, a.height, d.crop);
    const ox = p.width - d.fw, oy = p.height - d.fh;
    setCrop(d.slot, { ...d.crop, x: ox > 0.5 ? clamp(d.crop.x + (2 * dx) / ox, -1, 1) : 0, y: oy > 0.5 ? clamp(d.crop.y + (2 * dy) / oy, -1, 1) : 0 });
  }
  function endDrag() {
    if (drag.current?.moved && drag.current.kind === "pan") suppressClick.current = true;
    drag.current = null;
  }
  function clickSlot(i: number) {
    if (suppressClick.current) { suppressClick.current = false; return; }
    if (picked) { place(i, picked); setPicked(null); setSel(i); return; }
    setSel(sel === i ? null : i);
  }

  // Teslim galerisinden aktarma
  async function openImport() {
    setImp({ loading: true, available: true, items: [], which: "secilen", busy: null });
    const res = await fetch(`${base}/delivery`);
    if (!res.ok) { setImp(null); setMsg({ ok: false, text: "Teslim galerileri yüklenemedi." }); return; }
    const data = (await res.json()) as { available: boolean; items: DeliveryOption[] };
    const name = fold(clientName.trim());
    const items = [...data.items].sort((a, b) => Number(Boolean(name) && fold(b.clientName).includes(name)) - Number(Boolean(name) && fold(a.clientName).includes(name)) || Number(Boolean(b.submittedAt)) - Number(Boolean(a.submittedAt)));
    setImp({ loading: false, available: data.available, items, which: "secilen", busy: null });
  }
  async function runImport(sessionId: string) {
    if (!imp) return;
    setImp({ ...imp, busy: sessionId }); setMsg(null);
    const res = await fetch(`${base}/delivery`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, which: imp.which }) });
    if (!res.ok) { setImp({ ...imp, busy: null }); setMsg({ ok: false, text: res.status === 503 ? "Dosya deposu bağlı değil." : "Fotoğraflar aktarılamadı." }); return; }
    const r = (await res.json()) as { imported: number; skipped: number };
    await reload();
    setImp(null);
    setMsg({ ok: true, text: r.imported ? `${r.imported} fotoğraf teslim galerisinden aktarıldı.${r.skipped ? ` ${r.skipped} fotoğraf zaten albümdeydi ya da aktarılamadı.` : ""} Teslim galerisi önizleme boyutunda olduğu için baskı kontrolünde düşük DPI uyarısı çıkabilir.` : "Aktarılacak yeni fotoğraf yok (seçim yapılmamış ya da hepsi zaten albümde)." });
  }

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
  const free = isFree(spread);
  const selId = sel !== null ? spread.photos[sel] ?? null : null;
  const selAsset = selId ? assets.get(selId) : undefined;
  const selCrop = sel !== null ? spread.crops?.[sel] ?? NO_CROP : NO_CROP;
  const selFrame = sel !== null && free ? frameSlots(spread)[sel] : undefined;
  const tplFrame = sel !== null && free ? LAYOUTS[spread.layout].slots[sel] : undefined;
  // Kutu başına baskı çözünürlüğü (yakınlaştırma dahil)
  const dpis = spreadRects(size, spread).map((rc, i) => {
    const a = spread.photos[i] ? assets.get(spread.photos[i]!) : undefined;
    if (!a) return 0;
    const inner = innerSize(rc, borderOf(spread));
    return photoDpi(inner.w, inner.h, a, spread.crops?.[i] ?? undefined);
  });

  return (
    <div className="ae">
      <header className="ae-head">
        <div>
          <Link href={`/panel/${tenantId}/albumler`} className="ae-back">← Albümler</Link>
          <h1 className="ae-h1"><input className="ae-title" value={title} maxLength={120} aria-label="Albüm adı" onChange={(e) => change(setTitle)(e.target.value)} /></h1>
          <p className="ae-meta">
            <span className={`al-badge al-badge--${album.status}`}>{STATUS_LABEL[album.status]}</span>
            {album.clientName ? <span>{album.clientName}</span> : null}<span>{dim.label}</span><span>{spreads.length} açılım</span><span>{filled}/{slots} kutu dolu</span><span>{album.assets.length} fotoğraf</span>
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
              <button type="button" className="btn btn--ghost" disabled={cur === 0} onClick={() => goSpread(cur - 1)} aria-label="Önceki açılım">‹</button>
              <strong>Açılım {cur + 1} / {spreads.length}</strong>
              <button type="button" className="btn btn--ghost" disabled={cur === spreads.length - 1} onClick={() => goSpread(cur + 1)} aria-label="Sonraki açılım">›</button>
            </div>
            <button type="button" className="btn btn--ghost ae-tplbtn" onClick={() => { setPanel("kolaj"); setTplKind(free ? "free" : "grid"); }}>
              <TemplateThumb layout={spread.layout} />{LAYOUTS[spread.layout].label}
            </button>
          </div>

          <div ref={stageRef} className="ae-stage-wrap" onPointerMove={onDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
            <SpreadCanvas
              size={size}
              spread={spread}
              photo={photoRef}
              className="ae-spread"
              frameClass={(i) => `${sel === i ? "is-sel" : ""}${picked ? " is-target" : ""}`}
              renderFrame={({ index: i }) => {
                const id = spread.photos[i];
                const a = id ? assets.get(id) : undefined;
                const lvl = a ? dpiLevel(dpis[i]) : null;
                return (
                  <>
                    <button
                      type="button"
                      className="ae-hit"
                      onClick={() => clickSlot(i)}
                      onPointerDown={(e) => { if (sel === i && a) startDrag(e, i, "pan"); }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => { e.preventDefault(); const v = e.dataTransfer.getData("text/album-asset"); if (v) { place(i, v); setSel(i); } }}
                      aria-label={picked ? `Seçili fotoğrafı ${i + 1}. kutuya yerleştir` : a ? `${i + 1}. kutu: ${a.filename}${sel === i ? " (seçili, sürükleyerek kaydırın)" : ""}` : `${i + 1}. kutu boş`}
                      aria-pressed={sel === i}
                    >
                      {!a && <span>{picked ? "Buraya yerleştir" : sel === i ? "Fotoğraflardan birine dokunun" : "Fotoğraf ekleyin"}</span>}
                    </button>
                    {a && <span className={`ae-dpi ae-dpi--${lvl}`} title="Baskı çözünürlüğü">{dpis[i]} DPI</span>}
                    {free && sel === i && (
                      <button type="button" className="ae-movehandle" aria-label="Çerçeveyi taşı" title="Sürükleyerek taşıyın" onPointerDown={(e) => { e.stopPropagation(); startDrag(e, i, "move"); }}>
                        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 2l3 3h-2v6h6V9l3 3-3 3v-2h-6v6h2l-3 3-3-3h2v-6H5v2l-3-3 3-3v2h6V5H9z" fill="currentColor" /></svg>
                      </button>
                    )}
                  </>
                );
              }}
            >
              {!free && <span className="ae-gutter" aria-hidden="true" />}
            </SpreadCanvas>
          </div>

          {sel !== null && sel < spread.photos.length ? (
            <div className="ae-sel" aria-label="Seçili kutu">
              <div className="ae-sel__head">
                <strong>{sel + 1}. kutu{selAsset ? ` · ${selAsset.filename}` : " · boş"}</strong>
                <span>
                  {selAsset && <button type="button" className="ae-link" onClick={() => place(sel, null)}>Boşalt</button>}
                  {free && <button type="button" className="ae-link" onClick={() => bringFront(sel)}>Öne getir</button>}
                  <button type="button" className="ae-link" onClick={() => setSel(null)}>Kapat</button>
                </span>
              </div>
              {selAsset ? (
                <div className="ae-sel__row">
                  <label className="ae-range">Yakınlaştır <b>{selCrop.z.toFixed(2)}×</b>
                    <input type="range" min={1} max={LIMITS.zoom} step={0.05} value={selCrop.z} onChange={(e) => setCrop(sel, { ...selCrop, z: Number(e.target.value) })} />
                  </label>
                  <button type="button" className="btn btn--ghost" onClick={() => setCrop(sel, { ...selCrop, rot: (selCrop.rot + 90) % 360, x: 0, y: 0 })}>↻ Döndür</button>
                  <button type="button" className="btn btn--ghost" onClick={() => setCrop(sel, NO_CROP)}>Sıfırla</button>
                </div>
              ) : <p className="ae-hint">Fotoğraflar sekmesinden bir fotoğrafa dokunun; bu kutuya yerleşir.</p>}
              {selAsset && <p className="ae-hint">Fotoğrafı kutu içinde kaydırmak için üzerinde sürükleyin.</p>}
              {selFrame && tplFrame && (
                <div className="ae-sel__row">
                  <label className="ae-range">Çerçeve boyutu <b>{Math.round((selFrame.w / tplFrame.w) * 100)}%</b>
                    <input type="range" min={40} max={180} step={1} value={Math.round((selFrame.w / tplFrame.w) * 100)} onChange={(e) => {
                      const k = Number(e.target.value) / 100;
                      const w = tplFrame.w * k, h = tplFrame.h * k;
                      setFrame(sel, { w, h, x: selFrame.x + (selFrame.w - w) / 2, y: selFrame.y + (selFrame.h - h) / 2 });
                    }} />
                  </label>
                  <label className="ae-range">Açı <b>{selFrame.r ?? 0}°</b>
                    <input type="range" min={-30} max={30} step={1} value={selFrame.r ?? 0} onChange={(e) => setFrame(sel, { r: Number(e.target.value) })} />
                  </label>
                </div>
              )}
            </div>
          ) : (
            <p className="ae-hint">Bir kutuya dokunarak seçin: fotoğrafı yakınlaştırabilir, kaydırabilir ve döndürebilirsiniz.{free ? " Serbest kolajda çerçeveyi ortadaki tutamaçla taşıyın." : ""}</p>
          )}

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
                <button type="button" className={si === cur ? "is-on" : ""} aria-current={si === cur ? "true" : undefined} aria-label={`Açılım ${si + 1}`} onClick={() => goSpread(si)}>
                  <SpreadCanvas size={size} spread={s} photo={photoRef} className="ae-mini" />
                </button>
                <small>{si + 1}</small>
              </li>
            ))}
          </ol>
        </section>

        <aside className="ae-side">
          <div className="ae-tabs" role="tablist">
            {([["foto", "Fotoğraflar"], ["kolaj", "Kolaj"], ["cilt", "Cilt"], ["kontrol", "Kontrol"], ["baski", "Baskı"]] as const).map(([k, l]) => (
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
              <button type="button" className="btn btn--ghost ae-import-btn" disabled={!storageReady || Boolean(imp)} onClick={() => void openImport()}>Teslim galerisinden aktar</button>
              {imp && (
                <div className="ae-import" role="region" aria-label="Teslim galerisinden aktar">
                  <div className="ae-import__head"><strong>Müşterinin seçtiği galeri</strong><button type="button" className="ae-link" onClick={() => setImp(null)}>Kapat</button></div>
                  {imp.loading ? <p className="ae-hint">Yükleniyor…</p> : !imp.available ? <p className="ae-hint">Fotoğraf teslimi modülü kapalı. Ayarlar → Modüller bölümünden açabilirsiniz.</p> : imp.items.length === 0 ? <p className="ae-hint">Henüz teslim galerisi yok.</p> : (
                    <>
                      <div className="ae-chips" role="radiogroup" aria-label="Aktarılacak fotoğraflar">
                        {([["secilen", "Müşterinin seçtikleri"], ["favori", "Favoriler"], ["hepsi", "Tümü"]] as const).map(([k, l]) => (
                          <button key={k} type="button" role="radio" aria-checked={imp.which === k} className={imp.which === k ? "is-on" : ""} onClick={() => setImp({ ...imp, which: k })}>{l}</button>
                        ))}
                      </div>
                      <ul className="ae-import__list">
                        {imp.items.map((d) => {
                          const n = imp.which === "secilen" ? d.selectedCount : imp.which === "favori" ? d.favoriteCount : d.photoCount;
                          return (
                            <li key={d.id}>
                              <span>
                                <strong>{d.title}</strong>
                                <small>{d.clientName || "Müşteri belirtilmedi"} · {d.submittedAt ? `${d.selectedCount} seçim, ${d.favoriteCount} favori` : "müşteri henüz seçim yapmadı"} · {d.photoCount} fotoğraf{d.imported ? ` · ${d.imported} aktarıldı` : ""}</small>
                              </span>
                              <button type="button" className="btn btn--primary" disabled={Boolean(imp.busy) || n === 0} onClick={() => void runImport(d.id)}>{imp.busy === d.id ? "Aktarılıyor…" : `Aktar (${n})`}</button>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </div>
              )}
              {sel !== null && !picked && <p className="ae-hint">Seçili kutu: {sel + 1}. Bir fotoğrafa dokunun, o kutuya yerleşsin.</p>}
              {picked && <p className="ae-hint">Fotoğraf seçildi: açılımda bir kutuya dokunun. <button type="button" className="ae-link" onClick={() => setPicked(null)}>Vazgeç</button></p>}
              {album.assets.length === 0 ? <p className="ae-hint">Henüz fotoğraf yok.</p> : (
                <ul className="ae-thumbs">
                  {album.assets.map((a) => (
                    <li key={a.id} className={picked === a.id ? "is-picked" : ""}>
                      <button type="button" draggable onDragStart={(e) => e.dataTransfer.setData("text/album-asset", a.id)} onClick={() => { if (!fillSelected(a.id)) setPicked(picked === a.id ? null : a.id); }} aria-pressed={picked === a.id} title={`${a.filename} · ${a.width}×${a.height}`}>
                        <img src={a.thumbUrl} alt={a.filename} loading="lazy" />
                        {used.get(a.id) ? <span className="ae-used">{used.get(a.id)}×</span> : null}
                        {a.source ? <span className="ae-src" title="Teslim galerisinden aktarıldı">Teslim</span> : null}
                      </button>
                      <small>{a.width}×{a.height}</small>
                      <button type="button" className="ae-thumb-x" onClick={() => void removeAsset(a)} aria-label={`${a.filename} sil`}>✕</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {panel === "kolaj" && (
            <div className="ae-form">
              <div className="ae-tpl-head">
                <strong>Şablonlar</strong>
                <div className="ae-seg" role="tablist" aria-label="Şablon türü">
                  <button type="button" role="tab" aria-selected={tplKind === "grid"} className={tplKind === "grid" ? "is-on" : ""} onClick={() => setTplKind("grid")}>Izgara</button>
                  <button type="button" role="tab" aria-selected={tplKind === "free"} className={tplKind === "free" ? "is-on" : ""} onClick={() => setTplKind("free")}>Serbest</button>
                </div>
              </div>
              <ul className="ae-tpls">
                {LAYOUT_KEYS.filter((k) => LAYOUTS[k].kind === tplKind).map((k) => (
                  <li key={k}>
                    <button type="button" className={spread.layout === k ? "is-on" : ""} aria-pressed={spread.layout === k} title={LAYOUTS[k].label} onClick={() => setLayout(k)}>
                      <TemplateThumb layout={k} /><small>{LAYOUTS[k].label}</small>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="ae-hint">Şablon yalnızca bu açılıma ({cur + 1}) uygulanır; yerleşmiş fotoğraflar korunur.</p>

              <strong className="ae-sub">Zemin ve boşluk</strong>
              <fieldset><legend>Arka plan</legend>
                <div className="ae-swatches">
                  {BACKGROUNDS.map((c) => (
                    <button key={c} type="button" aria-pressed={(spread.bg ?? "#ffffff") === c} aria-label={BG_LABEL[c]} title={BG_LABEL[c]} className={(spread.bg ?? "#ffffff") === c ? "is-on" : ""} style={{ background: c }} onClick={() => editCur((x) => { if (c === "#ffffff") delete x.bg; else x.bg = c; })} />
                  ))}
                </div>
              </fieldset>
              {!free && (
                <label className="ae-range">Boşluk <b>{spread.gap ?? 0} mm</b>
                  <input type="range" min={0} max={LIMITS.gap} step={1} value={spread.gap ?? 0} onChange={(e) => editCur((x) => { x.gap = Number(e.target.value); })} />
                </label>
              )}
              {free && (
                <label className="ae-range">Çerçeve kenarı <b>{borderOf(spread)} mm</b>
                  <input type="range" min={0} max={LIMITS.border} step={1} value={borderOf(spread)} onChange={(e) => editCur((x) => { x.border = Number(e.target.value); })} />
                </label>
              )}
              <label className="ae-range">Köşe <b>{spread.radius ?? 0} mm</b>
                <input type="range" min={0} max={LIMITS.radius} step={1} value={spread.radius ?? 0} onChange={(e) => editCur((x) => { x.radius = Number(e.target.value); })} />
              </label>
              <button type="button" className="btn btn--ghost" onClick={applyStyleToAll}>Tüm açılımlara uygula</button>
            </div>
          )}

          {panel === "cilt" && (
            <div className="ae-form">
              <CustomerPicker customers={customers} name={clientName} phone={clientPhone} onChange={(v) => { setClientName(v.name); setClientPhone(v.phone); setDirty(true); }} />
              <label>Ölçü<select value={size} onChange={(e) => change(setSize)(e.target.value as AlbumSize)}>{SIZE_KEYS.map((k) => <option key={k} value={k}>{SIZES[k].label}</option>)}</select></label>
              <fieldset><legend>Kapak malzemesi</legend>
                <div className="ae-chips">{MATERIALS.map((m) => <button key={m} type="button" aria-pressed={binding.material === m} className={binding.material === m ? "is-on" : ""} onClick={() => change(setBinding)({ ...binding, material: m })}>{m}</button>)}</div>
              </fieldset>
              <fieldset><legend>Renk</legend>
                <div className="ae-chips">{COLORS.map((c) => <button key={c} type="button" aria-pressed={binding.color === c} className={binding.color === c ? "is-on" : ""} onClick={() => change(setBinding)({ ...binding, color: c })}>{c}</button>)}</div>
              </fieldset>
              <label>Kapak yazısı<input value={binding.coverText} maxLength={60} placeholder="Örn. A & M · 14.06.2027" onChange={(e) => change(setBinding)({ ...binding, coverText: e.target.value })} /></label>
              <fieldset><legend>Kapak görseli</legend>
                {album.assets.length === 0 ? <p className="ae-hint">Önce fotoğraf yükleyin; albümdeki fotoğraflardan biri kapak olarak seçilir.</p> : (
                  <div className="ae-covers" role="radiogroup" aria-label="Kapak görseli seç">
                    <button type="button" role="radio" aria-checked={!binding.coverAssetId} className="ae-covers__none" onClick={() => change(setBinding)({ ...binding, coverAssetId: null })}>Görselsiz</button>
                    {album.assets.map((a) => (
                      <button key={a.id} type="button" role="radio" aria-checked={binding.coverAssetId === a.id} aria-label={a.filename} onClick={() => change(setBinding)({ ...binding, coverAssetId: a.id })}>
                        <img src={a.thumbUrl} alt="" loading="lazy" /> {/* eslint-disable-line @next/next/no-img-element */}
                      </button>
                    ))}
                  </div>
                )}
              </fieldset>
              <label className="ae-check"><input type="checkbox" checked={binding.box} onChange={(e) => change(setBinding)({ ...binding, box: e.target.checked })} />Albüm kutusu</label>
              <div className={`ae-cover${binding.coverAssetId && assets.get(binding.coverAssetId) ? " has-photo" : ""}`} data-color={binding.color} aria-label="Kapak önizlemesi">{binding.coverAssetId && assets.get(binding.coverAssetId) && <img className="ae-cover__img" src={assets.get(binding.coverAssetId)!.thumbUrl} alt="" />}<span>{binding.coverText || title}</span><small>{binding.material} · {binding.color}{binding.box ? " · kutulu" : ""}</small></div>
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
                      <button type="button" onClick={() => { goSpread(x.spread - 1); setSel(x.slot - 1); }}>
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
                  <li key={i}><span>Açılım {i + 1} · {LAYOUTS[s.layout]?.label}</span><button type="button" className="ae-link" disabled={Boolean(exporting)} onClick={() => void exportSpreads([i])}>TIFF indir</button></li>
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
