"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CustomerModal } from "./CustomerModal";
import type { CatalogItem } from "./CustomerAccount";
import { DATE_FMT, initial, phoneLabel } from "./format";
import { maskPhone } from "@/lib/phone-mask";

// Müşteri portföyü (Stitch "Müşteri Portföyü & CRM"): göstergeler, arama, sekmeler, liste/kart görünümü, sayfalama.

export interface CustomerCard {
  phone: string; name: string; email: string; photo: string | null; total: number; lastStartsAt: string | null; nextStartsAt: string | null;
  nextService: string | null; billedTl: number; paidTl: number; balanceTl: number; lifetimeTl: number; contract: "taslak" | "imzalandi" | null;
  eventDate: string | null; tags: string[];
}
export interface Summary { customers: number; activeContracts: number; signedContracts: number; balanceTl: number; withBalance: number; monthAppts: number; weekAppts: number }

type Tab = "tumu" | "yaklasan" | "bakiye" | "sozlesme" | "randevusuz";
const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const PAGE = 20;
const initials = (name: string) => {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return w.length >= 2 ? `${w[0][0]}${w[w.length - 1][0]}`.toLocaleUpperCase("tr-TR") : initial(name || "M");
};

function status(c: CustomerCard): { label: string; tone: "ok" | "teal" | "warn" | "muted" } {
  if (c.contract === "imzalandi") return { label: "Sözleşme imzalandı", tone: "teal" };
  if (c.balanceTl > 0 && c.nextStartsAt) return { label: "Ödeme bekleniyor", tone: "warn" };
  if (c.nextStartsAt) return { label: "Yaklaşan randevu", tone: "ok" };
  if (c.contract === "taslak") return { label: "Sözleşme taslak", tone: "warn" };
  if (c.balanceTl > 0) return { label: "Bakiyesi var", tone: "warn" };
  if (c.total > 0) return { label: "Tamamlandı", tone: "muted" };
  return { label: "Yeni kayıt", tone: "muted" };
}

