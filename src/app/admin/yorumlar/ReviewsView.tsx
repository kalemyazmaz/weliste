"use client";

import { useState } from "react";
import type { AdminReview } from "@/lib/admin-platform";
import { Msg, useAdmin } from "../admin-client";
import { DAY } from "../fmt";

const LABEL: Record<string, string> = { pending: "Bekliyor", shown: "Yayında", hidden: "Gizli" };
const TONE: Record<string, string> = { pending: "warn", shown: "ok", hidden: "bad" };

export function ReviewsView({ reviews, initial }: { reviews: AdminReview[]; initial: string }) {
  const { busy, msg, run } = useAdmin();
  const [f, setF] = useState(initial);
  const rows = reviews.filter((r) => f === "all" || r.status === f);
  const set = (r: AdminReview, status: string) => run(r.id, `/api/admin/reviews/${r.id}`, "PATCH", { status }, `Yorum: ${LABEL[status]}`);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="adm-tabs">
        {(["all", "pending", "shown", "hidden"] as const).map((k) => <button key={k} type="button" className={f === k ? "is-on" : ""} aria-pressed={f === k} onClick={() => setF(k)}>{k === "all" ? "Tümü" : LABEL[k]} ({k === "all" ? reviews.length : reviews.filter((r) => r.status === k).length})</button>)}
      </div>
      <Msg msg={msg} />
      <div className="adm-tablewrap">
        <table className="adm-table">
          <thead><tr><th>Firma</th><th>Yorum</th><th>Puan</th><th>Tarih</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="adm-empty">Yorum yok.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.tenantName}</strong></td>
                <td style={{ maxWidth: 480 }}><strong>{r.customerName || "Adsız"}</strong><small style={{ whiteSpace: "pre-wrap", color: "var(--text)" }}>{r.body || "—"}</small></td>
                <td aria-label={`${r.rating} yıldız`}>{"★".repeat(r.rating)}<span style={{ opacity: .3 }}>{"★".repeat(5 - r.rating)}</span></td>
                <td>{DAY(r.createdAt)}</td>
                <td><span className={`adm-pill adm-pill--${TONE[r.status]}`}>{LABEL[r.status]}</span></td>
                <td><div className="acts">
                  {r.status !== "shown" && <button type="button" className="adm-btn adm-btn--primary" disabled={busy === r.id} onClick={() => void set(r, "shown")}>Göster</button>}
                  {r.status !== "hidden" && <button type="button" className="adm-btn" disabled={busy === r.id} onClick={() => void set(r, "hidden")}>Gizle</button>}
                  <button type="button" className="adm-btn adm-btn--danger" disabled={busy === r.id} onClick={() => { if (confirm("Yorum kalıcı olarak silinsin mi?")) void run(r.id, `/api/admin/reviews/${r.id}`, "DELETE", undefined, "Yorum silindi."); }}>Sil</button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
