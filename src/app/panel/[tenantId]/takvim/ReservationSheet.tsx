"use client";

import { useEffect, useMemo, useState } from "react";
import type { MenuItem, Reservation, VenuePackage, VenueSettings } from "@/lib/venue-booking";
import { EVENT_TYPES, SEATINGS, STAGES, buildPaymentPlan, computeQuote, stageLabel, type ItemMode, type PaymentOption, type Stage } from "@/lib/venue-quote";

export interface Catalog { menu: MenuItem[]; packages: VenuePackage[]; settings: VenueSettings }
export interface SlotRef { date: string; slot: "gunduz" | "gece"; hallId: string; hallName: string }

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2 }).format(n);
const SLOT = { gunduz: "Gündüz", gece: "Gece" } as const;
const METHODS = [["nakit", "Nakit"], ["kart", "Kart / POS"], ["havale", "Havale / EFT"]] as const;
const num = (s: string) => { const n = Number(String(s).replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : 0; };
const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long" });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());

// Rezervasyon ve sözleşme ekranı: etkinlik bilgileri, paket + menü (ikame / ekleme), özel kalemler, fiyat, ödeme türü, tahsilat ve ödeme planı.
export function ReservationSheet({ tenantId, id, slot, catalog, onClose }: { tenantId: string; id: string | null; slot: SlotRef; catalog: Catalog; onClose: (changed: boolean) => void }) {
  const base = `/api/tenants/${tenantId}/venue`;
  const [res, setRes] = useState<Reservation | null>(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [coupleName, setCoupleName] = useState("");
  const [phone, setPhone] = useState("");
  const [guests, setGuests] = useState("");
  const [eventType, setEventType] = useState("dugun");
  const [seating, setSeating] = useState("");
  const [note, setNote] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [contract, setContract] = useState<{ id: string; no: string; status: string } | null | "none" | "hidden">("hidden");
  const [packageId, setPackageId] = useState("");
  const [hallFee, setHallFee] = useState("");
  const [pp, setPp] = useState("");
  const [discount, setDiscount] = useState("");
  const [option, setOption] = useState<PaymentOption>("kaporali");
  const [deposit, setDeposit] = useState("");
  const [subs, setSubs] = useState<Record<string, string>>({});
  const [adds, setAdds] = useState<string[]>([]);
  const [extras, setExtras] = useState<Array<{ name: string; amountTl: string }>>([]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [ikameFor, setIkameFor] = useState<string | null>(null);

  function fill(r: Reservation) {
    setRes(r);
    setCoupleName(r.coupleName); setPhone(r.phone); setGuests(r.guestCount ? String(r.guestCount) : ""); setEventType(r.eventType); setSeating(r.seating);
    setStartTime(r.startTime); setEndTime(r.endTime);
    setNote(r.note); setPackageId(r.packageId ?? ""); setHallFee(r.hallFeeTl ? String(r.hallFeeTl) : ""); setPp(r.ppPriceTl ? String(r.ppPriceTl) : "");
    setDiscount(r.discountTl ? String(r.discountTl) : ""); setOption(r.paymentOption); setDeposit(r.depositTl ? String(r.depositTl) : "");
    setSubs(Object.fromEntries(r.items.filter((i) => i.mode === "ikame" && i.replacesItemId && i.itemId).map((i) => [i.replacesItemId!, i.itemId!])));
    setAdds(r.items.filter((i) => i.mode === "ekleme" && i.itemId).map((i) => i.itemId!));
    setExtras(r.extras.map((e) => ({ name: e.name, amountTl: String(e.amountTl) })));
  }
  async function load(rid: string) {
    const r = await fetch(`${base}/reservations/${rid}`, { cache: "no-store" });
    if (r.ok) fill(((await r.json()) as { item: Reservation }).item);
    setLoading(false);
    // Sözleşme durumu (yalnızca sözleşme yetkisi olan üyelerde görünür).
    const c = await fetch(`${base}/contracts?rezervasyon=${rid}`, { cache: "no-store" }).catch(() => null);
    if (!c || !c.ok) { setContract("hidden"); return; }
    const items = ((await c.json()) as { items: Array<{ id: string; no: string; status: string; superseded: boolean; docType: string }> }).items.filter((x) => !x.superseded && x.status !== "iptal" && x.docType === "sozlesme");
    setContract(items[0] ? { id: items[0].id, no: items[0].no, status: items[0].status } : "none");
  }
  async function makeContract() {
    if (!res) return;
    const r = await call(`${base}/contracts`, "POST", { reservationId: res.id });
    if (!r.ok) { setMsg({ ok: false, text: r.j.error === "contract_exists" ? "Bu rezervasyonun açık bir sözleşmesi var." : r.j.fields?.includes("customerPhone") ? "Sözleşme için rezervasyonda geçerli bir cep telefonu olmalı." : "Sözleşme oluşturulamadı." }); return; }
    window.location.href = `/panel/${tenantId}/sozlesmeler/${r.j.id}`;
  }
  useEffect(() => { if (id) load(id); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(changed); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [changed, onClose]);

  const pkg = catalog.packages.find((p) => p.id === packageId) ?? null;
  const pkgItems = new Set(pkg?.itemIds ?? []);
  const byId = useMemo(() => new Map(catalog.menu.map((m) => [m.id, m])), [catalog.menu]);
  const categories = useMemo(() => {
    const m = new Map<string, MenuItem[]>();
    for (const it of catalog.menu) { if (!it.active && !pkgItems.has(it.id) && !adds.includes(it.id) && !Object.values(subs).includes(it.id)) continue; m.set(it.category, [...(m.get(it.category) ?? []), it]); }
    return [...m.entries()];
  }, [catalog.menu, packageId, adds, subs]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = [
    ...[...pkgItems].filter((iid) => byId.has(iid)).map((iid) => subs[iid] ? { itemId: subs[iid], mode: "ikame" as ItemMode, replacesItemId: iid } : { itemId: iid, mode: "paket" as ItemMode }),
    ...adds.filter((a) => !pkgItems.has(a)).map((a) => ({ itemId: a, mode: "ekleme" as ItemMode })),
  ];
  const quote = computeQuote({
    hallFeeTl: num(hallFee), ppPriceTl: num(pp), guests: num(guests),
    items: items.map((i) => ({ mode: i.mode, extraPpTl: i.mode === "ekleme" ? byId.get(i.itemId)?.extraPpTl ?? 0 : 0 })),
    extras: extras.map((e) => ({ amountTl: num(e.amountTl) })), discountTl: num(discount), paymentOption: option,
    pesinPct: catalog.settings.pesinPct, depositPct: catalog.settings.depositPct,
  });
  const alt = computeQuote({
    hallFeeTl: num(hallFee), ppPriceTl: num(pp), guests: num(guests), items: items.map((i) => ({ mode: i.mode, extraPpTl: i.mode === "ekleme" ? byId.get(i.itemId)?.extraPpTl ?? 0 : 0 })),
    extras: extras.map((e) => ({ amountTl: num(e.amountTl) })), discountTl: num(discount), paymentOption: option === "pesin" ? "kaporali" : "pesin",
    pesinPct: catalog.settings.pesinPct, depositPct: catalog.settings.depositPct,
  });
  const pesinQ = option === "pesin" ? quote : alt;
  const kapQ = option === "pesin" ? alt : quote;
  const stage: Stage = res?.stage ?? "teklif";
  const cancelled = res?.status === "iptal";
  const dirtyPrice = res ? Math.abs(res.priceTl - quote.totalTl) > 0.009 : false;

  function pickPackage(pid: string) {
    setPackageId(pid); setSubs({}); setIkameFor(null);
    const p = catalog.packages.find((x) => x.id === pid);
    if (p) { setHallFee(p.hallFeeTl ? String(p.hallFeeTl) : ""); setPp(p.ppPriceTl ? String(p.ppPriceTl) : ""); }
  }

  async function call(url: string, method: string, body: unknown) {
    setBusy(true); setMsg(null);
    const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string; fields?: string[] };
    return { ok: r.ok, status: r.status, j };
  }
  function errText(status: number, j: { error?: string; fields?: string[] }) {
    if (status === 409 && j.error === "slot_taken") return "Bu seans bu salonda başka bir rezervasyonla dolu. Teklif olarak kaydedebilir ya da diğer kaydı iptal edebilirsiniz.";
    if (status === 409 && j.error === "has_payments") return "Ödeme alınmış bir rezervasyon teklife çevrilemez.";
    if (j.fields?.includes("depositTl")) return stage === "teklif" && !res ? "Teklife kapora girilmez; önce rezervasyona çevirin." : "Kapora toplam tutarı aşamaz.";
    if (j.fields?.includes("totalTl")) return "Alınan ödemeler yeni toplamı aşıyor; indirimi ya da kalemleri kontrol edin.";
    if (j.fields?.includes("coupleName")) return "Müşteri / çift adını yazın.";
    if (j.fields?.includes("phone")) return "Telefon numarasını kontrol edin.";
    if (j.fields?.includes("payment.amountTl")) return "Tutar kalan bakiyeyi aşamaz.";
    return "Kaydedilemedi. Alanları kontrol edin.";
  }

  async function save(nextStage: Stage) {
    const body = {
      hallId: slot.hallId, date: slot.date, slot: slot.slot, stage: nextStage, coupleName, phone, guestCount: guests || null, eventType, seating, note,
      startTime: startTime || null, endTime: endTime || null,
      packageId: packageId || null, hallFeeTl: hallFee || 0, ppPriceTl: pp || 0, discountTl: discount || 0, paymentOption: option,
      depositTl: nextStage === "teklif" ? 0 : deposit || 0, items, extras: extras.filter((e) => e.name.trim()).map((e) => ({ name: e.name, amountTl: e.amountTl || 0 })),
    };
    const r = res ? await call(`${base}/reservations/${res.id}`, "PUT", body) : await call(`${base}/reservations`, "POST", body);
    if (!r.ok) { setMsg({ ok: false, text: errText(r.status, r.j) }); return; }
    setChanged(true);
    setMsg({ ok: true, text: nextStage === "teklif" ? "Teklif kaydedildi." : res ? "Rezervasyon kaydedildi." : "Rezervasyon oluşturuldu; tarih kilitlendi." });
    await load(res?.id ?? r.j.id!);
  }
  async function setStage(body: { stage?: Stage; status?: "iptal" | "aktif" }, okText: string) {
    if (!res) return;
    const r = await call(`${base}/reservations/${res.id}`, "PATCH", body);
    if (!r.ok) { setMsg({ ok: false, text: errText(r.status, r.j) }); return; }
    setChanged(true); setMsg({ ok: true, text: okText }); await load(res.id);
  }

  const [payAmt, setPayAmt] = useState("");
  const [payMethod, setPayMethod] = useState("nakit");
  async function pay() {
    if (!res) return;
    const r = await call(`${base}/reservations/${res.id}/payments`, "POST", { payment: { amountTl: payAmt, method: payMethod } });
    if (!r.ok) { setMsg({ ok: false, text: errText(r.status, r.j) }); return; }
    setPayAmt(""); setChanged(true); setMsg({ ok: true, text: "Tahsilat kasaya işlendi." }); await load(res.id);
  }
  const [planN, setPlanN] = useState("3");
  async function makePlan() {
    if (!res?.customerPhone) return;
    if (!window.confirm("Müşterinin mevcut taksit planı bu planla değiştirilecek. Devam edilsin mi?")) return;
    const rows = buildPaymentPlan(res.priceTl, res.paymentOption === "pesin" ? res.priceTl : Math.max(res.depositTl, res.quote.depositTl), Number(planN), today(), res.date);
    const r = await call(`/api/tenants/${tenantId}/customers/${res.customerPhone}/installments`, "PUT", { items: rows });
    setMsg(r.ok ? { ok: true, text: `Ödeme planı müşteri kartına yazıldı (${rows.length} dilim).` } : { ok: false, text: "Ödeme planı yazılamadı." });
  }

  const visible = (list: MenuItem[]) => (q.trim() ? list.filter((m) => m.name.toLocaleLowerCase("tr-TR").includes(q.trim().toLocaleLowerCase("tr-TR"))) : list);
  const selCount = (list: MenuItem[]) => list.filter((m) => pkgItems.has(m.id) || adds.includes(m.id)).length;
  const menuCount = items.length;

  return (
    <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(changed); }}>
      <div className="dr rv" role="dialog" aria-modal="true" aria-label={res ? "Rezervasyon" : "Yeni rezervasyon"}>
        <header className="dr-head">
          <div>
            <p className="dr-eyebrow"><span>{res ? (cancelled ? "İptal" : stageLabel(stage)) : "Yeni kayıt"}</span>{res?.contractNo ? `Sözleşme no ${res.contractNo}` : ""}</p>
            <h2>{res ? res.coupleName : "Rezervasyon / teklif"}</h2>
            <p className="dr-desc">{slot.hallName} · {fmtDate(slot.date)} · {SLOT[slot.slot]}</p>
          </div>
          <button type="button" className="ap-icon-btn" aria-label="Kapat" onClick={() => onClose(changed)}>✕</button>
        </header>
        {loading ? <p className="rv-loading">Yükleniyor…</p> : (
          <div className="rv-body">
            <div className="rv-main">
              <section className="dr-sec">
                <h3 className="dr-sec__title">Etkinlik bilgileri</h3>
                <div className="rv-grid">
                  <label className="ap-field">Müşteri / çift adı *<input className="ap-input" value={coupleName} onChange={(e) => setCoupleName(e.target.value)} maxLength={120} placeholder="Ayşe & Mehmet" /></label>
                  <label className="ap-field">Telefon<input className="ap-input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="05xx xxx xx xx" /></label>
                  <label className="ap-field">Etkinlik türü<select className="ap-input" value={eventType} onChange={(e) => setEventType(e.target.value)}>{EVENT_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
                  <label className="ap-field">Garanti kişi sayısı<input className="ap-input" value={guests} onChange={(e) => setGuests(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="200" /></label>
                  <label className="ap-field">Oturma düzeni<select className="ap-input" value={seating} onChange={(e) => setSeating(e.target.value)}>{SEATINGS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
                  <label className="ap-field">Paket<select className="ap-input" value={packageId} onChange={(e) => pickPackage(e.target.value)}>
                    <option value="">Paketsiz</option>
                    {catalog.packages.filter((p) => p.active || p.id === packageId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select></label>
                  <label className="ap-field">Salon ücreti (TL)<input className="ap-input" value={hallFee} onChange={(e) => setHallFee(e.target.value)} inputMode="decimal" placeholder="0" /></label>
                  <label className="ap-field">Kişi başı menü (TL)<input className="ap-input" value={pp} onChange={(e) => setPp(e.target.value)} inputMode="decimal" placeholder="0" /></label>
                  <label className="ap-field">Başlangıç saati<input className="ap-input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
                  <label className="ap-field">Bitiş saati<input className="ap-input" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
                  <label className="ap-field rv-wide">Not<input className="ap-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Alerji, özel istek, saat akışı…" /></label>
                </div>
                <p className="rv-hint">Paket seçilince menü kalemleri işaretlenir. Paket kalemi <b>ikame</b> ile değiştirilebilir (fiyat değişmez); paket dışı kalem <b>ek ücret</b> olarak kişi başı eklenir.</p>
              </section>

              <section className="dr-sec">
                <h3 className="dr-sec__title">Menü içerikleri <span className="dr-sec__meta">{menuCount} kalem</span></h3>
                {catalog.menu.length === 0 ? (
                  <p className="rv-hint">Henüz menü kalemi yok. <a href={`/panel/${tenantId}/salon-paketleri`}>Paket ve menü</a> sayfasından ekleyin.</p>
                ) : (
                  <>
                    <input className="ap-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Menüde ara…" aria-label="Menüde ara" />
                    <div className="rv-cats">
                      {categories.map(([cat, list]) => {
                        const isOpen = open[cat] ?? (q.trim() !== "" || selCount(list) > 0);
                        const shown = visible(list);
                        if (q.trim() && shown.length === 0) return null;
                        return (
                          <div key={cat} className="rv-cat">
                            <button type="button" className="rv-cat__head" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [cat]: !isOpen })}>
                              <span aria-hidden="true">{isOpen ? "▾" : "▸"}</span><strong>{cat}</strong>
                              {selCount(list) > 0 && <em>{selCount(list)}</em>}<small>{list.length} kalem</small>
                            </button>
                            {isOpen && (
                              <ul className="rv-items">
                                {shown.map((m) => {
                                  const inPkg = pkgItems.has(m.id);
                                  const sub = inPkg ? subs[m.id] : undefined;
                                  const added = adds.includes(m.id);
                                  const usedAsSub = Object.values(subs).includes(m.id);
                                  if (usedAsSub && !inPkg) return null;
                                  return (
                                    <li key={m.id} className={`rv-item${inPkg || added ? " is-on" : ""}${sub ? " is-sub" : ""}`}>
                                      {inPkg ? (
                                        <>
                                          <span className="rv-check is-on" aria-hidden="true" />
                                          <span className="rv-item__name">{sub ? <><s>{m.name}</s> → <b>{byId.get(sub)?.name}</b></> : m.name}</span>
                                          <span className="rv-tag">{sub ? "İkame" : "Paket"}</span>
                                          {sub
                                            ? <button type="button" className="rv-link" onClick={() => { const n = { ...subs }; delete n[m.id]; setSubs(n); }}>Geri al</button>
                                            : <button type="button" className="rv-link" onClick={() => setIkameFor(ikameFor === m.id ? null : m.id)}>İkame</button>}
                                          {ikameFor === m.id && (
                                            <select className="ap-input rv-sub" autoFocus defaultValue="" onChange={(e) => { if (e.target.value) { setSubs({ ...subs, [m.id]: e.target.value }); setIkameFor(null); } }}>
                                              <option value="">Yerine…</option>
                                              {catalog.menu.filter((x) => x.active && x.id !== m.id && !pkgItems.has(x.id) && !adds.includes(x.id) && !Object.values(subs).includes(x.id))
                                                .sort((a, b) => Number(b.category === m.category) - Number(a.category === m.category))
                                                .map((x) => <option key={x.id} value={x.id}>{x.category === m.category ? "" : `${x.category} · `}{x.name}</option>)}
                                            </select>
                                          )}
                                        </>
                                      ) : (
                                        <label className="rv-item__lbl">
                                          <input type="checkbox" checked={added} onChange={() => setAdds(added ? adds.filter((a) => a !== m.id) : [...adds, m.id])} />
                                          <span className={`rv-check${added ? " is-on" : ""}`} aria-hidden="true" />
                                          <span className="rv-item__name">{m.name}</span>
                                          <small>{m.extraPpTl > 0 ? `+${TL(m.extraPpTl)} / kişi` : "Ücretsiz"}</small>
                                        </label>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>

              <section className="dr-sec">
                <h3 className="dr-sec__title">Özel kalemler <span className="dr-sec__meta">Havai fişek, süsleme, DJ…</span></h3>
                {extras.map((e, i) => (
                  <div key={i} className="rv-extra">
                    <input className="ap-input" value={e.name} onChange={(ev) => setExtras(extras.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} placeholder="Kalem adı" maxLength={120} />
                    <input className="ap-input rv-extra__amt" value={e.amountTl} onChange={(ev) => setExtras(extras.map((x, j) => (j === i ? { ...x, amountTl: ev.target.value } : x)))} inputMode="decimal" placeholder="Tutar" />
                    <button type="button" className="ap-icon-btn" aria-label="Kalemi kaldır" onClick={() => setExtras(extras.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
                <button type="button" className="btn btn--ghost btn--sm dr-add" onClick={() => setExtras([...extras, { name: "", amountTl: "" }])}>+ Özel kalem ekle</button>
              </section>
            </div>

            <aside className="rv-side">
              <div className="rv-card">
                <div className="rv-chips"><span>{packageId ? pkg?.name ?? "Paket" : "Paketsiz"}</span><span>{menuCount} menü</span><span>{extras.filter((e) => e.name.trim()).length} özel kalem</span></div>
                {res && dirtyPrice && <p className="rv-warn">● Fiyat güncel değil, kaydedince yenilenir</p>}
              </div>
              <div className="rv-card">
                <h3>Fiyat</h3>
                <dl className="rv-price">
                  {num(hallFee) > 0 && <><dt>Salon ücreti</dt><dd>{TL(num(hallFee))}</dd></>}
                  {quote.menuTl > 0 && <><dt>Menü ({num(guests)} × {TL(num(pp))})</dt><dd>{TL(quote.menuTl)}</dd></>}
                  {quote.menuExtraTl > 0 && <><dt>Ek menü kalemleri</dt><dd>{TL(quote.menuExtraTl)}</dd></>}
                  {quote.extrasTl > 0 && <><dt>Özel kalemler</dt><dd>{TL(quote.extrasTl)}</dd></>}
                  <dt className="rv-strong">Liste fiyatı</dt><dd className="rv-strong">{TL(quote.listTl)}</dd>
                  <dt className="rv-ok">İndirim</dt><dd><input className="ap-input rv-disc" value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" placeholder="0" aria-label="İndirim (TL)" /></dd>
                  {quote.pesinDiscountTl > 0 && <><dt className="rv-ok">Peşin indirimi (%{catalog.settings.pesinPct})</dt><dd className="rv-ok">− {TL(quote.pesinDiscountTl)}</dd></>}
                </dl>
                <div className="rv-total"><span>Ödenecek toplam</span><strong>{TL(quote.totalTl)}</strong></div>
              </div>
              <div className="rv-card">
                <h3>Ödeme türü</h3>
                <label className={`rv-opt${option === "pesin" ? " is-on" : ""}`}>
                  <input type="radio" name="rv-opt" checked={option === "pesin"} onChange={() => setOption("pesin")} />
                  <span className="rv-opt__main"><b>Peşin</b>{pesinQ.pesinDiscountTl > 0 && <s>{TL(pesinQ.totalTl + pesinQ.pesinDiscountTl)}</s>}<strong>{TL(pesinQ.totalTl)}</strong></span>
                  <small>%{catalog.settings.pesinPct} peşin indirimi · tamamı ödemede</small>
                </label>
                <label className={`rv-opt${option === "kaporali" ? " is-on" : ""}`}>
                  <input type="radio" name="rv-opt" checked={option === "kaporali"} onChange={() => setOption("kaporali")} />
                  <span className="rv-opt__main"><b>Kaporalı · %{catalog.settings.depositPct}</b><strong>{TL(kapQ.totalTl)}</strong></span>
                  <small>Ön ödeme {TL(kapQ.depositTl)} · kalan {TL(kapQ.totalTl - kapQ.depositTl)} taksitle</small>
                </label>
                {res && stage !== "teklif" && !cancelled && (
                  <label className="ap-field">Alınan kapora (kasaya yazılır)
                    <span className="rv-dep"><input className="ap-input" value={deposit} onChange={(e) => setDeposit(e.target.value)} inputMode="decimal" placeholder="0" />
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDeposit(String(quote.depositTl))}>Önerilen</button></span>
                  </label>
                )}
              </div>
              {msg && <p role="status" className={msg.ok ? "rv-msg is-ok" : "rv-msg"}>{msg.text}</p>}
              {!cancelled && (
                <div className="rv-actions">
                  {!res && <>
                    <button type="button" className="btn btn--primary" disabled={busy} onClick={() => save("on_rezervasyon")}>Rezervasyon olarak kaydet</button>
                    <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => save("teklif")}>Teklif olarak kaydet</button>
                    <p className="rv-hint">Teklif tarihi kilitlemez; rezervasyon kilitler (çakışma kontrol edilir).</p>
                  </>}
                  {res && <>
                    <button type="button" className="btn btn--primary" disabled={busy} onClick={() => save(stage)}>Değişiklikleri kaydet</button>
                    {stage === "teklif" && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setStage({ stage: "on_rezervasyon" }, "Rezervasyona çevrildi; tarih kilitlendi.")}>Rezervasyona çevir</button>}
                    {stage === "on_rezervasyon" && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setStage({ stage: "kesin" }, "Rezervasyon kesinleşti.")}>Kesinleştir</button>}
                    {stage === "kesin" && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setStage({ stage: "tamamlandi" }, "Etkinlik tamamlandı olarak işaretlendi.")}>Tamamlandı</button>}
                    <button type="button" className="btn btn--ghost rv-danger" disabled={busy} onClick={() => { if (window.confirm("Kayıt iptal edilsin mi? Alınan ödemeler kasada kalır.")) setStage({ status: "iptal" }, "Kayıt iptal edildi; seans yeniden açıldı."); }}>İptal et</button>
                  </>}
                </div>
              )}
              {cancelled && <p className="rv-hint">Bu kayıt iptal edildi. Alınan ödemeler kasada duruyor; iade gerekiyorsa Kasa'dan gider olarak girin.</p>}

              {res && stage !== "teklif" && (
                <div className="rv-card">
                  <h3>Tahsilat</h3>
                  <dl className="rv-price">
                    <dt>Sözleşme tutarı</dt><dd>{TL(res.priceTl)}</dd>
                    <dt className="rv-ok">Tahsil edilen</dt><dd className="rv-ok">{TL(res.paidTl)}</dd>
                    <dt className="rv-strong">Kalan bakiye</dt><dd className="rv-strong">{TL(res.balanceTl)}</dd>
                  </dl>
                  {res.payments.length > 0 && (
                    <ul className="rv-pays">{res.payments.map((p) => <li key={p.id}><span>{new Date(p.at).toLocaleDateString("tr-TR")} · {p.category}</span><b>{TL(p.amountTl)}</b></li>)}</ul>
                  )}
                  {!cancelled && res.balanceTl > 0 && (
                    <div className="rv-pay">
                      <input className="ap-input" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} inputMode="decimal" placeholder="Tutar" aria-label="Tahsilat tutarı" />
                      <select className="ap-input" value={payMethod} onChange={(e) => setPayMethod(e.target.value)} aria-label="Ödeme yöntemi">{METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                      <button type="button" className="btn btn--primary btn--sm" disabled={busy || !payAmt} onClick={pay}>Tahsil et</button>
                    </div>
                  )}
                  {res.customerPhone && !cancelled && res.paymentOption === "kaporali" && (
                    <div className="rv-plan">
                      <span>Kalan için</span>
                      <select className="ap-input" value={planN} onChange={(e) => setPlanN(e.target.value)} aria-label="Taksit sayısı">{[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n} taksit</option>)}</select>
                      <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={makePlan}>Ödeme planı oluştur</button>
                    </div>
                  )}
                  {res.customerPhone && <a className="rv-link" href={`/panel/${tenantId}/musteriler/${res.customerPhone}`}>Müşteri kartını aç →</a>}
                </div>
              )}
              {res && stage !== "teklif" && !cancelled && contract !== "hidden" && (
                <div className="rv-card">
                  <h3>Sözleşme</h3>
                  {contract === "none" ? (
                    <>
                      <p className="rv-hint">Bu rezervasyon için sözleşme yok. Müşteri, organizasyon ve ödeme bilgileri otomatik aktarılır.</p>
                      <button type="button" className="btn btn--primary btn--sm" disabled={busy || dirtyPrice} onClick={makeContract}>Sözleşme oluştur</button>
                      {dirtyPrice && <p className="rv-hint">Önce değişiklikleri kaydedin.</p>}
                    </>
                  ) : contract && (
                    <a className="vc-row" href={`/panel/${tenantId}/sozlesmeler/${contract.id}`}>
                      <span className="vc-stage vc-stage--kesin">{({ taslak: "Taslak", imza_bekliyor: "İmza bekliyor", kismen_imzalandi: "Kısmen imzalandı", imzalandi: "İmzalandı", tamamlandi: "Tamamlandı" } as Record<string, string>)[contract.status] ?? contract.status}</span>
                      <b>No {contract.no}</b><span aria-hidden="true">›</span>
                    </a>
                  )}
                </div>
              )}
              {res && stage === "teklif" && !cancelled && contract !== "hidden" && (
                <a className="btn btn--ghost btn--sm" href={`/panel/${tenantId}/sozlesmeler?rezervasyon=${res.id}`}>Müşteriye teklif belgesi hazırla</a>
              )}
              {res && (
                <p className="rv-hint">Aşamalar: {STAGES.map((s) => s.label).join(" → ")}</p>
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
