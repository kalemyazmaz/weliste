"use client";

import { useState } from "react";

// Takvimime bağla: kullanıcıya özel iCal bağlantısı; Apple / Google / Outlook aboneliği, kopyalama, yenileme, kapatma.

interface Feed { token: string; createdAt: string; lastFetchedAt: string | null }
const DT = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const DAYNUM = new Intl.DateTimeFormat("tr-TR", { day: "numeric", timeZone: "Europe/Istanbul" });
const MON = new Intl.DateTimeFormat("tr-TR", { month: "short", timeZone: "Europe/Istanbul" });

export function CalendarConnect({ tenantId, origin, initial, preview, isOwner }: {
  tenantId: string; origin: string; initial: Feed | null; preview: Array<{ time: string; title: string }>; isOwner: boolean;
}) {
  const [feed, setFeed] = useState<Feed | null>(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const api = `/api/tenants/${tenantId}/calendar-feed`;
  const https = feed ? `${origin}/takvim/${tenantId}/${feed.token}.ics` : "";
  const webcal = https.replace(/^https?:\/\//, "webcal://");
  const google = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`;
  const outlook = `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=${encodeURIComponent("Weliste randevuları")}`;
  const local = /^http:\/\/(127\.0\.0\.1|localhost)/.test(origin);
  const today = new Date();

  async function call(method: "POST" | "DELETE", confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setMsg(null);
    const res = await fetch(api, { method, headers: { "Content-Type": "application/json" }, body: "{}" });
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: "İşlem tamamlanamadı." }); return; }
    if (method === "DELETE") { setFeed(null); setMsg({ ok: true, text: "Bağlantı kapatıldı. Takviminizdeki abonelik artık güncellenmez." }); return; }
    const { feed: f } = (await res.json()) as { feed: Feed };
    setFeed(f);
    setMsg({ ok: true, text: feed ? "Yeni bağlantı oluşturuldu. Eski bağlantı artık çalışmaz; takviminize yeniden ekleyin." : "Bağlantı hazır. Aşağıdan takviminize ekleyin." });
  }

  async function copy() {
    try { await navigator.clipboard.writeText(https); setMsg({ ok: true, text: "Bağlantı kopyalandı." }); }
    catch { window.prompt("Bağlantıyı kopyalayın:", https); }
  }

  return (
    <div className="cc">
      <div className={`cc-hero${feed ? " is-on" : ""}`}>
        <p className="cc-status"><span className="cc-dot" aria-hidden="true" />{feed ? (feed.lastFetchedAt ? `Bağlı · son güncelleme ${DT.format(new Date(feed.lastFetchedAt))}` : "Bağlantı hazır · takviminiz henüz çekmedi") : "Bağlı değil"}</p>
        <div className="cc-hero__body">
          <div className="cc-cal" aria-hidden="true"><span>{MON.format(today)}</span><strong>{DAYNUM.format(today)}</strong></div>
          <ul className="cc-events">
            {preview.length ? preview.map((e, i) => <li key={i}><b>{e.time}</b>{e.title}</li>) : <li className="cc-empty">Bugün için randevu yok</li>}
          </ul>
        </div>
      </div>

      {!feed ? (
        <div className="cc-start">
          <p>{isOwner ? "Tüm randevularınız, düğün seansları ve etkinlikler" : "Size atanmış randevular"} telefonunuzun takviminde kendiliğinden görünsün. Yeni randevular, taşımalar ve iptaller de takvime yansır.</p>
          <button type="button" className="btn btn--primary" disabled={busy} onClick={() => call("POST")}>{busy ? "Hazırlanıyor…" : "Takvim bağlantısı oluştur"}</button>
        </div>
      ) : (
        <>
          <div className="cc-options">
            <a className="cc-opt" href={webcal}>
              <span className="cc-opt__ico" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M16.4 12.6c0-2.4 2-3.6 2.1-3.7-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.8-1.1-2.9-4.2zM13.9 5.3c.7-.9 1.2-2 1-3.2-1 .1-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.5z" /></svg></span>
              <span className="cc-opt__text"><strong>Apple Takvim&apos;e ekle</strong><span>iPhone, iPad ve Mac: tek dokunuşla abone olunur</span></span>
              <span aria-hidden="true" className="cc-opt__go">›</span>
            </a>
            <a className="cc-opt" href={google} target="_blank" rel="noopener noreferrer">
              <span className="cc-opt__ico" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z" /><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z" /><path fill="#FBBC05" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2z" /><path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10c.8-2.3 3-4.1 5.6-4.1z" /></svg></span>
              <span className="cc-opt__text"><strong>Google Takvim&apos;e ekle</strong><span>Android ve bilgisayar. Google güncellemeyi birkaç saatte bir çeker.</span></span>
              <span aria-hidden="true" className="cc-opt__go">›</span>
            </a>
            <a className="cc-opt" href={outlook} target="_blank" rel="noopener noreferrer">
              <span className="cc-opt__ico" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="#0F6CBD"><path d="M3 5.5 13 4v16L3 18.5zM14 7h7v10h-7zM8 9.2c-1.6 0-2.6 1.3-2.6 2.9S6.4 15 8 15s2.6-1.3 2.6-2.9S9.6 9.2 8 9.2zm0 1.3c.8 0 1.2.7 1.2 1.6s-.4 1.6-1.2 1.6-1.2-.7-1.2-1.6.4-1.6 1.2-1.6z" /></svg></span>
              <span className="cc-opt__text"><strong>Outlook&apos;a ekle</strong><span>Outlook.com ve Microsoft 365</span></span>
              <span aria-hidden="true" className="cc-opt__go">›</span>
            </a>
          </div>
          {local && <p className="cc-warn">Şu an yerel bilgisayardan açıyorsunuz. Google ve Outlook bu adrese erişemez; canlı sitede (weliste.vercel.app) çalışır.</p>}
          <div className="cc-actions">
            <button type="button" className="cc-link" onClick={copy}>Linki kopyala</button>
            <button type="button" className="cc-link" disabled={busy} onClick={() => call("POST", "Bağlantı yenilensin mi? Eski bağlantıyla eklenen takvimler güncellenmeyi bırakır; yenisini eklemeniz gerekir.")}>Linki yenile</button>
            <button type="button" className="cc-link cc-link--danger" disabled={busy} onClick={() => call("DELETE", "Bağlantı kapatılsın mı? Takviminize eklenmiş abonelik güncellenmeyi bırakır.")}>Bağlantıyı kapat</button>
          </div>
        </>
      )}
      {msg && <p role="status" className={msg.ok ? "te-ok" : "ap-error"}>{msg.text}</p>}
      <p className="cc-note">Bu bağlantı size özeldir; elinde olan herkes randevuları, müşteri adlarını ve telefonlarını görebilir. Başkasıyla paylaşmayın. Paylaştığınızı düşünüyorsanız &quot;Linki yenile&quot; deyin.</p>
    </div>
  );
}
