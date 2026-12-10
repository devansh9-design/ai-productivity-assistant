import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/require-user";
import { buildUserDataExport } from "@/lib/export/data";
import { errorFields, log } from "@/lib/log";
import { dsaConfigured, dsaRequest } from "@/lib/dsa/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Downloads all of the signed-in user's data as one JSON file. */
export async function GET() {
  let auth;
  try {
    auth = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const data = await buildUserDataExport(auth.supabase, auth.user);
    // DSA history lives in the separate scheduler service. If that can't be reached,
    // the export still downloads and says the DSA part is missing.
    let dsa: unknown = null;
    if (dsaConfigured()) {
      try {
        dsa = await dsaRequest(auth.user.id, "/v1/student-data");
      } catch (error) {
        log("error", "export.dsa_failed", { userId: auth.user.id, ...errorFields(error) });
        dsa = { error: "The DSA service could not be reached, so DSA history is missing from this export. Try again later." };
      }
    }
    const exportData = { ...data, dsa };
    const rowCount = Object.values(data.tables).reduce((total, rows) => total + rows.length, 0);
    log("info", "export.created", { userId: auth.user.id, rowCount });
    return new NextResponse(JSON.stringify(exportData, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="productivity-export-${data.exported_at.slice(0, 10)}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    log("error", "export.failed", { userId: auth.user.id, ...errorFields(error) });
    return NextResponse.json({ error: "Your data could not be exported. Please try again." }, { status: 500 });
  }
}
