"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FIELD_LABEL } from "./fmt";

// Yönetim isteği: JSON gönderir, başarıda sayfayı tazeler; hata alanlarını Türkçe mesaja çevirir.
const CODES: Record<string, string> = {
  duplicate_code: "Bu kampanya kodu zaten kullanılıyor.", duplicate_slug: "Bu sayfa adresi zaten kullanılıyor.", not_found: "Kayıt bulunamadı.", forbidden: "Bu işlem için yetkiniz yok.",
  email_taken: "Bu e-posta ile kayıtlı bir hesap zaten var.", account_disabled: "Bu e-postanın hesabı devre dışı; önce Kullanıcılar sayfasından etkinleştirin.",
  last_owner: "İşletmenin tek sahibi çıkarılamaz; önce başka bir sahip ekleyin.",
};
export function useAdmin() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(key: string, url: string, method: string, body?: unknown, ok?: string): Promise<Record<string, unknown> | null> {
    setBusy(key); setMsg(null);
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    setBusy(null);
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const fields = Array.isArray(data.fields) ? (data.fields as string[]) : [];
      setMsg({ ok: false, text: CODES[String(data.error)] ?? (fields.length ? `Kontrol edin: ${fields.map((f) => FIELD_LABEL[f] ?? f).join(", ")}` : "İşlem tamamlanamadı.") });
      return null;
    }
    if (ok) setMsg({ ok: true, text: ok });
    router.refresh();
    return data;
  }
  return { busy, msg, setMsg, run };
}

export function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return <p role={msg.ok ? "status" : "alert"} className={`adm-msg ${msg.ok ? "adm-msg--ok" : "adm-msg--err"}`}>{msg.text}</p>;
}
