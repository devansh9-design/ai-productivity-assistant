"use client";

import { useEffect } from "react";

/**
 * Registers public/sw.js (offline screen, cached app shell) in production
 * builds. Left off in `next dev`, where cached build files would get in the way.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Without it the app still works; it just isn't available offline.
    });
  }, []);
  return null;
}
