// Google sends people back here after they approve. Saves the connection, makes a
// "Plant maintenance" calendar in their Google account, fills it, and returns them to the site.
import { admin, adminKey, gfetch, REDIRECT_URI, SITE, SUPABASE_URL, TZ } from "../_shared/util.ts";

const back = (tag: string) => Response.redirect(`${SITE}/#cal-${tag}`, 302);

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const code = u.searchParams.get("code"), state = u.searchParams.get("state"), err = u.searchParams.get("error");
  if (!state) return back("error");
  const db = admin();
  const { data: st } = await db.from("oauth_states").select("user_id, created_at").eq("state", state).maybeSingle();
  await db.from("oauth_states").delete().eq("state", state);
  if (!st || Date.now() - new Date(st.created_at).getTime() > 3600_000) return back("expired");
  if (err || !code) {
    await db.from("calendar_prefs").upsert({ user_id: st.user_id, choice: "deny", updated_at: new Date().toISOString() });
    return back("declined");
  }

  const tr = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: Deno.env.get("GOOGLE_CLIENT_ID") || "",
      client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET") || "",
      redirect_uri: REDIRECT_URI,
      grant_type: "authorization_code",
    }),
  });
  const tok = await tr.json().catch(() => ({}));
  if (!tok.access_token) return back("error");
  if (!String(tok.scope || "").includes("calendar.app.created")) return back("noscope");

  let email = "";
  try {
    const part = String(tok.id_token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    email = JSON.parse(atob(part + "=".repeat((4 - part.length % 4) % 4))).email || "";
  } catch (_) { /* no email */ }

  const { data: old } = await db.from("google_links").select("*").eq("user_id", st.user_id).maybeSingle();
  const refresh = tok.refresh_token || old?.refresh_token;
  if (!refresh) return back("error");

  let calId: string | null = null;
  if (old?.calendar_id) {
    const r = await gfetch(tok.access_token, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(old.calendar_id)}`);
    if (r.ok) calId = old.calendar_id;
  }
  if (!calId) {
    const r = await gfetch(tok.access_token, "https://www.googleapis.com/calendar/v3/calendars", "POST", {
      summary: "Plant maintenance",
      description: `Service due dates from ${SITE}`,
      timeZone: TZ,
    });
    if (!r.ok) return back("error");
    calId = (await r.json()).id;
    await db.from("google_events").delete().eq("user_id", st.user_id);
  }

  await db.from("google_links").upsert({
    user_id: st.user_id, refresh_token: refresh, calendar_id: calId, google_email: email,
    status: "ok", connected_at: new Date().toISOString(),
  });
  await db.from("calendar_prefs").upsert({ user_id: st.user_id, choice: "allow", updated_at: new Date().toISOString() });

  // Fill the new calendar right away (wait up to ~20 s, then let it finish in the background).
  const k = adminKey();
  const run = fetch(`${SUPABASE_URL}/functions/v1/google-sync`, {
    method: "POST", headers: { apikey: k, "Content-Type": "application/json" }, body: "{}",
  }).catch(() => null);
  await Promise.race([run, new Promise((r) => setTimeout(r, 20_000))]);
  return back("connected");
});
