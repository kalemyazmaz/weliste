"use client";

import Link from "next/link";
import { useState } from "react";
import type { AdminTenant, PlanStatus } from "@/lib/admin-platform";
import { Msg, useAdmin } from "../admin-client";
import { DAY, TL, today, addDays } from "../fmt";

const STATUS: Record<PlanStatus, string> = { trial: "Deneme", active: "Aktif", past_due: "Ödeme gecikti", cancelled: "İptal" };
const TONE: Record<PlanStatus, string> = { trial: "info", active: "ok", past_due: "warn", cancelled: "bad" };
type Edit = { plan: string; planStatus: PlanStatus; planStartedAt: string; planEndsAt: string };

export function SubscriptionsTable({ tenants, packages, focus }: { tenants: AdminTenant[]; packages: Array<{ id: string; name: string; priceTl: number }>; focus: string | null }) {
  const { busy, msg, run } = useAdmin();
  const [filter, setFilter] = useState<"all" | "expiring" | "expired" | PlanStatus>("all");
  const [edit, setEdit] = useState<Record<string, Edit>>(() => {
    const t = focus ? tenants.find((x) => x.id === focus) : undefined;
    return t ? { [t.id]: { plan: t.plan, planStatus: t.planStatus, planStartedAt: t.planStartedAt ?? "", planEndsAt: t.planEndsAt ?? "" } } : {};
  });
  const now = today(), soon = addDays(now, 14);
  const rows = tenants.filter((t) => {
    if (filter === "all") return true;
    if (filter === "expiring") return Boolean(t.planEndsAt && t.planEndsAt >= now && t.planEndsAt <= soon);
    if (filter === "expired") return Boolean(t.planEndsAt && t.planEndsAt < now);
    return t.planStatus === filter;
  }).sort((a, b) => (a.id === focus ? -1 : b.id === focus ? 1 : 0));
  const pkg = (id: string) => packages.find((p) => p.id === id)?.name ?? id;

  async function save(t: AdminTenant) {
    const e = edit[t.id];
    const ok = await run(t.id, `/api/admin/tenants/${t.id}`, "PATCH", { kind: "subscription", ...e, planStartedAt: e.planStartedAt || null, planEndsAt: e.planEndsAt || null }, `${t.name}: üyelik güncellendi.`);
    if (ok) setEdit((x) => { const y = { ...x }; delete y[t.id]; return y; });
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="adm-tabs">
        {([["all", "Tümü"], ["active", "Aktif"], ["trial", "Deneme"], ["past_due", "Ödeme gecikti"], ["cancelled", "İptal"], ["expiring", "14 gün içinde bitecek"], ["expired", "Süresi dolmuş"]] as const).map(([k, l]) => (
          <button key={k} type="button" className={filter === k ? "is-on" : ""} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      <Msg msg={msg} />
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>İşletme</th><th>Paket</th><th>Durum</th><th>Başlangıç</th><th>Bitiş</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="adm-empty">Kayıt yok.</td></tr>}
            {rows.map((t) => {
              const e = edit[t.id];
              const expired = t.planEndsAt && t.planEndsAt < now;
              if (!e) return (
                <tr key={t.id}>
                  <td><strong>{t.name}</strong><small>{t.ownerEmail}</small></td>
                  <td>{pkg(t.plan)}</td>
                  <td><span className={`adm-pill adm-pill--${TONE[t.planStatus]}`}>{STATUS[t.planStatus]}</span>{expired && <small style={{ color: "#A12A1C" }}>süresi doldu</small>}</td>
                  <td>{DAY(t.planStartedAt)}</td>
                  <td>{t.planEndsAt ? DAY(t.planEndsAt) : "Süresiz"}</td>
                  <td><div className="acts">
                    <button type="button" className="adm-btn" onClick={() => setEdit({ ...edit, [t.id]: { plan: t.plan, planStatus: t.planStatus, planStartedAt: t.planStartedAt ?? "", planEndsAt: t.planEndsAt ?? "" } })}>Düzenle</button>
                    <Link className="adm-btn" href={`/admin/kayitlar?type=tenant&id=${t.id}`}>Geçmiş</Link>
                  </div></td>
                </tr>
              );
              const set = (p: Partial<Edit>) => setEdit({ ...edit, [t.id]: { ...e, ...p } });
              return (
                <tr key={t.id} style={{ background: "var(--subtle)" }}>
                  <td><strong>{t.name}</strong><small>{t.ownerEmail}</small></td>
                  <td><label className="adm-field"><span className="sr-only">Paket</span><select value={e.plan} onChange={(x) => set({ plan: x.target.value })}>{packages.map((p) => <option key={p.id} value={p.id}>{p.name} · {TL(p.priceTl)}</option>)}</select></label></td>
                  <td><label className="adm-field"><span className="sr-only">Durum</span><select value={e.planStatus} onChange={(x) => set({ planStatus: x.target.value as PlanStatus })}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></td>
                  <td><label className="adm-field"><span className="sr-only">Başlangıç</span><input type="date" value={e.planStartedAt} onChange={(x) => set({ planStartedAt: x.target.value })} /></label></td>
                  <td><label className="adm-field"><span className="sr-only">Bitiş</span><input type="date" value={e.planEndsAt} onChange={(x) => set({ planEndsAt: x.target.value })} /></label>
                    <small><button type="button" className="ae-link" onClick={() => set({ planEndsAt: addDays(e.planEndsAt && e.planEndsAt > now ? e.planEndsAt : now, 30) })}>+30 gün</button> · <button type="button" className="ae-link" onClick={() => set({ planEndsAt: addDays(e.planEndsAt && e.planEndsAt > now ? e.planEndsAt : now, 365) })}>+1 yıl</button> · <button type="button" className="ae-link" onClick={() => set({ planEndsAt: "" })}>süresiz</button></small>
                  </td>
                  <td><div className="acts">
                    <button type="button" className="adm-btn adm-btn--primary" disabled={busy === t.id} onClick={() => void save(t)}>{busy === t.id ? "Kaydediliyor…" : "Kaydet"}</button>
                    <button type="button" className="adm-btn" onClick={() => setEdit((x) => { const y = { ...x }; delete y[t.id]; return y; })}>Vazgeç</button>
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
