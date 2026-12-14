import { redirect } from "next/navigation";
import { AppSidebar } from "@/components/app-sidebar";
import { TimezoneSync } from "@/components/timezone-sync";
import { ConnectionStatus } from "@/components/connection-status";
import { NativeBridge } from "@/components/native-reminders";
import { createClient } from "@/lib/supabase/server";
import { isOnboarded } from "@/lib/onboarding/load";
import { loadDSASettings } from "@/lib/dsa/settings";

export default async function ProtectedLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [onboarded, dsa] = await Promise.all([
    isOnboarded(supabase, user.id),
    // The DSA menu item is only a link; if the setting can't be read, it is simply left out.
    loadDSASettings(supabase, user.id).catch(() => ({ enabled: false })),
  ]);
  if (!onboarded) redirect("/onboarding");

  return (
    <div className="min-h-screen bg-slate-50">
      <TimezoneSync />
      <ConnectionStatus />
      <NativeBridge />
      <AppSidebar email={user.email ?? "Signed in"} showDSA={dsa.enabled} />
      <main className="app-main px-4 py-8 md:ml-64 md:px-8 md:py-10">{children}</main>
    </div>
  );
}
