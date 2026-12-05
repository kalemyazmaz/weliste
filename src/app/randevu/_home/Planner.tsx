"use client";

import { useState } from "react";
import Link from "next/link";

// Etkileşimli planlayıcı: çift hâlâ aradığı kategorileri işaretler; seçimlere göre firma listelerine gider.
export function Planner({ sectors }: { sectors: Array<{ key: string; label: string; count: number }> }) {
  const [sel, setSel] = useState<string[]>([]);
  const [step, setStep] = useState<1 | 2>(1);
  const toggle = (k: string) => setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const pct = sectors.length ? Math.round((sel.length / sectors.length) * 100) : 0;
  return (
    <div className="hm-plan">
      <div className="hm-plan__left">
        <p className="hm-eyebrow">Planlayıcı</p>
        <h2 className="hm-h2">Neye hâlâ <em>ihtiyacınız var?</em></h2>
        <p className="hm-lead">Aradığınız kategorileri işaretleyin; her biri için yayındaki firmaları tek tıkla açın.</p>
        <div className="hm-progress" aria-label="Seçim ilerlemesi">
          <span><b>Seçilen kategoriler</b><small>{sel.length}/{sectors.length}</small></span>
          <i style={{ width: `${pct}%` }} />
        </div>
        <ul className="hm-plan__list">
          {sectors.map((s) => (
            <li key={s.key}>
              <button type="button" aria-pressed={sel.includes(s.key)} onClick={() => toggle(s.key)}>
                <span className="hm-check" aria-hidden="true" /><span><b>{s.label}</b><small>{s.count} firma yayında</small></span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="hm-plan__card">
        <ol className="hm-steps"><li className={step === 1 ? "is-on" : "is-done"}><span>{step === 1 ? "1" : "✓"}</span>Kategoriler</li><li className={step === 2 ? "is-on" : ""}><span>2</span>Firmalar</li></ol>
        {step === 1 ? (
          <>
            <h3>Ne arıyorsunuz?</h3>
            <p className="hm-muted">Birden fazla kategori seçebilirsiniz.</p>
            <div className="hm-plan__grid">
              {sectors.map((s) => (
                <label key={s.key} className={sel.includes(s.key) ? "is-on" : ""}>
                  <input type="checkbox" checked={sel.includes(s.key)} onChange={() => toggle(s.key)} />{s.label}
                </label>
              ))}
            </div>
            <button type="button" className="hm-btn hm-btn--teal" disabled={!sel.length} onClick={() => setStep(2)}>Firmaları göster{sel.length ? ` (${sel.length} kategori)` : ""}</button>
          </>
        ) : (
          <>
            <h3>Sizin için firma listeleri</h3>
            <ul className="hm-plan__res">
              {sectors.filter((s) => sel.includes(s.key)).map((s) => (
                <li key={s.key}><Link href={`/randevu/${s.key}`}><b>{s.label}</b><small>{s.count} firma</small><span aria-hidden="true">→</span></Link></li>
              ))}
            </ul>
            <button type="button" className="hm-link" onClick={() => setStep(1)}>← Geri</button>
          </>
        )}
        <p className="hm-muted hm-plan__note">Ücretsiz · üyelik gerekmez</p>
      </div>
    </div>
  );
}
