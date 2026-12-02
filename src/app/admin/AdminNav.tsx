"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { PanelIcon } from "@/components/panel-icons";

export interface NavLink { href: string; label: string; badge?: number }
export interface NavGroup { label: string; icon: string; href?: string; badge?: number; links?: NavLink[] }

const isActive = (path: string, href: string) => (href === "/admin" ? path === "/admin" : path === href || path.startsWith(`${href}/`));

// Yönetim menüsü: üstte tek bağlantılar, altta açılır gruplar. Etkin sayfanın grubu açık gelir; diğerleri kapalıdır.
export function AdminFrame({ groups, brand, footer, children }: { groups: NavGroup[]; brand: ReactNode; footer: ReactNode; children: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const activeGroup = groups.find((g) => g.links?.some((l) => isActive(path, l.href)))?.label ?? null;
  const [expanded, setExpanded] = useState<string | null>(activeGroup);
  useEffect(() => { setOpen(false); setExpanded(activeGroup); }, [path, activeGroup]);
  const current = groups.flatMap((g) => g.links ?? (g.href ? [{ href: g.href, label: g.label }] : [])).find((l) => isActive(path, l.href));
  return (
    <div className={`adm${open ? " is-open" : ""}`}>
      <aside className="adm-side" aria-label="Yönetim menüsü">
        {brand}
        <nav className="adm-nav">
          {groups.map((g) => {
            if (g.href) return (
              <Link key={g.label} href={g.href} className="adm-item" aria-current={isActive(path, g.href) ? "page" : undefined}>
                <PanelIcon name={g.icon} /><span>{g.label}</span>{g.badge ? <b className="adm-badge">{g.badge}</b> : null}
              </Link>
            );
            const isOpen = expanded === g.label;
            const id = `adm-g-${g.label}`;
            return (
              <div key={g.label} className={`adm-grp${activeGroup === g.label ? " has-active" : ""}`}>
                <button type="button" className="adm-item" aria-expanded={isOpen} aria-controls={id} onClick={() => setExpanded(isOpen ? null : g.label)}>
                  <PanelIcon name={g.icon} /><span>{g.label}</span>
                  {!isOpen && g.badge ? <b className="adm-badge">{g.badge}</b> : null}
                  <svg className="adm-chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                {isOpen && (
                  <div id={id} className="adm-sub">
                    {g.links!.map((l) => (
                      <Link key={l.href} href={l.href} className="adm-sublink" aria-current={isActive(path, l.href) ? "page" : undefined}>
                        <span>{l.label}</span>{l.badge ? <b className="adm-badge">{l.badge}</b> : null}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div style={{ marginTop: "auto" }}>{footer}</div>
      </aside>
      {open && <div className="adm-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <div className="adm-main">
        <header className="adm-top">
          <button type="button" className="adm-btn adm-menu-btn" aria-expanded={open} onClick={() => setOpen(!open)}>☰ Menü</button>
          <span className="adm-muted">{current ? current.label : "Platform yönetimi"}</span>
          <Link href="/randevu">Siteye git →</Link>
        </header>
        <main className="adm-body">{children}</main>
      </div>
    </div>
  );
}
