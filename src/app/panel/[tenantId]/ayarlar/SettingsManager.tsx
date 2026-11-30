"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MembersManager } from "./MembersManager";
import { PasswordForm } from "./PasswordForm";
import { ModuleToggles } from "./ModuleToggles";
import { ThemeChooser } from "./ThemeChooser";
import { CalendarConnect } from "./CalendarConnect";

// İşletme ayarları: tek sayfada sekmeli bölümler. Seçili bölüm adres çubuğunda (#bolum) tutulur.

interface Props {
  tenantId: string;
  tenantName: string;
  sector: string | null;
  sectorLabel: string | null;
  publicSrc: string;
  isOwner: boolean;
  userEmail: string;
  profile: { description: string; phone: string; email: string; address: string; published: boolean };
  days: Array<{ on: boolean; opensAt: string; closesAt: string }>;
  members: Array<{ userId: string; email: string; role: string }>;
  modules: Record<string, boolean>;
  currentUserId: string;
  audit: Array<{ id: string; action: string; target: string | null; actorId: string | null; createdAt: string }>;
  origin: string;
  feed: { token: string; createdAt: string; lastFetchedAt: string | null } | null;
  preview: Array<{ time: string; title: string }>;
}

type Section = "isletme" | "saatler" | "takvim" | "ekip" | "ozellikler" | "gorunum" | "guvenlik" | "yardim";
const ICONS: Record<Section, string> = {
  isletme: "M4 10 12 4l8 6v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z",
  saatler: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  takvim: "M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9 14l2 2 4-4",
  ekip: "M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM20 19v-1a4 4 0 0 0-3-3.9M15 3.1a4 4 0 0 1 0 7.8",
  ozellikler: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
  gorunum: "M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z",
  guvenlik: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  yardim: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h0",
};
const HASH_ALIAS: Record<string, Section> = { sifre: "guvenlik", profil: "isletme", "takvimime-bagla": "takvim" };

const AUDIT_LABELS: Record<string, string> = {
  "appointment.create": "Randevu oluşturuldu", "appointment.cancel": "Randevu iptal edildi", "appointment.tamamlandi": "Randevu tamamlandı",
  "appointment.gelmedi": "Müşteri gelmedi", "appointment.reschedule": "Randevu taşındı", "appointment.payment": "Randevu ödemesi alındı",
  "service.add": "Hizmet eklendi", "service.update": "Hizmet güncellendi", "service.delete": "Hizmet silindi",
  "staff.add": "Personel eklendi", "staff.update": "Personel güncellendi", "staff.delete": "Personel silindi",
  "profile.save": "Profil kaydedildi", "calendar_feed.rotate": "Takvim bağlantısı oluşturuldu", "calendar_feed.delete": "Takvim bağlantısı kapatıldı", "profile.publish": "Profil yayına alındı", "profile.unpublish": "Profil yayından kaldırıldı", "reminder.sent": "Hatırlatma gönderildi", "reminder.cancelled": "Hatırlatma iptal edildi",
  "member.invite": "Ekip üyesi davet edildi", "member.remove": "Ekip üyesi çıkarıldı",
  "customer.sale": "Satış yapıldı", "customer.collect": "Tahsilat yapıldı", "customer.create": "Müşteri eklendi",
  "contract.create": "Sözleşme oluşturuldu", "contract.update": "Sözleşme güncellendi", "contract.delete": "Sözleşme silindi",
  "contract_template.save": "Sözleşme şablonu kaydedildi", "contract_template.delete": "Sözleşme şablonu silindi",
  "ledger.gelir": "Kasaya gelir girildi", "ledger.gider": "Kasaya gider girildi",
};
const DATE_FMT = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const DAY_NAMES = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Pazartesiden başla

