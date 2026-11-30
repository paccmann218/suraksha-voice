"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/landing/BrandMark";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/checkin", label: "Check-in" },
  { href: "/doctor", label: "Dashboard" },
  { href: "/sos", label: "SOS" },
  { href: "/command", label: "Live alert" },
  { href: "/profile", label: "Profile" },
];

/** Top bar for the app screens. Every link is also reachable by voice ("open the dashboard"). */
export function AppNav({ live, right }: { live?: boolean; right?: ReactNode }) {
  const path = usePathname();
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
      <div className="flex items-center gap-3">
        <Link href="/" className="no-underline">
          <BrandMark />
        </Link>
        {live !== undefined && (
          <span className={cn("eyebrow-sm flex items-center gap-1.5", live ? "text-ok" : "text-alert")}>
            <span className="pulse-dot" />
            {live ? "Live" : "Reconnecting…"}
          </span>
        )}
      </div>
      <nav className="flex flex-wrap items-center gap-1.5">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={cn(
              "rounded-full border px-3 py-1.5 text-[0.85rem] no-underline transition-colors",
              path === l.href ? "border-ink bg-ink text-paper" : "border-line bg-card text-ink-soft hover:border-line-strong hover:text-ink",
              l.href === "/sos" && path !== l.href && "text-alert"
            )}
          >
            {l.label}
          </Link>
        ))}
        {right}
      </nav>
    </header>
  );
}
