"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { TemplateRow } from "@/lib/venue-contracts";
import { BLOCK_TYPES, DOC_TYPES, VARIABLES, blockLabel, newBlockId, renderDoc, sampleSnapshot, type Block, type BlockType, type Layout } from "@/lib/contract-layout";
import { ContractDocView } from "@/components/contract/ContractDocView";
import { EVENT_TYPES } from "@/lib/venue-quote";

type Lib = Array<{ id: string | null; category: string; title: string; body: string }>;
const EDITABLE: BlockType[] = ["heading", "text", "clause"];

// Görsel şablon düzenleyici: başlık, açıklama, bloklar (madde, metin, tablolar, imza alanı), sıralama, değişken ekleme,
// madde kütüphanesi, canlı önizleme ve PDF önizleme. "Kaydet" taslak tutar; "Yayınla" yeni sürüm açar.
export function TemplateEditor({ tenantId, tpl, library, business, footer }: { tenantId: string; tpl: TemplateRow; library: Lib; business: { name: string; address: string; phone: string; logo: string | null }; footer: string }) {
  const router = useRouter();
  const api = `/api/tenants/${tenantId}/venue/contract-templates/${tpl.id}`;
  const [layout, setLayout] = useState<Layout>(tpl.layout);
  const [eventType, setEventType] = useState<string>(tpl.eventType ?? "");
  const [isDefault, setIsDefault] = useState(tpl.isDefault);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [libOpen, setLibOpen] = useState(false);
  const [libQ, setLibQ] = useState("");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [tab, setTab] = useState<"duzen" | "onizleme">("duzen");
  const areas = useRef(new Map<string, HTMLTextAreaElement | HTMLInputElement>());
  const doc = useMemo(() => renderDoc(layout, sampleSnapshot(business)), [layout, business]);

  const set = (l: Layout) => { setLayout(l); setDirty(true); };
  const upd = (id: string, patch: Partial<Block>) => set({ ...layout, blocks: layout.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= layout.blocks.length) return; const bs = [...layout.blocks]; [bs[i], bs[j]] = [bs[j], bs[i]]; set({ ...layout, blocks: bs }); };
  const remove = (id: string) => set({ ...layout, blocks: layout.blocks.filter((b) => b.id !== id) });
  const insertAfterFocus = (b: Block) => {
    const at = focusId ? layout.blocks.findIndex((x) => x.id === focusId) : -1;
    const sigAt = layout.blocks.findIndex((x) => x.type === "signatures");
    const pos = at >= 0 ? at + 1 : sigAt >= 0 ? sigAt : layout.blocks.length;
    const bs = [...layout.blocks]; bs.splice(pos, 0, b); set({ ...layout, blocks: bs }); setFocusId(b.id);
  };
  const add = (type: BlockType) => insertAfterFocus({ id: newBlockId(), type, ...(type === "clause" ? { title: "Yeni madde", text: "" } : type === "text" ? { text: "" } : type === "heading" ? { text: "Bölüm başlığı" } : {}) });
  function insertVar(key: string) {
    if (!focusId) { setMsg({ ok: false, text: "Önce değişkeni eklemek istediğiniz metin alanına tıklayın." }); return; }
    const el = areas.current.get(focusId);
    const b = layout.blocks.find((x) => x.id === focusId);
    if (!el || !b) return;
    const field = el.dataset.field as "text" | "title";
    const cur = String(b[field] ?? "");
    const s = el.selectionStart ?? cur.length, e = el.selectionEnd ?? cur.length;
    const token = `{{${key}}}`;
    upd(focusId, { [field]: cur.slice(0, s) + token + cur.slice(e) });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + token.length, s + token.length); });
  }

  async function save(publish: boolean) {
    setBusy(true); setMsg(null);
    const r = await fetch(api, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ layout, eventType: eventType || null, publish, isDefault }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: "Kaydedilemedi. Başlığın en az 2 karakter olduğundan emin olun." }); return; }
    const d = (await r.json()) as { version: number };
    setDirty(false);
    setMsg({ ok: true, text: publish ? `Sürüm ${d.version} yayınlandı. Yeni sözleşmeler bu sürümü kullanır; mevcut sözleşmeler etkilenmez.` : "Taslak kaydedildi (yayınlanmadı)." });
    router.refresh();
  }
  async function pdfPreview() {
    setBusy(true);
    const r = await fetch(`/api/tenants/${tenantId}/venue/contract-templates/preview`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ layout }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: "PDF önizlemesi oluşturulamadı." }); return; }
    window.open(URL.createObjectURL(await r.blob()), "_blank", "noopener");
  }

  const libList = library.filter((c) => !libQ.trim() || `${c.title} ${c.body} ${c.category}`.toLocaleLowerCase("tr-TR").includes(libQ.trim().toLocaleLowerCase("tr-TR")));
  const cats = [...new Set(libList.map((c) => c.category))];

  return (
    <div className="cte">
      <header className="cte-bar">
        <div>
          <Link href={`/panel/${tenantId}/sablonlarim`} className="ctd-back">← Şablonlarım</Link>
          <h1>{layout.title || "Şablon"}</h1>
          <p className="ca-muted">Yayınlanan sürüm {tpl.version || "yok"}{dirty ? " · kaydedilmemiş değişiklik" : tpl.dirty ? " · yayınlanmamış değişiklik" : ""}</p>
        </div>
        <div className="cte-bar__acts">
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={pdfPreview}>PDF önizleme</button>
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => save(false)}>Taslak kaydet</button>
          <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => save(true)}>Yayınla (sürüm {tpl.version + 1})</button>
        </div>
      </header>
      {msg && <p role="status" className={msg.ok ? "rv-msg is-ok" : "rv-msg"}>{msg.text}</p>}
      <div className="cte-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "duzen"} onClick={() => setTab("duzen")}>Düzenle</button>
        <button type="button" role="tab" aria-selected={tab === "onizleme"} onClick={() => setTab("onizleme")}>Önizleme</button>
      </div>

      <div className={`cte-grid is-${tab}`}>
        <div className="cte-edit">
          <section className="dr-sec">
            <h2 className="dr-sec__title">Belge</h2>
            <label className="ap-field">Sözleşme başlığı<input className="ap-input" value={layout.title} maxLength={160} onChange={(e) => set({ ...layout, title: e.target.value })} /></label>
            <label className="ap-field">Açıklama (başlık altı)<input className="ap-input" data-field="description" value={layout.description} maxLength={300} onChange={(e) => set({ ...layout, description: e.target.value })} /></label>
            <div className="rv-grid">
              <label className="ap-field">Belge türü<select className="ap-input" value={layout.docType ?? "sozlesme"} onChange={(e) => set({ ...layout, docType: e.target.value as Layout["docType"] })}>
                {DOC_TYPES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
              </select></label>
              <label className="ap-field">Organizasyon türü<select className="ap-input" value={eventType} onChange={(e) => { setEventType(e.target.value); setDirty(true); }}>
                <option value="">Tümü</option>{EVENT_TYPES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select></label>
              <label className="ctr-check"><input type="checkbox" checked={isDefault} onChange={(e) => { setIsDefault(e.target.checked); setDirty(true); }} /> Bu tür için varsayılan şablon</label>
              <label className="ctr-check"><input type="checkbox" checked={layout.showLogo} onChange={(e) => set({ ...layout, showLogo: e.target.checked })} /> Logo</label>
              <label className="ctr-check"><input type="checkbox" checked={layout.showBusiness} onChange={(e) => set({ ...layout, showBusiness: e.target.checked })} /> Firma adı ve iletişim</label>
            </div>
            <p className="rv-hint">Logo, üst ve alt bilgi, sayfa numarası <Link href={`/panel/${tenantId}/sozlesme-ayarlari`}>Sözleşme ayarları</Link> sayfasından yönetilir.</p>
          </section>

          <section className="dr-sec cte-vars">
            <h2 className="dr-sec__title">Değişkenler <span className="dr-sec__meta">Metne tıklayın, sonra değişkeni seçin</span></h2>
            <div className="cte-chips">{VARIABLES.map((v) => <button key={v.key} type="button" className="cte-chip" title={`{{${v.key}}}`} onClick={() => insertVar(v.key)}>{v.label}</button>)}</div>
          </section>

          <section className="dr-sec">
            <h2 className="dr-sec__title">İçerik <span className="dr-sec__meta">{layout.blocks.length} blok</span></h2>
            <ol className="cte-blocks">
              {layout.blocks.map((b, i) => (
                <li key={b.id} className={`cte-block${focusId === b.id ? " is-focus" : ""}`} onFocus={() => setFocusId(b.id)} onClick={() => setFocusId(b.id)}>
                  <div className="cte-block__head">
                    <span className="cte-type">{blockLabel(b.type)}</span>
                    <span className="cte-block__acts">
                      <button type="button" className="ap-icon-btn" aria-label="Yukarı taşı" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                      <button type="button" className="ap-icon-btn" aria-label="Aşağı taşı" disabled={i === layout.blocks.length - 1} onClick={() => move(i, 1)}>↓</button>
                      <button type="button" className="ap-icon-btn" aria-label="Bloğu sil" onClick={() => remove(b.id)}>✕</button>
                    </span>
                  </div>
                  {b.type === "clause" && <input className="ap-input" data-field="title" ref={(el) => { if (el) areas.current.set(b.id, el); }} value={b.title ?? ""} maxLength={160} placeholder="Madde başlığı" onChange={(e) => upd(b.id, { title: e.target.value })} onFocus={() => setFocusId(b.id)} />}
                  {EDITABLE.includes(b.type) && b.type !== "heading" && (
                    <textarea className="ap-input cte-text" data-field="text" ref={(el) => { if (el) areas.current.set(b.id, el); }} value={b.text ?? ""} maxLength={5000} rows={Math.min(10, Math.max(3, Math.ceil((b.text ?? "").length / 90)))}
                      placeholder="Metin" onChange={(e) => upd(b.id, { text: e.target.value })} onFocus={() => setFocusId(b.id)} />
                  )}
                  {b.type === "heading" && <input className="ap-input" data-field="text" ref={(el) => { if (el) areas.current.set(b.id, el); }} value={b.text ?? ""} maxLength={160} onChange={(e) => upd(b.id, { text: e.target.value })} onFocus={() => setFocusId(b.id)} />}
                  {["parties", "event_table", "menu_table", "payment_table"].includes(b.type) && (
                    <label className="ap-field">Tablo başlığı<input className="ap-input" value={b.title ?? ""} maxLength={160} placeholder={blockLabel(b.type)} onChange={(e) => upd(b.id, { title: e.target.value })} /></label>
                  )}
                  {["parties", "event_table", "menu_table", "payment_table", "signatures", "page_break"].includes(b.type) && <p className="rv-hint">{BLOCK_TYPES.find((x) => x.type === b.type)?.hint} · sözleşme oluşturulurken otomatik doldurulur.</p>}
                </li>
              ))}
            </ol>
            <div className="cte-add">
              <span className="ca-muted">Ekle:</span>
              {BLOCK_TYPES.map((t) => <button key={t.type} type="button" className="btn btn--ghost btn--sm" title={t.hint} onClick={() => add(t.type)}>+ {t.label}</button>)}
              <button type="button" className="btn btn--primary btn--sm" onClick={() => setLibOpen(true)}>Madde kütüphanesi</button>
            </div>
          </section>
        </div>
        <div className="cte-preview">
          <p className="cte-preview__note">Canlı önizleme · örnek verilerle</p>
          <div className="ctd-paper"><ContractDocView doc={doc} footer={footer} /></div>
        </div>
      </div>

      {libOpen && (
        <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setLibOpen(false); }}>
          <div className="dr" role="dialog" aria-modal="true" aria-label="Madde kütüphanesi">
            <header className="dr-head"><div><p className="dr-eyebrow"><span>Kütüphane</span></p><h2>Hazır maddeler</h2><p className="dr-desc">Seçtiğiniz madde, seçili bloğun altına eklenir. <Link href={`/panel/${tenantId}/sozlesme-ayarlari#maddeler`}>Kendi maddelerinizi ayarlardan ekleyin.</Link></p></div>
              <button type="button" className="ap-icon-btn" aria-label="Kapat" onClick={() => setLibOpen(false)}>✕</button></header>
            <div className="dr-body"><div className="dr-form">
              <input className="ap-input" value={libQ} onChange={(e) => setLibQ(e.target.value)} placeholder="Maddelerde ara" aria-label="Maddelerde ara" />
              {cats.map((cat) => (
                <section key={cat} className="dr-sec"><h3 className="dr-sec__title">{cat}</h3>
                  {libList.filter((c) => c.category === cat).map((c, i) => (
                    <div key={`${c.title}-${i}`} className="cte-lib">
                      <div><b>{c.title}</b><p>{c.body}</p></div>
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => { insertAfterFocus({ id: newBlockId(), type: "clause", title: c.title, text: c.body }); setLibOpen(false); setMsg({ ok: true, text: `"${c.title}" eklendi.` }); }}>Ekle</button>
                    </div>
                  ))}
                </section>
              ))}
            </div></div>
          </div>
        </div>
      )}
    </div>
  );
}
