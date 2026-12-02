"use client";

import Link from "next/link";
import { useState } from "react";
import type { AdminUser } from "@/lib/admin";
import { Msg, useAdmin } from "../admin-client";
import { DAY } from "../fmt";

const fold = (s: string) => s.toLocaleLowerCase("tr-TR");

export function UsersTable({ users }: { users: AdminUser[] }) {
  const { busy, msg, run } = useAdmin();
  const [q, setQ] = useState("");
  const [f, setF] = useState<"all" | "admin" | "disabled">("all");
  const rows = users.filter((u) => (f === "all" || (f === "admin" ? u.isAdmin : u.disabled)) && (!q || fold(`${u.email} ${u.tenants.join(" ")}`).includes(fold(q))));
  const flag = (u: AdminUser, body: { isAdmin?: boolean; disabled?: boolean }) => run(u.id, `/api/admin/users/${u.id}`, "PATCH", body, `${u.email} güncellendi.`);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="adm-filter">
        <div className="adm-tabs" style={{ flex: "1 1 auto" }}>
          {([["all", `Tümü (${users.length})`], ["admin", `Yöneticiler (${users.filter((u) => u.isAdmin).length})`], ["disabled", `Devre dışı (${users.filter((u) => u.disabled).length})`]] as const).map(([k, l]) => (
            <button key={k} type="button" className={f === k ? "is-on" : ""} aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>
          ))}
        </div>
        <label className="adm-field" style={{ flex: "0 1 260px" }}>Ara<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="E-posta veya firma" /></label>
      </div>
      <Msg msg={msg} />
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>E-posta</th><th>İşletmeler</th><th>Kayıt</th><th>Son giriş</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="adm-empty">Kayıt yok.</td></tr>}
            {rows.map((u) => (
              <tr key={u.id}>
                <td style={{ overflowWrap: "anywhere" }}><strong>{u.email}</strong></td>
                <td>{u.tenants.length ? u.tenants.join(", ").replace(/\(owner\)/g, "(sahip)").replace(/\(staff\)/g, "(ekip)") : <span className="adm-muted">—</span>}</td>
                <td>{DAY(u.createdAt)}</td>
                <td>{DAY(u.lastSeen)}</td>
                <td>{u.isAdmin && <span className="adm-pill adm-pill--info">Yönetici</span>} {u.disabled ? <span className="adm-pill adm-pill--bad">Devre dışı</span> : <span className="adm-pill adm-pill--ok">Etkin</span>}</td>
                <td><div className="acts">
                  <button type="button" className="adm-btn" disabled={busy === u.id} onClick={() => { if (u.isAdmin || confirm(`${u.email} yönetici yapılsın mı? Tüm platformu yönetebilir.`)) void flag(u, { isAdmin: !u.isAdmin }); }}>{u.isAdmin ? "Yöneticiliği kaldır" : "Yönetici yap"}</button>
                  <button type="button" className={`adm-btn${u.disabled ? "" : " adm-btn--danger"}`} disabled={busy === u.id} onClick={() => { if (u.disabled || confirm(`${u.email} devre dışı bırakılsın mı?`)) void flag(u, { disabled: !u.disabled }); }}>{u.disabled ? "Etkinleştir" : "Devre dışı bırak"}</button>
                  <Link className="adm-btn" href={`/admin/kayitlar?type=user&id=${u.id}`}>Geçmiş</Link>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
