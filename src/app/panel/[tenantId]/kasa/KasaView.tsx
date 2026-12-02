"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { maskPhone } from "@/lib/phone-mask";
import type { LedgerView } from "@/lib/ledger";
import type { KasaOverview } from "@/lib/kasa-overview";

const TRY = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", minimumFractionDigits: 2 });
const DT = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const input = { padding: "10px 12px", borderRadius: 12, border: "1px solid var(--line)", font: "inherit", background: "var(--surface)", color: "var(--text)" } as const;
const SEKMELER = [["tumu", "Tümü"], ["gelir", "Gelirler"], ["gider", "Giderler"], ["personel", "Personel"]] as const;
const DONEMLER = [["bugun", "Bugün"], ["hafta", "Bu hafta"], ["ay", "Bu ay"], ["tumu", "Tüm zamanlar"]] as const;

// Kasa (Stitch "Gelir, Gider & Kasa"): göstergeler, 6 aylık nakit akışı, kasa defteri, ödeme yöntemleri,
// yaklaşan nakit akışı ve gider kategori dağılımı.
const TL0 = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
const D = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Istanbul" });
const DS = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });
const HM = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const WD = new Intl.DateTimeFormat("tr-TR", { weekday: "short", timeZone: "Europe/Istanbul" });
const MONTH_F = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "Europe/Istanbul" });
const DAYKEY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });
const METHOD: Record<string, string> = { nakit: "Nakit kasa", kart: "Kart / POS", havale: "Havale / EFT" };
const short = (n: number) => (Math.abs(n) >= 1000 ? `₺${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format(n / 1000)}k` : `₺${Math.round(n)}`);
const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);

const CAT_COLORS = ["#0E3A47", "#C89454", "#1F8F78", "#9AA5A8"];

