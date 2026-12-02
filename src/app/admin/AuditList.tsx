import Link from "next/link";
import type { AuditRow } from "@/lib/admin-audit";
import { DT, FIELD_LABEL, VALUE_LABEL } from "./fmt";

const ACTION: Record<string, string> = {
  "tenant.approved": "Firma onaylandı", "tenant.pending": "Firma onay beklemeye alındı", "tenant.rejected": "Firma reddedildi", "tenant.suspended": "Firma askıya alındı",
  "subscription.update": "Üyelik değiştirildi", "user.update": "Kullanıcı yetkisi değiştirildi", "package.update": "Paket güncellendi", "module.update": "Modül değiştirildi",
  "settings.update": "Site ayarı değiştirildi", "sector.update": "Kategori güncellendi", "review.moderate": "Yorum denetlendi", "review.delete": "Yorum silindi",
  "payment.create": "Ödeme kaydedildi", "payment.refund": "Ödeme iade edildi", "payment.restore": "İade geri alındı", "payment.delete": "Ödeme silindi",
  "campaign.create": "Kampanya oluşturuldu", "campaign.update": "Kampanya güncellendi", "campaign.delete": "Kampanya silindi", "commission.update": "Komisyon oranı değişti",
  "announcement.create": "Duyuru oluşturuldu", "announcement.update": "Duyuru güncellendi", "announcement.delete": "Duyuru silindi",
  "page.create": "Sayfa oluşturuldu", "page.update": "Sayfa güncellendi", "page.delete": "Sayfa silindi", "ticket.reply": "Destek yanıtı", "ticket.status": "Destek durumu",
};
const show = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "evet" : "hayır";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
  if (typeof v === "object") return JSON.stringify(v).slice(0, 160);
  const s = VALUE_LABEL[String(v)] ?? String(v);
  return s.length > 160 ? `${s.slice(0, 160)}…` : s;
};

// Yönetici işlem kaydı: kim, ne zaman, hangi değişikliği yaptı (önceki → sonraki).
export function AuditList({ rows, compact }: { rows: AuditRow[]; compact?: boolean }) {
  if (!rows.length) return <p className="adm-empty">Henüz kayıt yok.</p>;
  return (
    <div className="adm-tablewrap">
      <table className="adm-table">
        <thead><tr><th>Zaman</th><th>Yönetici</th><th>İşlem</th>{!compact && <th>Değişiklik</th>}</tr></thead>
        <tbody>
          {rows.map((r) => {
            const b = (r.before ?? {}) as Record<string, unknown>, a = (r.after ?? {}) as Record<string, unknown>;
            const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
            return (
              <tr key={r.id}>
                <td style={{ whiteSpace: "nowrap" }}>{DT(r.createdAt)}</td>
                <td style={{ overflowWrap: "anywhere" }}>{r.actorEmail || "—"}</td>
                <td>
                  <strong>{ACTION[r.action] ?? r.action}</strong>
                  <small><Link href={`/admin/kayitlar?type=${r.targetType}&id=${encodeURIComponent(r.targetId)}`}>{r.targetLabel || r.targetId}</Link></small>
                </td>
                {!compact && (
                  <td>
                    <dl className="adm-diff">
                      {keys.slice(0, 8).map((k) => (
                        <div key={k}>
                          <dt>{FIELD_LABEL[k] ?? k}:</dt>
                          {r.before !== null && <del>{show(b[k])}</del>}
                          {r.after !== null && <ins>{r.before !== null ? "→ " : ""}{show(a[k])}</ins>}
                        </div>
                      ))}
                    </dl>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
