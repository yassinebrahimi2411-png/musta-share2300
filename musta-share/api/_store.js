// Storage for feedback/analytics: Supabase (recommended on Vercel) or a local JSONL file (VPS / local).
const fs = require("fs"), os = require("os"), path = require("path");
const F = process.env.FEEDBACK_FILE || path.join(os.tmpdir(), "musta-feedback.jsonl");
const SB = () => process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY;
const H = () => ({ apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: "Bearer " + process.env.SUPABASE_SERVICE_KEY, "content-type": "application/json" });
exports.add = async r => {
  if (SB()) { await fetch(process.env.SUPABASE_URL + "/rest/v1/feedback", { method: "POST", headers: { ...H(), Prefer: "return=minimal" }, body: JSON.stringify(r) }); return; }
  try { fs.appendFileSync(F, JSON.stringify(r) + "\n"); } catch (e) {}
};
exports.all = async () => {
  if (SB()) { const x = await fetch(process.env.SUPABASE_URL + "/rest/v1/feedback?select=*&order=ts.desc&limit=5000", { headers: H() }); return x.ok ? await x.json() : []; }
  try { return fs.readFileSync(F, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)); } catch (e) { return []; }
};