export function KasaView({ tenantId, view, overview, sekme, donem, kategori, q, staff, services, products, customers, personel, isOwner, maskPhones, gun, today, week }: {
  tenantId: string; view: LedgerView; overview: KasaOverview; sekme: string; donem: string; kategori: string; q: string; staff: Array<{ id: string; name: string }>;
  services: Array<{ id: string; name: string; priceTl: number }>; products: Array<{ id: string; name: string; priceTl: number }>;
  customers: Array<{ phone: string; name: string }>; personel: string; isOwner: boolean; maskPhones: boolean;
  gun: string; today: string; week: Array<{ day: string; income: number; expense: number }>;
}) {
  const [showAll, setShowAll] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [adding, setAdding] = useState<null | "gelir" | "gider">(null);
  // Mobil "+" menüsünden gelen istek: ?ekle=gelir|gider&n=… (n her dokunuşta değişir).
  const ekle = sp.get("ekle");
  const ekleKey = ekle === "gelir" || ekle === "gider" ? `${ekle}:${sp.get("n") ?? ""}` : null;
  useEffect(() => { if (ekleKey) setAdding(ekleKey.split(":")[0] as "gelir" | "gider"); }, [ekleKey]);

  function go(patch: Record<string, string>) {
    const next = new URLSearchParams(sp.toString());
    next.delete("ekle"); next.delete("n");
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    router.push(`${path}?${next.toString()}`);
  }

  const o = overview;
  const inc = pct(o.month.income, o.month.prevIncome);
  const exp = pct(o.month.expense, o.month.prevExpense);
  const net = o.month.income - o.month.expense;
  const margin = o.month.income > 0 ? Math.round((net / o.month.income) * 100) : null;
  const max = Math.max(1, ...o.months.flatMap((x) => [x.income, x.expense]));
  const counts = { tumu: view.entries.length, gelir: view.entries.filter((e) => e.kind === "gelir").length, gider: view.entries.filter((e) => e.kind === "gider").length };
  const Svg = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

  return (
    <div className="ks">
      <header className="ap-head">
        <div className="ap-head__text">
          <p className="ap-eyebrow ks-eyebrow"><i aria-hidden="true" />Finans ve kasa yönetimi</p>
          <h1 className="ap-title">Gelir, Gider &amp; Kasa</h1>
          <p className="cr-desc">Nakit akışı, kasa bakiyeleri, müşteri ödemeleri ve giderler tek yerde.</p>
        </div>
        <div className="ap-head__actions">
          <a className="ap-sync" href={`/api/tenants/${tenantId}/reports/export?donem=ay`} download><Svg d="M12 3v12M7 10l5 5 5-5M5 21h14" /><span>Excel dışa aktar</span></a>
          <button type="button" className="ap-sync" onClick={() => setAdding("gider")}><Svg d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12h8" /><span>Yeni gider</span></button>
          <button type="button" className="btn btn--primary ap-new cr-new" onClick={() => setAdding("gelir")}><Svg d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8" />Tahsilat / gelir ekle</button>
        </div>
      </header>

      {/* Mobil: ay başlığı ve gün şeridi (Stitch "Mobil Kasa & Finans"); güne dokununca o günün hareketleri listelenir. */}
      <div className="ks-mhead">
        <strong>{MONTH_F.format(new Date(`${gun || today}T12:00:00+03:00`))}</strong>
        <button type="button" className={`ks-today${!gun || gun === today ? " is-on" : ""}`} onClick={() => go({ gun: "", donem: "bugun" })}><i aria-hidden="true" />Bugün, {DS.format(new Date(`${today}T12:00:00+03:00`))}</button>
      </div>
      <ol className="ks-mweek" aria-label="Gün seç">
        {week.map((w) => {
          const on = (gun || (donem === "bugun" ? today : "")) === w.day;
          return (
            <li key={w.day}>
              <button type="button" aria-pressed={on} className={w.day === today ? "is-today" : undefined} onClick={() => go({ gun: w.day })}
                aria-label={`${DS.format(new Date(`${w.day}T12:00:00+03:00`))}: gelir ${TL0.format(w.income)}, gider ${TL0.format(w.expense)}`}>
                <small>{WD.format(new Date(`${w.day}T12:00:00+03:00`)).replace(".", "")}</small>
                <b>{Number(w.day.slice(8))}</b>
                <i aria-hidden="true" className={w.income > 0 ? "is-in" : w.expense > 0 ? "is-out" : ""} />
              </button>
            </li>
          );
        })}
      </ol>

      <section className="cr-kpis" aria-label="Kasa özeti">
        <div className="cr-kpi">
          <span className="cr-kpi__label">Toplam kasa (net)<i><Svg d="M3 21h18M5 21V10M19 21V10M12 3 3 8h18zM9 21v-6M15 21v-6" /></i></span>
          <strong className={o.balance.total < 0 ? "is-due" : ""}>{TL0.format(o.balance.total)}</strong>
          <em className="ks-mnote">Nakit, kart ve havale</em>
          <dl className="ks-split">{(["nakit", "kart", "havale"] as const).map((k) => <div key={k}><dt>{METHOD[k]}</dt><dd>{TL0.format(o.balance[k])}</dd></div>)}</dl>
        </div>
        <div className="cr-kpi">
          <span className="cr-kpi__label">Bu ayki gelir{inc !== null && <b className={`ks-delta ${inc >= 0 ? "is-up" : "is-down"}`}>{inc >= 0 ? "↑" : "↓"} %{Math.abs(inc)}</b>}</span>
          <strong className="ks-in">{TL0.format(o.month.income)}</strong>
          <em className="ks-mnote is-in">{o.month.incomeCount} tahsilat</em>
          <em className="ks-foot">{o.month.incomeCount} tahsilat{o.month.depositCount ? `, ${o.month.depositCount} randevu ödemesi` : ""}</em>
        </div>
        <div className="cr-kpi">
          <span className="cr-kpi__label">Bu ayki gider{exp !== null && <b className={`ks-delta ${exp <= 0 ? "is-up" : "is-down"}`}>{exp >= 0 ? "↑" : "↓"} %{Math.abs(exp)} geçen aya göre</b>}</span>
          <strong className="ks-out">{TL0.format(o.month.expense)}</strong>
          <em className="ks-mnote is-out">{o.month.expenseCount} harcama</em>
          <em className="ks-foot">{o.expenseCats.slice(0, 3).map((c) => c.category).join(", ") || "Bu ay gider yok"}</em>
        </div>
        <div className="cr-kpi">
          <span className="cr-kpi__label">Net kâr{margin !== null && <b className="ks-delta is-neutral">%{margin} marj</b>}</span>
          <strong className={net < 0 ? "is-due" : ""}>{TL0.format(net)}</strong>
          <em className="ks-mnote">{margin === null ? "Bu ay gelir yok" : `%${margin} marj`}</em>
          <em className="ks-foot">Bekleyen tahsilat (15 gün): <b>{TL0.format(o.upcomingTotal)}</b></em>
        </div>
      </section>

      <div className="ks-mact">
        <button type="button" className="btn btn--primary" onClick={() => setAdding("gelir")}><Svg d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8" />Tahsilat yap</button>
        <button type="button" className="btn btn--ghost" onClick={() => setAdding("gider")}><Svg d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12h8" />Gider ekle</button>
      </div>

      <div className="ks-maccts" aria-label="Kasa bakiyeleri">
        {(["nakit", "kart", "havale"] as const).map((k) => (
          <div key={k}><i className={`is-${k}`} aria-hidden="true" /><small>{METHOD[k]}</small><b className={o.balance[k] < 0 ? "is-due" : ""}>{TL0.format(o.balance[k])}</b></div>
        ))}
      </div>

      <div className="ks-layout">
        <div className="ks-main">
          <section className="ks-card">
            <header className="ks-card__head">
              <div><h2>Aylık nakit akışı</h2><p>Son 6 ayın gelir ve gideri</p></div>
              <span className="db-legend"><span><i className="db-sw ks-sw--in" />Gelir</span><span><i className="db-sw ks-sw--out" />Gider</span></span>
            </header>
            <div className="ks-bars">
              {o.months.map((x, i) => (
                <div key={x.key} className={`ks-col${i === 5 ? " is-current" : ""}`} tabIndex={0} aria-label={`${x.label}: gelir ${TL0.format(x.income)}, gider ${TL0.format(x.expense)}`}>
                  <div className="ks-col__plot">
                    <span className="ks-bar ks-bar--in" style={{ height: `${(x.income / max) * 100}%` }} />
                    <span className="ks-bar ks-bar--out" style={{ height: `${(x.expense / max) * 100}%` }} />
                  </div>
                  <span className="ks-col__label">{x.label}</span>
                  <span className="ks-col__val">{short(x.income)}</span>
                </div>
              ))}
            </div>
            {inc !== null && <p className="ks-insight"><Svg d="M3 17l6-6 4 4 8-8M14 7h7v7" />Bu ayın geliri geçen aya göre %{Math.abs(inc)} {inc >= 0 ? "arttı" : "azaldı"}. <a href={`/panel/${tenantId}/raporlar`}>Detaylı rapor →</a></p>}
          </section>

          <section className="ks-card">
            <header className="ks-card__head">
              <div><h2>Kasa defteri ve hareketler</h2><p>Seçili dönemdeki gelir, gider ve personel ödemeleri</p></div>
              <div className="ap-tabs" role="tablist" aria-label="İşlem türü">
                {SEKMELER.filter(([k]) => isOwner || k !== "personel").map(([k, l]) => <button key={k} role="tab" aria-selected={sekme === k} type="button" className="ap-tab" onClick={() => go({ sekme: k })}>{l}{k !== "personel" && sekme === "tumu" ? ` (${counts[k as "tumu" | "gelir" | "gider"]})` : ""}</button>)}
              </div>
            </header>
            <div className={`ks-filters${filtersOpen ? " is-open" : ""}`}>
              <button type="button" className="ks-ftoggle" aria-expanded={filtersOpen} aria-label="Dönem ve kategori filtresi" onClick={() => setFiltersOpen((v) => !v)}><Svg d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4" /></button>
              <input className="ap-input" aria-label="Ara" defaultValue={q} placeholder="Kategori, açıklama veya fiş no ara… (Enter)" onKeyDown={(e) => { if (e.key === "Enter") go({ q: (e.target as HTMLInputElement).value }); }} />
              <select className="ap-input ap-pill" aria-label="Dönem" value={gun ? "" : donem} onChange={(e) => go({ donem: e.target.value, gun: "" })}>{gun && <option value="">{DS.format(new Date(`${gun}T12:00:00+03:00`))}</option>}{DONEMLER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <select className="ap-input ap-pill" aria-label="Kategori" value={kategori} onChange={(e) => go({ kategori: e.target.value })}>
                <option value="">Tüm kategoriler</option>
                {view.categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            {sekme === "personel" && (
              <div className="dr-chips" role="group" aria-label="Personel seç">
                {staff.map((x) => (
                  <button key={x.id} type="button" className={`dr-chip${personel === x.id ? " is-on" : ""}`} aria-pressed={personel === x.id} onClick={() => go({ personel: personel === x.id ? "" : x.id })}>
                    <span className="dr-chip__av" aria-hidden="true">{x.name.split(" ").map((w) => w[0]).join("").slice(0, 2).toLocaleUpperCase("tr-TR")}</span>{x.name}
                  </button>
                ))}
              </div>
            )}
            <p className="ks-sum">Dönem toplamı: <b className="ks-in">+{TRY.format(view.summary.income)}</b> gelir · <b className="ks-out">−{TRY.format(view.summary.expense)}</b> gider · <b>{TRY.format(view.summary.net)}</b> net</p>
            {view.entries.length === 0 ? (
              <div className="cr-empty"><p>Bu filtrelerde işlem yok. Randevu ödemeleri ve tamamlanan randevular otomatik olarak gelir yazılır.</p></div>
            ) : (
              <div className={`ks-table${showAll ? " is-all" : ""}`} role="table" aria-label="Kasa hareketleri">
                <div className="ks-tr ks-th" role="row"><span role="columnheader">Tarih</span><span role="columnheader">Açıklama</span><span role="columnheader">Yöntem</span><span role="columnheader">Tür ve kategori</span><span role="columnheader">Tutar</span></div>
                {view.entries.map((e) => {
                  const isIn = e.kind === "gelir";
                  return (
                    <div key={e.id} className="ks-tr" role="row">
                      <span role="cell" className="ks-date">{D.format(new Date(e.occurredAt))}<small>#{e.receiptNo}</small><small className="ks-mwhen">{DAYKEY.format(new Date(e.occurredAt)) === today ? HM.format(new Date(e.occurredAt)) : DS.format(new Date(e.occurredAt))} • {e.receiptNo}</small></span>
                      <span role="cell" className="ks-desc"><strong>{e.description || e.category}</strong><small className="ks-mmeta">{[e.description ? e.category : null, ({ nakit: "Nakit", kart: "Kart", havale: "Havale" } as Record<string, string>)[e.method] ?? e.method, e.staffName].filter(Boolean).join(" • ")}</small><small>{[e.staffName, e.customerPhone ? (maskPhones ? maskPhone(e.customerPhone) : `+${e.customerPhone}`) : null].filter(Boolean).join(" · ") || "—"}</small></span>
                      <span role="cell"><span className="ks-method"><i aria-hidden="true" className={`is-${e.method}`} />{({ nakit: "Nakit", kart: "Kart", havale: "Havale" } as Record<string, string>)[e.method] ?? e.method}</span></span>
                      <span role="cell"><span className={`ks-cat ${isIn ? "is-in" : "is-out"}`}>{isIn ? "Gelir" : "Gider"} / {e.category}</span></span>
                      <span role="cell" className={`ks-amt ${isIn ? "ks-in" : ""}`}>{isIn ? "+" : "−"}{TRY.format(e.amountTl)}</span>
                    </div>
                  );
                })}
              </div>
            )}
            {view.entries.length > 5 && !showAll && (
              <button type="button" className="ks-all" onClick={() => setShowAll(true)}>Tüm hareketleri görüntüle ({view.entries.length} işlem) →</button>
            )}
          </section>
        </div>

        <aside className="ks-side">
          <section className="ks-card">
            <header className="ks-card__head"><div><h2>Kasa ve ödeme yöntemleri</h2></div></header>
            {(["nakit", "kart", "havale"] as const).map((k) => (
              <div key={k} className="ks-acc">
                <span className={`ks-acc__ico is-${k}`} aria-hidden="true"><Svg d={k === "nakit" ? "M3 7h18v10H3zM7 12h.01M17 12h.01M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" : k === "kart" ? "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18" : "M3 21h18M5 21V10M19 21V10M12 3 3 8h18z"} /></span>
                <span className="ks-acc__text"><strong>{METHOD[k]}</strong><small>Tüm zamanlar, gelir − gider</small></span>
                <b className={o.balance[k] < 0 ? "is-due" : ""}>{TL0.format(o.balance[k])}</b>
              </div>
            ))}
          </section>

          <section className="ks-card">
            <header className="ks-card__head"><div><h2>Yaklaşan nakit akışı</h2><p>Önümüzdeki 15 gün</p></div><b className="ks-in">{TL0.format(o.upcomingTotal)}</b></header>
            {o.upcoming.length === 0 ? <p className="ap-flow__empty">Tahsil edilecek bakiye yok.</p> : o.upcoming.map((u, i) => (
              <article key={i} className={`ks-up${u.kind === "randevu" ? " is-appt" : ""}`}>
                <div className="ks-up__top"><strong>{u.name}</strong><b>{TL0.format(u.balance)}</b></div>
                <small>{u.title} · {DS.format(new Date(u.date))}</small>
                <a className="ks-up__wa" href={`https://wa.me/${u.phone}?text=${encodeURIComponent(`Merhaba ${u.name.split(" ")[0]}, ${u.title} için kalan ${TL0.format(u.balance)} ödemenizi hatırlatmak isteriz.`)}`} target="_blank" rel="noopener noreferrer">WhatsApp ile hatırlat</a>
              </article>
            ))}
          </section>

          <section className="ks-card">
            <header className="ks-card__head"><div><h2>Gider kategori dağılımı</h2><p>Bu ay</p></div></header>
            {o.expenseCats.length === 0 ? <p className="ap-flow__empty">Bu ay gider kaydı yok.</p> : (
              <>
              <div className="ks-stack" role="img" aria-label={o.expenseCats.map((c) => `${c.category} %${Math.round(c.share * 100)}`).join(", ")}>
                {o.expenseCats.map((c, i) => <i key={c.category} style={{ flexGrow: Math.max(0.02, c.share), background: CAT_COLORS[i % CAT_COLORS.length] }} />)}
              </div>
              <ul className="ks-cats">
                {o.expenseCats.map((c, i) => (
                  <li key={c.category}>
                    <span className="ks-cats__row"><span><i className="ks-cats__sw" style={{ background: CAT_COLORS[i % CAT_COLORS.length] }} aria-hidden="true" />{c.category}</span><b>{TL0.format(c.total)} (%{Math.round(c.share * 100)})</b></span>
                    <span className="cr-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, c.share * 100)}%`, background: CAT_COLORS[i % CAT_COLORS.length] }} /></span>
                  </li>
                ))}
                <li className="ks-cats__total"><span>Bu ay toplam gider</span><b>{TL0.format(o.month.expense)}</b></li>
              </ul>
              </>
            )}
          </section>
        </aside>
      </div>

      {adding && <LedgerForm tenantId={tenantId} initialKind={adding} staff={staff} services={services} products={products} customers={customers} categories={view.categories} isOwner={isOwner} maskPhones={maskPhones} onClose={() => setAdding(null)} />}
    </div>
  );
}

function LedgerForm({ tenantId, initialKind = "gelir", staff, services, products, customers, onClose, isOwner, maskPhones }: {
  tenantId: string;
  initialKind?: "gelir" | "gider";
  staff: Array<{ id: string; name: string }>;
  services: Array<{ id: string; name: string; priceTl: number }>;
  products: Array<{ id: string; name: string; priceTl: number }>;
  customers: Array<{ phone: string; name: string }>;
  categories: string[];
  onClose: () => void;
  isOwner: boolean;
  maskPhones: boolean;
}) {
  const ph = (p: string) => (maskPhones ? maskPhone(p) : p);
  const router = useRouter();
  const today = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Istanbul" }).format(new Date());
  const [kind, setKind] = useState<"gelir" | "gider">(initialKind);
  const [items, setItems] = useState<Array<{ key: number; name: string; amount: string; fixed: boolean; staffId?: string }>>([]);
  const [nextKey, setNextKey] = useState(1);
  const [pick, setPick] = useState<null | "service" | "product" | "staff">(null);
  const [method, setMethod] = useState<"nakit" | "kart" | "havale">("nakit");
  const [customer, setCustomer] = useState<{ phone: string; name: string } | null>(null);
  const [custQ, setCustQ] = useState("");
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = items.reduce((a, i) => a + (Number(i.amount) || 0), 0);
  const custHits = custQ.trim().length >= 2
    ? customers.filter((c) => c.name.toLocaleLowerCase("tr-TR").includes(custQ.trim().toLocaleLowerCase("tr-TR")) || (!maskPhones && c.phone.includes(custQ.trim()))).slice(0, 5)
    : [];
  const chip = (active: boolean) => ({ flex: 1, padding: "10px 12px", borderRadius: 12, border: "1px solid var(--line)", cursor: "pointer", fontWeight: 700, background: active ? "var(--accent)" : "transparent", color: active ? "#fff" : "var(--text)" } as const);

  function add(item: { name: string; amount: string; fixed: boolean; staffId?: string }) {
    setItems((prev) => [...prev, { key: nextKey, ...item }]);
    setNextKey(nextKey + 1);
    setPick(null);
  }
  const presets = kind === "gelir" ? [] : ["Kira", "Fatura", "Malzeme"];
  const pickOptions = pick === "service" ? services.map((s) => ({ id: s.id, label: `${s.name}${s.priceTl > 0 ? ` · ${s.priceTl} TL` : ""}`, name: s.name, amount: String(s.priceTl || "") }))
    : pick === "product" ? products.map((p) => ({ id: p.id, label: `${p.name} · ${p.priceTl} TL`, name: p.name, amount: String(p.priceTl || "") }))
    : pick === "staff" ? staff.map((s) => ({ id: s.id, label: s.name, name: `Personel ödemesi · ${s.name}`, amount: "", staffId: s.id }))
    : [];

  async function save() {
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/ledger`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        items: items.map((i) => ({ name: i.name, amountTl: i.amount, staffId: i.staffId ?? null })),
        method,
        customerPhone: customer?.phone ?? null,
        occurredAt: date,
      }),
    });
    setBusy(false);
    if (!res.ok) { setError("Kayıt eklenemedi. Kalemleri, tutarları ve tarihi kontrol edin."); return; }
    onClose();
    router.refresh();
  }

  const chipLabels = kind === "gelir" ? (products.length > 0 ? ["Hizmet", "Ürün"] : ["Hizmet"]) : isOwner ? ["Personel"] : [];

  return (
    <div role="dialog" aria-modal="true" aria-label="Yeni kasa kaydı" onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(5, 12, 20, .6)", display: "grid", placeItems: "center", padding: 16, zIndex: 50 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(560px, 100%)", maxHeight: "92vh", overflow: "auto", background: "var(--surface)", borderRadius: 24, border: "1px solid var(--line)", padding: 24, display: "grid", gap: 18 }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: "1.2rem" }}>{kind === "gelir" ? "Yeni gelir ekle" : "Yeni gider ekle"}</strong>
          <button type="button" onClick={onClose} aria-label="Kapat" style={{ width: 36, height: 36, borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "var(--text)", cursor: "pointer" }}>✕</button>
        </header>

        <div style={{ display: "flex", gap: 6, padding: 4, borderRadius: 14, border: "1px solid var(--line)" }}>
          {(["gelir", "gider"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setPick(null); }} style={{ ...chip(kind === k), border: 0, background: kind === k ? (k === "gelir" ? "#15803d" : "#b91c1c") : "transparent", color: kind === k ? "#fff" : "var(--text)" }}>{k === "gelir" ? "Gelir" : "Gider"}</button>
          ))}
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          <span style={{ fontSize: ".82rem", color: "var(--muted)", fontWeight: 700 }}>İşlem</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {chipLabels.map((c) => {
              const key = c === "Hizmet" ? "service" : c === "Ürün" ? "product" : "staff";
              return <button key={c} type="button" onClick={() => setPick(pick === key ? null : key)} style={chip(pick === key)}>{c}</button>;
            })}
            {presets.map((p) => (
              <button key={p} type="button" onClick={() => add({ name: p, amount: "", fixed: true })} style={chip(false)}>{p}</button>
            ))}
            <button type="button" onClick={() => add({ name: "", amount: "", fixed: false })} style={chip(false)}>+ Diğer</button>
          </div>
          {pick && (
            <div style={{ display: "grid", gap: 6, padding: 8, borderRadius: 14, border: "1px solid var(--line)" }}>
              {pickOptions.length === 0 ? <span style={{ color: "var(--muted)" }}>Bu listede henüz kayıt yok.</span> : pickOptions.map((o) => (
                <button key={o.id} type="button" onClick={() => add({ name: o.name, amount: o.amount, fixed: true, staffId: (o as { staffId?: string }).staffId })} style={{ textAlign: "left", padding: 10, borderRadius: 10, border: 0, background: "var(--subtle)", color: "var(--text)", cursor: "pointer" }}>{o.label}</button>
              ))}
            </div>
          )}
          {items.length === 0 ? (
            <div style={{ padding: 18, borderRadius: 14, border: "2px dashed var(--line)", textAlign: "center", color: "var(--muted)", fontSize: ".9rem" }}>
              Henüz işlem eklenmedi. Yukarıdan bir kalem seçin.
            </div>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
              {items.map((it) => (
                <li key={it.key} style={{ display: "grid", gridTemplateColumns: "1fr 120px auto", gap: 8, alignItems: "center" }}>
                  <input aria-label="Kalem adı" value={it.name} readOnly={it.fixed} placeholder="Açıklama" maxLength={80} onChange={(e) => setItems((p) => p.map((x) => (x.key === it.key ? { ...x, name: e.target.value } : x)))} style={input} />
                  <input aria-label="Tutar" type="number" min={0.01} step="0.01" value={it.amount} placeholder="0,00" onChange={(e) => setItems((p) => p.map((x) => (x.key === it.key ? { ...x, amount: e.target.value } : x)))} style={input} />
                  <button type="button" aria-label="Kalemi kaldır" onClick={() => setItems((p) => p.filter((x) => x.key !== it.key))} style={{ width: 40, height: 40, borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "#b42318", cursor: "pointer" }}>✕</button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div style={{ display: "grid", gap: 8 }}>
          <span style={{ fontSize: ".82rem", color: "var(--muted)", fontWeight: 700 }}>Müşteri (isteğe bağlı)</span>
          {customer ? (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", borderRadius: 12, background: "var(--subtle)" }}>
              <span>{customer.name || "İsimsiz"} · {ph(customer.phone)}</span>
              <button type="button" onClick={() => setCustomer(null)} aria-label="Müşteriyi kaldır" style={{ border: 0, background: "transparent", color: "var(--text)", cursor: "pointer" }}>✕</button>
            </div>
          ) : (
            <>
              <input value={custQ} onChange={(e) => setCustQ(e.target.value)} placeholder="Müşteri ara (en az 2 harf)…" aria-label="Müşteri ara" style={input} />
              {custHits.length > 0 && (
                <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
                  {custHits.map((c) => (
                    <li key={c.phone}><button type="button" onClick={() => { setCustomer(c); setCustQ(""); }} style={{ width: "100%", textAlign: "left", padding: 10, borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "var(--text)", cursor: "pointer" }}>{c.name || "İsimsiz"} · {ph(c.phone)}</button></li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <div style={{ display: "grid", gap: 8 }}>
          <span style={{ fontSize: ".82rem", color: "var(--muted)", fontWeight: 700 }}>Ödeme yöntemi</span>
          <div style={{ display: "flex", gap: 8 }}>
            {(["nakit", "kart", "havale"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} style={chip(method === m)}>{({ nakit: "Nakit", kart: "Kart", havale: "Havale" })[m]}</button>
            ))}
          </div>
        </div>

        <label style={{ display: "grid", gap: 6, fontSize: ".82rem", color: "var(--muted)", fontWeight: 700 }}>Tarih
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} style={input} />
        </label>

        {error && <p role="alert" style={{ margin: 0, color: "#b42318" }}>{error}</p>}

        <footer style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, borderTop: "1px solid var(--line)", paddingTop: 16 }}>
          <div>
            <span style={{ color: "var(--muted)", fontSize: ".82rem" }}>Toplam</span>
            <strong style={{ display: "block", fontSize: "1.3rem" }}>{TRY.format(total)}</strong>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={onClose} style={{ padding: "11px 16px", borderRadius: 12, border: "1px solid var(--line)", background: "transparent", color: "var(--text)", cursor: "pointer" }}>İptal</button>
            <button type="button" disabled={busy || items.length === 0 || items.some((i) => !i.name.trim() || !(Number(i.amount) > 0))} onClick={save} style={{ padding: "11px 18px", borderRadius: 12, border: 0, background: "#15803d", color: "#fff", cursor: "pointer", fontWeight: 700, opacity: busy || items.length === 0 ? 0.5 : 1 }}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
          </div>
        </footer>
      </div>
    </div>
  );
}