export function CustomersView({ tenantId, customers, summary, staffNames, isOwner, notes, services, products, maskPhones = false }: {
  tenantId: string; customers: CustomerCard[]; summary: Summary; staffNames: Record<string, string>; isOwner: boolean; notes: boolean;
  services: CatalogItem[]; products: CatalogItem[] | null; maskPhones?: boolean;
}) {
  const phoneText = (p: string) => (maskPhones ? maskPhone(p) : phoneLabel(p));
  const router = useRouter();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("tumu");
  const [view, setView] = useState<"liste" | "kart">("liste");
  const [sort, setSort] = useState<"son" | "ad" | "bakiye">("son");
  const [page, setPage] = useState(1);
  const [openPhone, setOpenPhone] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Mobil "+" menüsünden gelen "yeni müşteri" isteği (?ekle=1&n=…).
  const sp = useSearchParams();
  const wantAdd = sp.get("ekle") === "1" ? sp.get("n") ?? "1" : null;
  useEffect(() => {
    if (!wantAdd) return;
    setAdding(true);
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".cr-add input[name=name]")?.focus());
  }, [wantAdd]);

  const counts: Record<Tab, number> = {
    tumu: customers.length,
    yaklasan: customers.filter((c) => c.nextStartsAt).length,
    bakiye: customers.filter((c) => c.balanceTl > 0).length,
    sozlesme: customers.filter((c) => c.contract).length,
    randevusuz: customers.filter((c) => c.total === 0).length,
  };
  const filtered = useMemo(() => {
    const s = q.trim().toLocaleLowerCase("tr-TR");
    const d = q.replace(/\D/g, "");
    const list = customers.filter((c) =>
      (tab === "tumu" || (tab === "yaklasan" && c.nextStartsAt) || (tab === "bakiye" && c.balanceTl > 0) || (tab === "sozlesme" && c.contract) || (tab === "randevusuz" && c.total === 0)) &&
      (!s || c.name.toLocaleLowerCase("tr-TR").includes(s) || c.email.toLocaleLowerCase("tr-TR").includes(s) || c.tags.some((t) => t.toLocaleLowerCase("tr-TR").includes(s.replace(/^#/, ""))) || (!maskPhones && d.length >= 3 && c.phone.includes(d))));
    const by = sort === "ad" ? (a: CustomerCard, b: CustomerCard) => a.name.localeCompare(b.name, "tr")
      : sort === "bakiye" ? (a: CustomerCard, b: CustomerCard) => b.balanceTl - a.balanceTl
      : (a: CustomerCard, b: CustomerCard) => (b.nextStartsAt ?? b.lastStartsAt ?? "").localeCompare(a.nextStartsAt ?? a.lastStartsAt ?? "");
    return [...list].sort(by);
  }, [q, tab, sort, customers]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const cur = Math.min(page, pages);
  const shown = filtered.slice((cur - 1) * PAGE, cur * PAGE);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/customers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: f.get("name"), phone: f.get("phone") }) });
    setBusy(false);
    if (!res.ok) { setError("Müşteri eklenemedi. Ad ve telefonu kontrol edin."); return; }
    setAdding(false);
    router.refresh();
  }

  const newAppt = (c: CustomerCard) => `/panel/${tenantId}/randevular?tel=${c.phone}&ad=${encodeURIComponent(c.name)}`;
  const Icon = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
  const I = {
    users: "M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM20 19v-1a4 4 0 0 0-3-3.9",
    doc: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6",
    wallet: "M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8H5a2 2 0 0 1-2-2zM16 14h2",
    cal: "M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
    msg: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
    plus: "M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM12 12v6M9 15h6",
    dl: "M12 3v12M7 10l5 5 5-5M5 21h14",
    add: "M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M16 11h6",
  };

  return (
    <div className="cr">
      <header className="ap-head">
        <div className="ap-head__text">
          <p className="ap-eyebrow"><span className="cr-tag">CRM &amp; Portföy</span><i aria-hidden="true" />{summary.customers} kayıtlı müşteri</p>
          <h1 className="ap-title">Müşteri Portföyü</h1>
          <p className="cr-desc">Müşterileriniz, yaklaşan randevuları, sözleşmeleri ve tahsilat durumu tek yerde.</p>
        </div>
        <div className="ap-head__actions">
          {isOwner && <a className="ap-sync" href={`/api/tenants/${tenantId}/reports/export?donem=3ay`} download><Icon d={I.dl} /><span>Excel dışa aktar</span></a>}
          <button type="button" className="btn btn--primary ap-new cr-new" onClick={() => setAdding((v) => !v)}><Icon d={I.add} />{adding ? "Vazgeç" : "Yeni müşteri ekle"}</button>
        </div>
      </header>

      <section className="cr-kpis" aria-label="Özet">
        <div className="cr-kpi"><span className="cr-kpi__label">Toplam müşteri<i><Icon d={I.users} /></i></span><strong>{summary.customers}<small>müşteri</small></strong><em className="cr-kpi__note">{counts.yaklasan} kişinin yaklaşan randevusu var</em></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Sözleşmeler<i className="is-blue"><Icon d={I.doc} /></i></span><strong>{summary.activeContracts}<small>sözleşme</small></strong><em className="cr-kpi__note">{summary.signedContracts} imzalandı</em></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Bekleyen tahsilat<i className="is-warn"><Icon d={I.wallet} /></i></span><strong className={summary.balanceTl > 0 ? "is-due" : ""}>{TL(summary.balanceTl)}<small>{summary.withBalance} müşteri</small></strong><em className="cr-kpi__note">Onaylı randevular ve satışların kalanı</em></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Bu ayki randevular<i><Icon d={I.cal} /></i></span><strong>{summary.monthAppts}<small>randevu</small></strong><em className="cr-kpi__note">{summary.weekAppts} tanesi bu hafta</em></div>
      </section>

      {adding && (
        <form onSubmit={add} className="cr-add">
          <label className="ap-field">Ad soyad<input className="ap-input" name="name" required minLength={2} /></label>
          <label className="ap-field">Telefon<input className="ap-input" name="phone" type="tel" required placeholder="05XX XXX XX XX" /></label>
          <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? "Ekleniyor…" : "Kaydet"}</button>
          {error && <p role="alert" className="ap-error">{error}</p>}
        </form>
      )}

      <section className="cr-tool">
        <div className="cr-tool__row">
          <div className="cr-search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input className="ap-input" type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Müşteri adı, telefon veya e-posta ara…" aria-label="Müşteri ara" />
          </div>
          <div className="ap-tabs" role="tablist" aria-label="Görünüm">
            <button type="button" role="tab" className="ap-tab" aria-selected={view === "liste"} onClick={() => setView("liste")}>Liste</button>
            <button type="button" role="tab" className="ap-tab" aria-selected={view === "kart"} onClick={() => setView("kart")}>Kartlar</button>
          </div>
          <select className="ap-input ap-pill" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sıralama">
            <option value="son">Tarihe göre</option>
            <option value="ad">Ada göre</option>
            <option value="bakiye">Bakiyeye göre</option>
          </select>
        </div>
        <nav className="cr-tabs" aria-label="Müşteri grupları">
          {([["tumu", "Tümü"], ["yaklasan", "Yaklaşan randevu"], ["bakiye", "Bakiyesi olan"], ["sozlesme", "Sözleşmeli"], ["randevusuz", "Randevusuz"]] as Array<[Tab, string]>).map(([k, l]) => (
            <button key={k} type="button" className="cr-tabs__btn" aria-pressed={tab === k} onClick={() => { setTab(k); setPage(1); }}>{l} ({counts[k]})</button>
          ))}
        </nav>
      </section>

      {filtered.length === 0 ? (
        <div className="cr-empty"><span className="db-empty__ico" aria-hidden="true"><Icon d={I.users} /></span><p>{customers.length === 0 ? "Henüz müşteri yok. İlk randevu alındığında ya da müşteri eklendiğinde burada görünür." : "Bu filtreyle eşleşen müşteri yok."}</p></div>
      ) : view === "liste" ? (
        <div className="cr-table" role="table" aria-label="Müşteriler">
          <div className="cr-thead" role="row">
            <span role="columnheader">Müşteri ve iletişim</span>
            <span role="columnheader">Sıradaki randevu</span>
            <span role="columnheader">Finansal durum</span>
            <span role="columnheader">Durum ve işlemler</span>
          </div>
          {shown.map((c) => {
            const st = status(c);
            const pct = c.billedTl > 0 ? Math.min(100, Math.round((c.paidTl / c.billedTl) * 100)) : 0;
            return (
              <div key={c.phone} className="cr-row" role="row">
                <div className="cr-cell cr-who" role="cell">
                  {c.photo
                    ? <img src={c.photo} alt="" width={44} height={44} className="cr-av cr-av--img" /> // eslint-disable-line @next/next/no-img-element
                    : <span className="cr-av" aria-hidden="true">{initials(c.name)}</span>}
                  <span className="cr-who__text">
                    <Link className="cr-name" href={`/panel/${tenantId}/musteriler/${c.phone}`}>{c.name || "İsimsiz müşteri"}</Link>
                    <small>{phoneText(c.phone)}{c.email ? ` · ${c.email}` : ""}</small>
                    {(c.eventDate || c.tags.length > 0) && <small className="cr-event">{c.eventDate ? `Etkinlik: ${DATE_FMT.format(new Date(`${c.eventDate}T12:00:00+03:00`))}` : ""}{c.eventDate && c.tags.length ? " · " : ""}{c.tags.slice(0, 3).map((t) => `#${t}`).join(" ")}</small>}
                  </span>
                </div>
                <div className="cr-cell" role="cell">
                  {c.nextStartsAt ? (
                    <span className="cr-when"><strong>{DATE_FMT.format(new Date(c.nextStartsAt))}</strong><small>{c.nextService}</small></span>
                  ) : <span className="cr-when"><strong className="is-muted">Planlı randevu yok</strong><small>{c.lastStartsAt ? `Son: ${DATE_FMT.format(new Date(c.lastStartsAt))}` : `${c.total} randevu`}</small></span>}
                </div>
                <div className="cr-cell" role="cell">
                  {c.billedTl > 0 ? (
                    <span className="cr-money">
                      <span className="cr-money__top"><strong>{TL(c.billedTl)}</strong><small>Ödenen {TL(c.paidTl)} (%{pct})</small></span>
                      <span className="cr-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                      <small className={c.balanceTl > 0 ? "is-due" : "is-ok"}>{c.balanceTl > 0 ? `Kalan ${TL(c.balanceTl)}` : "Borç bakiyesi yok"}</small>
                    </span>
                  ) : <span className="cr-money"><small className="is-ok">Açık bakiye yok</small>{c.lifetimeTl > 0 && <small>Toplam ödeme {TL(c.lifetimeTl)}</small>}</span>}
                </div>
                <div className="cr-cell cr-acts" role="cell">
                  <span className={`cr-chip cr-chip--${st.tone}`}>{st.label}</span>
                  <span className="cr-acts__row">
                    {!maskPhones && <a className="ap-icon-btn ap-icon-btn--box" href={`https://wa.me/${c.phone}`} target="_blank" rel="noopener noreferrer" aria-label={`${c.name} ile WhatsApp'tan yazış`} title="WhatsApp"><Icon d={I.msg} /></a>}
                    <Link className="ap-icon-btn ap-icon-btn--box" href={newAppt(c)} aria-label={`${c.name} için randevu oluştur`} title="Randevu oluştur"><Icon d={I.plus} /></Link>
                    <Link className="btn btn--ghost btn--sm" href={`/panel/${tenantId}/musteriler/${c.phone}`}>Detay ›</Link>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="cr-cards">
          {shown.map((c) => {
            const st = status(c);
            return (
              <article key={c.phone} className="cr-card">
                <header>
                  <span className="cr-av" aria-hidden="true">{initials(c.name)}</span>
                  <span className="cr-who__text"><strong>{c.name || "İsimsiz müşteri"}</strong><small>{phoneText(c.phone)}</small></span>
                </header>
                <span className={`cr-chip cr-chip--${st.tone}`}>{st.label}</span>
                <dl>
                  <div><dt>Sıradaki</dt><dd>{c.nextStartsAt ? `${DATE_FMT.format(new Date(c.nextStartsAt))} · ${c.nextService}` : "—"}</dd></div>
                  <div><dt>Randevu</dt><dd>{c.total}</dd></div>
                  <div><dt>Kalan</dt><dd className={c.balanceTl > 0 ? "is-due" : ""}>{TL(c.balanceTl)}</dd></div>
                </dl>
                <footer>
                  <Link className="btn btn--ghost btn--sm" href={`/panel/${tenantId}/musteriler/${c.phone}`}>Detayları gör</Link>
                  <Link className="ap-icon-btn ap-icon-btn--box" href={newAppt(c)} aria-label={`${c.name} için randevu oluştur`}><Icon d={I.plus} /></Link>
                </footer>
              </article>
            );
          })}
        </div>
      )}

      {filtered.length > PAGE && (
        <nav className="cr-pager" aria-label="Sayfalar">
          <span>Toplam <strong>{filtered.length}</strong> kayıttan {(cur - 1) * PAGE + 1}–{Math.min(cur * PAGE, filtered.length)} arası</span>
          <span className="cr-pager__btns">
            <button type="button" className="ap-icon-btn ap-icon-btn--box" disabled={cur === 1} onClick={() => setPage(cur - 1)} aria-label="Önceki sayfa">‹</button>
            {Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - cur) <= 1).map((n, i, arr) => (
              <span key={n} style={{ display: "contents" }}>
                {i > 0 && n - arr[i - 1] > 1 && <span className="cr-pager__gap">…</span>}
                <button type="button" className="ap-icon-btn ap-icon-btn--box" aria-current={n === cur ? "page" : undefined} onClick={() => setPage(n)}>{n}</button>
              </span>
            ))}
            <button type="button" className="ap-icon-btn ap-icon-btn--box" disabled={cur === pages} onClick={() => setPage(cur + 1)} aria-label="Sonraki sayfa">›</button>
          </span>
        </nav>
      )}

      {openPhone && (
        <CustomerModal maskPhones={maskPhones} tenantId={tenantId} phone={openPhone} isOwner={isOwner} staffNames={staffNames} notes={notes} services={services} products={products} onClose={() => { setOpenPhone(null); router.refresh(); }} />
      )}
    </div>
  );
}
