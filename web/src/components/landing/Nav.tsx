"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandMark } from "./BrandMark";
import { cn } from "@/lib/utils";

export function Nav() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-[background,border-color,backdrop-filter] duration-400",
        scrolled
          ? "border-b border-line bg-paper/80 backdrop-blur-xl"
          : "border-b border-transparent"
      )}
    >
      <div className="mx-auto flex max-w-[1180px] items-center justify-between px-[clamp(20px,5vw,64px)] py-[clamp(18px,2.8vh,28px)]">
        <BrandMark />
        <nav className="flex items-center gap-6 md:gap-8">
          <a href="#how" className="nav-link hidden md:inline">
            How it works
          </a>
          <Link href="/doctor" className="nav-link hidden md:inline">
            Dashboard
          </Link>
          <Link href="/sos" className="nav-link hidden md:inline">
            SOS
          </Link>
          <Link href="/explore" className="nav-link hidden md:inline">
            3D world
          </Link>
          <Link href="/checkin" className="nav-cta">
            Start a check-in
          </Link>
        </nav>
      </div>
    </header>
  );
}
