"use server";

import { requireUser } from "@/lib/auth/require-user";
import { confirmsAccountEmail } from "@/lib/account/confirm";
import { getValidAccessToken, revokeGoogleToken } from "@/lib/google/oauth";
import { errorFields, log } from "@/lib/log";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { dsaConfigured, dsaRequest } from "@/lib/dsa/service";

/**
 * Deletes the signed-in user's account. Every user-owned table references
 * auth.users with ON DELETE CASCADE, so removing the auth user removes all of
 * their rows. DSA history lives in the separate scheduler service, so it is
 * deleted there first; if that fails, nothing else is touched. Google access is
 * revoked next, while the token still exists.
 */
export async function deleteAccount(formData: FormData): Promise<{ error: string } | { ok: true }> {
  const { supabase, user } = await requireUser();
  if (!confirmsAccountEmail(formData.get("confirm_email"), user.email)) {
    return { error: "Type your account email exactly to confirm." };
  }

  const dsaDeleted = dsaConfigured();
  if (dsaDeleted) {
    try {
      await dsaRequest(user.id, "/v1/student-data", undefined, "DELETE");
    } catch (error) {
      log("error", "account.delete.dsa_failed", { userId: user.id, ...errorFields(error) });
      return { error: "Your DSA practice history could not be deleted, so your account was not deleted. Nothing was removed. Please try again." };
    }
  }

  try {
    const tokenResult = await getValidAccessToken(user.id);
    if ("token" in tokenResult) await revokeGoogleToken(tokenResult.token);
  } catch (error) {
    // Best-effort: the stored credentials are deleted with the account either way.
    log("warn", "account.delete.google_revoke_failed", { userId: user.id, ...errorFields(error) });
  }

  const { error } = await createServiceRoleClient().auth.admin.deleteUser(user.id);
  if (error) {
    log("error", "account.delete.failed", { userId: user.id, ...errorFields(error) });
    return { error: dsaDeleted
      ? "Your account could not be deleted. Your DSA practice history was already removed; everything else is unchanged. Please try again."
      : "Your account could not be deleted. Nothing was removed. Please try again." };
  }
  log("info", "account.deleted", { userId: user.id });

  // Clears the session cookies; the server-side session is already gone with the user.
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  return { ok: true };
}
