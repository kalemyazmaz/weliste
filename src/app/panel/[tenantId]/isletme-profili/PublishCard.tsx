"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// İşletme profili: yayın durumu. Yayındayken firma sektör listesinde ve müşteri sayfasında görünür.
export function PublishCard({ tenantId, published, publicHref, serviceCount }: { tenantId: string; published: boolean; publicHref: string; serviceCount: number }) {
  const router = useRouter();
  const [on, setOn] = useState(published);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    if (!next && !window.confirm("Profil yayından kaldırılsın mı? Müşteriler firmanızı listede göremez ve yeni randevu veya teklif isteyemez.")) return;
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/profile/publish`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ published: next }) });
    setBusy(false);
    if (!res.ok) { setError("Yayın durumu değiştirilemedi."); return; }
    setOn(next);
    router.refresh();
  }

  return (
    <section className={`pb-card${on ? " is-on" : ""}`} aria-live="polite">
      <div className="pb-card__text">
        <span className="pb-dot" aria-hidden="true" />
        <div>
          <strong>{on ? "Profiliniz yayında" : "Profiliniz yayında değil"}</strong>
          <p>{on
            ? "Firmanız sektör listesinde görünüyor; müşteriler sayfanızdan randevu veya teklif isteyebilir."
            : "Müşteriler firmanızı sektör listesinde ve müşteri sayfasında göremez."}
            {!on && serviceCount === 0 && " Yayına almadan önce en az bir hizmet eklemenizi öneririz."}</p>
        </div>
      </div>
      <div className="pb-card__actions">
        {on && <a className="btn btn--ghost btn--sm" href={publicHref} target="_blank" rel="noopener noreferrer">Sayfamı gör</a>}
        <button type="button" className={`btn btn--sm ${on ? "btn--ghost" : "btn--primary"}`} disabled={busy} onClick={() => toggle(!on)}>
          {busy ? "Kaydediliyor…" : on ? "Yayından kaldır" : "Profili yayınla"}
        </button>
      </div>
      {error && <p role="alert" className="ap-error">{error}</p>}
    </section>
  );
}
