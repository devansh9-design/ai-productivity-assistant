import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The Android app (and later iOS) is a native shell around the live site: it
 * loads server.url, so every Vercel deploy reaches the app without a new
 * store release. The native part adds reminder notifications
 * (components/native-reminders.tsx). mobile/www is only a fallback page.
 *
 * Point a dev build at a local server with CAP_SERVER_URL, e.g.
 *   CAP_SERVER_URL=http://10.0.2.2:3000 npx cap sync android   (Android emulator)
 */
const serverUrl = process.env.CAP_SERVER_URL ?? "https://ai-productivity-assistant-eta.vercel.app";

const config: CapacitorConfig = {
  // The store identity: permanent once the app is first uploaded to Google Play.
  appId: "com.devansh.assistant",
  appName: "Assistant",
  webDir: "mobile/www",
  server: {
    url: serverUrl,
    cleartext: serverUrl.startsWith("http://"),
  },
  plugins: {
    LocalNotifications: {
      smallIcon: "ic_stat_reminder",
      iconColor: "#4f46e5",
    },
  },
};

export default config;
