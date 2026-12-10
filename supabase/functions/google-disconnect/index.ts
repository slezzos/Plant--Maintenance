// Turns calendar reminders off for the signed-in person: removes the "Plant maintenance"
// calendar from their Google account and forgets the connection.
import { admin, caller, cors, gfetch, googleToken, json } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const user = await caller(req);
  if (!user) return json({ error: "Please sign in again." }, 401);
  const db = admin();
  const { data: link } = await db.from("google_links").select("*").eq("user_id", user.id).maybeSingle();
  if (link) {
    const at = await googleToken(link.refresh_token);
    if (at.token && link.calendar_id) {
      await gfetch(at.token, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(link.calendar_id)}`, "DELETE");
    }
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: link.refresh_token }),
    }).catch(() => null);
    await db.from("google_events").delete().eq("user_id", user.id);
    await db.from("google_links").delete().eq("user_id", user.id);
  }
  await db.from("calendar_prefs").upsert({ user_id: user.id, choice: "deny", updated_at: new Date().toISOString() });
  return json({ ok: true });
});
