import { getAuthenticatedUser } from "@/lib/supabase/server";
import { getMembership } from "@/lib/billing/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { replayableDay } from "@/lib/live/day";
import { todayYmd } from "@/lib/date";
import { display, readAdminGlobe, type GlobePart } from "@/lib/admin/globe-server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const headers = {
  "Cache-Control": "private, no-store", "CDN-Cache-Control": "no-store",
  "Netlify-CDN-Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow",
};
const parts = new Set<GlobePart>(["state", "orders", "sales", "pacing", "activity"]);
const fail = (status: number) => Response.json({ error: "Globo privado indisponível." }, { status, headers });

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return fail(401);
    const membership = await getMembership(user.id);
    if (membership?.role !== "admin" || membership.user_id !== user.id) return fail(403);
    const params = new URL(request.url).searchParams;
    const part = (params.get("part") ?? "state") as GlobePart;
    const day = params.get("day");
    if (!parts.has(part) || [...params.keys()].some(k => k !== "part" && k !== "day")
      || params.getAll("part").length > 1 || params.getAll("day").length > 1
      || (day !== null && (part !== "state" || !replayableDay(day, todayYmd(display.timeZone))))) return fail(400);
    return Response.json(await readAdminGlobe(createAdminClient(), part, day), { headers });
  } catch {
    return fail(503);
  }
}
