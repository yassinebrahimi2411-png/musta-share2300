// Admin analytics. Requires ADMIN_TOKEN (sent as header x-admin-token).
const store = require("./_store.js"), crypto = require("crypto");
const fails = new Map();
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const tok = process.env.ADMIN_TOKEN;
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  const now = Date.now(), f = (fails.get(ip) || []).filter(t => now - t < 600000);
  if (f.length >= 10) return res.status(429).json({ error: "too many attempts" });
  const a = Buffer.from(String(req.headers["x-admin-token"] || "")), b = Buffer.from(tok || "");
  const sessionOk = req.user && ["super_admin", "content_admin", "knowledge_admin"].includes(req.user.role);
  if (!sessionOk && (!tok || a.length !== b.length || !crypto.timingSafeEqual(a, b))) { fails.set(ip, [...f, now]); return res.status(401).json({ error: "unauthorized" }); }
  const all = await store.all();
  const asks = all.filter(x => x.v === 2), fb = all.filter(x => x.v !== 2).sort((x, y) => y.ts - x.ts);
  const norm = s => s.toLowerCase().replace(/\s+/g, " ").trim(), cnt = {};
  asks.forEach(x => { const k = norm(x.q); cnt[k] = (cnt[k] || 0) + 1; });
  const top = Object.entries(cnt).sort((x, y) => y[1] - x[1]).slice(0, 30).map(([q, n]) => ({ q, n }));
  const up = fb.filter(x => x.v === 1).length, down = fb.filter(x => x.v === -1).length, un = fb.filter(x => x.v === 0).length;
  const days = {};
  for (let i = 13; i >= 0; i--) days[new Date(now - i * 864e5).toISOString().slice(0, 10)] = { asks: 0, up: 0, down: 0, un: 0 };
  all.forEach(x => { const d = days[new Date(x.ts).toISOString().slice(0, 10)]; if (d) d[x.v === 2 ? "asks" : x.v === 1 ? "up" : x.v === -1 ? "down" : "un"]++; });
  res.status(200).json({ stats: { asks: asks.length, up, down, unanswered: un, satisfaction: up + down ? Math.round(100 * up / (up + down)) : null }, top, items: fb.slice(0, 300), days });
};
