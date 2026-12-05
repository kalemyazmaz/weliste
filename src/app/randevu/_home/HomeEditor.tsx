"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { richParts, type PageLayout } from "@/lib/home-layout";

// Ön yüz düzenleyici (yalnız yönetici, ?duzenle=1). Sayfanın kendisi üzerinde çalışır, ayrı bir önizleme yoktur:
//  - işaretli metne tıklayınca yerinde düzenlenir (Enter: bitir, Esc: vazgeç, boş bırakılırsa varsayılan döner)
//  - "Görseli değiştir" ile görsel yüklenir (tarayıcıda küçültülür) ya da varsayılana döner
//  - bölümler tutamaçtan sürüklenip bırakılır, ↑/↓ ile taşınır, gizlenir/gösterilir (CSS order ile anında)
// Değişiklikler "Kaydet ve yayınla" ile tek seferde kaydedilir.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const richHtml = (raw: string) => richParts(raw).map((p) => (p.em ? `<em>${esc(p.text)}</em>` : esc(p.text))).join("");
const MAX_SIDE = 1920;

// Görseli tarayıcıda küçültüp JPEG veri URL'sine çevirir (yükleme ve sayfa hafif kalsın).
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL("image/jpeg", 0.84);
}

// settingKey: hangi site ayarına kaydedileceği (ana sayfa ya da işletme profil şablonu); defaults: "Varsayılana döndür" değeri.
export function HomeEditor({ initial, settingKey, defaults, scope }: { initial: PageLayout; settingKey: "homeLayout" | "profileLayout"; defaults: PageLayout; scope: string }) {
  const [layout, setLayout] = useState<PageLayout>(initial);
  const [dirty, setDirty] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pick, setPick] = useState<{ key: string; def: string } | null>(null);
  const L = useRef<PageLayout>(layout);
  L.current = layout;

  const update = useCallback((fn: (l: PageLayout) => PageLayout) => { setLayout((l) => fn(l)); setDirty((d) => d + 1); setMsg(null); }, []);

  // Bölüm sırası ve gizliliği: DOM'u taşımadan order ve sınıfla yansıtılır.
  useEffect(() => {
    layout.sections.forEach((s, i) => {
      const el = document.querySelector<HTMLElement>(`[data-sec="${s.id}"]`);
      if (!el) return;
      el.style.order = String(i);
      el.classList.toggle("is-hidden", s.hidden);
      const b = el.querySelector<HTMLButtonElement>('[data-act="toggle"]');
      if (b) b.textContent = s.hidden ? "Göster" : "Gizle";
    });
  }, [layout.sections]);

  const move = useCallback((id: string, to: number) => update((l) => {
    const arr = [...l.sections];
    const from = arr.findIndex((s) => s.id === id);
    if (from < 0) return l;
    const [x] = arr.splice(from, 1);
    arr.splice(Math.max(0, Math.min(arr.length, to)), 0, x);
    return { ...l, sections: arr };
  }), [update]);

  // Metin düzenleme.
  const startEdit = useCallback((el: HTMLElement) => {
    if (el.isContentEditable) return;
    const k = el.dataset.ek!, before = el.dataset.raw ?? "";
    el.textContent = before;
    el.contentEditable = "plaintext-only";
    if (!el.isContentEditable) el.contentEditable = "true";
    el.focus();
    const r = document.createRange(); r.selectNodeContents(el);
    const sel = getSelection(); sel?.removeAllRanges(); sel?.addRange(r);
    const finish = (save: boolean) => {
      el.removeEventListener("keydown", onKey); el.removeEventListener("blur", onBlur);
      el.contentEditable = "false"; el.removeAttribute("contenteditable");
      const def = el.dataset.def ?? "";
      let v = save ? (el.textContent ?? "").trim().replace(/\s+/g, " ") : before;
      if (!v) v = def;
      const max = Number(el.dataset.max ?? 0) || 300;
      if (v.length > max) v = v.slice(0, max);
      document.querySelectorAll<HTMLElement>(`[data-ek="${k}"]`).forEach((x) => { x.dataset.raw = v; x.innerHTML = richHtml(v); });
      if (v !== before) update((l) => {
        const texts = { ...l.texts };
        if (v === def) delete texts[k]; else texts[k] = v;
        return { ...l, texts };
      });
    };
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); el.blur(); }
      if (e.key === "Escape") { e.preventDefault(); finish(false); }
    };
    const onBlur = () => finish(true);
    el.addEventListener("keydown", onKey);
    el.addEventListener("blur", onBlur);
  }, [update]);

  // Tıklama, gönderim ve sürükle-bırak dinleyicileri (belge düzeyinde, yakalama aşamasında).
  useEffect(() => {
    const main = document.getElementById("icerik");
    document.body.classList.add("hm-editing");
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest(".hm-editor, .hm-edmodal")) return;
      const imgBtn = t.closest<HTMLElement>("[data-eimg]");
      if (imgBtn) { e.preventDefault(); e.stopPropagation(); setPick({ key: imgBtn.dataset.eimg!, def: imgBtn.dataset.def ?? "" }); return; }
      const act = t.closest<HTMLElement>("[data-act]");
      if (act) {
        e.preventDefault(); e.stopPropagation();
        const id = act.closest<HTMLElement>("[data-sec]")!.dataset.sec!;
        const i = L.current.sections.findIndex((s) => s.id === id);
        if (act.dataset.act === "up") move(id, i - 1);
        else if (act.dataset.act === "down") move(id, i + 1);
        else update((l) => ({ ...l, sections: l.sections.map((s) => (s.id === id ? { ...s, hidden: !s.hidden } : s)) }));
        return;
      }
      const ek = t.closest<HTMLElement>("[data-ek]");
      if (ek) { e.preventDefault(); e.stopPropagation(); startEdit(ek); return; }
      // Düzenleme sırasında bağlantılar sayfadan çıkarmaz.
      if (main?.contains(t) && t.closest("a")) e.preventDefault();
    };
    const onSubmit = (e: Event) => { if (main?.contains(e.target as Node)) e.preventDefault(); };
    let dragId: string | null = null;
    const clearDrop = () => document.querySelectorAll(".is-drop-before, .is-drop-after").forEach((x) => x.classList.remove("is-drop-before", "is-drop-after"));
    const onDragStart = (e: DragEvent) => {
      const g = (e.target as HTMLElement).closest?.<HTMLElement>("[data-drag]");
      if (!g) return;
      dragId = g.dataset.drag!;
      e.dataTransfer?.setData("text/plain", dragId);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      g.closest("[data-sec]")?.classList.add("is-dragging");
    };
    const target = (e: DragEvent) => {
      const sec = (e.target as HTMLElement).closest?.<HTMLElement>("[data-sec]");
      if (!sec || !dragId || sec.dataset.sec === dragId) return null;
      const r = sec.getBoundingClientRect();
      return { sec, after: e.clientY > r.top + r.height / 2 };
    };
    const onDragOver = (e: DragEvent) => {
      const x = target(e);
      if (!x) return;
      e.preventDefault();
      clearDrop();
      x.sec.classList.add(x.after ? "is-drop-after" : "is-drop-before");
    };
    const onDrop = (e: DragEvent) => {
      const x = target(e);
      clearDrop();
      if (!x || !dragId) return;
      e.preventDefault();
      const arr = L.current.sections.filter((s) => s.id !== dragId);
      const idx = arr.findIndex((s) => s.id === x.sec.dataset.sec) + (x.after ? 1 : 0);
      move(dragId, idx);
    };
    const onDragEnd = () => { dragId = null; clearDrop(); document.querySelectorAll(".is-dragging").forEach((x) => x.classList.remove("is-dragging")); };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("dragstart", onDragStart);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("drop", onDrop);
    document.addEventListener("dragend", onDragEnd);
    return () => {
      document.body.classList.remove("hm-editing");
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("dragstart", onDragStart);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("dragend", onDragEnd);
    };
  }, [move, startEdit, update]);

  // Kaydedilmemiş değişiklik varken sayfadan çıkarken uyar.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  function setImage(key: string, src: string | null, def: string) {
    document.querySelectorAll<HTMLImageElement>(`img[data-ei="${key}"]`).forEach((x) => { x.src = src ?? def; });
    update((l) => {
      const images = { ...l.images };
      if (src) images[key] = src; else delete images[key];
      return { ...l, images };
    });
  }

  async function upload(file: File) {
    if (!pick) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setMsg({ ok: false, text: "Yalnızca JPEG, PNG veya WebP görsel yükleyin." }); return; }
    setBusy(true); setMsg(null);
    try {
      const image = await shrink(file);
      const res = await fetch("/api/admin/site-images", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) });
      const out = (await res.json().catch(() => ({}))) as { url?: string };
      if (!res.ok || !out.url) throw new Error();
      setImage(pick.key, out.url, pick.def);
      setPick(null);
    } catch {
      setMsg({ ok: false, text: "Görsel yüklenemedi. Daha küçük bir dosya deneyin." });
    } finally { setBusy(false); }
  }

  async function save(next: PageLayout = layout) {
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/admin/settings/${settingKey}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: "Kaydedilemedi. Metin uzunluklarını kontrol edin." }); return false; }
    setDirty(0); setMsg({ ok: true, text: settingKey === "profileLayout" ? "Yayınlandı. Tüm firma sayfalarına uygulandı." : "Yayınlandı. Ziyaretçiler yeni hâli görüyor." });
    return true;
  }

  async function resetAll() {
    if (!confirm(`Tüm metin, görsel ve bölüm değişiklikleri silinip varsayılan ${scope} düzenine dönülsün mü?`)) return;
    if (await save(defaults)) { setDirty(0); location.reload(); }
  }

  const hiddenCount = layout.sections.filter((s) => s.hidden).length;
  return (
    <>
      <div className="hm-editor" role="region" aria-label="Ön yüz düzenleyici">
        <div className="hm-editor__info">
          <b>Ön yüz düzenleme · {scope}</b>
          <small>Metne tıklayıp yazın · bölümleri ⠿ tutamacından sürükleyin · <i>*kelime*</i> vurgulu yazılır{hiddenCount ? ` · ${hiddenCount} bölüm gizli` : ""}</small>
        </div>
        {msg && <span role={msg.ok ? "status" : "alert"} className={`hm-editor__msg${msg.ok ? "" : " is-err"}`}>{msg.text}</span>}
        <div className="hm-editor__acts">
          <button type="button" onClick={() => void resetAll()} disabled={busy}>Varsayılana döndür</button>
          <button type="button" onClick={() => { if (!dirty || confirm("Kaydedilmemiş değişiklikler silinsin mi?")) { setDirty(0); location.reload(); } }} disabled={busy || !dirty}>Vazgeç</button>
          <a href="/admin/icerik">Yönetime dön</a>
          <button type="button" className="is-primary" onClick={() => void save()} disabled={busy || !dirty}>{busy ? "Kaydediliyor…" : dirty ? "Kaydet ve yayınla" : "Kaydedildi"}</button>
        </div>
      </div>
      {pick && (
        <div className="hm-edmodal" role="dialog" aria-modal="true" aria-label="Görseli değiştir" onClick={(e) => { if (e.target === e.currentTarget) setPick(null); }}>
          <div className="hm-edmodal__box">
            <h2>Görseli değiştir</h2>
            <p>JPEG, PNG veya WebP. Büyük görseller yüklenmeden önce otomatik küçültülür (en fazla {MAX_SIDE} px).</p>
            <label className="hm-edmodal__file">
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
              <span>{busy ? "Yükleniyor…" : "Bilgisayardan görsel seçin"}</span>
            </label>
            <div className="hm-edmodal__acts">
              {layout.images[pick.key] && pick.def && <button type="button" onClick={() => { setImage(pick.key, null, pick.def); setPick(null); }}>Varsayılan görsele dön</button>}
              <button type="button" onClick={() => setPick(null)}>Kapat</button>
            </div>
            {msg && !msg.ok && <p role="alert" className="hm-editor__msg is-err">{msg.text}</p>}
          </div>
        </div>
      )}
    </>
  );
}
