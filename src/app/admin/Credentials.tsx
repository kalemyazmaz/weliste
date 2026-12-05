"use client";

import { useState } from "react";

// Yeni hesabın geçici şifresi: yalnızca bir kez gösterilir (sunucuda düz metin saklanmaz).
export function Credentials({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `E-posta: ${email}\nGeçici şifre: ${password}`;
  return (
    <div className="adm-card adm-form" role="status" style={{ borderColor: "var(--adm-ok, #16a34a)" }}>
      <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Giriş bilgileri</h2>
      <p style={{ margin: 0 }}>Bu şifre bir daha gösterilmez. Kullanıcıya iletin; ilk girişte şifresini değiştirmesi istenir.</p>
      <div className="row">
        <label className="adm-field">E-posta<input readOnly value={email} onFocus={(e) => e.currentTarget.select()} /></label>
        <label className="adm-field">Geçici şifre<input readOnly value={password} style={{ fontFamily: "ui-monospace, monospace" }} onFocus={(e) => e.currentTarget.select()} /></label>
      </div>
      <div className="acts" style={{ justifyContent: "flex-start" }}>
        <button type="button" className="adm-btn adm-btn--primary" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? "Kopyalandı" : "Bilgileri kopyala"}</button>
        <button type="button" className="adm-btn" onClick={onClose}>Kapat</button>
      </div>
    </div>
  );
}
