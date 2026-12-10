// Puts every PM task on each connected person's "Plant maintenance" Google Calendar:
// one all-day event on the due date with a pop-up alert at 5 AM, three days before
// (or the task's own reminder setting). Runs when tasks change and hourly.
import { admin, adminKey, caller, cors, gfetch, googleToken, json, SITE, TZ } from "../_shared/util.ts";

const EV: Record<number, string> = { 1: "Daily", 7: "Weekly", 14: "Every 2 weeks", 30: "Monthly", 91: "Quarterly", 182: "Every 6 months", 365: "Yearly" };
const addDays = (s: string, n: number) => {
  const d = new Date(s + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());

// deno-lint-ignore no-explicit-any
function eventFor(d: any, eqName: (id: string) => string) {
  const every = Math.max(1, Number(d.every) || 1);
  const due = d.last ? addDays(d.last, every) : today();
  const rem = d.remind === undefined || d.remind === "" || d.remind === null ? 3 : Number(d.remind);
  const minutes = Math.min(40320, Math.max(0, Math.min(rem, every) * 1440 - 300));
  return {
    summary: `Service: ${d.name} (${eqName(d.equipment)})`,
    description: `Plant maintenance · ${EV[every] || `Every ${every} days`}${d.notes ? "\n" + d.notes : ""}\n\nMark it done on the maintenance site and this moves to the next due date:\n${SITE}`,
    start: { date: due },
    end: { date: addDays(due, 1) },
    transparency: "transparent",
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes }] },
  };
}

async function runAll(db: ReturnType<typeof admin>) {
  const [t, e, l] = await Promise.all([
    db.from("tasks").select("id, data"),
    db.from("equipment").select("id, data"),
    db.from("google_links").select("*").eq("status", "ok"),
  ]);
  const tasks = t.data || [], eqs = e.data || [], links = l.data || [];
  const eqName = (id: string) => eqs.find((x) => x.id === id)?.data?.name || "General";
  const out: Record<string, number> = { people: links.length, written: 0, removed: 0 };

  for (const link of links) {
    const at = await googleToken(link.refresh_token);
    if (!at.token) {
      if (at.invalid) await db.from("google_links").update({ status: "reconnect" }).eq("user_id", link.user_id);
      continue;
    }
    const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(link.calendar_id)}/events`;
    const { data: rows } = await db.from("google_events").select("*").eq("user_id", link.user_id);
    const have = new Map((rows || []).map((r) => [r.task_id, r]));
    let gone = false;

    for (const task of tasks) {
      const ev = eventFor(task.data || {}, eqName);
      const key = JSON.stringify(ev);
      const row = have.get(task.id);
      have.delete(task.id);
      if (row && row.key === key) continue;
      let id: string | null = row?.event_id || null;
      if (id) {
        const r = await gfetch(at.token, `${base}/${encodeURIComponent(id)}`, "PUT", ev);
        if (r.status === 404 || r.status === 410) id = null;
        else if (!r.ok) continue;
      }
      if (!id) {
        const r = await gfetch(at.token, base, "POST", ev);
        if (r.status === 404) { gone = true; break; }
        if (!r.ok) continue;
        id = (await r.json()).id;
      }
      await db.from("google_events").upsert({ user_id: link.user_id, task_id: task.id, event_id: id, key });
      out.written++;
    }
    if (gone) {
      await db.from("google_links").update({ status: "reconnect" }).eq("user_id", link.user_id);
      continue;
    }
    for (const [taskId, row] of have) {
      await gfetch(at.token, `${base}/${encodeURIComponent(row.event_id)}`, "DELETE");
      await db.from("google_events").delete().eq("user_id", link.user_id).eq("task_id", taskId);
      out.removed++;
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = admin();
  const secret = req.headers.get("x-sync-secret");
  if (secret) {
    const { data: ok } = await db.rpc("check_sync_secret", { s: secret });
    if (!ok) return json({ error: "forbidden" }, 403);
  } else if (req.headers.get("apikey") !== adminKey()) {
    const user = await caller(req);
    if (!user) return json({ error: "Please sign in again." }, 401);
  }

  const { data: got } = await db.rpc("claim_sync");
  if (!got) return json({ ok: true, queued: true });
  let summary: Record<string, number> = {};
  let held = true;
  try {
    for (let round = 0; round < 5; round++) {
      summary = await runAll(db);
      const { data: again } = await db.rpc("finish_sync");
      if (!again) { held = false; break; }
    }
  } finally {
    if (held) await db.rpc("release_sync");
  }
  return json({ ok: true, ...summary });
});
