"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import type { AdminUser } from "@/lib/admin";
import { Msg, useAdmin } from "../admin-client";
import { DAY } from "../fmt";
import { Credentials } from "../Credentials";

const fold = (s: string) => s.toLocaleLowerCase("tr-TR");
const ROLE: Record<string, string> = { owner: "sahip", staff: "ekip" };
type T = { id: string; name: string };
type NewUser = { email: string; tenantId: string; role: "owner" | "staff"; isAdmin: boolean };

export function UsersTable({ users, tenants, initialTenant }: { users: AdminUser[]; tenants: T[]; initialTenant: string }) {
  const { busy, msg, run } = useAdmin();
  const [q, setQ] = useState("");
  const [f, setF] = useState<"all" | "admin" | "disabled">("all");
  const [tenant, setTenant] = useState(initialTenant);
  const [open, setOpen] = useState<string | null>(null);
  const [nu, setNu] = useState<NewUser | null>(null);
  const [cred, setCred] = useState<{ email: string; password: string } | null>(null);
  const [email, setEmail] = useState("");
  const [add, setAdd] = useState<{ tenantId: string; role: "owner" | "staff" }>({ tenantId: "", role: "staff" });
  const rows = users.filter((u) => (f === "all" || (f === "admin" ? u.isAdmin : u.disabled)) && (!tenant || u.memberships.some((m) => m.tenantId === tenant)) && (!q || fold(`${u.email} ${u.tenants.join(" ")}`).includes(fold(q))));
  const flag = (u: AdminUser, body: { isAdmin?: boolean; disabled?: boolean }) => run(u.id, `/api/admin/users/${u.id}`, "PATCH", body, `${u.email} güncellendi.`);
  const edit = (u: AdminUser, body: Record<string, unknown>, ok: string) => run(u.id, `/api/admin/users/${u.id}`, "PATCH", body, ok);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!nu) return;
    const out = await run("new", "/api/admin/users", "POST", { email: nu.email, isAdmin: nu.isAdmin, ...(nu.tenantId ? { tenantId: nu.tenantId, role: nu.role } : {}) }, `${nu.email} oluşturuldu.`);
    if (out) { setNu(null); setCred({ email: String(out.email), password: String(out.password) }); }
  }
  async function resetPassword(u: AdminUser) {
    if (!confirm(`${u.email} için geçici şifre oluşturulsun mu? Mevcut şifresi geçersiz olur ve açık oturumları kapanır.`)) return;
    const out = await edit(u, { kind: "password" }, `${u.email}: geçici şifre oluşturuldu.`);
    if (out && typeof out.password === "string") { setCred({ email: u.email, password: out.password }); window.scrollTo({ top: 0, behavior: "smooth" }); }
  }
  function toggle(u: AdminUser) {
    setOpen(open === u.id ? null : u.id);
    setEmail(u.email);
    setAdd({ tenantId: "", role: "staff" });
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div><button type="button" className="adm-btn adm-btn--lg adm-btn--primary" onClick={() => { setCred(null); setNu(nu ? null : { email: "", tenantId: tenant, role: "staff", isAdmin: false }); }}>{nu ? "Formu kapat" : "+ Yeni kullanıcı"}</button></div>
      {cred && <Credentials email={cred.email} password={cred.password} onClose={() => setCred(null)} />}
      {nu && (
        <form className="adm-card adm-form" onSubmit={create}>
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Yeni kullanıcı</h2>
          <div className="row">
            <label className="adm-field">E-posta<input type="email" required maxLength={254} value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} placeholder="ornek@firma.com" /></label>
            <label className="adm-field">İşletme (isteğe bağlı)<select value={nu.tenantId} onChange={(e) => setNu({ ...nu, tenantId: e.target.value })}>
              <option value="">İşletmeye ekleme</option>
              {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select></label>
            <label className="adm-field">Rol<select value={nu.role} disabled={!nu.tenantId} onChange={(e) => setNu({ ...nu, role: e.target.value as NewUser["role"] })}>
              <option value="staff">Ekip üyesi</option><option value="owner">Sahip</option>
            </select></label>
          </div>
          <label className="adm-check" style={{ flex: "0 0 auto" }}><input type="checkbox" checked={nu.isAdmin} onChange={(e) => setNu({ ...nu, isAdmin: e.target.checked })} />Platform yöneticisi (tüm yönetim panelini kullanabilir)</label>
          <p className="adm-muted" style={{ margin: 0 }}>Hesap geçici şifreyle açılır; şifre size bir kez gösterilir ve ilk girişte değiştirilmesi istenir.</p>
          <div><button className="adm-btn adm-btn--lg adm-btn--primary" disabled={busy === "new"}>{busy === "new" ? "Oluşturuluyor…" : "Kullanıcıyı oluştur"}</button></div>
        </form>
      )}
      <div className="adm-filter">
        <div className="adm-tabs" style={{ flex: "1 1 auto" }}>
          {([["all", `Tümü (${users.length})`], ["admin", `Yöneticiler (${users.filter((u) => u.isAdmin).length})`], ["disabled", `Devre dışı (${users.filter((u) => u.disabled).length})`]] as const).map(([k, l]) => (
            <button key={k} type="button" className={f === k ? "is-on" : ""} aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>
          ))}
        </div>
        <label className="adm-field" style={{ flex: "0 1 220px" }}>İşletme<select value={tenant} onChange={(e) => setTenant(e.target.value)}>
          <option value="">Tümü</option>
          {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select></label>
        <label className="adm-field" style={{ flex: "0 1 240px" }}>Ara<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="E-posta veya firma" /></label>
      </div>
      <Msg msg={msg} />
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>E-posta</th><th>İşletmeler</th><th>Kayıt</th><th>Son giriş</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="adm-empty">Kayıt yok.</td></tr>}
            {rows.map((u) => (
              <Fragment key={u.id}>
                <tr>
                  <td style={{ overflowWrap: "anywhere" }}><strong>{u.email}</strong>{u.mustChangePassword && <small>Geçici şifre: henüz değiştirilmedi</small>}</td>
                  <td>{u.memberships.length ? u.memberships.map((m) => `${m.name} (${ROLE[m.role]})`).join(", ") : <span className="adm-muted">—</span>}</td>
                  <td>{DAY(u.createdAt)}</td>
                  <td>{DAY(u.lastSeen)}</td>
                  <td>{u.isAdmin && <span className="adm-pill adm-pill--info">Yönetici</span>} {u.disabled ? <span className="adm-pill adm-pill--bad">Devre dışı</span> : <span className="adm-pill adm-pill--ok">Etkin</span>}</td>
                  <td><div className="acts">
                    <button type="button" className="adm-btn adm-btn--primary" aria-expanded={open === u.id} onClick={() => toggle(u)}>Düzenle</button>
                    <button type="button" className={`adm-btn${u.disabled ? "" : " adm-btn--danger"}`} disabled={busy === u.id} onClick={() => { if (u.disabled || confirm(`${u.email} devre dışı bırakılsın mı?`)) void flag(u, { disabled: !u.disabled }); }}>{u.disabled ? "Etkinleştir" : "Devre dışı bırak"}</button>
                  </div></td>
                </tr>
                {open === u.id && (
                  <tr>
                    <td colSpan={6}>
                      <div className="adm-form" style={{ maxWidth: 760 }}>
                        <form className="row" onSubmit={(e) => { e.preventDefault(); void edit(u, { kind: "email", email }, "E-posta güncellendi."); }}>
                          <label className="adm-field">E-posta<input type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
                          <div style={{ alignSelf: "end" }}><button className="adm-btn" disabled={busy === u.id || email.trim().toLowerCase() === u.email}>E-postayı kaydet</button></div>
                        </form>
                        <div>
                          <p className="adm-field" style={{ marginBottom: 6 }}>İşletmeleri</p>
                          {u.memberships.length === 0 && <p className="adm-muted" style={{ margin: 0 }}>Hiçbir işletmeye bağlı değil.</p>}
                          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
                            {u.memberships.map((m) => (
                              <li key={m.tenantId} className="acts" style={{ justifyContent: "flex-start", alignItems: "center" }}>
                                <span style={{ minWidth: 200 }}><b>{m.name}</b></span>
                                <span className="adm-field" style={{ flex: "0 0 150px" }}><select aria-label={`${m.name} rolü`} value={m.role} disabled={busy === u.id} onChange={(e) => void edit(u, { kind: "addMembership", tenantId: m.tenantId, role: e.target.value }, "Rol güncellendi.")}>
                                  <option value="owner">Sahip</option><option value="staff">Ekip üyesi</option>
                                </select></span>
                                <button type="button" className="adm-btn adm-btn--danger" disabled={busy === u.id} onClick={() => { if (confirm(`${u.email}, ${m.name} işletmesinden çıkarılsın mı?`)) void edit(u, { kind: "removeMembership", tenantId: m.tenantId }, "İşletmeden çıkarıldı."); }}>Çıkar</button>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <form className="row" onSubmit={(e) => { e.preventDefault(); if (add.tenantId) void edit(u, { kind: "addMembership", ...add }, "İşletmeye eklendi.").then((ok) => ok && setAdd({ tenantId: "", role: "staff" })); }}>
                          <label className="adm-field">İşletmeye ekle<select value={add.tenantId} onChange={(e) => setAdd({ ...add, tenantId: e.target.value })}>
                            <option value="">Seçin</option>
                            {tenants.filter((t) => !u.memberships.some((m) => m.tenantId === t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                          </select></label>
                          <label className="adm-field">Rol<select value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value as "owner" | "staff" })}><option value="staff">Ekip üyesi</option><option value="owner">Sahip</option></select></label>
                          <div style={{ alignSelf: "end" }}><button className="adm-btn" disabled={busy === u.id || !add.tenantId}>Ekle</button></div>
                        </form>
                        <div className="acts" style={{ justifyContent: "flex-start" }}>
                          <button type="button" className="adm-btn" disabled={busy === u.id} onClick={() => void resetPassword(u)}>Geçici şifre oluştur</button>
                          <button type="button" className="adm-btn" disabled={busy === u.id} onClick={() => { if (u.isAdmin || confirm(`${u.email} yönetici yapılsın mı? Tüm platformu yönetebilir.`)) void flag(u, { isAdmin: !u.isAdmin }); }}>{u.isAdmin ? "Yöneticiliği kaldır" : "Yönetici yap"}</button>
                          <Link className="adm-btn" href={`/admin/kayitlar?type=user&id=${u.id}`}>İşlem geçmişi</Link>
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
