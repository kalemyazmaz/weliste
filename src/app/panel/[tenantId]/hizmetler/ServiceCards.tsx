"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { VENUE_MENUS, venueMenuLabel } from "@/lib/venue-catalog";

// Hizmetler & paketler (Stitch): paket kartları (etiket, satış anahtarı, kapsam maddeleri, fiyat, maliyet ve marj),
// düzenleme çekmecesi ve "yeni paket" kartı. Yalnızca sahip düzenler.

interface ServiceItem { id: string; name: string; priceTl: number; durationMin: number; guestCount: number | null; menu: string | null; features: string[]; costTl: number; tag: string; active: boolean }

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const dur = (m: number) => (m >= 60 ? `${+(m / 60).toFixed(1)} saat` : `${m} dk`);
const FIELD: Record<string, string> = { name: "ad", priceTl: "fiyat", durationMin: "süre", guestCount: "kişi sayısı", menu: "menü", features: "kapsam (en fazla 12 madde)", costTl: "maliyet", tag: "etiket (en fazla 30 karakter)" };

async function api(url: string, method: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as { fields?: string[] };
  if (res.status === 403) return "Bu işlem için yetkiniz yok.";
  return data.fields?.length ? `Kontrol edin: ${data.fields.map((f) => FIELD[f] ?? f).join(", ")}.` : "İşlem tamamlanamadı.";
}

