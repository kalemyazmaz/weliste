"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CONTRACT_FIELDS } from "@/lib/contract-fields";

interface Template { id: string; title: string; body: string; updatedAt: string }

// Şablon listesi ve düzenleyici. {alan} işaretleri müşteri sözleşmesi oluşturulurken doldurulur.
export function TemplateEditor({ tenantId, initial }: { tenantId: string; initial: Template[] }) {
  const router = useRouter();
  const [list, setList] = useState(initial);
  const [sel, setSel] = useState<string | "new">(initial[0]?.id ?? "new");
  const current = list.find((t) => t.id === sel);
  const [title, setTitle] = useState(current?.title ?? "");
  const [body, setBody] = useState(current?.body ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const api = `/api/tenants/${tenantId}/contract-templates`;

  function pick(id: string | "new") {
    setSel(id); setMsg(null);
    const t = list.find((x) => x.id === id);
    setTitle(t?.title ?? ""); setBody(t?.body ?? "");
  }

  function insert(key: string) {
    const el = area.current;
    const token = `{${key}}`;
    if (!el) { setBody((b) => b + token); return; }
    const { selectionStart: a, selectionEnd: b } = el;
    const next = body.slice(0, a) + token + body.slice(b);
    setBody(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + token.length, a + token.length); });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await fetch(sel === "new" ? api : `${api}/${sel}`, { method: sel === "new" ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, body }) });
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: "Kaydedilemedi. Başlık en az 2 karakter, metin boş olmamalı." }); return; }
    const id = sel === "new" ? ((await res.json()) as { id: string }).id : sel;
    const now = new Date().toISOString();
    setList((l) => (sel === "new" ? [...l, { id, title, body, updatedAt: now }] : l.map((t) => (t.id === id ? { ...t, title, body, updatedAt: now } : t))));
    setSel(id);
    setMsg({ ok: true, text: "Şablon kaydedildi." });
    router.refresh();
  }

  async function remove() {
    if (sel === "new" || !window.confirm("Bu şablon silinsin mi? Bu şablondan oluşturulmuş sözleşmeler korunur.")) return;
    setBusy(true);
    const res = await fetch(`${api}/${sel}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: "Silinemedi." }); return; }
    const rest = list.filter((t) => t.id !== sel);
    setList(rest);
    pick(rest[0]?.id ?? "new");
  }

  return (
    <div className="te">
      <aside className="te-list" aria-label="Şablonlar">
        {list.map((t) => (
          <button key={t.id} type="button" className="te-item" aria-current={sel === t.id ? "true" : undefined} onClick={() => pick(t.id)}>{t.title}</button>
        ))}
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => pick("new")}>+ Yeni şablon</button>
      </aside>
      <form className="te-form" onSubmit={save}>
        <label className="ap-field">Şablon adı<input className="ap-input" value={title} maxLength={120} required onChange={(e) => setTitle(e.target.value)} /></label>
        <div className="te-fields">
          <span>Alan ekle (imlecin olduğu yere):</span>
          {CONTRACT_FIELDS.map((f) => <button key={f.key} type="button" className="te-chip" onClick={() => insert(f.key)} title={`{${f.key}}`}>{f.label}</button>)}
        </div>
        <label className="ap-field">Metin<textarea ref={area} className="ap-input ct-text te-text" value={body} maxLength={20000} required onChange={(e) => setBody(e.target.value)} /></label>
        <p className="ca-muted">Alanlar <code>{"{musteri_adi}"}</code> biçiminde yazılır. Müşteri sözleşmesi oluşturulurken müşteri, işletme ve sıradaki randevu bilgileriyle doldurulur; boş kalan alanlar noktalı çizgiyle bırakılır.</p>
        {msg && <p role="status" className={msg.ok ? "te-ok" : "ap-error"}>{msg.text}</p>}
        <div className="ap-actions">
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy ? "Kaydediliyor…" : "Şablonu kaydet"}</button>
          {sel !== "new" && <button type="button" className="btn btn--ghost btn--sm ap-danger" disabled={busy} onClick={remove}>Sil</button>}
        </div>
      </form>
    </div>
  );
}
