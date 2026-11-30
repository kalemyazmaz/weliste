"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

// Excel'den içe aktarma: tür seçimi, şablon indirme, önce kontrol (yazmadan), sonra içe aktarma.
type Tur = "musteriler" | "personel" | "gelir-gider" | "randevular";
const TURLER: Array<{ key: Tur; label: string; note: string }> = [
  { key: "musteriler", label: "Müşteriler", note: "Telefonu aynı olan müşteri güncellenir, yoksa eklenir." },
  { key: "personel", label: "Personel", note: "Aynı adda personel varsa atlanır." },
  { key: "gelir-gider", label: "Gelir-Gider", note: "Aynı tarih, tür, kategori, tutar ve açıklamadaki kayıt tekrar eklenmez." },
  { key: "randevular", label: "Randevular", note: "Yalnızca ileri tarihli randevular eklenir; hizmet ve personel adları paneldekilerle aynı olmalı." },
];
interface Result { total: number; imported: number; skipped: number; errors: Array<{ row: number; message: string }>; dryRun: boolean }
const MAX = 2 * 1024 * 1024;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function ImportPanel({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [tur, setTur] = useState<Tur>("musteriler");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const info = TURLER.find((t) => t.key === tur)!;

  async function send(deneme: boolean) {
    if (!file) { setError("Önce bir Excel dosyası seçin."); return; }
    if (file.size > MAX) { setError("Dosya 2 MB'tan büyük olamaz."); return; }
    setBusy(true); setError(null);
    const res = await fetch(`/api/tenants/${tenantId}/import`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tur, deneme, file: toBase64(await file.arrayBuffer()) }),
    });
    setBusy(false);
    if (res.ok) {
      const r = (await res.json()) as Result;
      setResult(r);
      if (!deneme) { router.refresh(); setFile(null); if (input.current) input.current.value = ""; }
      return;
    }
    const d = (await res.json().catch(() => ({}))) as { fields?: string[] };
    const cols = d.fields?.filter((f) => f.startsWith("column:")).map((f) => f.slice(7));
    setResult(null);
    setError(cols?.length ? `Dosyada şu sütunlar bulunamadı: ${cols.join(", ")}. Şablonu indirip onu kullanın.`
      : d.fields?.includes("rows") ? "Bir seferde en fazla 2000 satır aktarılabilir."
      : d.fields?.includes("file_size") ? "Dosya 2 MB'tan büyük olamaz."
      : "Dosya okunamadı. Excel (.xlsx) dosyası seçtiğinizden emin olun.");
  }

  return (
    <section className="rp-card rp-import">
      <h2>Excel'den içe aktar</h2>
      <p className="ca-muted">Şablonu indirin, doldurun ve yükleyin. Önce "Kontrol et" ile hangi satırların ekleneceğini görün; hiçbir şey yazılmaz.</p>
      <div className="rp-import__row">
        <label className="ap-field">Ne aktarılacak?
          <select className="ap-input" value={tur} onChange={(e) => { setTur(e.target.value as Tur); setResult(null); setError(null); }}>
            {TURLER.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </label>
        <a className="btn btn--ghost btn--sm" href={`/api/tenants/${tenantId}/import/template?tur=${tur}`} download>Şablonu indir</a>
        <label className="ap-field rp-file">Excel dosyası (.xlsx, en fazla 2 MB)
          <input ref={input} className="ap-input" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); setError(null); }} />
        </label>
      </div>
      <p className="ca-muted">{info.note}</p>
      <div className="ap-actions">
        <button type="button" className="btn btn--ghost btn--sm" disabled={busy || !file} onClick={() => send(true)}>{busy ? "Kontrol ediliyor…" : "Kontrol et"}</button>
        <button type="button" className="btn btn--primary btn--sm" disabled={busy || !file || !result?.dryRun || result.imported === 0} onClick={() => send(false)}>İçe aktar</button>
      </div>
      {error && <p role="alert" className="ap-error">{error}</p>}
      {result && (
        <div className="rp-result" role="status">
          <p><strong>{result.dryRun ? "Kontrol sonucu" : "İçe aktarma tamamlandı"}:</strong> {result.total} satırdan {result.imported} {result.dryRun ? "eklenebilir" : "eklendi/güncellendi"}{result.skipped ? `, ${result.skipped} zaten kayıtlı olduğu için atlanacak` : ""}{result.errors.length ? `, ${result.errors.length} hatalı` : ""}.</p>
          {result.dryRun && tur === "randevular" && <p className="ca-muted">Saat doluluğu içe aktarma sırasında denetlenir; dolu saatler o anda hatalı satır olarak bildirilir.</p>}
          {result.errors.length > 0 && (
            <ul className="rp-errors">{result.errors.slice(0, 50).map((e) => <li key={e.row}>Satır {e.row}: {e.message}</li>)}</ul>
          )}
        </div>
      )}
    </section>
  );
}
