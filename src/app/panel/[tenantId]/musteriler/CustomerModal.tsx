"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CustomerNote } from "./CustomerNote";
import { PhotoField } from "./PhotoField";
import { maskPhone } from "@/lib/phone-mask";
import { DATE_TIME_FMT, STATUS, initial, phoneLabel } from "./format";
import { CustomerAccount, type AccountMode, type CatalogItem } from "./CustomerAccount";
import { CustomerContracts } from "./CustomerContracts";

interface Detail {
  phone: string; name: string; email: string; birthDate: string | null; gender: string; photo: string | null; createdAt: string | null; note: string;
  eventDate: string | null; venue: string; tags: string[];
  history: Array<{ id: string; serviceName: string; startsAt: string; status: string; staffId: string | null }>;
}

const input = { padding: "9px 10px", borderRadius: 10, border: "1px solid var(--line)", font: "inherit", width: "100%", background: "var(--surface)", color: "var(--text)" } as const;
const label = { display: "grid", gap: 4, fontSize: ".82rem", color: "var(--muted)" } as const;

// Müşteri detay penceresi: profil, düzenleme, not ve randevu geçmişi.
export function CustomerModal({ tenantId, phone, isOwner, staffNames, notes, services, products, onClose, maskPhones = false }: {
  tenantId: string; phone: string; isOwner: boolean; staffNames: Record<string, string>; notes: boolean;
  services: CatalogItem[]; products: CatalogItem[] | null; onClose: () => void; maskPhones?: boolean;
}) {
  const [tab, setTab] = useState<"randevu" | "hesap" | "sozlesme">("randevu");
  const [accMode, setAccMode] = useState<AccountMode>("ozet");
  const [balance, setBalance] = useState<number | null>(null);
  const onBalance = useCallback((n: number) => setBalance(n), []);
  useEffect(() => {
    fetch(`/api/tenants/${tenantId}/customers/${phone}/account`).then(async (r) => { if (r.ok) setBalance(((await r.json()) as { balanceTl: number }).balanceTl); });
  }, [tenantId, phone]);
  const openAccount = (m: AccountMode) => { setTab("hesap"); setAccMode(m); };
  const router = useRouter();
  const [d, setD] = useState<Detail | null>(null);
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeInto, setMergeInto] = useState("");

  async function removeRecord() {
    if (!window.confirm("Bu müşterinin profil bilgileri ve notu silinsin mi? Randevu geçmişi korunur.")) return;
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/customers/${phone}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
    setBusy(false);
    if (res.ok) { router.refresh(); onClose(); } else setError("Müşteri silinemedi.");
  }

  async function mergeNow(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!window.confirm("Bu müşterinin randevuları hedef müşteriye taşınacak. Devam edilsin mi?")) return;
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/customers/${phone}/merge`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ into: mergeInto }),
    });
    setBusy(false);
    if (res.ok) { router.refresh(); onClose(); return; }
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    setError(body.error === "not_found" ? "Hedef müşteri bulunamadı." : "Birleştirilemedi. Telefonu kontrol edin.");
  }

  useEffect(() => {
    let alive = true;
    fetch(`/api/tenants/${tenantId}/customers/${phone}`).then(async (r) => {
      if (!alive) return;
      if (!r.ok) { setMissing(true); return; }
      const data = (await r.json()) as Detail;
      setD(data);
      setPhoto(data.photo);
    });
    return () => { alive = false; };
  }, [tenantId, phone]);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/customers/${phone}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: f.get("name"), email: f.get("email"), birthDate: f.get("birthDate"), gender: f.get("gender"), photo,
        eventDate: f.get("eventDate") || null, venue: f.get("venue") ?? "", tags: String(f.get("tags") ?? "").split(",") }),
    });
    setBusy(false);
    if (!res.ok) { setError("Kaydedilemedi. Alanları kontrol edin."); return; }
    setEditing(false);
    router.refresh();
    const fresh = (await (await fetch(`/api/tenants/${tenantId}/customers/${phone}`)).json()) as Detail;
    setD(fresh);
  }

  const waHref = `https://wa.me/${phone}`;

  return (
    <div role="dialog" aria-modal="true" aria-label="Müşteri detayı" onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(5, 12, 20, .6)", display: "grid", placeItems: "center", padding: 16, zIndex: 50 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(960px, 100%)", maxHeight: "92vh", overflow: "auto", background: "var(--surface)", borderRadius: 22, border: "1px solid var(--line)", display: "grid", gridTemplateColumns: "minmax(260px, 340px) 1fr" }} className="customer-modal">
        {missing ? (
          <div style={{ padding: 24 }}><p style={{ margin: 0 }}>Müşteri bulunamadı.</p></div>
        ) : !d ? (
          <div style={{ padding: 24 }}><p style={{ margin: 0, color: "var(--muted)" }}>Yükleniyor…</p></div>
        ) : (
          <>
            <section style={{ padding: 22, display: "grid", gap: 16, alignContent: "start", borderRight: "1px solid var(--line)" }}>
              <header style={{ display: "flex", gap: 12, alignItems: "center" }}>
                {d.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.photo} alt="" width={56} height={56} style={{ width: 56, height: 56, borderRadius: 14, objectFit: "cover" }} />
                ) : (
                  <div aria-hidden="true" style={{ width: 56, height: 56, borderRadius: 14, display: "grid", placeItems: "center", fontWeight: 800, color: "#fff", background: "linear-gradient(135deg, var(--plum-700), var(--accent))" }}>{initial(d.name || "M")}</div>
                )}
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: "block", fontSize: "1.1rem" }}>{d.name || "İsimsiz müşteri"}</strong>
                  <span style={{ color: "var(--muted)", fontSize: ".85rem" }}>Kayıt: {d.createdAt ? DATE_TIME_FMT.format(new Date(d.createdAt)) : "—"}</span>
                </div>
                <button type="button" onClick={onClose} aria-label="Kapat" style={{ marginLeft: "auto", width: 36, height: 36, borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "var(--text)", cursor: "pointer" }}>✕</button>
              </header>

              {isOwner && (
                <div style={{ display: "grid", gap: 8 }}>
                  {!mergeOpen ? (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button type="button" onClick={() => setMergeOpen(true)} style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "var(--text)", cursor: "pointer" }}>Birleştir</button>
                      <button type="button" disabled={busy} onClick={removeRecord} style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "#b42318", cursor: "pointer" }}>Profili sil</button>
                    </div>
                  ) : (
                    <form onSubmit={mergeNow} style={{ display: "grid", gap: 8 }}>
                      <label style={label}>Hedef müşterinin telefonu<input value={mergeInto} onChange={(e) => setMergeInto(e.target.value)} required placeholder="05XX XXX XX XX" style={input} /></label>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button type="submit" disabled={busy} style={{ padding: "8px 12px", borderRadius: 10, border: 0, background: "var(--plum-700)", color: "#fff", cursor: "pointer" }}>Birleştir</button>
                        <button type="button" onClick={() => setMergeOpen(false)} style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "var(--text)", cursor: "pointer" }}>Vazgeç</button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {!maskPhones && <a href={waHref} target="_blank" rel="noopener noreferrer" style={{ padding: "8px 14px", borderRadius: 10, background: "#25d366", color: "#0B2E13", textDecoration: "none", fontWeight: 700 }}>WhatsApp</a>}
                {!editing && <button type="button" onClick={() => setEditing(true)} style={{ padding: "8px 14px", borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "var(--text)", cursor: "pointer" }}>Düzenle</button>}
              </div>

              {editing ? (
                <form onSubmit={save} style={{ display: "grid", gap: 10 }}>
                  <PhotoField value={photo} onChange={setPhoto} />
                  <label style={label}>Ad soyad<input name="name" defaultValue={d.name} maxLength={120} style={input} /></label>
                  <label style={label}>E-posta<input name="email" type="email" defaultValue={d.email} style={input} /></label>
                  <label style={label}>Düğün / etkinlik tarihi<input name="eventDate" type="date" defaultValue={d.eventDate ?? ""} style={input} /></label>
                  <label style={label}>Mekân<input name="venue" defaultValue={d.venue} maxLength={160} placeholder="Korupark Botanik Bahçesi" style={input} /></label>
                  <label style={label}>Etiketler<input name="tags" defaultValue={d.tags.join(", ")} placeholder="VIP, Doğal ışık, Drone" style={input} /><small style={{ color: "var(--muted)", fontWeight: 400 }}>Virgülle ayırın, en fazla 12.</small></label>
                  <label style={label}>Doğum tarihi<input name="birthDate" type="date" defaultValue={d.birthDate ?? ""} style={input} /></label>
                  <label style={label}>Cinsiyet
                    <select name="gender" defaultValue={d.gender} style={input}>
                      <option value="">Belirtilmemiş</option>
                      <option value="kadin">Kadın</option>
                      <option value="erkek">Erkek</option>
                      <option value="belirtilmemis">Belirtmek istemiyorum</option>
                    </select>
                  </label>
                  {error && <p role="alert" style={{ margin: 0, color: "#b42318" }}>{error}</p>}
                  <div style={{ display: "flex", gap: 8 }}>
                    <button type="submit" disabled={busy} style={{ padding: "9px 14px", borderRadius: 10, border: 0, background: "var(--plum-700)", color: "#fff", cursor: "pointer" }}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
                    <button type="button" onClick={() => { setEditing(false); setPhoto(d.photo); }} style={{ padding: "9px 14px", borderRadius: 10, border: "1px solid var(--line)", background: "transparent", color: "var(--text)", cursor: "pointer" }}>Vazgeç</button>
                  </div>
                </form>
              ) : (
                <dl style={{ display: "grid", gap: 0, margin: 0, borderRadius: 14, background: "var(--subtle)", overflow: "hidden" }}>
                  <Field l="Telefon" v={maskPhones ? maskPhone(d.phone) : phoneLabel(d.phone)} />
                  <Field l="Etkinlik tarihi" v={d.eventDate ? new Date(`${d.eventDate}T12:00:00+03:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" }) : "—"} />
                  <Field l="Mekân" v={d.venue || "—"} />
                  {d.tags.length > 0 && <Field l="Etiketler" v={d.tags.map((t) => `#${t}`).join(" ")} />}
                  <Field l="E-posta" v={d.email || "—"} />
                  <Field l="Doğum tarihi" v={d.birthDate ? new Date(`${d.birthDate}T12:00:00+03:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" }) : "Belirtilmemiş"} />
                  <Field l="Cinsiyet" v={({ kadin: "Kadın", erkek: "Erkek", belirtilmemis: "Belirtmek istemiyorum" } as Record<string, string>)[d.gender] ?? "Belirtilmemiş"} />
                </dl>
              )}

              {notes && <CustomerNote tenantId={tenantId} phone={d.phone} initial={d.note} />}
            </section>

            <section style={{ padding: 22, display: "grid", gap: 14, alignContent: "start" }}>
              <div className="cm-actions">
                <Link className="btn btn--primary btn--sm" href={`/panel/${tenantId}/randevular?tel=${d.phone}&ad=${encodeURIComponent(d.name)}`}>Rezervasyon yap</Link>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => openAccount("satis")}>Satış yap</button>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => openAccount("tahsilat")}>Tahsilat yap</button>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setTab("sozlesme")}>Sözleşme</button>
                {balance !== null && balance > 0 && <span className="cm-balance">Bakiye <strong>{new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(balance)}</strong></span>}
              </div>
              <div className="ap-tabs" role="tablist" aria-label="Müşteri bölümleri">
                <button type="button" role="tab" aria-selected={tab === "randevu"} className="ap-tab" onClick={() => setTab("randevu")}>Randevular ({d.history.length})</button>
                <button type="button" role="tab" aria-selected={tab === "hesap"} className="ap-tab" onClick={() => { setTab("hesap"); setAccMode("ozet"); }}>Hesap</button>
                <button type="button" role="tab" aria-selected={tab === "sozlesme"} className="ap-tab" onClick={() => setTab("sozlesme")}>Sözleşmeler</button>
              </div>
              {tab === "hesap" ? (
                <CustomerAccount tenantId={tenantId} phone={d.phone} name={d.name} mode={accMode} setMode={setAccMode} services={services} products={products} onBalance={onBalance} />
              ) : tab === "sozlesme" ? (
                <CustomerContracts tenantId={tenantId} phone={d.phone} isOwner={isOwner} />
              ) : d.history.length === 0 ? (
                <p style={{ margin: 0, color: "var(--muted)" }}>Bu müşteriye ait randevu yok.</p>
              ) : (
                <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 10 }}>
                  {d.history.map((h) => {
                    const st = STATUS[h.status] ?? STATUS.onaylandi;
                    return (
                      <li key={h.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, border: "1px solid var(--line)", opacity: h.status === "iptal" ? 0.6 : 1 }}>
                        <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
                          <strong>{h.serviceName}</strong>
                          <span style={{ color: "var(--muted)", fontSize: ".88rem" }}>
                            {DATE_TIME_FMT.format(new Date(h.startsAt))}{h.staffId && staffNames[h.staffId] ? ` · ${staffNames[h.staffId]}` : ""}
                          </span>
                        </div>
                        <span style={{ padding: "4px 10px", borderRadius: 999, background: st.bg, color: st.fg, fontSize: ".8rem", fontWeight: 700, whiteSpace: "nowrap" }}>{st.label}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function Field({ l, v }: { l: string; v: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 12px", borderBottom: "1px solid var(--line)", fontSize: ".9rem" }}>
      <dt style={{ color: "var(--muted)" }}>{l}</dt>
      <dd style={{ margin: 0, textAlign: "right" }}>{v}</dd>
    </div>
  );
}
