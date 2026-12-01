"use client";

import { useId, useMemo, useState } from "react";

export interface CustomerOption { phone: string; name: string }

const fmtPhone = (p: string) => (p.startsWith("90") && p.length === 12 ? `0${p.slice(2, 5)} ${p.slice(5, 8)} ${p.slice(8, 10)} ${p.slice(10)}` : p);
const fold = (s: string) => s.toLocaleLowerCase("tr-TR");

// Müşteri seçimi: kayıtlı müşterilerde ada veya telefona göre arar; seçilmezse yazılan ad serbest metin olarak kalır.
export function CustomerPicker({ customers, name, phone, onChange, label = "Müşteri" }: {
  customers: CustomerOption[]; name: string; phone: string; onChange: (v: { name: string; phone: string }) => void; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const matches = useMemo(() => {
    const q = fold(name.trim());
    const digits = name.replace(/\D/g, "");
    const list = q ? customers.filter((c) => fold(c.name).includes(q) || (digits.length >= 3 && c.phone.includes(digits.replace(/^0/, "")))) : customers;
    return list.slice(0, 8);
  }, [customers, name]);
  const chosen = phone ? customers.find((c) => c.phone === phone) : undefined;

  const pick = (c: CustomerOption) => { onChange({ name: c.name, phone: c.phone }); setOpen(false); };

  return (
    <div className="cpk">
      <label className="cpk-label">{label}
        <input
          value={name}
          maxLength={120}
          role="combobox"
          aria-expanded={open && matches.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder={customers.length ? "Müşteri ara veya ad yazın" : "Ad soyad"}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (!open || !matches.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(matches.length - 1, a + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            if (e.key === "Enter") { e.preventDefault(); pick(matches[active]); }
            if (e.key === "Escape") setOpen(false);
          }}
          onChange={(e) => { onChange({ name: e.target.value, phone: "" }); setOpen(true); setActive(0); }}
        />
      </label>
      {open && matches.length > 0 && (
        <ul id={listId} className="cpk-list" role="listbox">
          {matches.map((c, i) => (
            <li key={c.phone} role="option" aria-selected={i === active}>
              <button type="button" tabIndex={-1} className={i === active ? "is-on" : ""} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
                <strong>{c.name || "Adsız müşteri"}</strong><small>{fmtPhone(c.phone)}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {phone ? (
        <p className="cpk-chosen">Kayıtlı müşteri: {chosen?.name ? `${chosen.name} · ` : ""}{fmtPhone(phone)} <button type="button" className="ae-link" onClick={() => onChange({ name, phone: "" })}>Bağlantıyı kaldır</button></p>
      ) : customers.length > 0 && name.trim() ? <p className="cpk-chosen cpk-chosen--free">Kayıtlı müşteriye bağlı değil</p> : null}
    </div>
  );
}
