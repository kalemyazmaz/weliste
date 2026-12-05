"use client";

import { useEffect, useRef, useState } from "react";

// Teklif ve müsaitlik talebi (Stitch "Dinamik Wizard"): 3 adım — tarih ve zaman, hizmet ve misafir, iletişim ve onay.
// Gönderim mevcut teklif talebi ucuna gider; zaman tercihi, mekan ve seçilen hizmet mesaja eklenir.

interface Service { id: string; name: string; priceTl: number; detail: string }
const SLOTS = [
  { key: "sabah", label: "Öğleden önce", sub: "Hazırlık ve ilk bakış" },
  { key: "aksam", label: "Akşam", sub: "Gün batımı ve gece" },
  { key: "tam", label: "Tam gün", sub: "En çok tercih edilen" },
] as const;
const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const LONG = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long", timeZone: "UTC" });

export function InquiryForm({ tenantId, firmName, city, services, venue, headless }: { tenantId: string; firmName: string; city: string; services: Service[]; venue: boolean; headless?: boolean }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [picked, setPicked] = useState("");
  // Yan karttan açılır (headless): seçili hizmet sihirbazda hazır gelir.
  useEffect(() => {
    const onPick = (e: Event) => setPicked(String((e as CustomEvent).detail ?? ""));
    const onOpen = () => { setDone(false); setOpen(true); };
    window.addEventListener("pf:pick", onPick);
    window.addEventListener("pf:open", onOpen);
    return () => { window.removeEventListener("pf:pick", onPick); window.removeEventListener("pf:open", onOpen); };
  }, []);
  const initial = services.some((s) => s.id === picked) ? picked : services[0]?.id ?? "";
  if (headless) return (
    <>
      {done && <p className="pp-book__done" role="status"><strong>Talebiniz alındı.</strong> {firmName} müsaitlik ve teklif için sizinle iletişime geçecek.</p>}
      {open && <Wizard key={initial} initialService={initial} tenantId={tenantId} firmName={firmName} city={city} services={services} venue={venue} onClose={() => setOpen(false)} onDone={() => { setOpen(false); setDone(true); }} />}
    </>
  );
  return (
    <section className="wz-teaser">
      {done ? (
        <><strong>Talebiniz alındı</strong><p>{firmName} müsaitlik ve teklif için sizinle iletişime geçecek.</p></>
      ) : (
        <>
          <strong>Teklif ve müsaitlik iste</strong>
          <p>3 adımda tarih, hizmet ve iletişim bilgilerinizi bırakın; işletme size özel teklifle dönsün.</p>
          <button type="button" className="wz-btn wz-btn--primary" onClick={() => setOpen(true)}>Teklif al</button>
        </>
      )}
      {open && <Wizard initialService={initial} tenantId={tenantId} firmName={firmName} city={city} services={services} venue={venue} onClose={() => setOpen(false)} onDone={() => { setOpen(false); setDone(true); }} />}
    </section>
  );
}

