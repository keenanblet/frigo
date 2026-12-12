"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { History, House, Plus, Refrigerator, Settings, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { primeKeyboard } from "@/lib/prime-keyboard";

type Tab = { href: string; label: string; icon: LucideIcon; primary?: boolean };

export const NAV_TABS: Tab[] = [
  { href: "/", label: "Accueil", icon: House },
  { href: "/frigo", label: "Mon frigo", icon: Refrigerator },
  { href: "/ajouter", label: "Ajouter", icon: Plus, primary: true },
  { href: "/historique", label: "Historique", icon: History },
  { href: "/parametres", label: "Paramètres", icon: Settings },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Barre de navigation inférieure (5 onglets), fixe, qui respecte la safe area iOS. */
export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      data-bottom-nav
      aria-label="Navigation principale"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid h-16 max-w-lg grid-cols-5">
        {NAV_TABS.map(({ href, label, icon: Icon, primary }) => {
          const active = isActive(pathname, href);
          if (primary) {
            return (
              <li key={href} className="flex items-center justify-center">
                <Link
                  href={href}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  onClick={active ? undefined : primeKeyboard}
                  className="inline-flex size-14 items-center justify-center rounded-full bg-accent text-on-accent transition-colors duration-150 ease-out-soft hover:bg-accent/90"
                >
                  <Icon size={26} strokeWidth={1.75} aria-hidden="true" />
                </Link>
              </li>
            );
          }
          return (
            <li key={href} className="flex">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] leading-3.5 font-medium",
                  "transition-colors duration-150 ease-out-soft",
                  active ? "text-accent" : "text-ink-muted hover:text-ink",
                )}
              >
                <Icon size={22} strokeWidth={1.75} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
