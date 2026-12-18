// CMS API: auth, public content, knowledge feed, and admin CRUD (interfaces, media, documents, about, users, audit).
const C = require("../lib/core.js"), fs = require("fs"), path = require("path");
const fails = new Map();
const MAGIC = [["png", [0x89, 0x50, 0x4e, 0x47]], ["jpg", [0xff, 0xd8, 0xff]], ["gif", [0x47, 0x49, 0x46, 0x38]]];
function imgExt(b) { for (const [e, m] of MAGIC) if (m.every((x, i) => b[i] === x)) return e; if (b.slice(0, 4).toString() === "RIFF" && b.slice(8, 12).toString() === "WEBP") return "webp"; return null; }
module.exports = async function cms(req, res, url, body) {
  const p = url.pathname, m = req.method, db = C.load(), u = req.user;
  const send = (c, o) => { res.statusCode = c; res.setHeader("content-type", "application/json"); res.setHeader("cache-control", "no-store"); res.end(JSON.stringify(o)); return true; };
  const need = perm => { if (!u) { send(401, { error: "login required" }); return false; } if (!C.can(u, perm)) { send(403, { error: "forbidden" }); return false; } return true; };
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  if (p === "/api/public" && m === "GET") return send(200, C.publicView());
  if (p === "/api/kb" && m === "GET") return send(200, C.buildKB());
  if (p === "/api/auth/login" && m === "POST") {
    const now = Date.now(), f = (fails.get(ip) || []).filter(t => now - t < 600000);
    if (f.length >= 8) return send(429, { error: "too many attempts, wait 10 minutes" });
    const x = db.users.find(v => v.username === C.str(body.username, 60) && !v.disabled);
    if (!x || !C.checkPw(String(body.password || ""), x)) { fails.set(ip, [...f, now]); C.audit(null, "login.fail", C.str(body.username, 60), ip); C.save(); return send(401, { error: "invalid credentials" }); }
    const tok = C.sign({ uid: x.id, exp: now + 8 * 3600e3 }), sec = /https/.test(req.headers["x-forwarded-proto"] || "") ? "; Secure" : "";
    res.setHeader("set-cookie", "ms_s=" + tok + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800" + sec); C.audit(x, "login", "", ""); C.save();
    return send(200, { user: { username: x.username, name: x.name, role: x.role } });
  }
  if (p === "/api/auth/logout" && m === "POST") { res.setHeader("set-cookie", "ms_s=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"); return send(200, { ok: true }); }
  if (p === "/api/auth/me") return u ? send(200, { user: { username: u.username, name: u.name, role: u.role, perms: C.PERM[u.role] } }) : send(401, { error: "login required" });
  if (!p.startsWith("/api/admin/")) return false;
  if (m !== "GET" && req.headers["x-requested-with"] !== "musta") return send(403, { error: "csrf" });
  const seg = p.slice(11).split("/").filter(Boolean), [a, id, act] = seg;
  const find = (arr, i) => arr.find(x => x.id === i);
  // ---------- overview
  if (a === "overview") {
    if (!need("read")) return true; const I = db.interfaces, D = db.docs;
    return send(200, { interfaces: { total: I.length, published: I.filter(x => x.status === "published").length, draft: I.filter(x => x.status === "draft").length, archived: I.filter(x => x.status === "archived").length }, media: db.media.length, docs: { total: D.length, published: D.filter(d => d.indexStatus === "published").length, failed: D.filter(d => d.indexStatus === "failed").length, pending: D.filter(d => ["pending", "processing"].includes(d.indexStatus)).length }, languages: 3, sync: db.sync, lastUpdates: I.slice().sort((x, y) => y.updated.localeCompare(x.updated)).slice(0, 5).map(x => ({ slug: x.slug, name: x.name.en || x.slug, updated: x.updated, status: x.status })), recent: db.audit.slice(0, 8), kb: { entries: C.buildKB().entries.length } });
  }
  // ---------- interfaces
  if (a === "interfaces") {
    if (m === "GET" && !id) { if (!need("read")) return true; return send(200, { items: db.interfaces.slice().sort((x, y) => x.order - y.order) }); }
    if (m === "GET") { if (!need("read")) return true; const i = find(db.interfaces, id); return i ? send(200, i) : send(404, { error: "not found" }); }
    if (m === "POST" && !id) {
      if (!need("iface.write")) return true; const o = C.cleanIface(body);
      if (!o.slug || !Object.keys(o.name).length) return send(400, { error: "slug and at least one name are required" });
      if (db.interfaces.some(x => x.slug === o.slug)) return send(409, { error: "slug already exists" });
      const i = { id: C.uid(), ...o, status: "draft", pendingReview: u.role === "editor", verification: o.verification, version: 1, updated: C.now() }; db.interfaces.push(i); C.audit(u, "interface.create", i.slug); C.save(); return send(201, i);
    }
    const i = id && find(db.interfaces, id); if (id && !i) return send(404, { error: "not found" });
    if (m === "PUT") {
      if (!need("iface.write")) return true; const o = C.cleanIface(body, i);
      if (!o.slug || !Object.keys(o.name).length) return send(400, { error: "slug and at least one name are required" });
      if (db.interfaces.some(x => x.slug === o.slug && x.id !== i.id)) return send(409, { error: "slug already exists" });
      const wasPub = i.status === "published"; Object.assign(i, o);
      if (u.role === "editor") { i.pendingReview = true; if (wasPub) i.status = "draft"; }
      i.version++; i.updated = C.now(); if (wasPub || i.status === "published") C.bump(); C.audit(u, "interface.update", i.slug, "v" + i.version); C.save(); return send(200, i);
    }
    if (m === "POST" && act === "status") {
      if (!need("iface.publish")) return true; const s = body.status; if (!["draft", "published", "archived"].includes(s)) return send(400, { error: "bad status" });
      i.status = s; i.pendingReview = false; i.updated = C.now(); C.bump(); C.audit(u, "interface." + s, i.slug); C.save(); return send(200, i);
    }
    if (m === "POST" && act === "duplicate") {
      if (!need("iface.write")) return true; const c = JSON.parse(JSON.stringify(i)); c.id = C.uid(); c.slug = i.slug + "-copy-" + C.uid().slice(0, 3); c.status = "draft"; c.version = 1; c.updated = C.now(); c.kbReplaces = []; Object.keys(c.name).forEach(l => c.name[l] += " (copy)");
      db.interfaces.push(c); C.audit(u, "interface.duplicate", i.slug, c.slug); C.save(); return send(201, c);
    }
    if (m === "DELETE") { if (!need("iface.publish")) return true; db.interfaces.splice(db.interfaces.indexOf(i), 1); C.bump(); C.audit(u, "interface.delete", i.slug); C.save(); return send(200, { ok: true, note: "media files are kept" }); }
  }
  // ---------- media
  if (a === "media") {
    if (m === "GET") { if (!need("read")) return true; return send(200, { items: db.media.map(x => ({ ...x, url: "/uploads/" + x.file, usage: C.usage(x.id) })) }); }
    if (m === "POST" && !id) {
      if (!need("media.upload")) { return true; }
      let buf; try { buf = Buffer.from(String(body.data || ""), "base64"); } catch (e) { return send(400, { error: "bad data" }); }
      if (!buf.length || buf.length > 2 * 1024 * 1024) return send(413, { error: "image must be 1 byte–2 MB" }); const ext = imgExt(buf); if (!ext) return send(415, { error: "only PNG, JPEG, GIF or WEBP images are accepted" });
      const rep = body.replaceId && find(db.media, body.replaceId); const file = C.uid() + C.uid() + "." + ext; fs.writeFileSync(path.join(C.DIR, "uploads", file), buf);
      if (rep) { try { fs.unlinkSync(path.join(C.DIR, "uploads", rep.file)); } catch (e) {} rep.file = file; rep.size = buf.length; rep.updated = C.now(); C.bump(); C.audit(u, "media.replace", rep.id); C.save(); return send(200, rep); }
      const r = { id: C.uid(), file, name: C.str(body.name, 120) || "image", alt: C.str(body.alt, 200), category: C.str(body.category, 30) || "general", size: buf.length, uploaded: C.now() }; db.media.push(r); C.audit(u, "media.upload", r.id, r.name); C.save(); return send(201, r);
    }
    const r = find(db.media, id); if (!r) return send(404, { error: "not found" });
    if (m === "PUT") { if (!need("media")) return true; r.alt = C.str(body.alt, 200); r.category = C.str(body.category, 30) || r.category; r.name = C.str(body.name, 120) || r.name; C.bump(); C.audit(u, "media.update", r.id); C.save(); return send(200, r); }
    if (m === "DELETE") { if (!need("media")) return true; const us = C.usage(r.id); if (us.length) return send(409, { error: "image is in use", usage: us }); try { fs.unlinkSync(path.join(C.DIR, "uploads", r.file)); } catch (e) {} db.media.splice(db.media.indexOf(r), 1); C.audit(u, "media.delete", r.id); C.save(); return send(200, { ok: true }); }
  }
  // ---------- knowledge documents
  if (a === "docs") {
    const meta = b => ({ title: C.str(b.title, 200), category: C.str(b.category, 40) || "regulation", number: C.str(b.number, 60), published: C.str(b.published, 20), effective: C.str(b.effective, 20), source: C.str(b.source, 300), lang: ["ar", "fr", "en"].includes(b.lang) ? b.lang : "fr", verification: ["verified", "unverified", "admin"].includes(b.verification) ? b.verification : "admin" });
    if (m === "GET" && !id) { if (!need("docs")) return true; return send(200, { items: db.docs.map(d => ({ ...d, versions: d.versions.map(v => ({ v: v.v, date: v.date, note: v.note, size: v.text.length })) })) }); }
    if (m === "GET") { if (!need("docs")) return true; const d = find(db.docs, id); return d ? send(200, d) : send(404, { error: "not found" }); }
    const textOf = b => { if (b.fileData) { const buf = Buffer.from(String(b.fileData), "base64"); if (buf.length > 1.5 * 1024 * 1024) return null; if (/\.pdf$/i.test(b.fileName || "")) return { pdf: buf }; return { text: buf.toString("utf8") }; } return { text: String(b.text || "") }; };
    if (m === "POST" && !id) {
      if (!need("docs")) return true; const mt = meta(body); if (!mt.title) return send(400, { error: "title required" });
      const t = textOf(body); if (!t) return send(413, { error: "file too large (1.5 MB max)" });
      const d = { id: C.uid(), ...mt, status: "current", version: "1", versions: [{ v: "1", date: C.now(), note: "initial", text: C.str(t.text || "", 400000) }], indexStatus: "pending", error: "", created: C.now(), updated: C.now() };
      if (t.pdf) { const fn = C.uid() + ".pdf"; fs.writeFileSync(path.join(C.DIR, "files", fn), t.pdf); d.file = { name: C.str(body.fileName, 120), size: t.pdf.length, stored: fn }; }
      db.docs.push(d); C.indexDoc(d); C.bump(); C.audit(u, "doc.create", d.title, d.indexStatus); C.save(); return send(201, d);
    }
    const d = id && find(db.docs, id); if (id && !d) return send(404, { error: "not found" });
    if (m === "POST" && act === "version") {
      if (!need("docs")) return true; const t = textOf(body); if (!t) return send(413, { error: "file too large" }); const v = { v: C.str(body.version, 20) || String(d.versions.length + 1), date: C.now(), note: C.str(body.note, 200), text: C.str(t.text || "", 400000) };
      if (d.versions.some(x => x.v === v.v)) return send(409, { error: "version label exists" }); d.versions.push(v); d.version = v.v; d.status = "current"; d.updated = C.now(); C.indexDoc(d); C.bump(); C.audit(u, "doc.version", d.title, "v" + v.v + " " + d.indexStatus); C.save(); return send(200, d);
    }
    if (m === "POST" && act === "reindex") { if (!need("docs")) return true; C.indexDoc(d); C.bump(); C.audit(u, "doc.reindex", d.title, d.indexStatus); C.save(); return send(200, d); }
    if (m === "PUT") { if (!need("docs")) return true; Object.assign(d, meta({ ...d, ...body })); if (["current", "amended", "superseded", "archived", "repealed"].includes(body.status)) d.status = body.status; d.updated = C.now(); C.bump(); C.audit(u, "doc.update", d.title, d.status); C.save(); return send(200, d); }
    if (m === "DELETE") { if (!need("docs")) return true; db.docs.splice(db.docs.indexOf(d), 1); C.bump(); C.audit(u, "doc.delete", d.title); C.save(); return send(200, { ok: true }); }
  }
  // ---------- about + users + audit
  if (a === "about") {
    if (m === "GET") { if (!need("read")) return true; return send(200, db.about); }
    if (m === "PUT") { if (!need("about")) return true; const ab = db.about; ab.sections = {}; Object.keys(body.sections || {}).slice(0, 20).forEach(k => { if (/^[a-z]{2,20}$/.test(k)) ab.sections[k] = C.tri(body.sections[k], 4000); }); ab.version = C.str(body.version, 20) || ab.version; ab.gallery = (Array.isArray(body.gallery) ? body.gallery : []).slice(0, 12).map(x => C.str(x, 20)).filter(Boolean); C.bump(); C.audit(u, "about.update", "about"); C.save(); return send(200, ab); }
  }
  if (a === "audit") { if (!need("*")) return true; return send(200, { items: db.audit.slice(0, 200) }); }
  if (a === "users") {
    if (!need("*")) return true;
    const pub = x => ({ id: x.id, username: x.username, name: x.name, role: x.role, disabled: !!x.disabled, created: x.created });
    if (m === "GET") return send(200, { items: db.users.map(pub) });
    if (m === "POST" && !id) {
      const un = C.str(body.username, 40).toLowerCase(); if (!/^[a-z0-9._-]{3,40}$/.test(un)) return send(400, { error: "username: 3–40 chars a-z 0-9 . _ -" }); if (String(body.password || "").length < 10) return send(400, { error: "password must be at least 10 characters" });
      if (!C.PERM[body.role]) return send(400, { error: "bad role" }); if (db.users.some(x => x.username === un)) return send(409, { error: "username exists" });
      const x = { id: C.uid(), username: un, name: C.str(body.name, 80) || un, role: body.role, ...C.hashPw(String(body.password)), created: C.now() }; db.users.push(x); C.audit(u, "user.create", un, body.role); C.save(); return send(201, pub(x));
    }
    const x = id && find(db.users, id); if (!x) return send(404, { error: "not found" });
    if (m === "PUT") {
      const supers = db.users.filter(v => v.role === "super_admin" && !v.disabled);
      if (x.role === "super_admin" && supers.length === 1 && ((body.role && body.role !== "super_admin") || body.disabled)) return send(409, { error: "cannot remove the last super admin" });
      if (body.role && C.PERM[body.role]) x.role = body.role; if (typeof body.disabled === "boolean") x.disabled = body.disabled; if (body.name) x.name = C.str(body.name, 80);
      if (body.password) { if (String(body.password).length < 10) return send(400, { error: "password must be at least 10 characters" }); Object.assign(x, C.hashPw(String(body.password))); }
      C.audit(u, "user.update", x.username, x.role + (x.disabled ? " disabled" : "")); C.save(); return send(200, pub(x));
    }
  }
  return send(404, { error: "unknown endpoint" });
};
