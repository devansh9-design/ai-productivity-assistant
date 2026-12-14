import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { ServiceWorker } from "@/components/service-worker";

// Self-hosted at build time by next/font: no request to Google from the browser.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Personal Assistant",
  description: "Your private productivity assistant",
  applicationName: "Personal Assistant",
  // Installed on an iPhone home screen: open full screen, named "Assistant".
  appleWebApp: { capable: true, title: "Assistant", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

// The phone's status bar colour; components/theme-store.ts keeps it matched to the theme.
export const viewport: Viewport = { themeColor: "#4f46e5" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: the theme script may add "dark" before React hydrates.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="font-sans">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
