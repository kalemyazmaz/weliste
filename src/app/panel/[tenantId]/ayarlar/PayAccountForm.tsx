"use client";

import { useState } from "react";
import type { PayAccount } from "@/lib/pay-account";

// Stüdyo tahsilat hesabı: müşteri finans ekranında ve WhatsApp ödeme hatırlatmasında gösterilir.
export function PayAccountForm({ tenantId, initial }: { tenantId: string; initial: PayAccount }) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/tenants/${tenantId}/pay-account`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) });
    setBusy(false);
    if (res.ok) { setV((await res.json()) as PayAccount); setMsg({ ok: true, text: "Tahsilat hesabı kaydedildi." }); return; }
    const data = (await res.json().catch(() => ({}))) as { fields?: string[] };
    const f = data.fields ?? [];
    setMsg({ ok: false, text: f.includes("iban") ? "IBAN geçersiz. TR ile başlayan 26 karakterlik IBAN'ı kontrol edin." : f.includes("holder") ? "Hesap sahibinin adını yazın." : "Kaydedilemedi." });
  }
  return (
    <section className="ks-card" id="tahsilat-hesabi">
      <header className="ks-card__head"><div><h2>Tahsilat hesabı</h2><p>Havale/EFT için IBAN. Müşteri finans ekranında “Kopyala” düğmesiyle ve ödeme hatırlatma mesajında görünür. Boş bırakırsanız gösterilmez.</p></div></header>
      <form onSubmit={save} className="pa-form">
        <label className="ap-field">IBAN<input className="ap-input" value={v.iban} onChange={(e) => setV({ ...v, iban: e.target.value })} placeholder="TR00 0000 0000 0000 0000 0000 00" inputMode="text" autoComplete="off" spellCheck={false} maxLength={34} /></label>
        <label className="ap-field">Hesap sahibi<input className="ap-input" value={v.holder} onChange={(e) => setV({ ...v, holder: e.target.value })} maxLength={120} placeholder="Siyah Stüdyo Fotoğrafçılık Ltd. Şti." /></label>
        <label className="ap-field">Banka (isteğe bağlı)<input className="ap-input" value={v.bank} onChange={(e) => setV({ ...v, bank: e.target.value })} maxLength={60} placeholder="Garanti BBVA" /></label>
        <div className="pa-form__foot">
          {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "te-ok" : "ap-error"}>{msg.text}</p>}
          <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
        </div>
      </form>
    </section>
  );
}
