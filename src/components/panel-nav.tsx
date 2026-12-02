"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoutButton } from "@/components/logout-button";
import { PanelIcon } from "@/components/panel-icons";

export interface NavItem { key: string; label: string; href: string; icon: string; external?: boolean }
export interface NavGroup { title: string; items: NavItem[] }
export interface QuickAction { key: string; label: string; hint: string; icon: string; href: string }

// Mobil alt gezinme çubuğu, tüm menünün açıldığı alt sayfa (sheet) ve "+" hızlı işlem menüsü.
export function PanelNav({ groups, current, quick, actions }: { groups: NavGroup[]; current: string; quick: NavItem[]; actions: QuickAction[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [fab, setFab] = useState(false);
  useEffect(() => {
    if (!fab) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFab(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [fab]);
  // Aynı sayfadayken de formun yeniden açılması için adrese tek kullanımlık bir sayaç eklenir.
  const run = (a: QuickAction) => { setFab(false); router.push(`${a.href}&n=${Date.now().toString(36)}`); };
  return (
    <>
      {fab && <div className="pn-dial__veil" onClick={() => setFab(false)} aria-hidden="true" />}
      {fab && (
        <div className="pn-dial" role="menu" aria-label="Hızlı işlem">
          {actions.map((a, i) => (
            <button key={a.key} type="button" role="menuitem" className={`pn-dial__item is-${a.key}`} style={{ animationDelay: `${(actions.length - 1 - i) * 40}ms` }} onClick={() => run(a)} autoFocus={i === 0}>
              <span className="pn-dial__text"><strong>{a.label}</strong><small>{a.hint}</small></span>
              <span className="pn-dial__ico" aria-hidden="true"><PanelIcon name={a.icon} /></span>
            </button>
          ))}
        </div>
      )}
      <button type="button" className={`pn-fab${fab ? " is-open" : ""}`} onClick={() => setFab((v) => !v)} aria-haspopup="menu" aria-expanded={fab} aria-label={fab ? "Hızlı işlemi kapat" : "Hızlı işlem"}>
        <PanelIcon name={fab ? "close" : "plus"} />
      </button>
      <nav className="pn-bottom" aria-label="Panel hızlı menü">
        {quick.map((q) => (
          <Link key={q.key} href={q.href} aria-current={current === q.key ? "page" : undefined}>
            <PanelIcon name={q.icon} />
            <span>{q.label}</span>
          </Link>
        ))}
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}>
          <PanelIcon name="menu" />
          <span>Daha Fazla</span>
        </button>
      </nav>
      {open && (
        <div className="pn-sheet" role="dialog" aria-modal="true" aria-label="Menü" onClick={() => setOpen(false)}>
          <div className="pn-sheet-body" onClick={(e) => e.stopPropagation()}>
            {groups.map((g) => (
              <section key={g.title} style={{ marginBottom: 14 }}>
                <p className="pn-group-title">{g.title}</p>
                {g.items.map((i) => (
                  <Link key={i.key} href={i.href} className="pn-link" aria-current={current === i.key ? "page" : undefined} onClick={() => setOpen(false)}>
                    <PanelIcon name={i.icon} />
                    <span>{i.label}</span>
                  </Link>
                ))}
              </section>
            ))}
            <div style={{ marginTop: 8 }}><LogoutButton /></div>
            <button type="button" onClick={() => setOpen(false)} style={{ marginTop: 10, width: "100%", padding: 12, borderRadius: 12, border: "1px solid var(--line)", background: "transparent", color: "var(--text)", cursor: "pointer" }}>Kapat</button>
          </div>
        </div>
      )}
    </>
  );
}
