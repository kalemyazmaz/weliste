"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { nearestProvince } from "@/lib/tr-coords";

// "Yakınımdaki firmaları gör": konum yalnızca tarayıcıda kullanılır; en yakın il bulunur ve yalnızca il adı adrese yazılır.
export function NearbyButton({ variant = "light", sector }: { variant?: "light" | "dark"; sector?: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "denied">("idle");
  const go = (il: string | null) => router.push(`/randevu/yakindakiler${il ? `?il=${encodeURIComponent(il)}` : ""}${il && sector ? `&kategori=${sector}` : !il && sector ? `?kategori=${sector}` : ""}`);
  function locate() {
    if (!("geolocation" in navigator)) { setState("denied"); go(null); return; }
    setState("busy");
    navigator.geolocation.getCurrentPosition(
      (pos) => { go(nearestProvince(pos.coords.latitude, pos.coords.longitude)); },
      () => { setState("denied"); go(null); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    );
  }
  return (
    <button type="button" className={`hm-near hm-near--${variant}`} onClick={locate} disabled={state === "busy"}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
      {state === "busy" ? "Konum alınıyor…" : "Yakınımdaki firmaları gör"}
    </button>
  );
}
