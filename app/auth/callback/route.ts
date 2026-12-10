import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSafeRedirectPath } from "@/lib/auth/redirect";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  const next = type === "recovery" ? "/reset-password" : getSafeRedirectPath(request.nextUrl.searchParams.get("next"));

  // Token-hash email templates work even when the email opens in a different
  // browser. Supabase verifies ownership and creates the session; no admin
  // approval or service-role credentials are involved.
  if (tokenHash && (type === "email" || type === "recovery")) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) {
      return NextResponse.redirect(new URL(next, request.url));
    }
  } else if (code && !request.nextUrl.searchParams.has("token_hash")) {
    // Keep previously sent PKCE email links working in the original browser.
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(next, request.url));
    }
  }

  const error = next === "/reset-password" ? "reset_failed" : "confirmation_failed";
  return NextResponse.redirect(new URL(`/login?error=${error}`, request.url));
}
