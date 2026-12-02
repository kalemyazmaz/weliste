"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AlbumSummary } from "@/lib/albums";
import { CustomerPicker, type CustomerOption } from "@/components/customer-picker";
import { SIZES, SIZE_KEYS, STATUS_LABEL, type AlbumSize } from "@/lib/album-catalog";

const DATE = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric" });

// Albüm listesi: durum göstergeleri, albüm kartları ve yeni albüm formu.
export function AlbumList({ tenantId, initial, storageReady, customers }: { tenantId: string; initial: AlbumSummary[]; storageReady: boolean; customers: CustomerOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(initial.length === 0);
  const [title, setTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [size, setSize] = useState<AlbumSize>("30x60");
  const [spreads, setSpreads] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = (s: string[]) => initial.filter((a) => s.includes(a.status)).length;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/albums`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, clientName, clientPhone, size, spreads: Number(spreads) }) });
    setBusy(false);
    if (!res.ok) { setError("Albüm oluşturulamadı. Başlığı ve açılım sayısını kontrol edin."); return; }
    const { id } = await res.json();
    router.push(`/panel/${tenantId}/albumler/${id}`);
  }

  return (
    <div className="al">
      <header className="al-head">
        <div>
          <p className="al-eyebrow">Stüdyo</p>
          <h1>Albüm tasarımı</h1>
          <p>Fotoğrafları yükleyin, açılımları yerleştirin, cilt seçin ve müşteriye sayfa çevirmeli önizleme gönderin.</p>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => setOpen((v) => !v)}>{open ? "Formu kapat" : "+ Yeni albüm"}</button>
      </header>

      {!storageReady && <p className="al-warn" role="status">Dosya deposu henüz bağlı değil. Fotoğraf yüklemek için Cloudflare R2 ayarlarının yapılması gerekiyor.</p>}

      <div className="cr-kpis">
        <div className="cr-kpi"><span className="cr-kpi__label">Tasarımda</span><strong>{count(["taslak", "degisiklik"])}</strong></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Müşteri onayında</span><strong>{count(["musteride"])}</strong></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Onaylandı / baskıda</span><strong>{count(["onaylandi", "baskida"])}</strong></div>
        <div className="cr-kpi"><span className="cr-kpi__label">Teslim edildi</span><strong>{count(["teslim"])}</strong></div>
      </div>

      {open && (
        <form className="al-new" onSubmit={create}>
          <label>Albüm adı<input required minLength={2} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Örn. Ayşe & Mehmet düğün albümü" /></label>
          <CustomerPicker customers={customers} name={clientName} phone={clientPhone} onChange={(v) => {
            if (v.phone && !title.trim()) setTitle(`${v.name} albümü`);
            setClientName(v.name); setClientPhone(v.phone);
          }} />
          <label>Ölçü<select value={size} onChange={(e) => setSize(e.target.value as AlbumSize)}>{SIZE_KEYS.map((k) => <option key={k} value={k}>{SIZES[k].label}</option>)}</select></label>
          <label>Açılım sayısı<input type="number" min={1} max={60} value={spreads} onChange={(e) => setSpreads(e.target.value)} /></label>
          <button className="btn btn--primary" disabled={busy}>{busy ? "Oluşturuluyor…" : "Albümü oluştur"}</button>
          {error && <p role="alert" className="al-err">{error}</p>}
        </form>
      )}

      {initial.length === 0 ? (
        <p className="al-empty">Henüz albüm yok. İlk albümünüzü oluşturarak başlayın.</p>
      ) : (
        <ul className="al-grid">
          {initial.map((a) => (
            <li key={a.id}>
              <Link href={`/panel/${tenantId}/albumler/${a.id}`} className="al-card">
                <span className="al-thumb" aria-hidden="true">
                  {a.coverUrl ? <img src={a.coverUrl} alt="" loading="lazy" /> /* eslint-disable-line @next/next/no-img-element */ : <span>{a.title.trim().charAt(0).toLocaleUpperCase("tr-TR")}</span>}
                </span>
                <span className={`al-badge al-badge--${a.status}`}>{STATUS_LABEL[a.status] ?? a.status}</span>
                <strong>{a.title}</strong>
                <small>{a.clientName || "Müşteri belirtilmedi"}</small>
                <dl>
                  <div><dt>Ölçü</dt><dd>{SIZES[a.size]?.label ?? a.size}</dd></div>
                  <div><dt>Açılım</dt><dd>{a.spreadCount}</dd></div>
                  <div><dt>Fotoğraf</dt><dd>{a.assetCount}</dd></div>
                </dl>
                <em>Son değişiklik {DATE.format(new Date(a.updatedAt))}</em>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
