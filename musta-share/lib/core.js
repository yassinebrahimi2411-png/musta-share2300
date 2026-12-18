// Musta-SHARE core: JSON store, auth, RBAC, audit, validation, knowledge builder. Zero dependencies.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
fs.mkdirSync(path.join(DIR, "uploads"), { recursive: true }); fs.mkdirSync(path.join(DIR, "files"), { recursive: true });
const F = path.join(DIR, "content.json");
const uid = () => crypto.randomBytes(6).toString("hex"), now = () => new Date().toISOString();
let DB = null;
function load() {
  if (DB) return DB;
  try { DB = JSON.parse(fs.readFileSync(F, "utf8")); } catch (e) { DB = null; }
  if (!DB) {
    const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "seed.json"), "utf8"));
    DB = { users: [], media: [], docs: [], audit: [], sync: { version: 1, state: "idle", built: now() }, ...seed };
    DB.interfaces.forEach(i => { i.id = i.id || uid(); i.version = 1; i.updated = now(); }); save();
  }
  return DB;
}
function save() { const t = F + ".tmp"; fs.writeFileSync(t, JSON.stringify(DB)); fs.renameSync(t, F); }
const secretFile = path.join(DIR, "secret.key");
const SECRET = process.env.SESSION_SECRET || (() => { try { return fs.readFileSync(secretFile, "utf8"); } catch (e) { const s = crypto.randomBytes(32).toString("hex"); fs.writeFileSync(secretFile, s, { mode: 0o600 }); return s; } })();
const hashPw = (pw, salt = crypto.randomBytes(16).toString("hex")) => ({ salt, hash: crypto.scryptSync(pw, salt, 64).toString("hex") });
const checkPw = (pw, u) => { const h = crypto.scryptSync(pw, u.salt, 64), g = Buffer.from(u.hash, "hex"); return h.length === g.length && crypto.timingSafeEqual(h, g); };
const sign = p => { const b = Buffer.from(JSON.stringify(p)).toString("base64url"); return b + "." + crypto.createHmac("sha256", SECRET).update(b).digest("base64url"); };
function unsign(t) { try { const [b, s] = String(t).split("."); const e = crypto.createHmac("sha256", SECRET).update(b).digest("base64url"); if (s.length !== e.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(e))) return null; const p = JSON.parse(Buffer.from(b, "base64url").toString()); return p.exp > Date.now() ? p : null; } catch (e) { return null; } }
function userFrom(req) { const m = /(?:^|; )ms_s=([^;]+)/.exec(req.headers.cookie || ""); const p = m && unsign(m[1]); if (!p) return null; const u = load().users.find(x => x.id === p.uid && !x.disabled); return u || null; }
function ensureAdmin() {
  const db = load(), name = process.env.ADMIN_USER || "admin", env = process.env.ADMIN_PASSWORD;
  if (process.env.RESET_ADMIN === "1" || process.argv.includes("--reset-admin")) {
    if (!env || env.length < 10) console.log("[Musta-SHARE] RESET_ADMIN needs ADMIN_PASSWORD (at least 10 characters). Nothing changed.");
    else {
      let u = db.users.find(x => x.username === name);
      if (!u) { u = { id: uid(), username: name, name: "Super Admin", created: now() }; db.users.push(u); }
      Object.assign(u, hashPw(env), { role: "super_admin", disabled: false }); audit(null, "admin.reset", name, "RESET_ADMIN"); save();
      console.log("[Musta-SHARE] Admin '" + name + "' password reset. Remove RESET_ADMIN afterwards."); return;
    }
  }
  if (db.users.some(u => u.role === "super_admin")) return;
  let pw = env, gen = false;
  if (!pw) { pw = crypto.randomBytes(9).toString("base64url"); gen = true; }
  db.users.push({ id: uid(), username: name, name: "Super Admin", role: "super_admin", ...hashPw(pw), created: now() }); save();
  console.log("\n==============================================\n[Musta-SHARE] Super admin created\n  username: " + name + (gen ? "\n  one-time password: " + pw + "\n  (change it in Admin > Users)" : "\n  password: the ADMIN_PASSWORD you set") + "\n==============================================\n");
}
const PERM = { super_admin: ["*"], content_admin: ["read", "iface.write", "iface.publish", "media", "media.upload", "about", "analytics"], knowledge_admin: ["read", "docs", "analytics"], editor: ["read", "iface.write", "media.upload"] };
const can = (u, p) => !!u && (PERM[u.role].includes("*") || PERM[u.role].includes(p));
function audit(u, action, target, detail) { const db = load(); db.audit.unshift({ ts: now(), user: u ? u.username : "-", action, target: target || "", detail: detail || "" }); db.audit.length = Math.min(db.audit.length, 500); }
function bump() { const s = load().sync; s.version++; s.built = now(); s.state = "idle"; }
// ---- validation helpers
const str = (v, n = 400) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
const tri = (o, n = 400) => { const r = {}; ["en", "fr", "ar"].forEach(l => { const s = str(o && o[l], n); if (s) r[l] = s; }); return r; };
const url = (v) => { const s = str(v, 500); return /^(https?:\/\/|mailto:|tel:)/i.test(s) ? s : ""; };
const arr = (a, n, f) => (Array.isArray(a) ? a.slice(0, n).map(f).filter(Boolean) : []);
const OK_CAT = /^[a-z0-9-]{2,30}$/;
function cleanIface(b, cur) {
  const o = {};
  o.slug = str(b.slug, 60).toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || (cur && cur.slug) || "";
  o.category = OK_CAT.test(b.category || "") ? b.category : "other";
  o.order = Math.max(0, Math.min(9999, parseInt(b.order, 10) || 0));
  o.abbr = str(b.abbr, 30); o.name = tri(b.name, 160); o.short = tri(b.short, 300); o.about = tri(b.about, 6000);
  o.audience = arr(b.audience, 20, x => { const t = tri(x, 160); return Object.keys(t).length ? t : null; });
  o.services = arr(b.services, 40, x => { const t = tri(x && x.title, 160); return Object.keys(t).length ? { title: t, text: tri(x.text, 1200) } : null; });
  o.people = arr(b.people, 30, x => str(x && x.name, 120) ? { name: str(x.name, 120), role: tri(x.role, 160), verified: !!x.verified, source: url(x.source), photo: str(x.photo, 20) } : null);
  const c = b.contacts || {}; o.contacts = { email: str(c.email, 120), phone: str(c.phone, 60), address: tri(c.address, 300), hours: tri(c.hours, 200), note: tri(c.note, 300) };
  o.links = arr(b.links, 40, x => url(x && x.url) ? { type: str(x.type, 20) || "website", label: str(x.label, 100), url: url(x.url), verified: !!x.verified } : null);
  o.items = arr(b.items, 120, x => { const n = tri(x && x.name, 160); return Object.keys(n).length ? { id: str(x.id, 30) || uid(), icon: str(x.icon, 8), name: n, status: str(x.status, 20), desc: tri(x.desc, 1500), fields: tri(x.fields, 800), url: url(x.url), group: str(x.group, 30) } : null; });
  o.updates = arr(b.updates, 30, x => { const t = tri(x && x.text, 600); return Object.keys(t).length ? { date: str(x.date, 20), text: t, url: url(x.url) } : null; });
  o.sources = arr(b.sources, 30, x => url(x && x.url) ? { url: url(x.url), title: str(x.title, 160), retrieved: str(x.retrieved, 20), status: ["verified", "unverified", "admin"].includes(x.status) ? x.status : "unverified" } : null);
  o.verification = ["verified", "unverified", "admin"].includes(b.verification) ? b.verification : "admin";
  o.logo = str(b.logo, 20); o.cover = str(b.cover, 20); o.gallery = arr(b.gallery, 30, x => str(x, 20) || null);
  o.icon = /^[a-z0-9]{2,20}$/.test(b.icon || "") ? b.icon : ""; o.kbReplaces = arr(b.kbReplaces, 10, x => str(x, 160) || null); o.classification = str(b.classification, 40);
  return o;
}
// ---- knowledge builder (single source of truth for the chatbot)
const pick = (o, l) => (o && (o[l] || o.en || o.fr || o.ar)) || "";
const VER = { verified: "VERIFIED (official source)", unverified: "UNVERIFIED (found, not confirmed)", admin: "ADMINISTRATOR SUPPLIED (awaiting verification)" };
function ifaceText(i, l) {
  const P = [];
  P.push(pick(i.name, l) + (i.abbr ? " (" + i.abbr + ")" : "") + ". " + pick(i.short, l) + " " + pick(i.about, l));
  if (i.classification) P.push("Classification: " + i.classification + ".");
  if (i.audience.length) P.push("Who needs it: " + i.audience.map(a => pick(a, l)).join("; ") + ".");
  if (i.services.length) P.push("Services: " + i.services.map(s => pick(s.title, l) + (pick(s.text, l) ? " — " + pick(s.text, l) : "")).join(" | ") + ".");
  P.push("Responsible persons: " + (i.people.length ? i.people.map(p => p.name + " (" + pick(p.role, l) + ", " + (p.verified ? "verified" : "unverified") + ")").join("; ") : "none verified") + ".");
  const c = i.contacts, ct = [c.email && "email " + c.email, c.phone && "phone " + c.phone, pick(c.address, l) && "address " + pick(c.address, l), pick(c.hours, l) && "hours " + pick(c.hours, l)].filter(Boolean);
  P.push("Contact: " + (ct.length ? ct.join("; ") : "no verified contact") + (pick(c.note, l) ? " (" + pick(c.note, l) + ")" : "") + ".");
  if (i.links.length) P.push("Official links: " + i.links.map(k => (k.label ? k.label + " " : "") + k.url + (k.verified ? "" : " (unverified)")).join("; ") + ".");
  if (i.items.length) P.push("Directory: " + i.items.map(t => pick(t.name, l) + (t.status ? " [" + t.status + "]" : "") + (pick(t.desc, l) ? ": " + pick(t.desc, l) : "") + (pick(t.fields, l) ? " (" + pick(t.fields, l) + ")" : "")).join(" | ") + ".");
  if (i.updates.length) P.push("Updates: " + i.updates.map(u => u.date + " " + pick(u.text, l)).join(" | ") + ".");
  P.push("Verification status: " + VER[i.verification] + (i.sources.length ? ". Sources: " + i.sources.map(s => s.url + " (retrieved " + s.retrieved + ", " + s.status + ")").join("; ") : "") + ".");
  return P.join(" ");
}
function buildKB() {
  const db = load(), entries = [], replaces = [];
  db.interfaces.filter(i => i.status === "published").forEach(i => {
    const e = { s: "Directory: " + pick(i.name, "en") + (i.abbr ? " (" + i.abbr + ")" : ""), k: [pick(i.name, "en"), pick(i.name, "fr"), pick(i.name, "ar"), i.abbr, i.category, i.slug, (i.items || []).map(t => pick(t.name, "en") + " " + pick(t.name, "ar")).join(" ")].join(" "), tag: "DIRECTORY · " + i.verification.toUpperCase(), pub: i.verification !== "verified" ? 1 : 0, cms: 1 };
    ["en", "fr", "ar"].forEach(l => e[l] = ifaceText(i, l));
    entries.push(e); (i.kbReplaces || []).forEach(r => replaces.push(r));
  });
  db.docs.filter(d => ["current", "amended"].includes(d.status) && d.indexStatus === "published").forEach(d => {
    const v = d.versions[d.versions.length - 1]; const paras = String(v.text).split(/\n\s*\n/).map(x => x.trim()).filter(Boolean); let chunk = "", n = 0;
    const push = () => { if (!chunk) return; n++; entries.push({ s: d.title + (d.number ? " n° " + d.number : "") + " (v" + v.v + ") §" + n, k: [d.title, d.number, d.category, d.lang].join(" "), tag: "DOCUMENT · " + (d.verification || "admin").toUpperCase() + (d.status === "amended" ? " · AMENDED" : ""), pub: d.verification !== "verified" ? 1 : 0, cms: 1, doc: d.id, en: chunk, fr: chunk, ar: chunk }); chunk = ""; };
    paras.forEach(p => { if ((chunk + "\n\n" + p).length > 1100) push(); chunk = chunk ? chunk + "\n\n" + p : p; }); push();
  });
  return { version: db.sync.version, built: db.sync.built, replaces, entries };
}
function indexDoc(d) {
  d.indexStatus = "processing"; d.error = "";
  try {
    const v = d.versions[d.versions.length - 1];
    if (!v || String(v.text || "").trim().length < 30) throw new Error(d.file && /\.pdf$/i.test(d.file.name) ? "PDF text extraction is not available on this server. Paste the extracted text or upload TXT/MD." : "No usable text (minimum 30 characters).");
    d.chunks = Math.max(1, Math.ceil(String(v.text).length / 1100)); d.indexStatus = "published"; d.indexed = now();
  } catch (e) { d.indexStatus = "failed"; d.error = e.message; }
  return d.indexStatus === "published";
}
const usage = id => { const db = load(), r = []; db.interfaces.forEach(i => { if (i.logo === id || i.cover === id || (i.gallery || []).includes(id)) r.push(i.slug); }); if ((db.about.gallery || []).includes(id)) r.push("about"); return r; };
function publicView() {
  const db = load(); const used = new Set();
  const ifs = db.interfaces.filter(i => i.status === "published").sort((a, b) => a.order - b.order).map(i => { [i.logo, i.cover, ...(i.gallery || [])].filter(Boolean).forEach(x => used.add(x)); const { pendingReview, ...r } = i; return r; });
  (db.about.gallery || []).forEach(x => used.add(x));
  const media = {}; db.media.filter(m => used.has(m.id)).forEach(m => media[m.id] = { url: "/uploads/" + m.file, alt: m.alt });
  return { version: db.sync.version, interfaces: ifs, about: db.about, media };
}
module.exports = { DIR, load, save, uid, now, hashPw, checkPw, sign, unsign, userFrom, ensureAdmin, can, audit, bump, str, tri, url, cleanIface, buildKB, indexDoc, usage, publicView, PERM };
