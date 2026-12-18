// Musta-SHARE server (Node 18+, zero dependencies):  node server.js
// Env: ANTHROPIC_API_KEY (live AI), ADMIN_USER / ADMIN_PASSWORD (first super admin), SESSION_SECRET, DATA_DIR, PORT
const http = require("http"), fs = require("fs"), path = require("path"), C = require("./lib/core.js");
C.load(); C.ensureAdmin();
const cms = require("./api/cms.js");
const routes = { "/api/chat": require("./api/chat.js"), "/api/feedback": require("./api/feedback.js"), "/api/admin": require("./api/admin.js") };
const PAGES = { "/": "index.html", "/index.html": "index.html", "/admin": "admin.html", "/admin.html": "admin.html" };
const MIME = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
http.createServer((req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Referrer-Policy", "same-origin");
  const url = new URL(req.url, "http://x"); req.user = C.userFrom(req);
  const up = url.pathname.startsWith("/uploads/") && url.pathname.slice(9);
  if (up) { const ext = (up.match(/^[a-f0-9]{24}\.(png|jpg|gif|webp)$/) || [])[1]; if (!ext) { res.statusCode = 404; return res.end(); } res.setHeader("content-type", MIME[ext]); res.setHeader("cache-control", "public, max-age=3600"); return fs.createReadStream(path.join(C.DIR, "uploads", up)).on("error", () => { res.statusCode = 404; res.end(); }).pipe(res); }
  if (PAGES[url.pathname]) { res.setHeader("content-type", "text/html; charset=utf-8"); res.setHeader("cache-control", "no-cache"); return fs.createReadStream(path.join(__dirname, PAGES[url.pathname])).pipe(res); }
  let b = "", size = 0;
  req.on("data", c => { size += c.length; if (size > 4 * 1024 * 1024) { res.statusCode = 413; res.end("{}"); req.destroy(); } else b += c; });
  req.on("end", async () => {
    try { req.body = b ? JSON.parse(b) : {}; } catch { req.body = {}; }
    res.status = c => { res.statusCode = c; return res; }; res.json = o => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); };
    try {
      if (await cms(req, res, url, req.body)) return;
      const h = routes[url.pathname]; if (h) return h(req, res);
      res.statusCode = 404; res.end("Not found");
    } catch (e) { console.error(e); if (!res.headersSent) { res.statusCode = 500; res.end(JSON.stringify({ error: "server error" })); } }
  });
}).listen(process.env.PORT || 3000, () => console.log("Musta-SHARE on http://localhost:" + (process.env.PORT || 3000) + "  (admin: /admin)"));
