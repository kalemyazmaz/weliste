"use client";

import { useState } from "react";
import { Msg, useAdmin } from "../admin-client";

export function CommissionRates({ rates }: { rates: Array<{ packageId: string; name: string; pct: number }> }) {
  const { busy, msg, run } = useAdmin();
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(rates.map((r) => [r.packageId, String(r.pct)])));
  return (
    <div className="adm-form">
      <Msg msg={msg} />
      {rates.map((r) => (
        <form key={r.packageId} className="adm-filter" onSubmit={(e) => { e.preventDefault(); void run(r.packageId, `/api/admin/commissions/${r.packageId}`, "PATCH", { pct: Number(v[r.packageId]) }, `${r.name}: komisyon %${v[r.packageId]}`); }}>
          <label className="adm-field">{r.name} (%)<input type="number" min={0} max={100} step="0.01" value={v[r.packageId]} onChange={(e) => setV({ ...v, [r.packageId]: e.target.value })} /></label>
          <button className="adm-btn adm-btn--lg" disabled={busy === r.packageId || Number(v[r.packageId]) === r.pct}>Kaydet</button>
        </form>
      ))}
    </div>
  );
}
