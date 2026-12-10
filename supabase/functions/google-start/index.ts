// Starts "Sign in with Google" for the signed-in person and returns Google's consent page address.
import { admin, caller, cors, json, REDIRECT_URI } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const user = await caller(req);
  if (!user) return json({ error: "Please sign in again." }, 401);
  const db = admin();
  const { data: prof } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!prof || !["crew", "admin"].includes(prof.role)) return json({ error: "Your account isn't approved yet." }, 403);
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  if (!clientId || !Deno.env.get("GOOGLE_CLIENT_SECRET")) {
    return json({ error: "Google Calendar isn't set up for this site yet. Ask the plant manager." }, 503);
  }
  const state = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  await db.from("oauth_states").delete().lt("created_at", new Date(Date.now() - 3600_000).toISOString());
  const { error } = await db.from("oauth_states").insert({ state, user_id: user.id });
  if (error) return json({ error: error.message }, 500);
  await db.from("calendar_prefs").upsert({ user_id: user.id, choice: "allow", updated_at: new Date().toISOString() });
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: "openid email https://www.googleapis.com/auth/calendar.app.created",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return json({ url: "https://accounts.google.com/o/oauth2/v2/auth?" + p.toString() });
});
