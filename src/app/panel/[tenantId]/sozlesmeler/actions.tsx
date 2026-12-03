"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export const STATUS_LABEL: Record<string, string> = {
  taslak: "Taslak", imza_bekliyor: "İmza bekliyor", kismen_imzalandi: "Kısmen imzalandı", imzalandi: "İmzalandı", iptal: "İptal edildi", tamamlandi: "Tamamlandı",
};
export const STATUS_TONE: Record<string, string> = { taslak: "muted", imza_bekliyor: "warn", kismen_imzalandi: "warn", imzalandi: "ok", iptal: "danger", tamamlandi: "done" };
export const METHOD_LABEL: Record<string, string> = { dijital: "Dijital", islak: "Islak imza" };
export const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
export const dayTr = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

export function StatusChip({ status }: { status: string }) {
  return <span className={`ctr-chip ctr-chip--${STATUS_TONE[status] ?? "muted"}`}>{STATUS_LABEL[status] ?? status}</span>;
}

const ERR: Record<string, string> = {
  locked: "Bu aşamada değiştirilemez.", superseded: "Bu sözleşmenin yeni bir revizyonu var.", customer_signed: "Müşteri imzaladı; bağlantı yenilenemez.",
  is_draft: "Taslak sözleşme revize edilmez; doğrudan güncelleyin.", not_signed: "Önce imzalanmalı.", contract_exists: "Bu rezervasyonun açık bir sözleşmesi var.",
  reservation_is_offer: "Teklif aşamasındaki rezervasyon için sözleşme hazırlanamaz; önce rezervasyona çevirin.", template_unpublished: "Seçilen şablonun yayınlanmış sürümü yok.",
  not_signable: "Bu sözleşme şu an imzalanamaz.", already_signed: "Bu taraf zaten imzaladı.",
};
export async function contractCall(tenantId: string, id: string, body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown>; error: string }> {
  const r = await fetch(`/api/tenants/${tenantId}/venue/contracts/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  const code = String(data.error ?? "");
  const fields = (data.fields as string[] | undefined) ?? [];
  return { ok: r.ok, data, error: r.ok ? "" : ERR[code] ?? (fields.includes("customerPhone") ? "Rezervasyonda geçerli bir cep telefonu yok." : fields.length ? `Eksik ya da hatalı alan: ${fields.join(", ")}` : "İşlem yapılamadı.") };
}

// İmza bağlantısı penceresi: bağlantı yalnızca bir kez gösterilir; kopyala ya da WhatsApp ile gönder.
export function LinkDialog({ url, expiresAt, phone, name, onClose }: { url: string; expiresAt: string | null; phone: string; name: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `Merhaba ${name}, sözleşmenizi aşağıdaki bağlantıdan okuyup imzalayabilirsiniz${expiresAt ? ` (${new Date(expiresAt).toLocaleDateString("tr-TR")} tarihine kadar geçerli)` : ""}:\n${url}`;
  return (
    <div className="dr-overlay ctr-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ctr-dialog" role="dialog" aria-modal="true" aria-label="İmza bağlantısı">
        <h2>İmza bağlantısı hazır</h2>
        <p className="ca-muted">Bağlantı yalnızca şimdi gösterilir. Yeniden gönderirseniz yeni bağlantı oluşur, eskisi geçersiz olur.</p>
        <input className="ap-input" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="İmza bağlantısı" />
        <div className="ctr-dialog__acts">
          <button type="button" className="btn btn--ghost" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { /* yok */ } }}>{copied ? "Kopyalandı" : "Mesajı kopyala"}</button>
          <a className="btn btn--primary" href={`https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">WhatsApp ile gönder</a>
          <button type="button" className="btn btn--ghost" onClick={onClose}>Kapat</button>
        </div>
      </div>
    </div>
  );
}

// Satır / detay işlem menüsü.
export function ContractMenu({ tenantId, c, compact }: { tenantId: string; c: { id: string; status: string; signMethod: string; superseded: boolean; customerPhone: string; customerName: string }; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<{ url: string; expiresAt: string | null } | null>(null);
  const [err, setErr] = useState("");
  const pdf = `/api/tenants/${tenantId}/venue/contracts/${c.id}/pdf`;
  const signed = c.status === "imzalandi" || c.status === "tamamlandi";
  const waiting = c.status === "imza_bekliyor" || c.status === "kismen_imzalandi";
  async function run(body: Record<string, unknown>, after?: (d: Record<string, unknown>) => void) {
    setErr(""); setOpen(false);
    const r = await contractCall(tenantId, c.id, body);
    if (!r.ok) { setErr(r.error); return; }
    after?.(r.data);
    router.refresh();
  }
  return (
    <div className="ctr-menu">
      <button type="button" className={compact ? "ap-icon-btn ap-icon-btn--box" : "btn btn--ghost btn--sm"} aria-haspopup="menu" aria-expanded={open} aria-label="İşlemler" onClick={() => setOpen(!open)}>{compact ? "⋯" : "İşlemler ▾"}</button>
      {open && (
        <div className="ctr-menu__list" role="menu" onMouseLeave={() => setOpen(false)}>
          <a role="menuitem" href={`/panel/${tenantId}/sozlesmeler/${c.id}`}>Görüntüle</a>
          <a role="menuitem" href={`${pdf}?indir=1`}>PDF indir</a>
          <a role="menuitem" href={pdf} target="_blank" rel="noopener noreferrer">Yazdır</a>
          {signed && <a role="menuitem" href={`/panel/${tenantId}/sozlesmeler/${c.id}#belgeler`}>İmzalı belgeyi görüntüle</a>}
          {waiting && c.signMethod === "dijital" && c.status === "imza_bekliyor" && <button role="menuitem" type="button" onClick={() => run({ action: "send" }, (d) => d.url && setLink({ url: String(d.url), expiresAt: (d.expiresAt as string) ?? null }))}>İmza bağlantısını yeniden gönder</button>}
          {!c.superseded && c.status !== "taslak" && <button role="menuitem" type="button" onClick={() => { if (window.confirm("Güncel verilerle yeni bir revizyon taslağı oluşturulsun mu?")) run({ action: "revise" }, (d) => router.push(`/panel/${tenantId}/sozlesmeler/${String(d.id)}`)); }}>Revizyon oluştur</button>}
          {c.status !== "iptal" && c.status !== "tamamlandi" && <button role="menuitem" type="button" className="is-danger" onClick={() => { const reason = window.prompt("İptal nedeni"); if (reason && reason.trim().length >= 3) run({ action: "cancel", reason }); }}>İptal et</button>}
        </div>
      )}
      {err && <p role="alert" className="ctr-err">{err}</p>}
      {link && <LinkDialog url={link.url} expiresAt={link.expiresAt} phone={c.customerPhone} name={c.customerName} onClose={() => setLink(null)} />}
    </div>
  );
}
