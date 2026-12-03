"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PRESETS } from "@/lib/contract-layout";
import { eventTypeLabel } from "@/lib/venue-quote";

type T = { id: string; title: string; eventType: string | null; status: "taslak" | "aktif" | "arsiv"; isDefault: boolean; version: number; updatedAt: string; dirty: boolean; used: number };

export function TemplateList({ tenantId, items }: { tenantId: string; items: T[] }) {
  const router = useRouter();
  const [preset, setPreset] = useState("dugun");
  const [err, setErr] = useState("");
  const api = `/api/tenants/${tenantId}/venue/contract-templates`;
  async function create(body: Record<string, unknown>) {
    setErr("");
    const r = await fetch(api, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = (await r.json().catch(() => ({}))) as { id?: string };
    if (!r.ok || !d.id) { setErr("Şablon oluşturulamadı (en fazla 30 şablon)."); return; }
    router.push(`/panel/${tenantId}/sablonlarim/${d.id}`);
  }
  async function archive(id: string, archived: boolean) {
    await fetch(`${api}/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived }) });
    router.refresh();
  }
  return (
    <div className="ctt">
      <section className="dr-sec">
        <h2 className="dr-sec__title">Yeni şablon</h2>
        <div className="ctt-new">
          <select className="ap-input" value={preset} onChange={(e) => setPreset(e.target.value)} aria-label="Hazır şablon">
            {PRESETS.map((p) => <option key={p.eventType} value={p.eventType}>{p.title}</option>)}
            <option value="bos">Boş şablon</option>
          </select>
          <button type="button" className="btn btn--primary" onClick={() => create(preset === "bos" ? {} : { preset })}>Oluştur</button>
        </div>
        <p className="ca-muted">Hazır şablonlar taraflar, organizasyon ve ödeme tablolarıyla birlikte standart maddelerle gelir; dilediğiniz gibi düzenleyebilirsiniz. Şablonlar yalnızca işletmenize aittir.</p>
        {err && <p role="alert" className="rv-msg">{err}</p>}
      </section>
      <div className="ctt-grid">
        {items.map((t) => (
          <article key={t.id} className={`ctt-card${t.status === "arsiv" ? " is-off" : ""}`}>
            <header>
              <strong>{t.title}</strong>
              <span className={`ctr-chip ctr-chip--${t.status === "aktif" ? "ok" : t.status === "taslak" ? "warn" : "muted"}`}>{t.status === "aktif" ? "Aktif" : t.status === "taslak" ? "Taslak" : "Arşiv"}</span>
            </header>
            <p className="ca-muted">{t.eventType ? eventTypeLabel(t.eventType) : "Tüm organizasyonlar"}{t.isDefault ? " · varsayılan" : ""}</p>
            <dl className="rv-price">
              <dt>Yayınlanan sürüm</dt><dd>{t.version || "—"}</dd>
              <dt>Kullanıldığı sözleşme</dt><dd>{t.used}</dd>
              <dt>Son düzenleme</dt><dd>{new Date(t.updatedAt).toLocaleDateString("tr-TR")}</dd>
            </dl>
            {t.dirty && t.version > 0 && <p className="rv-warn">● Yayınlanmamış değişiklik var</p>}
            <div className="ctt-card__acts">
              <Link className="btn btn--primary btn--sm" href={`/panel/${tenantId}/sablonlarim/${t.id}`}>Düzenle</Link>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => create({ copyOf: t.id })}>Kopyala</button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => archive(t.id, t.status !== "arsiv")}>{t.status === "arsiv" ? "Arşivden çıkar" : "Arşivle"}</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
