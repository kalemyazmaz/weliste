"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

export interface NavGroup { label: string; links: Array<{ href: string; label: string; badge?: number }> }

// Yönetim menüsü: gruplar, etkin sayfa, bekleyen iş rozetleri; dar ekranda açılır çekmece.
export function AdminFrame({ groups, brand, footer, children }: { groups: NavGroup[]; brand: ReactNode; footer: ReactNode; children: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [path]);
  const active = (href: string) => (href === "/admin" ? path === "/admin" : path === href || path.startsWith(`${href}/`));
  return (
    <div className={`adm${open ? " is-open" : ""}`}>
      <aside className="adm-side" aria-label="Yönetim menüsü">
        {brand}
        <nav className="adm-nav">
          {groups.map((g) => (
            <div key={g.label} className="adm-group">
              <span>{g.label}</span>
              {g.links.map((l) => (
                <Link key={l.href} href={l.href} className="adm-link" aria-current={active(l.href) ? "page" : undefined}>
                  {l.label}{l.badge ? <b className="adm-badge" aria-label={`${l.badge} bekleyen`}>{l.badge}</b> : null}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div style={{ marginTop: "auto" }}>{footer}</div>
      </aside>
      {open && <div className="adm-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="adm-main">
        <header className="adm-top">
          <button type="button" className="adm-btn adm-menu-btn" aria-expanded={open} onClick={() => setOpen(!open)}>☰ Menü</button>
          <span className="adm-muted">Platform yönetimi</span>
          <Link href="/randevu">Siteye git →</Link>
        </header>
        <main className="adm-body">{children}</main>
      </div>
    </div>
  );
}
