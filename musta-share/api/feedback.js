// Collects 👍/👎 (v=1/-1), unanswered questions (v=0, auto) and anonymous question events (v=2).
const store = require("./_store.js");
const hits = new Map();
module.exports = async (req, res) => {
  if (req.method === "GET") return res.status(200).json({ ok: true });
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  const now = Date.now(), win = (hits.get(ip) || []).filter(t => now - t < 600000);
  if (win.length >= 120) return res.status(429).json({ error: "rate_limited" });
  hits.set(ip, [...win, now]);
  const b = req.body || {};
  const rec = { q: String(b.q || "").slice(0, 500), a: String(b.a || "").slice(0, 600), v: [-1, 0, 1, 2].includes(+b.v) ? +b.v : 0, auto: !!b.auto, l: String(b.l || "").slice(0, 2), ts: Date.now() };
  if (!rec.q) return res.status(400).json({ error: "empty" });
  console.log("FEEDBACK " + JSON.stringify(rec));
  try { await store.add(rec); } catch (e) {}
  if (process.env.FEEDBACK_WEBHOOK && rec.v !== 2) { try { await fetch(process.env.FEEDBACK_WEBHOOK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(rec) }); } catch (e) {} }
  res.status(200).json({ ok: true });
};
