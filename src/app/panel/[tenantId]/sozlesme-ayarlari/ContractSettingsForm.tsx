"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ClauseRow, ContractSettings } from "@/lib/venue-contracts";
import { VARIABLES } from "@/lib/contract-layout";

// Logo küçültülür (en geniş 600 px) ve PNG / JPEG olarak saklanır.
async function shrinkLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const s = Math.min(1, 600 / img.width, 240 / img.height);
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const png = c.toDataURL("image/png");
    return png.length < 380000 ? png : c.toDataURL("image/jpeg", 0.85);
  } finally { URL.revokeObjectURL(url); }
}

export function ContractSettingsForm({ tenantId, initial, clauses }: { tenantId: string; initial: ContractSettings; clauses: ClauseRow[] }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [logoChanged, setLogoChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cl, setCl] = useState<{ id: string | null; category: string; title: string; body: string } | null>(null);
  const api = `/api/tenants/${tenantId}/venue`;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const { logo, ...rest } = s;
    const r = await fetch(`${api}/contract-settings`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(logoChanged ? { ...rest, logo } : rest) });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Ayarlar kaydedildi. Yeni ve taslak sözleşmelerde kullanılır; gönderilmiş sözleşmeler değişmez." } : { ok: false, text: "Kaydedilemedi. Saatleri SS:DD biçiminde, bağlantı süresini 1–60 gün girin." });
    if (r.ok) { setLogoChanged(false); router.refresh(); }
  }
  async function saveClause() {
    if (!cl) return;
    const r = await fetch(cl.id ? `${api}/contract-clauses/${cl.id}` : `${api}/contract-clauses`, { method: cl.id ? "PUT" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cl) });
    if (!r.ok) { setMsg({ ok: false, text: "Madde kaydedilemedi; başlık ve metin gerekli." }); return; }
    setCl(null); router.refresh();
  }
  async function delClause(id: string) {
    if (!window.confirm("Madde kütüphaneden silinsin mi? Şablonlara eklenmiş kopyalar etkilenmez.")) return;
    await fetch(`${api}/contract-clauses/${id}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: "{}" });
    router.refresh();
  }

  return (
    <div className="cts">
      {msg && <p role="status" className={msg.ok ? "rv-msg is-ok" : "rv-msg"}>{msg.text}</p>}
      <form className="cts-form" onSubmit={save}>
        <section className="dr-sec">
          <h2 className="dr-sec__title">Belge görünümü</h2>
          <div className="cts-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.logo ? <img src={s.logo} alt="Sözleşme logosu" /> : <span className="ca-muted">Logo yüklenmedi; işletme profilindeki logo (PNG/JPEG ise) kullanılır.</span>}
            <label className="btn btn--ghost btn--sm">Logo yükle<input type="file" accept="image/png,image/jpeg" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setS({ ...s, logo: await shrinkLogo(f) }); setLogoChanged(true); } e.currentTarget.value = ""; }} /></label>
            {s.logo && <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setS({ ...s, logo: null }); setLogoChanged(true); }}>Kaldır</button>}
          </div>
          <label className="ap-field">Üst bilgi (başlığın üstünde, isteğe bağlı)<input className="ap-input" value={s.headerText} maxLength={300} onChange={(e) => setS({ ...s, headerText: e.target.value })} placeholder="Ör. Vergi dairesi ve numarası, MERSİS no" /></label>
          <label className="ap-field">Alt bilgi (her sayfada)<input className="ap-input" value={s.footerText} maxLength={300} onChange={(e) => setS({ ...s, footerText: e.target.value })} placeholder="Ör. www.salonumuz.com · 0224 000 00 00" /></label>
          <label className="ctr-check"><input type="checkbox" checked={s.pageNumbers} onChange={(e) => setS({ ...s, pageNumbers: e.target.checked })} /> Sayfa numarası göster</label>
        </section>
        <section className="dr-sec">
          <h2 className="dr-sec__title">İmza</h2>
          <div className="rv-grid">
            <label className="ap-field">Varsayılan imza yöntemi<select className="ap-input" value={s.defaultSignMethod} onChange={(e) => setS({ ...s, defaultSignMethod: e.target.value as "dijital" | "islak" })}><option value="dijital">Dijital imza</option><option value="islak">Islak imza</option></select></label>
            <label className="ap-field">İmza bağlantısı geçerlilik (gün)<input className="ap-input" type="number" min={1} max={60} value={s.linkDays} onChange={(e) => setS({ ...s, linkDays: Number(e.target.value) })} /></label>
          </div>
          <p className="rv-hint">Dijital imza, ekranda çizilen imza ve elektronik onaydır; 5070 sayılı Kanun kapsamında güvenli elektronik imza değildir. Güvenli e-imza sağlayıcısı entegrasyonu için altyapı hazırdır.</p>
        </section>
        <section className="dr-sec">
          <h2 className="dr-sec__title">Seans saatleri <span className="dr-sec__meta">Rezervasyonda saat girilmemişse sözleşmede kullanılır</span></h2>
          <div className="rv-grid">
            <label className="ap-field">Gündüz başlangıç<input className="ap-input" type="time" value={s.dayStart} onChange={(e) => setS({ ...s, dayStart: e.target.value })} /></label>
            <label className="ap-field">Gündüz bitiş<input className="ap-input" type="time" value={s.dayEnd} onChange={(e) => setS({ ...s, dayEnd: e.target.value })} /></label>
            <label className="ap-field">Gece başlangıç<input className="ap-input" type="time" value={s.nightStart} onChange={(e) => setS({ ...s, nightStart: e.target.value })} /></label>
            <label className="ap-field">Gece bitiş<input className="ap-input" type="time" value={s.nightEnd} onChange={(e) => setS({ ...s, nightEnd: e.target.value })} /></label>
          </div>
        </section>
        <div><button type="submit" className="btn btn--primary" disabled={busy}>Ayarları kaydet</button></div>
      </form>

      <section className="dr-sec" id="maddeler">
        <h2 className="dr-sec__title">Madde kütüphanem <span className="dr-sec__meta">{clauses.length} madde</span></h2>
        <p className="rv-hint">Şablon düzenleyicide hazır maddelerle birlikte listelenir. Değişken kullanabilirsiniz: {VARIABLES.slice(0, 5).map((v) => `{{${v.key}}}`).join(", ")}…</p>
        {clauses.map((c) => (
          <div key={c.id} className="cte-lib">
            <div><b>{c.title}</b>{c.category && <small className="ca-muted"> · {c.category}</small>}<p>{c.body}</p></div>
            <span className="ctt-card__acts"><button type="button" className="btn btn--ghost btn--sm" onClick={() => setCl(c)}>Düzenle</button><button type="button" className="btn btn--ghost btn--sm rv-danger" onClick={() => delClause(c.id)}>Sil</button></span>
          </div>
        ))}
        {cl ? (
          <div className="cts-clause">
            <div className="rv-grid">
              <label className="ap-field">Başlık<input className="ap-input" value={cl.title} maxLength={160} onChange={(e) => setCl({ ...cl, title: e.target.value })} /></label>
              <label className="ap-field">Kategori<input className="ap-input" value={cl.category} maxLength={60} onChange={(e) => setCl({ ...cl, category: e.target.value })} placeholder="Ör. İptal" /></label>
            </div>
            <label className="ap-field">Metin<textarea className="ap-input" rows={5} value={cl.body} maxLength={5000} onChange={(e) => setCl({ ...cl, body: e.target.value })} /></label>
            <div className="ctt-card__acts"><button type="button" className="btn btn--primary btn--sm" onClick={saveClause}>Kaydet</button><button type="button" className="btn btn--ghost btn--sm" onClick={() => setCl(null)}>Vazgeç</button></div>
          </div>
        ) : <button type="button" className="btn btn--ghost btn--sm dr-add" onClick={() => setCl({ id: null, category: "", title: "", body: "" })}>+ Madde ekle</button>}
      </section>
    </div>
  );
}
