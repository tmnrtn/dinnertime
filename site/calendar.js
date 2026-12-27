/* The plan as a calendar file (iCalendar, RFC 5545). A copy: adding it again replaces the events, where the calendar allows. */
import { inOrder, earlyJobs, cookCount } from "./planner.js";
import { describe } from "./words.js";

const utc = (t) => new Date(t * 60000).toISOString().replace(/[-:]|\.\d{3}/g, "");
const text = (s) => String(s).replaceAll("\\", String.raw`\\`).replaceAll(";", String.raw`\;`).replaceAll(",", String.raw`\,`).replace(/\r?\n/g, String.raw`\n`);
/** No line longer than 75 bytes: the rest goes on the next, after a space. */
function fold(line) {
  const out = [];
  let now = "", size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) { out.push(now); now = ""; size = 0; }
    now += ch; size += n;
  }
  return [...out, now].join("\r\n ");
}

/** `jobs` is "key" (dinner, what's done ahead and the first job), "all" (every hands-on job), or a cook's number. */
export function icsFor(m, id, now, jobs = "key") {
  const s = m.schedule;
  const events = [{ id: "dinner", s: s.serve, e: s.serve + 90, title: m.name, note: `Serving at this time, for ${m.guests || "?"}.`, warn: 0 }];
  const early = new Set(earlyJobs(m, now).map((x) => x.st.id));
  const all = inOrder(m.dishes).flatMap((d) => d.stages.map((st) => ({ d, st, it: s.items[st.id] }))).filter((x) => x.it && (x.st.hands || x.st.uses)).sort((a, b) => a.it.s - b.it.s);
  const first = all.find((x) => !early.has(x.st.id));
  for (const x of all) {
    let mine = false;
    if (jobs === "all") mine = x.st.hands;
    else if (Number(jobs) > 0) mine = x.st.hands && (cookCount(m) === 1 || x.it.cook === Number(jobs));
    if (!early.has(x.st.id) && x !== first && !mine) continue;
    events.push({ id: x.st.id, s: x.it.s, e: Math.max(x.it.e, x.it.s + 5), title: `${x.d.name}: ${x.st.name}`, note: [describe(m, x.st, x.it), x.st.note].filter(Boolean).join("\n"), warn: x === first ? 30 : 0 });
  }
  const stamp = utc(now), lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Dinnertime//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const e of events) lines.push("BEGIN:VEVENT", `UID:${e.id}-${id}@dinnertime`, `DTSTAMP:${stamp}`, `SEQUENCE:${Math.floor(now - 29000000)}`, `DTSTART:${utc(e.s)}`, `DTEND:${utc(e.e)}`,
    `SUMMARY:${text(e.title)}`, `DESCRIPTION:${text(e.note)}`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${text(e.title)}`, `TRIGGER:-PT${e.warn}M`, "END:VALARM", "END:VEVENT");
  return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
}
