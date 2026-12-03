"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ContractDetail } from "@/lib/venue-contracts";
import { ContractDocView } from "@/components/contract/ContractDocView";
import { docTypeLabel } from "@/lib/contract-layout";
import { SignaturePad } from "@/components/contract/SignaturePad";
import { ContractMenu, LinkDialog, METHOD_LABEL, STATUS_LABEL, StatusChip, TL, contractCall, dayTr } from "../actions";

const EVENT_LABEL: Record<string, string> = {
  olusturuldu: "Sözleşme oluşturuldu", guncellendi: "Veriler güncellendi", imzaya_gonderildi: "İmzaya gönderildi", baglanti_yenilendi: "İmza bağlantısı yenilendi",
  musteri_imzaladi: "Müşteri imzaladı", isletme_imzaladi: "İşletme imzaladı", imzalandi: "Sözleşme imzalandı (imzalı PDF oluşturuldu)", islak_belge_yuklendi: "Islak imzalı belge yüklendi",
  iptal_edildi: "İptal edildi", tamamlandi: "Tamamlandı", revize_edildi: "Revizyon oluşturuldu",
};
const when = (s: string) => new Date(s).toLocaleString("tr-TR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export function ContractDetailView({ tenantId, c, footer }: { tenantId: string; c: ContractDetail; footer: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<{ url: string; expiresAt: string | null } | null>(null);
  const [signing, setSigning] = useState(false);
  const [sigName, setSigName] = useState("");
  const [sigImg, setSigImg] = useState<string | null>(null);
  const pdf = `/api/tenants/${tenantId}/venue/contracts/${c.id}/pdf`;
  const s = c.snapshot;
  const waiting = c.status === "imza_bekliyor" || c.status === "kismen_imzalandi";
  const bizSigned = c.signatures.some((x) => x.party === "isletme");
  const cuSigned = c.signatures.some((x) => x.party === "musteri");

  async function act(body: Record<string, unknown>, ok: string, after?: (d: Record<string, unknown>) => void) {
    setBusy(true); setMsg(null);
    const r = await contractCall(tenantId, c.id, body);
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    setMsg({ ok: true, text: ok }); after?.(r.data); router.refresh();
  }
  async function upload(file: File) {
    if (file.size > 3 * 1024 * 1024) { setMsg({ ok: false, text: "Dosya 3 MB'tan büyük olamaz. Daha düşük çözünürlükte tarayın." }); return; }
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) { setMsg({ ok: false, text: "PDF, JPEG ya da PNG yükleyin." }); return; }
    setBusy(true); setMsg(null);
    const dataUrl = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(file); });
    const r = await fetch(`/api/tenants/${tenantId}/venue/contracts/${c.id}/documents`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dataUrl, fileName: file.name }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: "Belge yüklenemedi. Dosyanın PDF, JPEG ya da PNG olduğundan emin olun." }); return; }
    setMsg({ ok: true, text: "Islak imzalı belge yüklendi; sözleşme imzalandı olarak işaretlendi." }); router.refresh();
  }

  return (
    <div className="ctd">
      <header className="ctd-head">
        <div>
          <Link href={`/panel/${tenantId}/sozlesmeler`} className="ctd-back">← Sözleşmeler</Link>
          <h1>{c.customerName} <small>No {c.no}</small></h1>
          <p className="ctd-meta"><StatusChip status={c.status} /><span>{docTypeLabel(c.docType)}</span><span>{METHOD_LABEL[c.signMethod]}</span><span>{c.eventType} · {dayTr(c.eventDate)}</span>{c.revisionNo > 1 && <span>Revizyon {c.revisionNo}</span>}</p>
        </div>
        <div className="ctd-head__acts">
          <a className="btn btn--ghost btn--sm" href={`${pdf}?indir=1`}>PDF indir</a>
          <a className="btn btn--ghost btn--sm" href={pdf} target="_blank" rel="noopener noreferrer">Yazdır</a>
          <ContractMenu tenantId={tenantId} c={c} />
        </div>
      </header>

      {c.supersededBy && c.supersededBy !== "pending" && <p className="rv-msg">Bu sözleşmenin yeni bir revizyonu var. <Link href={`/panel/${tenantId}/sozlesmeler/${c.supersededBy}`}>Güncel revizyonu aç →</Link></p>}
      {c.status === "iptal" && <p className="rv-msg">İptal edildi{c.cancelReason ? `: ${c.cancelReason}` : ""}.</p>}
      {msg && <p role="status" className={msg.ok ? "rv-msg is-ok" : "rv-msg"}>{msg.text}</p>}

      {/* Duruma göre sıradaki adım */}
      {c.status === "taslak" && (
        <section className="ctd-step">
          <div><strong>Taslak</strong><p>Kontrol edin; gerekirse rezervasyondaki güncel verileri ve şablonun son sürümünü alın. Gönderildikten sonra içerik kilitlenir.</p></div>
          <div className="ctd-step__acts">
            <select className="ap-input" value={c.signMethod} onChange={(e) => act({ action: "refresh", signMethod: e.target.value }, "İmza yöntemi değiştirildi.")} aria-label="İmza yöntemi">
              <option value="dijital">Dijital imza</option><option value="islak">Islak imza</option>
            </select>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => act({ action: "refresh" }, "Veriler ve şablon güncellendi.")}>Verileri yenile</button>
            <button type="button" className="btn btn--primary" disabled={busy} onClick={() => act({ action: "send" }, c.signMethod === "dijital" ? "İmza bağlantısı oluşturuldu." : "Sözleşme ıslak imza için hazırlandı. PDF'i yazdırıp imzalatın, sonra taranmış belgeyi yükleyin.", (d) => d.url && setLink({ url: String(d.url), expiresAt: (d.expiresAt as string) ?? null }))}>
              {c.signMethod === "dijital" ? "İmzaya gönder" : "Islak imzaya hazırla"}
            </button>
          </div>
        </section>
      )}
      {waiting && c.signMethod === "dijital" && (
        <section className="ctd-step">
          <div><strong>{cuSigned ? "Müşteri imzaladı" : "Müşteri imzası bekleniyor"}{bizSigned ? " · işletme imzaladı" : ""}</strong>
            <p>{c.signExpiresAt && !cuSigned ? `Bağlantı ${new Date(c.signExpiresAt).toLocaleDateString("tr-TR")} tarihine kadar geçerli.` : "İki taraf da imzalayınca imzalı PDF oluşturulur ve içerik kilitlenir."}</p></div>
          <div className="ctd-step__acts">
            {!cuSigned && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => act({ action: "send" }, "Yeni bağlantı oluşturuldu; eskisi geçersiz.", (d) => d.url && setLink({ url: String(d.url), expiresAt: (d.expiresAt as string) ?? null }))}>Bağlantıyı yeniden gönder</button>}
            {!bizSigned && <button type="button" className="btn btn--primary" onClick={() => setSigning(true)}>İşletme olarak imzala</button>}
          </div>
        </section>
      )}
      {c.signMethod === "islak" && (c.status === "imza_bekliyor") && (
        <section className="ctd-step">
          <div><strong>Islak imza bekleniyor</strong><p>PDF&apos;i yazdırın, iki taraf imzalasın. Taranmış belgeyi (PDF, JPEG ya da PNG, en fazla 3 MB) yükleyin.</p></div>
          <div className="ctd-step__acts">
            <a className="btn btn--ghost" href={pdf} target="_blank" rel="noopener noreferrer">Yazdır</a>
            <label className="btn btn--primary">{busy ? "Yükleniyor…" : "İmzalı belgeyi yükle"}<input type="file" accept="application/pdf,image/jpeg,image/png" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.currentTarget.value = ""; }} /></label>
          </div>
        </section>
      )}
      {c.status === "imzalandi" && (
        <section className="ctd-step is-ok">
          <div><strong>İmzalandı</strong><p>İmzalı sözleşme değiştirilemez. Değişiklik için revizyon oluşturun.</p></div>
          <div className="ctd-step__acts"><button type="button" className="btn btn--ghost" disabled={busy} onClick={() => act({ action: "complete" }, "Sözleşme tamamlandı.")}>Tamamlandı olarak işaretle</button></div>
        </section>
      )}

      <div className="ctd-grid">
        <div className="ctd-paper"><ContractDocView doc={c.doc} footer={footer} /></div>
        <aside className="ctd-side">
          <section className="rv-card">
            <h3>Müşteri</h3>
            <dl className="rv-price">
              <dt>Ad soyad</dt><dd>{s.customer.name}</dd><dt>Telefon</dt><dd>{s.customer.phone}</dd>
              {s.customer.email && <><dt>E-posta</dt><dd>{s.customer.email}</dd></>}
              <dt>T.C. kimlik no</dt><dd>{s.customer.tc || "—"}</dd>
              {s.customer.address && <><dt>Adres</dt><dd>{s.customer.address}</dd></>}
            </dl>
            <Link className="rv-link" href={`/panel/${tenantId}/musteriler/${c.customerPhone}`}>Müşteri kartı →</Link>
          </section>
          <section className="rv-card">
            <h3>Rezervasyon</h3>
            <dl className="rv-price">
              <dt>Tarih</dt><dd>{dayTr(s.event.date)}</dd><dt>Saat</dt><dd>{s.event.start}{s.event.end ? ` – ${s.event.end}` : ""}</dd>
              <dt>Salon</dt><dd>{s.event.hall}</dd><dt>Davetli</dt><dd>{s.event.guests ?? "—"}</dd><dt>Paket</dt><dd>{s.event.packageName || "Paketsiz"}</dd>
            </dl>
            {c.reservationId && <Link className="rv-link" href={`/panel/${tenantId}/takvim?r=${c.reservationId}`}>Rezervasyonu aç →</Link>}
          </section>
          <section className="rv-card">
            <h3>Ödeme <small className="ca-muted">(sözleşme anı)</small></h3>
            <dl className="rv-price">
              <dt className="rv-strong">Toplam bedel</dt><dd className="rv-strong">{TL(s.finance.totalTl)}</dd><dt>Kapora</dt><dd>{TL(s.finance.depositTl)}</dd>
              <dt className="rv-ok">Ödenen</dt><dd className="rv-ok">{TL(s.finance.paidTl)}</dd><dt className="rv-strong">Kalan</dt><dd className="rv-strong">{TL(s.finance.balanceTl)}</dd>
              {s.finance.lastDue && <><dt>Son ödeme</dt><dd>{dayTr(s.finance.lastDue)}</dd></>}
            </dl>
          </section>
          <section className="rv-card">
            <h3>Şablon ve bütünlük</h3>
            <dl className="rv-price"><dt>Şablon</dt><dd>{c.templateTitle}</dd><dt>Sürüm</dt><dd>{c.templateVersion ?? "—"}</dd><dt>İmza yöntemi</dt><dd>{METHOD_LABEL[c.signMethod]}</dd></dl>
            {c.contentHash && <p className="ctd-hash" title="İçerik özeti (SHA-256)">Özet: {c.contentHash}</p>}
          </section>
          <section className="rv-card">
            <h3>İmza kayıtları</h3>
            {c.signatures.length === 0 ? <p className="ca-muted">Henüz imza yok.</p> : (
              <ul className="ctd-list">{c.signatures.map((x) => (
                <li key={x.party}><b>{x.party === "musteri" ? "Müşteri" : "İşletme"} · {x.name}</b><small>{when(x.signedAt)}{x.ip ? ` · IP ${x.ip}` : ""}</small>{x.userAgent && <small className="ctd-ua">{x.userAgent}</small>}</li>
              ))}</ul>
            )}
            <p className="ctd-note">Ekranda çizilen imza ve elektronik onaydır; 5070 sayılı Kanun kapsamında güvenli elektronik imza değildir.</p>
          </section>
          <section className="rv-card" id="belgeler">
            <h3>Belgeler</h3>
            {c.documents.length === 0 ? <p className="ca-muted">{c.status === "imzalandi" ? "Belge yok." : "İmzalandığında burada görünür."}</p> : (
              <ul className="ctd-list">{c.documents.map((d) => (
                <li key={d.id}><a href={`/api/tenants/${tenantId}/venue/contracts/${c.id}/documents/${d.id}`} target="_blank" rel="noopener noreferrer"><b>{d.kind === "imzali_pdf" ? "İmzalı sözleşme (PDF)" : "Islak imzalı tarama"}</b></a>
                  <small>{when(d.createdAt)} · {kb(d.size)}</small><small className="ctd-hash">SHA-256 {d.sha256.slice(0, 24)}…</small></li>
              ))}</ul>
            )}
          </section>
          {c.revisions.length > 1 && (
            <section className="rv-card">
              <h3>Revizyonlar</h3>
              <ul className="ctd-list">{c.revisions.map((r) => (
                <li key={r.id}>{r.id === c.id ? <b>{r.no} (bu)</b> : <Link href={`/panel/${tenantId}/sozlesmeler/${r.id}`}>{r.no}</Link>}<small>{STATUS_LABEL[r.status]}</small></li>
              ))}</ul>
            </section>
          )}
          <section className="rv-card">
            <h3>İşlem geçmişi</h3>
            <ol className="ctd-events">{c.events.map((e, i) => <li key={i}><b>{EVENT_LABEL[e.action] ?? e.action}</b><small>{when(e.createdAt)}{typeof e.detail.ip === "string" ? ` · IP ${e.detail.ip}` : ""}</small></li>)}</ol>
          </section>
        </aside>
      </div>

      {link && <LinkDialog url={link.url} expiresAt={link.expiresAt} phone={c.customerPhone} name={c.customerName} onClose={() => setLink(null)} />}
      {signing && (
        <div className="dr-overlay ctr-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) setSigning(false); }}>
          <div className="ctr-dialog" role="dialog" aria-modal="true" aria-label="İşletme imzası">
            <h2>İşletme adına imza</h2>
            <label className="ap-field">Yetkili adı soyadı<input className="ap-input" value={sigName} onChange={(e) => setSigName(e.target.value)} maxLength={120} /></label>
            <SignaturePad onChange={setSigImg} />
            <p className="ctd-note">Sözleşmenin tamamını okudum, içeriğini anladım ve elektronik ortamda onaylıyorum.</p>
            <div className="ctr-dialog__acts">
              <button type="button" className="btn btn--ghost" onClick={() => setSigning(false)}>Vazgeç</button>
              <button type="button" className="btn btn--primary" disabled={busy || sigName.trim().length < 3 || !sigImg} onClick={() => act({ action: "sign", name: sigName, image: sigImg }, "İşletme imzası kaydedildi.", () => setSigning(false))}>İmzala ve onayla</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