function Wizard({ initialService, tenantId, firmName, city, services, venue, onClose, onDone }: { initialService: string; tenantId: string; firmName: string; city: string; services: Service[]; venue: boolean; onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState(1);
  const [date, setDate] = useState("");
  const [unsure, setUnsure] = useState(false);
  const [slot, setSlot] = useState<(typeof SLOTS)[number]["key"]>("tam");
  const [place, setPlace] = useState("");
  const [serviceId, setServiceId] = useState(initialService);
  const [guests, setGuests] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; prev?.focus(); };
  }, [onClose]);
  useEffect(() => { box.current?.querySelector<HTMLElement>(".wz-body input, .wz-body button")?.focus(); }, [step]);

  const svc = services.find((s) => s.id === serviceId);
  const canNext = step === 1 ? unsure || Boolean(date) : step === 2 ? true : name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 10;

  async function submit() {
    setBusy(true); setError(null);
    const lines = [
      `Zaman tercihi: ${SLOTS.find((s) => s.key === slot)!.label}`,
      unsure ? "Tarih henüz net değil" : "",
      place ? `Mekan / lokasyon: ${place}` : "",
      svc ? `İlgilenilen hizmet: ${svc.name}` : "",
      note.trim(),
    ].filter(Boolean).join("\n");
    const res = await fetch(`/api/public/tenants/${tenantId}/inquiries`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, phone, eventDate: unsure ? "" : date, guestCount: guests || "", message: lines.slice(0, 1000) }),
    });
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.status === 404 ? "Bu işletme şu an talep kabul etmiyor." : "Talep gönderilemedi. Ad ve telefonu kontrol edin.");
  }

  const steps = ["Tarih ve lokasyon", "Hizmet ve paket", "İletişim ve onay"];
  return (
    <div className="wz-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className="wz" role="dialog" aria-modal="true" aria-label="Teklif ve müsaitlik talebi">
        <header className="wz-head">
          <p className="wz-firm"><span aria-hidden="true">{firmName.charAt(0)}</span>{firmName}{city ? <em>· {city}</em> : null}</p>
          <button type="button" className="wz-x" onClick={onClose} aria-label="Kapat">✕</button>
          <h2>Teklif ve müsaitlik talebi</h2>
          <p>3 adımda detaylarınızı belirleyin; işletme güncel müsaitlik ve size özel teklifle dönsün.</p>
          <ol className="wz-steps">
            {steps.map((l, i) => (
              <li key={l} className={i + 1 === step ? "is-on" : i + 1 < step ? "is-done" : ""} aria-current={i + 1 === step ? "step" : undefined}>
                <b>{i + 1 < step ? "✓" : i + 1}</b><span><small>Adım {i + 1}</small>{l}</span>
              </li>
            ))}
          </ol>
        </header>

        <div className="wz-body">
          {step === 1 && (
            <>
              <p className="wz-eyebrow">Takvim ve müsaitlik</p>
              <h3>{venue ? "Düğün tarihiniz ne zaman?" : "Etkinlik tarihiniz ne zaman?"}</h3>
              <div className="wz-card">
                <label className="wz-field">Etkinlik / düğün tarihi
                  <input type="date" min={today} value={date} disabled={unsure} onChange={(e) => setDate(e.target.value)} />
                </label>
                {date && !unsure && <p className="wz-hint">{LONG.format(new Date(`${date}T12:00:00Z`))}</p>}
                <label className="wz-check"><input type="checkbox" checked={unsure} onChange={(e) => setUnsure(e.target.checked)} />Tarih henüz net değil</label>
                <span className="wz-label">Tercih edilen zaman aralığı</span>
                <div className="wz-slots" role="radiogroup" aria-label="Zaman aralığı">
                  {SLOTS.map((s) => (
                    <button key={s.key} type="button" role="radio" aria-checked={slot === s.key} className={`wz-slot${slot === s.key ? " is-on" : ""}`} onClick={() => setSlot(s.key)}>
                      <strong>{s.label}</strong><small>{s.sub}</small>
                    </button>
                  ))}
                </div>
              </div>
              {!venue && (
                <div className="wz-card">
                  <label className="wz-field">Mekan ve kutlama lokasyonu (isteğe bağlı)
                    <input value={place} maxLength={120} placeholder="Örn. düğün salonu adı veya semt" onChange={(e) => setPlace(e.target.value)} />
                  </label>
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <p className="wz-eyebrow">Hizmet ve paket</p>
              <h3>Hangi hizmetle ilgileniyorsunuz?</h3>
              {services.length > 0 ? (
                <div className="wz-svcs" role="radiogroup" aria-label="Hizmet">
                  {services.map((s) => (
                    <button key={s.id} type="button" role="radio" aria-checked={serviceId === s.id} className={`wz-svc${serviceId === s.id ? " is-on" : ""}`} onClick={() => setServiceId(s.id)}>
                      <span><strong>{s.name}</strong><small>{s.detail}</small></span>
                      <b>{s.priceTl > 0 ? TL(s.priceTl) : "Teklifle"}</b>
                    </button>
                  ))}
                  <button type="button" role="radio" aria-checked={serviceId === ""} className={`wz-svc${serviceId === "" ? " is-on" : ""}`} onClick={() => setServiceId("")}>
                    <span><strong>Henüz karar vermedim</strong><small>İşletme size uygun seçenekleri önersin</small></span>
                  </button>
                </div>
              ) : <p className="wz-hint">İşletme henüz hizmet listelememiş; ihtiyacınızı son adımda yazabilirsiniz.</p>}
              <div className="wz-card">
                <label className="wz-field">Tahmini misafir sayısı (isteğe bağlı)
                  <input type="number" min={1} max={5000} value={guests} onChange={(e) => setGuests(e.target.value)} placeholder="Örn. 250" />
                </label>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <p className="wz-eyebrow">İletişim ve onay</p>
              <h3>Size nasıl ulaşalım?</h3>
              <div className="wz-card">
                <label className="wz-field">Ad soyad<input value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} placeholder="Örn. Zeynep ve Caner Aydın" /></label>
                <label className="wz-field">Telefon<input type="tel" value={phone} required onChange={(e) => setPhone(e.target.value)} placeholder="05XX XXX XX XX" /></label>
                <label className="wz-field">Notunuz (isteğe bağlı)<textarea rows={3} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Özel istekler, bütçe, sorular…" /></label>
              </div>
              <dl className="wz-sum">
                <div><dt>Tarih</dt><dd>{unsure || !date ? "Henüz net değil" : LONG.format(new Date(`${date}T12:00:00Z`))}</dd></div>
                <div><dt>Zaman</dt><dd>{SLOTS.find((s) => s.key === slot)!.label}</dd></div>
                {place && <div><dt>Lokasyon</dt><dd>{place}</dd></div>}
                <div><dt>Hizmet</dt><dd>{svc?.name ?? "Karar verilmedi"}</dd></div>
                {guests && <div><dt>Misafir</dt><dd>{guests} kişi</dd></div>}
              </dl>
              <p className="wz-hint">Bilgileriniz yalnızca {firmName} ile paylaşılır ve teklif için kullanılır.</p>
              {error && <p role="alert" className="wz-error">{error}</p>}
            </>
          )}
        </div>

        <footer className="wz-foot">
          <button type="button" className="wz-link" onClick={() => (step === 1 ? onClose() : setStep(step - 1))}>{step === 1 ? "← İptal" : "← Geri"}</button>
          {step < 3
            ? <button type="button" className="wz-btn wz-btn--primary" disabled={!canNext} onClick={() => setStep(step + 1)}>{step === 1 ? "Hizmet seçimine ilerle →" : "İletişime ilerle →"}</button>
            : <button type="button" className="wz-btn wz-btn--primary" disabled={!canNext || busy} onClick={submit}>{busy ? "Gönderiliyor…" : "Talebi gönder"}</button>}
        </footer>
      </div>
    </div>
  );
}
