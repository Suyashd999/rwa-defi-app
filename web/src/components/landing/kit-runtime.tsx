"use client";

import { useEffect } from "react";

/**
 * Starts the tasteskill kit after React has hydrated, so its DOM changes (split words, mounted canvases, class toggles)
 * never race hydration. The files are plain, unbundled assets under /assets (copied by the LANDING agent), imported with
 * a non-literal specifier so the bundler and `tsc` leave them alone. Renders nothing.
 */
const KIT_MODULES = ["/assets/system.js", "/assets/motion/motion.js", "/assets/layout/layout.js", "/assets/diagrams/mount.js"];

export function KitRuntime() {
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const src of KIT_MODULES) {
        if (cancelled) return;
        try {
          await import(/* webpackIgnore: true */ src);
        } catch {
          // a missing kit file must never break the page; the markup is already the finished state
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