const Svg = ({ d, size = 16 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

export function ServiceCards({ tenantId, services, isOwner, sector }: { tenantId: string; services: ServiceItem[]; isOwner: boolean; sector: string | null }) {
  const venue = sector === "dugun-salonu";
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ServiceItem | "new" | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"tumu" | "aktif" | "kapali">("tumu");
  const base = `/api/tenants/${tenantId}/services`;

  async function toggle(s: ServiceItem) {
    setError(null);
    const err = await api(`${base}/${s.id}`, "PATCH", { name: s.name, priceTl: s.priceTl, durationMin: s.durationMin, guestCount: s.guestCount, menu: s.menu, active: !s.active });
    if (err) setError(err); else router.refresh();
  }
  async function remove(s: ServiceItem) {
    if (!window.confirm(`"${s.name}" silinsin mi? Geçmiş randevular korunur. Yalnızca satıştan kaldırmak için anahtarı kapatabilirsiniz.`)) return;
    const err = await api(`${base}/${s.id}`, "DELETE", {});
    if (err) setError(err); else router.refresh();
  }

  const active = services.filter((s) => s.active);
  const withCost = active.filter((s) => s.costTl > 0 && s.priceTl > 0);
  const avgMargin = withCost.length ? Math.round((withCost.reduce((a, s) => a + (s.priceTl - s.costTl) / s.priceTl, 0) / withCost.length) * 100) : null;
  const shown = services.filter((s) => (filter === "tumu" || (filter === "aktif") === s.active) && (!q.trim() || `${s.name} ${s.tag} ${s.features.join(" ")}`.toLocaleLowerCase("tr-TR").includes(q.trim().toLocaleLowerCase("tr-TR"))));

  return (
    <div className="sv">
      <header className="ap-head">
        <div className="ap-head__text">
          <p className="ap-eyebrow"><span className="cr-tag">Hizmetler &amp; Paketler</span><i aria-hidden="true" />{active.length} paket satışta</p>
          <h1 className="ap-title">Hizmet ve Paket Yönetimi</h1>
          <p className="cr-desc">Paketlerinizin kapsamını, fiyatını ve kârlılığını yönetin. Satışta olmayan paketler müşteri sayfasında görünmez.</p>
        </div>
        {isOwner && <div className="ap-head__actions"><button type="button" className="btn btn--primary ap-new cr-new" onClick={() => setEditing("new")}><Svg d="M12 5v14M5 12h14" />Yeni paket oluştur</button></div>}
      </header>

      <section className="cr-kpis" aria-label="Özet">
        <div className="cr-kpi"><span className="cr-kpi__label">Satıştaki paketler</span><strong>{active.length}<small>/ {services.length}</small></strong><em className="cr-kpi__note">{services.length - active.length} paket kapalı</em></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Fiyat aralığı</span><strong>{active.length ? TL(Math.min(...active.map((s) => s.priceTl))) : "—"}</strong><em className="cr-kpi__note">{active.length ? `en yüksek ${TL(Math.max(...active.map((s) => s.priceTl)))}` : "Satışta paket yok"}</em></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Ortalama kâr marjı</span><strong>{avgMargin === null ? "—" : `%${avgMargin}`}</strong><em className="cr-kpi__note">{withCost.length ? `${withCost.length} pakette maliyet girildi` : "Maliyet girince hesaplanır"}</em></div>
      </section>

      <section className="cr-tool">
        <div className="cr-tool__row">
          <div className="cr-search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input className="ap-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Paket adı, etiket veya kapsam ara…" aria-label="Paket ara" />
          </div>
          <div className="ap-tabs" role="tablist" aria-label="Durum">
            {([["tumu", "Tümü"], ["aktif", "Satışta"], ["kapali", "Kapalı"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" className="ap-tab" aria-selected={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
        </div>
      </section>

      {error && <p role="alert" className="ap-error">{error}</p>}

      <div className="sv-grid">
        {shown.map((s) => {
          const margin = s.priceTl > 0 && s.costTl > 0 ? Math.round(((s.priceTl - s.costTl) / s.priceTl) * 100) : null;
          return (
            <article key={s.id} className={`sv-card${s.active ? "" : " is-off"}`}>
              <div className="sv-card__top">
                <span className="sv-tags">
                  {s.tag && <span className="sv-tag sv-tag--star">{s.tag}</span>}
                  <span className="sv-tag">{venue ? `${s.guestCount ?? "–"} kişi` : dur(s.durationMin)}</span>
                  {venue && <span className="sv-tag sv-tag--mint">{venueMenuLabel(s.menu) || "Menü yok"}</span>}
                </span>
                {isOwner && (
                  <label className="sv-switch" title={s.active ? "Satışta" : "Kapalı"}>
                    <input type="checkbox" checked={s.active} onChange={() => toggle(s)} aria-label={`${s.name} satışta`} />
                    <span aria-hidden="true" />
                  </label>
                )}
              </div>
              <h2 className="sv-name">{s.name}</h2>
              {s.features.length > 0 ? (
                <ul className="sv-feats">{s.features.map((f, i) => <li key={i}><Svg d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12l3 3 5-6" />{f}</li>)}</ul>
              ) : <p className="sv-empty">{isOwner ? "Kapsam eklenmemiş. Müşteriye neleri içerdiğini yazmak için Düzenle'ye basın." : "Kapsam bilgisi yok."}</p>}
              <div className="sv-foot">
                <div className="sv-price">
                  <strong>{s.priceTl > 0 ? TL(s.priceTl) : "Fiyat yok"}</strong>
                  {s.costTl > 0 && <small>Tahmini maliyet: {TL(s.costTl)}</small>}
                  {margin !== null && <span className={`sv-margin${margin < 30 ? " is-low" : ""}`}>Marj %{margin}<i aria-hidden="true"><b style={{ height: `${Math.max(15, Math.min(100, margin))}%` }} /></i></span>}
                </div>
                {isOwner && (
                  <div className="sv-acts">
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(s)}><Svg d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />Düzenle</button>
                    <button type="button" className="ap-icon-btn ap-icon-btn--box" onClick={() => remove(s)} aria-label={`${s.name} sil`} title="Sil"><Svg d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
        {isOwner && (
          <button type="button" className="sv-new" onClick={() => setEditing("new")}>
            <span aria-hidden="true"><Svg d="M12 5v14M5 12h14" size={22} /></span>
            <strong>Yeni paket oluştur</strong>
            <small>Süre, fiyat, maliyet ve kapsamı belirleyerek yeni bir hizmet paketi hazırlayın.</small>
          </button>
        )}
      </div>
      {shown.length === 0 && services.length > 0 && <p className="ca-muted">Bu filtreyle eşleşen paket yok.</p>}

      {editing && <ServiceDrawer key={editing === "new" ? "new" : editing.id} base={base} item={editing === "new" ? null : editing} venue={venue} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); router.refresh(); }} />}
    </div>
  );
}

function ServiceDrawer({ base, item, venue, onClose, onSaved }: { base: string; item: ServiceItem | null; venue: boolean; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [price, setPrice] = useState(String(item?.priceTl ?? ""));
  const [cost, setCost] = useState(String(item?.costTl || ""));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);
  const p = Number(price) || 0, c = Number(cost) || 0;
  const margin = p > 0 && c > 0 ? Math.round(((p - c) / p) * 100) : null;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      name: f.get("name"), priceTl: f.get("priceTl"), costTl: f.get("costTl"), tag: f.get("tag"), features: f.get("features"), active: f.get("active") === "on",
      ...(venue ? { guestCount: f.get("guestCount"), menu: f.get("menu") } : { durationMin: f.get("durationMin") }),
    };
    setBusy(true); setError(null);
    const err = await api(item ? `${base}/${item.id}` : base, item ? "PATCH" : "POST", body);
    setBusy(false);
    if (err) setError(err); else onSaved();
  }

  return (
    <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dr" role="dialog" aria-modal="true" aria-label={item ? "Paketi düzenle" : "Yeni paket"}>
        <header className="dr-head">
          <div><p className="dr-eyebrow"><span>Hizmet paketi</span></p><h2>{item ? "Paketi düzenle" : "Yeni paket oluştur"}</h2><p className="dr-desc">Müşteri sayfasında ad, süre ve fiyat görünür; maliyet yalnızca size gösterilir.</p></div>
          <button type="button" className="ap-icon-btn" onClick={onClose} aria-label="Kapat"><Svg d="M6 6l12 12M18 6 6 18" size={18} /></button>
        </header>
        <div className="dr-body">
          <form id="sv-form" className="dr-form" onSubmit={save}>
            <section className="dr-sec">
              <h3 className="dr-sec__title">Temel bilgiler</h3>
              <label className="ap-field">Paket adı<input className="ap-input" name="name" required minLength={2} maxLength={120} defaultValue={item?.name} placeholder="Örn. Düğün hikayesi ve drone" /></label>
              <div className="dr-grid">
                <label className="ap-field">Etiket (isteğe bağlı)<input className="ap-input" name="tag" maxLength={30} defaultValue={item?.tag} placeholder="Öne çıkan, VIP…" /></label>
                {venue ? (
                  <>
                    <label className="ap-field">Kişi sayısı<input className="ap-input" name="guestCount" type="number" min={1} max={5000} required defaultValue={item?.guestCount ?? ""} /></label>
                    <label className="ap-field">Menü<select className="ap-input" name="menu" required defaultValue={item?.menu ?? "etli"}>{VENUE_MENUS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label>
                  </>
                ) : <label className="ap-field">Süre (dakika)<input className="ap-input" name="durationMin" type="number" min={1} max={720} required defaultValue={item?.durationMin ?? 60} /></label>}
              </div>
            </section>
            <section className="dr-sec">
              <h3 className="dr-sec__title">Fiyat ve kârlılık</h3>
              <div className="dr-grid">
                <label className="ap-field">Satış fiyatı (TL)<input className="ap-input" name="priceTl" type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
                <label className="ap-field">Tahmini maliyet (TL)<input className="ap-input" name="costTl" type="number" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Ekip, ekipman, baskı…" /></label>
              </div>
              <p className="ca-muted">{margin === null ? "Maliyet girerseniz kâr marjı hesaplanır." : `Tahmini kâr: ${TL(p - c)} · marj %${margin}`}</p>
            </section>
            <section className="dr-sec">
              <h3 className="dr-sec__title">Paket kapsamı</h3>
              <label className="ap-field">Her satıra bir madde (en fazla 12)<textarea className="ap-input" name="features" rows={6} defaultValue={item?.features.join("\n")} placeholder={"Gelin alma ve gece sonu çekimi\n35×65 cm panoramik albüm\n300+ düzeltilmiş kare"} /></label>
              <label className="st-check"><input type="checkbox" name="active" defaultChecked={item?.active ?? true} /><span><strong>Satışta</strong><small>Kapalı paket müşteri sayfasında ve yeni randevuda görünmez.</small></span></label>
            </section>
            {error && <p role="alert" className="ap-error">{error}</p>}
          </form>
          <footer className="dr-foot">
            <span className="dr-foot__sum">{p > 0 ? TL(p) : ""}</span>
            <button type="button" className="btn btn--ghost" onClick={onClose}>İptal</button>
            <button type="submit" form="sv-form" className="btn btn--primary" disabled={busy}>{busy ? "Kaydediliyor…" : "Paketi kaydet"}</button>
          </footer>
        </div>
      </div>
    </div>
  );
}
