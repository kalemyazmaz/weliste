"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import type { AdminTenant, ApprovalStatus } from "@/lib/admin-platform";
import { SECTORS, type SectorKey } from "@/lib/sectors";
import { Msg, useAdmin } from "../admin-client";
import { DAY, NUM, TL } from "../fmt";
import { Credentials } from "../Credentials";
import { TenantForm, type TenantFormValue } from "./TenantForm";

const LABEL: Record<ApprovalStatus, string> = { pending: "Onay bekliyor", approved: "Onaylı", rejected: "Reddedildi", suspended: "Askıya alındı" };
const TONE: Record<ApprovalStatus, string> = { pending: "warn", approved: "ok", rejected: "bad", suspended: "bad" };
const fold = (s: string) => s.toLocaleLowerCase("tr-TR");

export function TenantsTable({ tenants, packages, initialStatus }: { tenants: AdminTenant[]; packages: Array<{ id: string; name: string }>; initialStatus: string }) {
  const { busy, msg, run } = useAdmin();
  const [status, setStatus] = useState(initialStatus);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [form, setForm] = useState<{ id: string | null; v: TenantFormValue } | null>(null);
  const [cred, setCred] = useState<{ email: string; password: string } | null>(null);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: tenants.length };
    for (const t of tenants) c[t.approvalStatus] = (c[t.approvalStatus] ?? 0) + 1;
    return c;
  }, [tenants]);
  const rows = tenants.filter((t) => (status === "all" || t.approvalStatus === status) && (!q || fold(`${t.name} ${t.city} ${t.district} ${t.ownerName} ${t.ownerEmail}`).includes(fold(q))));
  const pkg = (id: string) => packages.find((p) => p.id === id)?.name ?? id;

  async function act(t: AdminTenant, s: ApprovalStatus) {
    if ((s === "rejected" || s === "suspended") && note.trim().length < 3) { alert("Lütfen gerekçe yazın (firmaya gösterilir)."); return; }
    const ok = await run(t.id, `/api/admin/tenants/${t.id}`, "PATCH", { kind: "approval", status: s, note: s === "approved" ? "" : note }, `${t.name}: ${LABEL[s]}`);
    if (ok) { setOpen(null); setNote(""); }
  }

  const blank: TenantFormValue = { name: "", sector: "", city: "", district: "", ownerName: "", ownerEmail: "", plan: packages[0]?.id ?? "starter", approvalStatus: "approved" };
  async function save(v: TenantFormValue) {
    if (!form) return;
    if (form.id) {
      const ok = await run("form", `/api/admin/tenants/${form.id}`, "PATCH", { kind: "details", name: v.name, sector: v.sector, city: v.city, district: v.district, ownerName: v.ownerName }, `${v.name}: bilgiler güncellendi.`);
      if (ok) setForm(null);
      return;
    }
    const out = await run("form", "/api/admin/tenants", "POST", v, `${v.name} oluşturuldu.`);
    if (out) {
      setForm(null);
      if (typeof out.password === "string") setCred({ email: String(out.email), password: out.password });
    }
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div><button type="button" className="adm-btn adm-btn--lg adm-btn--primary" onClick={() => { setCred(null); setForm(form && !form.id ? null : { id: null, v: blank }); }}>{form && !form.id ? "Formu kapat" : "+ Yeni işletme"}</button></div>
      {cred && <Credentials email={cred.email} password={cred.password} onClose={() => setCred(null)} />}
      {form && <TenantForm key={form.id ?? "new"} initial={form.v} packages={packages} isNew={!form.id} busy={busy === "form"} onSubmit={(v) => void save(v)} onCancel={() => setForm(null)} />}
      <div className="adm-filter">
        <div className="adm-tabs" role="tablist" style={{ flex: "1 1 auto" }}>
          {(["all", "pending", "approved", "suspended", "rejected"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? "is-on" : ""} onClick={() => setStatus(k)}>
              {k === "all" ? "Tümü" : LABEL[k]} <span>({counts[k] ?? 0})</span>
            </button>
          ))}
        </div>
        <label className="adm-field" style={{ flex: "0 1 260px" }}>Ara<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Firma, şehir veya e-posta" /></label>
      </div>
      <Msg msg={msg} />
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>İşletme</th><th>Kategori</th><th>Yetkili</th><th>Paket</th><th className="num">Rezervasyon</th><th className="num">Ödeme</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="adm-empty">Kayıt yok.</td></tr>}
            {rows.map((t) => (
              <Fragment key={t.id}>
                <tr>
                  <td><strong>{t.name}</strong><small>{[t.district, t.city].filter(Boolean).join(" / ")} · kayıt {DAY(t.createdAt)}{t.published ? " · profili yayında" : ""}</small></td>
                  <td>{t.sector ? SECTORS[t.sector as SectorKey]?.label ?? t.sector : "—"}</td>
                  <td style={{ overflowWrap: "anywhere" }}>{t.ownerName ? <><b>{t.ownerName}</b><br /></> : null}{t.ownerEmail || "—"}<small>{t.memberCount} üye</small></td>
                  <td>{pkg(t.plan)}<small>{t.planEndsAt ? `bitiş ${DAY(t.planEndsAt)}` : "süresiz"}</small></td>
                  <td className="num">{NUM(t.appointmentCount)}</td>
                  <td className="num">{TL(t.paidTl)}</td>
                  <td><span className={`adm-pill adm-pill--${TONE[t.approvalStatus]}`}>{LABEL[t.approvalStatus]}</span>{t.approvalNote && <small>{t.approvalNote}</small>}</td>
                  <td>
                    <div className="acts">
                      {t.approvalStatus !== "approved" && <button type="button" className="adm-btn adm-btn--primary" disabled={busy === t.id} onClick={() => void act(t, "approved")}>Onayla</button>}
                      <button type="button" className="adm-btn" aria-expanded={open === t.id} onClick={() => { setOpen(open === t.id ? null : t.id); setNote(t.approvalNote); }}>Diğer</button>
                    </div>
                  </td>
                </tr>
                {open === t.id && (
                  <tr>
                    <td colSpan={8}>
                      <div className="adm-form" style={{ maxWidth: 720 }}>
                        <label className="adm-field">Gerekçe (reddetme ve askıya almada zorunlu; firma panelinde görünür)<textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></label>
                        <div className="acts" style={{ justifyContent: "flex-start" }}>
                          <button type="button" className="adm-btn" onClick={() => { setCred(null); setForm({ id: t.id, v: { name: t.name, sector: t.sector ?? "", city: t.city, district: t.district, ownerName: t.ownerName, ownerEmail: t.ownerEmail, plan: t.plan, approvalStatus: "approved" } }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Bilgileri düzenle</button>
                          {t.approvalStatus !== "suspended" && t.approvalStatus !== "rejected" && <button type="button" className="adm-btn adm-btn--danger" disabled={busy === t.id} onClick={() => void act(t, "suspended")}>Askıya al</button>}
                          {t.approvalStatus === "pending" && <button type="button" className="adm-btn adm-btn--danger" disabled={busy === t.id} onClick={() => void act(t, "rejected")}>Reddet</button>}
                          {t.approvalStatus !== "pending" && <button type="button" className="adm-btn" disabled={busy === t.id} onClick={() => void act(t, "pending")}>Onay beklemeye al</button>}
                          <Link className="adm-btn" href={`/admin/abonelikler?firma=${t.id}`}>Üyeliği düzenle</Link>
                          <Link className="adm-btn" href={`/admin/odemeler?firma=${t.id}`}>Ödemeler</Link>
                          <Link className="adm-btn" href={`/admin/kayitlar?type=tenant&id=${t.id}`}>İşlem geçmişi</Link>
                          <Link className="adm-btn" href={`/admin/kullanicilar?firma=${t.id}`}>Kullanıcıları</Link>
                          {t.sector && t.approvalStatus === "approved" && <a className="adm-btn" href={`/randevu/${t.sector}/${t.id}`} target="_blank" rel="noreferrer">Sayfasını aç ↗</a>}
                          {t.sector && t.approvalStatus === "approved" && <a className="adm-btn" href={`/randevu/${t.sector}/${t.id}?duzenle=1`}>Profil şablonunu bu sayfada düzenle</a>}
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
