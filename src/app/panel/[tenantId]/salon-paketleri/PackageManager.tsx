"use client";

import { useMemo, useState } from "react";
import type { MenuItem, VenuePackage, VenueSettings } from "@/lib/venue-booking";

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const SUGGESTED = ["Başlangıç", "Ara sıcak", "Ana yemek", "Garnitür", "Tatlı", "Kokteyl", "İçecek", "Pasta"];

// Paket ve menü: ödeme seçenekleri, kategorili menü kalemleri ve paketler (salon ücreti + kişi başı fiyat + varsayılan kalemler).
export function PackageManager({ tenantId, initialMenu, initialPackages, initialSettings, canEdit }: {
  tenantId: string; initialMenu: MenuItem[]; initialPackages: VenuePackage[]; initialSettings: VenueSettings; canEdit: boolean;
}) {
  const base = `/api/tenants/${tenantId}/venue`;
  const [menu, setMenu] = useState(initialMenu);
  const [packages, setPackages] = useState(initialPackages);
  const [settings, setSettings] = useState({ pesinPct: String(initialSettings.pesinPct), depositPct: String(initialSettings.depositPct) });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<VenuePackage | "new" | null>(null);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true); setMsg(null);
    const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
    setBusy(false);
    return r.ok;
  }
  async function reload() {
    const [m, p] = await Promise.all([fetch(`${base}/menu`, { cache: "no-store" }), fetch(`${base}/packages`, { cache: "no-store" })]);
    if (m.ok) setMenu(((await m.json()) as { items: MenuItem[] }).items);
    if (p.ok) setPackages(((await p.json()) as { items: VenuePackage[] }).items);
  }

  const cats = useMemo(() => {
    const m = new Map<string, MenuItem[]>();
    for (const it of menu) m.set(it.category, [...(m.get(it.category) ?? []), it]);
    return [...m.entries()];
  }, [menu]);
  const catNames = [...new Set([...cats.map(([c]) => c), ...SUGGESTED])];

  async function addItem(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const ok = await call(`${base}/menu`, "POST", { category: f.get("category"), name: f.get("name"), extraPpTl: f.get("extraPpTl") || 0 });
    if (!ok) { setMsg({ ok: false, text: "Kalem eklenemedi. Kategori ve adı kontrol edin." }); return; }
    (form.elements.namedItem("name") as HTMLInputElement).value = "";
    (form.elements.namedItem("extraPpTl") as HTMLInputElement).value = "";
    (form.elements.namedItem("name") as HTMLInputElement).focus();
    await reload();
  }
  async function patchItem(id: string, body: Record<string, unknown>) {
    if (!(await call(`${base}/menu/${id}`, "PATCH", body))) setMsg({ ok: false, text: "Kalem güncellenemedi." });
    await reload();
  }
  async function delItem(it: MenuItem) {
    if (!window.confirm(`"${it.name}" menüden silinsin mi? Eski rezervasyonlardaki kayıt korunur.`)) return;
    if (!(await call(`${base}/menu/${it.id}`, "DELETE"))) setMsg({ ok: false, text: "Kalem silinemedi." });
    await reload();
  }
  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const ok = await call(`${base}/settings`, "PUT", { pesinPct: settings.pesinPct, depositPct: settings.depositPct });
    setMsg(ok ? { ok: true, text: "Ödeme seçenekleri kaydedildi." } : { ok: false, text: "Oranları kontrol edin (peşin 0–50, kapora 0–100)." });
  }

  return (
    <div className="vp">
      {msg && <p role="status" className={msg.ok ? "rv-msg is-ok" : "rv-msg"}>{msg.text}</p>}

      <section className="dr-sec">
        <h2 className="dr-sec__title">Paketler <span className="dr-sec__meta">{packages.length} paket</span></h2>
        <p className="rv-hint">Paket; salon ücreti, kişi başı menü fiyatı ve varsayılan menü kalemlerinden oluşur. Rezervasyonda paket seçilince bunlar otomatik gelir.</p>
        <div className="vp-packs">
          {packages.map((p) => (
            <article key={p.id} className={`vp-pack${p.active ? "" : " is-off"}`}>
              <header><strong>{p.name}</strong>{!p.active && <span className="rv-tag">Kapalı</span>}</header>
              <dl className="rv-price">
                <dt>Salon ücreti</dt><dd>{TL(p.hallFeeTl)}</dd>
                <dt>Kişi başı menü</dt><dd>{TL(p.ppPriceTl)}</dd>
                <dt>Menü kalemi</dt><dd>{p.itemIds.length}</dd>
              </dl>
              {p.description && <p className="rv-hint">{p.description}</p>}
              {canEdit && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(p)}>Düzenle</button>}
            </article>
          ))}
          {canEdit && <button type="button" className="vp-new" onClick={() => setEditing("new")}>+ Yeni paket</button>}
        </div>
      </section>

      <section className="dr-sec">
        <h2 className="dr-sec__title">Menü kalemleri <span className="dr-sec__meta">{menu.length} kalem</span></h2>
        {canEdit && (
          <form className="vp-add" onSubmit={addItem}>
            <label className="ap-field">Kategori<input className="ap-input" name="category" list="vp-cats" required maxLength={60} placeholder="Ana yemek" /></label>
            <datalist id="vp-cats">{catNames.map((c) => <option key={c} value={c} />)}</datalist>
            <label className="ap-field">Kalem adı<input className="ap-input" name="name" required maxLength={120} placeholder="Izgara köfte" /></label>
            <label className="ap-field">Ek ücret / kişi<input className="ap-input" name="extraPpTl" inputMode="decimal" placeholder="0" /></label>
            <button type="submit" className="btn btn--primary" disabled={busy}>Ekle</button>
          </form>
        )}
        <p className="rv-hint">Ek ücret, kalem paket dışında eklenirse kişi başı uygulanır. Paket kalemi yerine ikame edildiğinde fiyat değişmez.</p>
        {cats.length === 0 && <p className="rv-hint">Henüz kalem yok.</p>}
        <div className="vp-cats">
          {cats.map(([cat, list]) => (
            <div key={cat} className="vp-cat">
              <h3>{cat} <small>{list.length}</small></h3>
              <ul>
                {list.map((it) => (
                  <li key={it.id} className={it.active ? "" : "is-off"}>
                    <span className="vp-cat__name">{it.name}</span>
                    {canEdit ? (
                      <input className="ap-input vp-price" defaultValue={it.extraPpTl || ""} placeholder="0" inputMode="decimal" aria-label={`${it.name} kişi başı ek ücret`}
                        onBlur={(e) => { const v = Number(e.target.value.replace(",", ".") || 0); if (v !== it.extraPpTl) patchItem(it.id, { extraPpTl: v }); }} />
                    ) : <small>{it.extraPpTl ? `+${TL(it.extraPpTl)}` : "—"}</small>}
                    {canEdit && <>
                      <button type="button" className="rv-link" onClick={() => patchItem(it.id, { active: !it.active })}>{it.active ? "Kapat" : "Aç"}</button>
                      <button type="button" className="ap-icon-btn" aria-label={`${it.name} sil`} onClick={() => delItem(it)}>✕</button>
                    </>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="dr-sec">
        <h2 className="dr-sec__title">Ödeme seçenekleri</h2>
        <form className="vp-add" onSubmit={saveSettings}>
          <label className="ap-field">Peşin ödeme indirimi (%)<input className="ap-input" value={settings.pesinPct} onChange={(e) => setSettings({ ...settings, pesinPct: e.target.value })} inputMode="decimal" disabled={!canEdit} /></label>
          <label className="ap-field">Kaporalıda ön ödeme (%)<input className="ap-input" value={settings.depositPct} onChange={(e) => setSettings({ ...settings, depositPct: e.target.value })} inputMode="decimal" disabled={!canEdit} /></label>
          {canEdit && <button type="submit" className="btn btn--primary" disabled={busy}>Kaydet</button>}
        </form>
        <p className="rv-hint">Rezervasyon ekranında iki seçenek yan yana gösterilir: peşin (indirimli, tamamı ödemede) ve kaporalı (ön ödeme + kalan taksitle).</p>
      </section>

      {editing && <PackageDrawer base={base} item={editing === "new" ? null : editing} menu={menu} onClose={async (changed) => { setEditing(null); if (changed) { await reload(); setMsg({ ok: true, text: "Paket kaydedildi." }); } }} />}
    </div>
  );
}

function PackageDrawer({ base, item, menu, onClose }: { base: string; item: VenuePackage | null; menu: MenuItem[]; onClose: (changed: boolean) => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [hall, setHall] = useState(item?.hallFeeTl ? String(item.hallFeeTl) : "");
  const [pp, setPp] = useState(item?.ppPriceTl ? String(item.ppPriceTl) : "");
  const [desc, setDesc] = useState(item?.description ?? "");
  const [active, setActive] = useState(item?.active ?? true);
  const [ids, setIds] = useState<string[]>(item?.itemIds ?? []);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cats = useMemo(() => {
    const m = new Map<string, MenuItem[]>();
    for (const it of menu) if (it.active || ids.includes(it.id)) m.set(it.category, [...(m.get(it.category) ?? []), it]);
    return [...m.entries()];
  }, [menu, ids]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const body = { name, hallFeeTl: hall || 0, ppPriceTl: pp || 0, description: desc, active, itemIds: ids };
    const r = await fetch(item ? `${base}/packages/${item.id}` : `${base}/packages`, { method: item ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setErr("Kaydedilemedi. Paket adını ve tutarları kontrol edin."); return; }
    onClose(true);
  }
  async function remove() {
    if (!item || !window.confirm(`"${item.name}" paketi silinsin mi? Eski rezervasyonlarda paket adı korunur.`)) return;
    const r = await fetch(`${base}/packages/${item.id}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: "{}" });
    if (r.ok) onClose(true); else setErr("Silinemedi.");
  }

  return (
    <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(false); }}>
      <div className="dr" role="dialog" aria-modal="true" aria-label={item ? "Paketi düzenle" : "Yeni paket"}>
        <header className="dr-head">
          <div><p className="dr-eyebrow"><span>Paket</span></p><h2>{item ? item.name : "Yeni paket"}</h2></div>
          <button type="button" className="ap-icon-btn" aria-label="Kapat" onClick={() => onClose(false)}>✕</button>
        </header>
        <div className="dr-body">
          <form id="vp-form" className="dr-form" onSubmit={save}>
            <section className="dr-sec">
              <label className="ap-field">Paket adı<input className="ap-input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} placeholder="Altın paket" /></label>
              <div className="dr-grid">
                <label className="ap-field">Salon ücreti (TL)<input className="ap-input" value={hall} onChange={(e) => setHall(e.target.value)} inputMode="decimal" placeholder="0" /></label>
                <label className="ap-field">Kişi başı menü (TL)<input className="ap-input" value={pp} onChange={(e) => setPp(e.target.value)} inputMode="decimal" placeholder="0" /></label>
              </div>
              <label className="ap-field">Açıklama<input className="ap-input" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} placeholder="İçerik özeti" /></label>
              <label className="sf-perm"><span><strong>Satışta</strong><small>Kapalı paket yeni rezervasyonda seçilemez.</small></span>
                <span className="sv-switch"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /><span aria-hidden="true" /></span></label>
            </section>
            <section className="dr-sec">
              <h3 className="dr-sec__title">Paketteki menü kalemleri <span className="dr-sec__meta">{ids.length} seçili</span></h3>
              {cats.length === 0 && <p className="rv-hint">Önce menü kalemi ekleyin.</p>}
              {cats.map(([cat, list]) => (
                <div key={cat} className="vp-pick">
                  <strong>{cat}</strong>
                  <div className="dr-chips">
                    {list.map((it) => (
                      <label key={it.id} className={`dr-chip${ids.includes(it.id) ? " is-on" : ""}`}>
                        <input type="checkbox" checked={ids.includes(it.id)} onChange={() => setIds(ids.includes(it.id) ? ids.filter((x) => x !== it.id) : [...ids, it.id])} />{it.name}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </section>
            {err && <p role="alert" className="rv-msg">{err}</p>}
          </form>
          <footer className="dr-foot">
            {item && <button type="button" className="btn btn--ghost rv-danger" onClick={remove}>Sil</button>}
            <span className="dr-foot__sum">{ids.length} kalem</span>
            <button type="button" className="btn btn--ghost" onClick={() => onClose(false)}>İptal</button>
            <button type="submit" form="vp-form" className="btn btn--primary" disabled={busy}>Kaydet</button>
          </footer>
        </div>
      </div>
    </div>
  );
}