function Icon({ d }: { d: string }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

function Card({ title, desc, children, id }: { title: string; desc?: string; children: React.ReactNode; id?: string }) {
  return (
    <section className="st-card" id={id}>
      <header className="st-card__head">
        <h2>{title}</h2>
        {desc && <p>{desc}</p>}
      </header>
      {children}
    </section>
  );
}

export function SettingsManager(p: Props) {
  const sections: Array<{ key: Section; label: string }> = [
    { key: "isletme", label: "İşletme bilgileri" },
    { key: "saatler", label: "Çalışma saatleri" },
    { key: "takvim", label: "Takvim bağlantısı" },
    { key: "ekip", label: "Ekip" },
    ...(p.isOwner ? [{ key: "ozellikler" as Section, label: "Özellikler" }] : []),
    { key: "gorunum", label: "Görünüm" },
    { key: "guvenlik", label: "Güvenlik" },
    { key: "yardim", label: "Yardım" },
  ];
  const [tab, setTab] = useState<Section>("isletme");
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1);
      const s = (HASH_ALIAS[h] ?? h) as Section;
      if (sections.some((x) => x.key === s)) setTab(s);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (s: Section) => { setTab(s); history.replaceState(null, "", `#${s}`); };
  useEffect(() => { document.getElementById(`tab-${tab}`)?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [tab]);

  // Profil ve çalışma saatleri aynı uçla kaydedilir; iki bölüm ortak durumu paylaşır.
  const router = useRouter();
  const [profile, setProfile] = useState(p.profile);
  const [days, setDays] = useState(p.days);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; where: Section } | null>(null);

  async function saveProfile(where: Section) {
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/tenants/${p.tenantId}/profile`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description: profile.description, phone: profile.phone, address: profile.address, email: profile.email, dayHours: days.map((d) => ({ on: d.on, opensAt: d.opensAt, closesAt: d.closesAt })) }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { fields?: string[] };
      const names: Record<string, string> = { phone: "telefon", address: "adres", description: "tanıtım", dayHours: "çalışma saatleri", email: "e-posta" };
      setMsg({ ok: false, where, text: body.fields?.length ? `Kontrol edin: ${body.fields.map((f) => names[f] ?? f).join(", ")}.` : "Kaydedilemedi." });
      return;
    }
    setMsg({ ok: true, where, text: "Kaydedildi." });
    router.refresh();
  }
  const status = (where: Section) => msg?.where === where && <span role="status" className={msg.ok ? "te-ok" : "ap-error"}>{msg.text}</span>;
  const ro = !p.isOwner;

  return (
    <div className="st">
      <nav className="st-tabs" role="tablist" aria-label="Ayar bölümleri">
        {sections.map((s) => (
          <button key={s.key} type="button" role="tab" id={`tab-${s.key}`} aria-selected={tab === s.key} aria-controls={`panel-${s.key}`} className="st-tab" onClick={() => go(s.key)}>
            <Icon d={ICONS[s.key]} /><span>{s.label}</span>
          </button>
        ))}
      </nav>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="st-panel">
        {tab === "isletme" && (
          <Card title="İşletme bilgileri" desc="Müşterilerin gördüğü iletişim ve tanıtım bilgileri.">
            <form className="st-form" onSubmit={(e) => { e.preventDefault(); saveProfile("isletme"); }}>
              <label className="ap-field st-wide">İşletme adı
                <input className="ap-input" value={p.tenantName} readOnly disabled />
              </label>
              <label className="ap-field">Telefon numarası
                <input className="ap-input" type="tel" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} disabled={ro} placeholder="0 5XX XXX XX XX" />
              </label>
              <label className="ap-field">İşletme türü
                <input className="ap-input" value={p.sectorLabel ?? "—"} readOnly disabled />
              </label>
              <label className="ap-field st-wide">Giriş e-postası
                <input className="ap-input" value={p.userEmail} readOnly disabled />
                <span className="st-hint">Giriş e-postası buradan değiştirilemez.</span>
              </label>
              <label className="ap-field st-wide">Adres
                <textarea className="ap-input" rows={2} value={profile.address} onChange={(e) => setProfile({ ...profile, address: e.target.value })} disabled={ro} />
              </label>
              <label className="ap-field st-wide">Kısa tanıtım
                <textarea className="ap-input" rows={4} value={profile.description} onChange={(e) => setProfile({ ...profile, description: e.target.value })} disabled={ro} />
                <span className="st-hint">Firma sayfanızda ve sektör listesinde görünür.</span>
              </label>
              <p className="st-hint st-wide">Profili yayınlama, logo, kapak, galeri, olanaklar ve yorumlar <Link href={`/panel/${p.tenantId}/isletme-profili`}>İşletme profili</Link> sayfasındadır.</p>
              {!ro && <div className="st-actions st-wide"><button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy ? "Kaydediliyor…" : "Değişiklikleri kaydet"}</button>{status("isletme")}</div>}
            </form>
          </Card>
        )}

        {tab === "saatler" && (
          <Card title="Çalışma saatleri" desc="Randevu alınabilecek günler ve saatler. Kapalı günlerde randevu alınmaz.">
            <form className="st-days" onSubmit={(e) => { e.preventDefault(); saveProfile("saatler"); }}>
              {ORDER.map((i) => {
                const d = days[i];
                const set = (patch: Partial<typeof d>) => setDays(days.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                return (
                  <div key={i} className={`st-day${d.on ? "" : " is-off"}`}>
                    <label className="st-switch">
                      <input type="checkbox" checked={d.on} onChange={(e) => set({ on: e.target.checked })} disabled={ro} />
                      <span>{DAY_NAMES[i]}</span>
                    </label>
                    {d.on ? (
                      <div className="st-times">
                        <input className="ap-input" type="time" step={1800} value={d.opensAt} onChange={(e) => set({ opensAt: e.target.value })} disabled={ro} aria-label={`${DAY_NAMES[i]} açılış`} />
                        <span aria-hidden="true">–</span>
                        <input className="ap-input" type="time" step={1800} value={d.closesAt} onChange={(e) => set({ closesAt: e.target.value })} disabled={ro} aria-label={`${DAY_NAMES[i]} kapanış`} />
                      </div>
                    ) : <span className="st-closed">Kapalı</span>}
                  </div>
                );
              })}
              {!ro && (
                <div className="st-actions">
                  <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy ? "Kaydediliyor…" : "Saatleri kaydet"}</button>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => { const mon = days[1]; setDays(days.map((x) => (x.on ? { ...x, opensAt: mon.opensAt, closesAt: mon.closesAt } : x))); }}>Pazartesi saatlerini açık günlere uygula</button>
                  {status("saatler")}
                </div>
              )}
            </form>
          </Card>
        )}

        {tab === "takvim" && (
          <Card title="Takvimime bağla" desc="Randevularınız Apple, Google veya Outlook takviminize kendiliğinden gelsin.">
            <CalendarConnect tenantId={p.tenantId} origin={p.origin} initial={p.feed} preview={p.preview} isOwner={p.isOwner} />
          </Card>
        )}

        {tab === "ekip" && (
          <Card title="Ekip" desc="Ekip üyeleri randevuları ve müşterileri yönetebilir; kasa, raporlar ve ayarlar yalnızca işletme sahibindedir. Yeni üye e-postadaki bağlantıyla parolasını belirler.">
            <MembersManager tenantId={p.tenantId} members={p.members} currentUserId={p.currentUserId} isOwner={p.isOwner} />
          </Card>
        )}

        {tab === "ozellikler" && p.isOwner && (
          <Card title="Özellikler" desc="İhtiyaç duymadığınız alanları kapatın. Kapatılan alanlar menüden gizlenir; kayıtlar silinmez.">
            <ModuleToggles tenantId={p.tenantId} modules={p.modules as never} sector={p.sector} />
          </Card>
        )}

        {tab === "gorunum" && (
          <Card title="Görünüm" desc="Panelin açık veya koyu temada görünmesi. Bu tercih yalnızca bu tarayıcıda geçerlidir.">
            <ThemeChooser />
          </Card>
        )}

        {tab === "guvenlik" && (
          <>
            <Card title="Parola" desc="Parolanızı değiştirdiğinizde diğer cihazlardaki oturumlar kapanır." id="sifre">
              <PasswordForm />
            </Card>
            {p.isOwner && (
              <Card title="İşlem kayıtları" desc="Son 50 işlem. Kayıtlar değiştirilemez ve silinemez.">
                {p.audit.length === 0 ? <p className="ca-muted">Henüz kayıt yok.</p> : (
                  <ul className="st-audit">
                    {p.audit.map((a) => (
                      <li key={a.id}>
                        <span className="st-audit__when">{DATE_FMT.format(new Date(a.createdAt))}</span>
                        <span>{AUDIT_LABELS[a.action] ?? a.action}</span>
                        <span className="st-audit__who">{p.members.find((m) => m.userId === a.actorId)?.email ?? "Sistem / müşteri"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
          </>
        )}

        {tab === "yardim" && (
          <Card title="Yardım" desc="Sık sorulan sorular ve hızlı bağlantılar.">
            <div className="st-faq">
              {[
                ["Randevu nasıl eklerim?", <>Randevular sayfasında <strong>+ Yeni randevu</strong> düğmesine basın. Kayıtlı müşteri seçebilir veya yeni müşteri oluşturabilir, ürün ve ödeme ekleyebilirsiniz.</>],
                ["Firmam neden sitede görünmüyor?", <><Link href={`/panel/${p.tenantId}/isletme-profili`}>İşletme profili</Link> sayfasının üstündeki <strong>Profili yayınla</strong> düğmesine basın. En az bir hizmet tanımlamanızı öneririz.</>],
                ["Müşteriden nasıl tahsilat yaparım?", <>Müşterilerim sayfasında müşteriye tıklayıp <strong>Tahsilat yap</strong> düğmesini kullanın. Tutar açık bakiyeye en eskiden başlayarak uygulanır ve kasaya yazılır.</>],
                ["Sözleşme metnini nereden değiştiririm?", <>Şablonlar <Link href={`/panel/${p.tenantId}/sozlesme-sablonlari`}>Sözleşme şablonları</Link> sayfasındadır. Müşteriye özel sözleşmeyi müşteri penceresindeki Sözleşmeler sekmesinden düzenleyebilirsiniz.</>],
                ["Verilerimi Excel'e nasıl alırım?", <><Link href={`/panel/${p.tenantId}/raporlar`}>Raporlar</Link> sayfasında dönemi seçip <strong>Excel indir</strong> deyin. Aynı sayfadan şablonla müşteri, personel, gelir-gider ve randevu içe aktarabilirsiniz.</>],
                ["Personel neleri görebilir?", <>Personel yalnızca kendisine atanmış randevuları ve bu randevulardaki müşterileri görür. Kasa, raporlar, şablonlar ve ayarlar işletme sahibine özeldir.</>],
              ].map(([q, a], k) => (
                <details key={k} className="st-q">
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
            <div className="st-links">
              <a className="btn btn--ghost btn--sm" href={p.publicSrc} target="_blank" rel="noopener noreferrer">Müşteri sayfamı aç</a>
              <Link className="btn btn--ghost btn--sm" href={`/panel/${p.tenantId}/hizmetler`}>Hizmet ve ürünler</Link>
              <Link className="btn btn--ghost btn--sm" href="/yasal/kvkk">KVKK metni</Link>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
