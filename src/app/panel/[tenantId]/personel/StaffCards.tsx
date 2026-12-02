"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { StaffOverviewRow, StaffSummary } from "@/lib/staff-overview";
import { EarningsDrawer } from "./EarningsDrawer";
import { STAFF_COLORS } from "@/lib/staff-colors";
import { StaffAvatar } from "@/components/staff-avatar";
import { PhotoField } from "../musteriler/PhotoField";

// Personel & ekip (Stitch): göstergeler, haftalık görev dağılımı, ekip tablosu (görev ilerlemesi, çalışma modeli, ödeme ve gelir),
// aktiflik anahtarı ve düzenleme çekmecesi. Para bilgileri yalnızca sahibe gösterilir.

interface Member { userId: string; email: string; role: string }

const TL = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(n);
const WHEN = new Intl.DateTimeFormat("tr-TR", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const initials = (name: string) => name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]!.toLocaleUpperCase("tr-TR")).join("");
const Svg = ({ d, size = 16 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

async function api(url: string, method: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as { error?: string; fields?: string[] };
  if (data.error === "staff_has_appointments") return "Bu personelin gelecek randevuları var. Önce bu randevuları iptal edin veya başka personele taşıyın.";
  if (data.error === "user_already_linked") return "Bu hesap başka bir personele bağlı.";
  if (res.status === 403) return "Bu işlem için yetkiniz yok.";
  return data.fields?.length ? "Ad en az 2 karakter olmalı." : "İşlem tamamlanamadı.";
}

export function StaffCards({ tenantId, staff, summary, members, isOwner, payroll }: { tenantId: string; staff: StaffOverviewRow[]; summary: StaffSummary; members: Member[]; isOwner: boolean; payroll: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<StaffOverviewRow | "new" | null>(null);
  const [q, setQ] = useState("");
  const [earn, setEarn] = useState<StaffOverviewRow | null>(null);
  const [filter, setFilter] = useState<"tumu" | "aktif" | "pasif">("tumu");
  const base = `/api/tenants/${tenantId}/staff`;

  async function run(p: Promise<string | null>) {
    setError(null);
    const err = await p;
    if (err) setError(err); else router.refresh();
    return !err;
  }
  const shown = staff.filter((s) => (filter === "tumu" || (filter === "aktif") === s.active) && (!q.trim() || `${s.name} ${s.role}`.toLocaleLowerCase("tr-TR").includes(q.trim().toLocaleLowerCase("tr-TR"))));
  const busyWeek = staff.filter((s) => s.active && s.next).slice(0, 8);
  const model = (s: StaffOverviewRow) => !s.plan ? { label: "Plan yok", tone: "muted" } : s.plan.salaryTl > 0 && s.plan.primPercent > 0 ? { label: "Maaş + prim", tone: "teal" } : s.plan.salaryTl > 0 ? { label: "Maaşlı", tone: "teal" } : { label: "Primli", tone: "warn" };

  return (
    <div className="sf">
      <header className="ap-head">
        <div className="ap-head__text">
          <p className="ap-eyebrow"><span className="cr-tag">Ekip &amp; Personel</span><i aria-hidden="true" />{summary.active} aktif ekip üyesi</p>
          <h1 className="ap-title">Personel ve Ekip Yönetimi</h1>
          <p className="cr-desc">Ekibinizin görevlerini, çalışma modelini ve bu ayki performansını izleyin.</p>
        </div>
        {isOwner && <div className="ap-head__actions"><button type="button" className="btn btn--primary ap-new cr-new" onClick={() => setEditing("new")}><Svg d="M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M16 11h6" />Yeni personel ekle</button></div>}
      </header>

      <section className="cr-kpis" aria-label="Özet">
        <div className="cr-kpi"><span className="cr-kpi__label">Toplam ekip</span><strong>{summary.total}<small>kişi</small></strong><em className="cr-kpi__note">{summary.active} aktif · {summary.total - summary.active} pasif</em></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Bu haftaki görevler</span><strong>{summary.weekAppts}<small>randevu</small></strong><em className="cr-kpi__note">{busyWeek.length} kişinin yaklaşan işi var</em></div>
        {isOwner && <div className="cr-kpi"><span className="cr-kpi__label">Bu ay ödenen</span><strong>{TL(summary.monthPaid)}</strong><em className="cr-kpi__note">Kasaya personel adına yazılan giderler</em></div>}
        {isOwner && <div className="cr-kpi"><span className="cr-kpi__label">Ekibin getirdiği gelir</span><strong className="ks-in">{TL(summary.monthIncome)}</strong><em className="cr-kpi__note">Bu ay, personele bağlı gelirler</em></div>}
        <div className="cr-kpi"><span className="cr-kpi__label">Panel hesabı</span><strong>{summary.linked}<small>/ {summary.total}</small></strong><em className="cr-kpi__note">Hesabı bağlı personel kendi randevularını görür</em></div>
      </section>

      {busyWeek.length > 0 && (
        <section className="ks-card sf-weekcard">
          <header className="ks-card__head"><div><h2>Haftalık görev dağılımı</h2><p>Ekibin sıradaki işleri</p></div></header>
          <div className="sf-week">
            {busyWeek.map((s) => (
              <article key={s.id} className="sf-task">
                <header><StaffAvatar name={s.name} photo={s.photo} color={s.color} online={s.online} size={34} /><span><strong>{s.name}</strong><small>{s.role || "Personel"}</small></span><span className="sf-badge">{s.weekTotal} iş</span></header>
                <div className="sf-task__body"><strong>{s.next!.service}</strong><span>{s.next!.customer}</span><span className="sf-task__when">{WHEN.format(new Date(s.next!.startsAt))}</span></div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="cr-tool">
        <div className="cr-tool__row">
          <div className="cr-search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input className="ap-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="İsim veya uzmanlık ara…" aria-label="Personel ara" />
          </div>
          <div className="ap-tabs" role="tablist" aria-label="Durum">
            {([["tumu", "Tümü"], ["aktif", "Aktif"], ["pasif", "Pasif"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" className="ap-tab" aria-selected={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
        </div>
      </section>

      {error && <p role="alert" className="ap-error">{error}</p>}

      {staff.length === 0 ? (
        <div className="cr-empty"><p>Henüz personel yok. Randevuları ekip üyelerine atamak için personel ekleyin.</p></div>
      ) : (
        <>
        <p className="sf-count">Personel • {shown.length}</p>
        <div className="cr-table" role="table" aria-label="Ekip">
          <div className={`sf-tr cr-thead${isOwner ? "" : " is-basic"}`} role="row">
            <span role="columnheader">Ekip üyesi</span><span role="columnheader">Çalışma modeli</span><span role="columnheader">Bu ayki görevler</span>
            {isOwner && <span role="columnheader">Ücret / bu ay</span>}<span role="columnheader">Durum</span>
          </div>
          {shown.map((s) => {
            const pct = s.monthTotal ? Math.round((s.monthDone / s.monthTotal) * 100) : 0;
            const m = model(s);
            const email = members.find((x) => x.userId === s.userId)?.email;
            return (
              <div key={s.id} className={`sf-tr cr-row${isOwner ? "" : " is-basic"}${s.active ? "" : " is-off"}`} role="row">
                <div className="cr-who" role="cell">
                  <StaffAvatar name={s.name} photo={s.photo} color={s.color} online={s.online} size={44} />
                  <span className="cr-who__text"><strong>{s.name}</strong><small className="sf-dmeta">{s.role || "Personel"}{email ? ` · ${email}` : " · Hesap bağlı değil"}</small><small className="sf-mmeta">{s.role || "Personel"} • {s.monthTotal} randevu bu ay</small></span>
                </div>
                <div role="cell"><span className={`cr-chip cr-chip--${m.tone}`}>{payroll || isOwner ? m.label : "—"}</span></div>
                <div role="cell" className="cr-money">
                  <span className="cr-money__top"><strong>{s.monthDone} / {s.monthTotal} randevu</strong>{s.monthTotal > 0 && <small>%{pct}</small>}</span>
                  <span className="cr-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                </div>
                {isOwner && (
                  <div role="cell" className="sf-money">
                    <strong>{s.plan ? [s.plan.salaryTl > 0 ? `${TL(s.plan.salaryTl)} / ay` : null, s.plan.primPercent > 0 ? `%${s.plan.primPercent} prim` : null].filter(Boolean).join(" + ") : "—"}</strong>
                    <small>Ödenen {TL(s.paidTl)} · Gelir {TL(s.incomeTl)}</small>
                  </div>
                )}
                <div role="cell" className="cr-acts">
                  <span className={`cr-chip ${s.active ? "cr-chip--ok" : "cr-chip--muted"}`}>{s.active ? (s.next ? "Görevde" : "Aktif") : "Pasif"}</span>
                  {isOwner && (
                    <span className="cr-acts__row">
                      <label className="sv-switch" title={s.active ? "Aktif" : "Pasif"}><input type="checkbox" checked={s.active} onChange={() => run(api(`${base}/${s.id}`, "PATCH", { active: !s.active }))} aria-label={`${s.name} aktif`} /><span aria-hidden="true" /></label>
                      {payroll && <button type="button" className="btn btn--ghost btn--sm sf-earn" onClick={() => setEarn(s)}>Hakediş</button>}
                      <button type="button" className="btn btn--ghost btn--sm sf-dedit" onClick={() => setEditing(s)}>Düzenle</button>
                      <button type="button" className="ap-icon-btn ap-icon-btn--box sf-medit" aria-label={`${s.name} düzenle`} onClick={() => setEditing(s)}><Svg d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" /></button>
                      <button type="button" className="ap-icon-btn ap-icon-btn--box sf-del" aria-label={`${s.name} sil`} onClick={() => { if (window.confirm(`${s.name} silinsin mi?`)) run(api(`${base}/${s.id}`, "DELETE", {})); }}><Svg d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></button>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}

      {earn && <EarningsDrawer tenantId={tenantId} staffId={earn.id} name={earn.name} onClose={() => { setEarn(null); router.refresh(); }} />}
      {editing && <StaffDrawer key={editing === "new" ? "new" : editing.id} base={base} item={editing === "new" ? null : editing} members={members}
        onEarnings={editing !== "new" && payroll ? () => { const it = editing; setEditing(null); setEarn(it); } : undefined}
        onToggleActive={editing !== "new" ? () => { const it = editing; setEditing(null); run(api(`${base}/${it.id}`, "PATCH", { active: !it.active })); } : undefined}
        onDelete={editing !== "new" ? () => { const it = editing; if (window.confirm(`${it.name} silinsin mi?`)) { setEditing(null); run(api(`${base}/${it.id}`, "DELETE", {})); } } : undefined} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); router.refresh(); }} />}
    </div>
  );
}

// Uzmanlık önerileri (Stitch "Personel ekle/düzenle"): dokununca unvan alanına yazılır.
const ROLE_CHIPS = ["Fotoğrafçı", "Kameraman", "Drone pilotu", "Kurgu & colorist", "Stüdyo asistanı", "Makyöz", "Kuaför", "Organizatör"];

function StaffDrawer({ base, item, members, onClose, onSaved, onEarnings, onDelete, onToggleActive }: { base: string; item: StaffOverviewRow | null; members: Member[]; onClose: () => void; onSaved: () => void; onEarnings?: () => void; onDelete?: () => void; onToggleActive?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [color, setColor] = useState(item?.color ?? "");
  const [role, setRole] = useState(item?.role ?? "");
  const [photo, setPhoto] = useState<string | null>(item?.photo ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    const extra = { color, photo, viewAll: f.get("viewAll") === "on", finance: f.get("finance") === "on", hidePhones: f.get("hidePhones") === "on" };
    const err = await api(item ? `${base}/${item.id}` : base, item ? "PATCH" : "POST", { name: f.get("name"), role: f.get("role"), phone: f.get("phone") ?? "", email: f.get("email") ?? "", ...extra });
    setBusy(false);
    if (err) setError(err); else onSaved();
  }
  return (
    <div className="dr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dr" role="dialog" aria-modal="true" aria-label={item ? "Personeli düzenle" : "Yeni personel"}>
        <header className="dr-head">
          <div><p className="dr-eyebrow"><span>Ekip üyesi</span></p><h2>{item ? item.name : "Yeni personel"}</h2><p className="dr-desc">Panel hesabı bağlanan personel yalnızca kendisine atanmış randevuları ve müşterileri görür.</p></div>
          <button type="button" className="ap-icon-btn" onClick={onClose} aria-label="Kapat"><Svg d="M6 6l12 12M18 6 6 18" size={18} /></button>
        </header>
        <div className="dr-body">
          {item && (
            <div className="sf-sum">
              <StaffAvatar name={item.name} photo={photo} color={color} online={item.online} size={56} />
              <span className="sf-sum__who"><strong>{item.name}</strong><small>{item.role || "Personel"}{item.active ? "" : " · Pasif"}{item.online ? " · Çevrimiçi" : ""}</small></span>
              <dl className="sf-sum__stats">
                <div><dt>Bu ay</dt><dd>{item.monthTotal}<small> randevu</small></dd></div>
                <div><dt>Tamamlanan</dt><dd>{item.monthDone}</dd></div>
                <div><dt>Getirdiği gelir</dt><dd className="ks-in">{new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 }).format(item.incomeTl)}</dd></div>
              </dl>
            </div>
          )}
          <form id="sf-form" className="dr-form" onSubmit={save}>
            <section className="dr-sec">
              <h3 className="dr-sec__title">Kişi bilgileri</h3>
              <PhotoField value={photo} onChange={setPhoto} />
              <label className="ap-field">Ad soyad<input className="ap-input" name="name" required minLength={2} maxLength={120} defaultValue={item?.name} /></label>
              <label className="ap-field">Uzmanlık / unvan<input className="ap-input" name="role" maxLength={80} value={role} onChange={(e) => setRole(e.target.value)} placeholder="Baş fotoğrafçı, makyaj sanatçısı…" /></label>
              <div className="sf-roles" role="group" aria-label="Uzmanlık seç">
                {ROLE_CHIPS.map((r) => <button key={r} type="button" className="sf-role" aria-pressed={role === r} onClick={() => setRole(r)}>{r}</button>)}
              </div>
              <div className="dr-grid">
                <label className="ap-field">Telefon<input className="ap-input" name="phone" type="tel" inputMode="tel" defaultValue={item?.phone ? `+${item.phone}` : ""} placeholder="0532 418 90 22" /></label>
                <label className="ap-field"><span>E-posta <small className="ce-opt">İsteğe bağlı</small></span><input className="ap-input" name="email" type="email" defaultValue={item?.email ?? ""} placeholder="ornek@mail.com" /></label>
              </div>
            </section>
            {item ? <StaffAccess base={base} item={item} members={members} /> : (
              <section className="dr-sec"><h3 className="dr-sec__title">Panel girişi</h3><p className="ca-muted">Personeli kaydettikten sonra düzenleme penceresinden panel girişi oluşturabilirsiniz.</p></section>
            )}
            <section className="dr-sec">
              <h3 className="dr-sec__title">Takvim rengi</h3>
              <p className="ca-muted">Randevu takviminde bu personelin işleri seçilen renkle işaretlenir.</p>
              <div className="sf-colors" role="radiogroup" aria-label="Takvim rengi">
                <button type="button" role="radio" aria-checked={color === ""} className="sf-color is-none" onClick={() => setColor("")} title="Varsayılan">—</button>
                {STAFF_COLORS.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} className="sf-color" style={{ background: c }} onClick={() => setColor(c)} />
                ))}
              </div>
            </section>
            <section className="dr-sec">
              <h3 className="dr-sec__title">Panel yetkileri</h3>
              <p className="ca-muted">Yalnızca panel hesabı bağlı personel için geçerlidir. Kapalıyken personel yalnızca kendisine atanan randevuları ve müşterileri görür.</p>
              <label className="sf-perm"><span><strong>Tüm stüdyo takvimini görsün</strong><small>Diğer personelin randevularını görür; değiştiremez, iptal edemez, tahsilat alamaz.</small></span>
                <span className="sv-switch"><input type="checkbox" name="viewAll" defaultChecked={item?.viewAll ?? false} /><span aria-hidden="true" /></span></label>
              <label className="sf-perm"><span><strong>Kasa ve raporları görsün</strong><small>Kasa ve raporlara erişir, gelir/gider ekler, taksit planı düzenler. Personel ödemeleri yine yalnızca sizde.</small></span>
                <span className="sv-switch"><input type="checkbox" name="finance" defaultChecked={item?.finance ?? false} /><span aria-hidden="true" /></span></label>
              <label className="sf-perm"><span><strong>Müşteri telefonlarını gizle</strong><small>Telefonlar maskeli görünür; arama, WhatsApp ve hatırlatma bağlantıları kapanır.</small></span>
                <span className="sv-switch"><input type="checkbox" name="hidePhones" defaultChecked={item?.hidePhones ?? false} /><span aria-hidden="true" /></span></label>
            </section>
            {error && <p role="alert" className="ap-error">{error}</p>}
          </form>
          {item && (onEarnings || onDelete || onToggleActive) && (
            <div className="dr-extra">
              <span><strong>Personel durumu</strong><small>{item.active ? "Pasife alınan personel yeni randevu alamaz; geçmişi korunur." : "Personel pasif. Aktifleştirince yeniden randevu alabilir."}</small></span>
              {onToggleActive && <button type="button" className="btn btn--ghost btn--sm" onClick={onToggleActive}>{item.active ? "Pasife al" : "Aktifleştir"}</button>}
              {onEarnings && <button type="button" className="btn btn--ghost btn--sm" onClick={onEarnings}>Hakediş</button>}
              {onDelete && <button type="button" className="btn btn--ghost btn--sm dr-extra__del" onClick={onDelete}>Sil</button>}
            </div>
          )}
          <footer className="dr-foot">
            <span className="dr-foot__sum" />
            <button type="button" className="btn btn--ghost" onClick={onClose}>İptal</button>
            <button type="submit" form="sf-form" className="btn btn--primary" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
          </footer>
        </div>
      </div>
    </div>
  );
}

// Panel girişi: e-posta + sistemin ürettiği geçici şifre (bir kez gösterilir). E-posta sağlayıcısı gerekmez.
function StaffAccess({ base, item, members }: { base: string; item: StaffOverviewRow; members: Member[] }) {
  const router = useRouter();
  const [email, setEmail] = useState(item.email);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cred, setCred] = useState<{ email: string; password: string | null; existing: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const linkedEmail = members.find((m) => m.userId === item.userId)?.email ?? null;
  const url = `${base.replace(/\/staff$/, "")}/staff/${item.id}/access`;
  const ERR: Record<string, string> = {
    already_linked: "Bu personelin zaten panel girişi var.", user_already_linked: "Bu e-posta başka bir personele bağlı.",
    shared_account: "Bu hesap başka bir işletmede de kullanılıyor ya da yönetici hesabı; şifresi buradan değiştirilemez. Kişi kendi şifresiyle giriş yapar.",
    account_disabled: "Bu e-postadaki hesap devre dışı.", validation: "E-posta adresini kontrol edin.",
  };
  async function call(method: "POST" | "PUT" | "DELETE", body?: unknown, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setError(null); setCopied(false);
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    setBusy(false);
    const data = (await res.json().catch(() => ({}))) as { error?: string; email?: string; password?: string | null; existing?: boolean };
    if (!res.ok) { setError(ERR[data.error ?? ""] ?? "İşlem tamamlanamadı."); return; }
    if (method !== "DELETE") setCred({ email: String(data.email), password: data.password ?? null, existing: Boolean(data.existing) });
    else setCred(null);
    router.refresh();
  }
  const loginUrl = typeof window !== "undefined" ? `${window.location.origin}/giris` : "/giris";
  const message = cred?.password ? `Merhaba ${item.name.split(" ")[0]}, Weliste paneline giriş bilgileriniz:\nAdres: ${loginUrl}\nE-posta: ${cred.email}\nGeçici şifre: ${cred.password}\nİlk girişte şifrenizi değiştirin.` : "";
  const copy = async () => { try { await navigator.clipboard.writeText(message); setCopied(true); } catch { setCopied(false); } };

  return (
    <section className="dr-sec sa">
      <h3 className="dr-sec__title">Panel girişi</h3>
      {cred ? (
        <div className="sa-cred" role="status">
          {cred.password ? (
            <>
              <p><strong>Giriş oluşturuldu.</strong> Bu şifre yalnızca şimdi gösterilir; personele iletin.</p>
              <dl>
                <div><dt>Giriş adresi</dt><dd>{loginUrl}</dd></div>
                <div><dt>E-posta</dt><dd>{cred.email}</dd></div>
                <div><dt>Geçici şifre</dt><dd><code>{cred.password}</code></dd></div>
              </dl>
              <div className="sa-acts">
                <button type="button" className="btn btn--ghost btn--sm" onClick={copy}>{copied ? "Kopyalandı" : "Bilgileri kopyala"}</button>
                <a className="btn btn--primary btn--sm" href={`https://wa.me/${item.phone || ""}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">WhatsApp ile gönder</a>
              </div>
              <p className="ca-muted">Personel ilk girişte şifresini değiştirmeye yönlendirilir.</p>
            </>
          ) : (
            <p><strong>{cred.email}</strong> hesabı ekibe eklendi. Bu kişinin zaten bir Weliste hesabı olduğu için kendi şifresiyle giriş yapar.</p>
          )}
        </div>
      ) : item.userId ? (
        <div className="sa-linked">
          <p><span className={`sa-dot${item.online ? " is-on" : ""}`} aria-hidden="true" /><span><strong>{linkedEmail ?? "Bağlı hesap"}</strong><small>{item.online ? "Şu an çevrimiçi" : "Panel girişi açık"}</small></span></p>
          <div className="sa-acts">
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => call("PUT", {}, "Yeni bir geçici şifre oluşturulsun mu? Personelin açık oturumları kapanır.")}>Geçici şifre oluştur</button>
            <button type="button" className="btn btn--ghost btn--sm dr-extra__del" disabled={busy} onClick={() => call("DELETE", {}, "Personelin panel erişimi kaldırılsın mı? Kayıt ve geçmişi korunur.")}>Erişimi kaldır</button>
          </div>
        </div>
      ) : (
        <div className="sa-new">
          <p className="ca-muted">Personel kendi randevularını telefonundan görebilsin diye panel girişi oluşturun. Sistem geçici bir şifre üretir; WhatsApp ile iletebilirsiniz.</p>
          <label className="ap-field">Giriş e-postası<input className="ap-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="personel@mail.com" autoComplete="off" /></label>
          <button type="button" className="btn btn--primary" disabled={busy || !email.trim()} onClick={() => call("POST", { email })}>{busy ? "Oluşturuluyor…" : "Panel girişi oluştur"}</button>
        </div>
      )}
      {error && <p role="alert" className="ap-error">{error}</p>}
    </section>
  );
}
