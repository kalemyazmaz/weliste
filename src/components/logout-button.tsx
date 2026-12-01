"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Oturumu kapatır ve giriş sayfasına döner.
export function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    router.replace("/giris");
    router.refresh();
  }
  return (
    <button type="button" className="pn-logout" onClick={logout} disabled={busy}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
      {busy ? "Çıkılıyor…" : "Çıkış yap"}
    </button>
  );
}
