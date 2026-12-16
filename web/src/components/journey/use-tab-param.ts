"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Selected tab mirrored in `?tab=` (router.replace, no scroll), same behaviour as the Portfolio tabs: an absent or
 * unknown value falls back to `fallback`, and the tab follows the URL when it changes from outside (back/forward, links).
 * Must render inside a <Suspense> boundary (useSearchParams).
 */
export function useTabParam<T extends string>(allowed: readonly T[], fallback: T): [T, (next: string) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const raw = searchParams.get("tab");
  const parse = (value: string | null): T => allowed.find((t) => t === value) ?? fallback;
  const urlTab = parse(raw);
  const [tab, setTab] = useState<T>(urlTab);

  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  const select = (next: string) => {
    const value = parse(next);
    setTab(value);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", value);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  return [tab, select];
}
