"use client";

import { useState } from "react";
import type { RDoc } from "@/lib/contract-layout";
import { ContractDocView } from "@/components/contract/ContractDocView";
import { SignaturePad } from "@/components/contract/SignaturePad";

type Data = { doc: RDoc; no: string; status: string; customerSigned: boolean; businessName: string; expiresAt: string; contentHash: string };

export function SignClient({ tenantId, token, data }: { tenantId: string; token: string; data: Data }) {
  const [name, setName] = useState("");
  const [img, setImg] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(data.customerSigned);
  const [err, setErr] = useState("");
  const api = `/api/imza/${tenantId}/${token}`;

  async function sign() {
    setBusy(true); setErr("");
    const r = await fetch(api, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, image: img, consent, contentHash: data.contentHash }) });
    setBusy(false);
    if (r.ok) { setDone(true); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    const d = (await r.json().catch(() => ({}))) as { error?: string; fields?: string[] };
    setErr(d.error === "content_changed" ? "Sözleşme içeriği güncellenmiş. Sayfayı yenileyip tekrar okuyun." : d.fields?.includes("image") ? "Lütfen imzanızı çizin." : d.fields?.includes("name") ? "Adınızı ve soyadınızı yazın." : d.error === "already_signed" ? "Bu sözleşme zaten imzalanmış." : "İmza kaydedilemedi. Bağlantının süresi dolmuş olabilir.");
  }

  return (
    <div className="sgn-wrap">
      <section className="sgn-intro">
        <h1>{data.doc.title}</h1>
        <p>Sözleşme No {data.no} · {data.businessName}</p>
        {done
          ? <p className="rv-msg is-ok">İmzanız kaydedildi. Teşekkür ederiz. İşletme de imzaladığında imzalı sözleşme işletmede saklanır; bir kopyasını isteyebilirsiniz.</p>
          : <p className="ca-muted">Lütfen sözleşmenin tamamını okuyun. Bağlantı {new Date(data.expiresAt).toLocaleDateString("tr-TR")} tarihine kadar geçerlidir.</p>}
        <a className="btn btn--ghost btn--sm" href={`${api}/pdf`}>PDF olarak indir</a>
      </section>
      <div className="sgn-paper"><ContractDocView doc={data.doc} /></div>
      {!done && (
        <section className="sgn-form" aria-label="İmza">
          <h2>Onay ve imza</h2>
          <label className="ap-field">Adınız soyadınız<input className="ap-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" /></label>
          <SignaturePad onChange={setImg} />
          <label className="sgn-consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>Sözleşmenin tamamını okudum, içeriğini anladım ve elektronik ortamda onaylıyorum.</span></label>
          <p className="ctd-note">İmza tarihi, saati, IP adresi ve tarayıcı bilgisi sözleşme içeriğinin özetiyle (SHA-256) birlikte kaydedilir. Bu işlem ekranda çizilen imza ve elektronik onaydır; güvenli elektronik imza (5070 sayılı Kanun) yerine geçmez.</p>
          {err && <p role="alert" className="rv-msg">{err}</p>}
          <button type="button" className="btn btn--primary" disabled={busy || !consent || !img || name.trim().length < 3} onClick={sign}>{busy ? "Kaydediliyor…" : "Sözleşmeyi imzala"}</button>
        </section>
      )}
    </div>
  );
}
