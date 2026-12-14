import { CalendarCheck, Code, NotebookPen, Settings, Target, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

/**
 * The menu: only what students use daily. Week, Month and AI still open by address
 * and from Today; DSA appears only for students who turned it on in Settings.
 */
export function navigationItems(showDSA: boolean): NavItem[] {
  return [
    { href: "/today", label: "Today", icon: CalendarCheck },
    { href: "/goals", label: "Goals", icon: Target },
    ...(showDSA ? [{ href: "/dsa", label: "DSA", icon: Code }] : []),
    { href: "/review", label: "Review", icon: NotebookPen },
    { href: "/settings", label: "Settings", icon: Settings },
  ];
}
