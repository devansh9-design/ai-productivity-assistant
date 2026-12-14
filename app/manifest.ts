import type { MetadataRoute } from "next";

/**
 * Makes the app installable (Add to Home Screen / Install app). Served at
 * /manifest.webmanifest, which middleware.ts lets through without sign-in so a
 * phone can read it before anyone logs in.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Personal Assistant",
    short_name: "Assistant",
    description: "Your private productivity assistant: plan the day, track goals and focus time.",
    start_url: "/today",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#4f46e5",
    categories: ["productivity", "education"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Today", url: "/today", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Goals", url: "/goals", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Review", url: "/review", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
