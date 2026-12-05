"use client";

import { useEffect, useState, type ReactNode } from "react";

// Firma sayfasının küçük istemci parçaları. Hizmet kartındaki "+" ile yan karttaki seçim,
// sayfa içi olaylarla ("pf:pick", "pf:open") haberleşir; ayrı bir durum kütüphanesi yüklenmez.

export type PickService = { id: string; name: string; meta: string; price: string };

export const pickService = (id: string) => window.dispatchEvent(new CustomEvent("pf:pick", { detail: id }));
export const openBooking = () => window.dispatchEvent(new CustomEvent("pf:open"));

// Seçili hizmet kimliğini izler (yan kart, randevu formu ve "+" düğmeleri aynı değeri görür).
export function usePicked(initial = ""): [string, (id: string) => void] {
  const [id, setId] = useState(initial);
  useEffect(() => {
    const on = (e: Event) => setId(String((e as CustomEvent).detail ?? ""));
    window.addEventListener("pf:pick", on);
    return () => window.removeEventListener("pf:pick", on);
  }, []);
  return [id, (v: string) => pickService(v)];
}

export function PickButton({ id, name, verb }: { id: string; name: string; verb: string }) {
  const [picked] = usePicked();
  const on = picked === id;
  return (
    <button type="button" className={`pp-add${on ? " is-on" : ""}`} aria-pressed={on} aria-label={`${name}: ${on ? "seçimi kaldır" : verb}`}
      onClick={() => { pickService(on ? "" : id); if (!on && window.matchMedia("(max-width: 979px)").matches) document.getElementById("rezervasyon")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
      <span aria-hidden="true">{on ? "✓" : "+"}</span>
    </button>
  );
}

// Yan kart: başlık, seçili hizmet, ana düğme ve WhatsApp. Randevu formu düğmeyle açılır (teklif sihirbazı kendi penceresinde).
export function BookingCard({ title, sub, services, cta, ctaPicked, whatsapp, whatsappLabel, inline, children }: {
  title: ReactNode; sub: ReactNode; services: PickService[]; cta: string; ctaPicked: string;
  whatsapp: string | null; whatsappLabel: ReactNode; inline: boolean; children: ReactNode;
}) {
  const [picked] = usePicked();
  const [open, setOpen] = useState(false);
  const sel = services.find((s) => s.id === picked) ?? null;
  return (
    <section className="pp-book" id="rezervasyon" aria-label="Randevu ve teklif">
      <h2 className="pp-book__title">{title}</h2>
      <p className="pp-book__sub">{sub}</p>
      {sel ? (
        <div className="pp-book__sel">
          <span><strong>{sel.name}</strong>{sel.meta && <small>{sel.meta}</small>}</span>
          {sel.price && <b>{sel.price}</b>}
          <button type="button" aria-label="Seçimi kaldır" onClick={() => pickService("")}>×</button>
        </div>
      ) : services.length > 0 ? <p className="pp-book__hint">Henüz hizmet seçilmedi.</p> : null}
      {!(inline && open) && (
        <button type="button" className="pp-btn pp-btn--dark" onClick={() => { if (inline) setOpen(true); else openBooking(); }}>
          <span aria-hidden="true">▦</span> {sel ? ctaPicked : cta}
        </button>
      )}
      {whatsapp && (
        <a className="pp-btn pp-btn--wa" href={whatsapp} target="_blank" rel="noopener noreferrer">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" /></svg>
          {whatsappLabel}
        </a>
      )}
      {inline ? (open && <div className="pp-book__form">{children}</div>) : children}
    </section>
  );
}

export function ShareButton({ title }: { title: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="pp-hero__icon" aria-label={done ? "Bağlantı kopyalandı" : "Paylaş"} title={done ? "Bağlantı kopyalandı" : "Paylaş"}
      onClick={async () => {
        const url = location.href.split("?")[0];
        try {
          if (navigator.share) await navigator.share({ title, url });
          else { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 2000); }
        } catch { /* kullanıcı vazgeçti */ }
      }}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></svg>
    </button>
  );
}
