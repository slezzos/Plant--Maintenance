import { createClient } from "npm:@supabase/supabase-js@2.119.2";

export const SITE = Deno.env.get("SITE_URL") || "https://gfcc-plant-maintenance.netlify.app";
export const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
export const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/google-callback`;
export const TZ = "America/New_York";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

export function adminKey(): string {
  try {
    const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
    if (k) return k;
  } catch (_) { /* fall back */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
export const admin = () => createClient(SUPABASE_URL, adminKey(), { auth: { persistSession: false } });

// The signed-in person calling a function, or null.
export async function caller(req: Request) {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data, error } = await admin().auth.getUser(jwt);
  return error ? null : data.user;
}

export async function googleToken(refresh: string): Promise<{ token?: string; invalid?: boolean }> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: Deno.env.get("GOOGLE_CLIENT_ID") || "",
      client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET") || "",
      refresh_token: refresh,
      grant_type: "refresh_token",
    }),
  });
  const b = await r.json().catch(() => ({}));
  if (r.ok && b.access_token) return { token: b.access_token };
  return { invalid: b.error === "invalid_grant" };
}

export function gfetch(token: string, url: string, method = "GET", body?: unknown) {
  return fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}
