# Musta-SHARE | مستشار — v2 (university information platform)

AI assistant + university interfaces directory + presentation pages + admin CMS, one data source. House of AI, UBMA Annaba.

## Run
```
ADMIN_USER=admin ADMIN_PASSWORD='a-long-password' ANTHROPIC_API_KEY=sk-ant-... node server.js
```
Public app `http://localhost:3000/` · Admin `http://localhost:3000/admin` · Node 18+ (22 tested), **zero npm dependencies**.
Content lives in `DATA_DIR` (`content.json`, `uploads/`, `files/`): use a persistent disk (VPS, Render/Railway disk, Docker volume) and back it up. This version stores content in a JSON file, so it needs a host with a writable disk; Vercel serverless can only serve the static/read-only mode (the `index.html` falls back to the embedded seed and the 🛡️ ADMIN button explains that the server is needed).

## Admin login troubleshooting
- **Windows:** double-click `start-windows.bat`, choose a password, then sign in at `http://localhost:3000/admin` with user `admin`. (macOS/Linux: `./start.sh`.) Requires Node.js 18+.
- The admin area only works on the Node server (`node server.js`). The claude.ai preview, a `file://` page, GitHub Pages or Vercel static hosting have no API, so the ADMIN button there only explains this.
- `ADMIN_USER`/`ADMIN_PASSWORD` create the first super admin **once**. If a database already exists, they are ignored: start with `RESET_ADMIN=1` (and `ADMIN_PASSWORD`, min 10 characters) to reset the password, then remove `RESET_ADMIN`.
- **"Cannot reach the Musta-SHARE server"**: the page was opened but the Node server is not running (black window closed or crashed), or `admin.html` was opened as a file. Start the server, check that `http://localhost:3000/api/public` shows JSON text, then open `http://localhost:3000/admin`. If `node server.js` prints `EADDRINUSE`, set another port (`$env:PORT="3001"`).
- No password set on first run: it is printed once in the console. Eight wrong attempts lock an address for 10 minutes (restart the server to clear).

## What is in the box
| Pillar | Where |
|---|---|
| Login-as → menu → **Discover Univ Interfaces** / **Chat** / **About** | `index.html` (hash routes `#/`, `#/menu`, `#/discover`, `#/i/<slug>`, `#/chat`, `#/about`) |
| 11 directory entries, dynamic (database entities, not hard-coded): House of AI, Incubator, CDE, BLEU, CATI, CEIL (8 languages), SDASCS, Career Development & Alumni, Research labs, CRAPC, CSC | `seed.json` → `DATA_DIR/content.json` |
| Presentation page template (logo, cover, names EN/FR/AR, about, audience, services, directory items, people, contact, links, updates, sources, verification badge, “ask Musta-SHARE”) | `vDetail()` in `index.html` |
| Admin CMS: overview, interfaces CRUD (create/edit/duplicate/publish/unpublish/archive/delete/order), media library, knowledge documents with versions, About editor, users & roles, audit log, chatbot analytics | `admin.html`, `api/cms.js` |
| Chatbot (existing Claude integration kept) fed by `/api/kb` = static knowledge + published directory + indexed documents | `lib/core.js → buildKB()` |

## Know your Project (`#/project`)
A portal between *Discover* and *Chat*, with two parts. **Find my path** asks two questions (patentable technical invention? scalable or local business?) and shows the best of the four pathways (Startup, Startup + Patent, Micro-enterprise, Micro-enterprise + Patent) with its explanation and steps. **My Startup pathway** is a tracker: project name, step checklist per pathway, progress bar, status (not started / in progress / well advanced / completed), next step, completion dates, reset. Progress is stored in the visitor's browser (localStorage) and is shared with the pathway drawer in the chat; it is not sent to the server.

## Synchronisation (one source of truth)
Every save in the CMS increments `sync.version`. `/api/kb` rebuilds the chatbot knowledge from the current database: published interfaces (all three languages, contacts, links, items, verification status, sources) and **current** document versions that are `published` in the index. Archived/repealed/superseded documents and unpublished interfaces leave the chatbot immediately; the five legacy static entries that a directory entry replaces (`kbReplaces`) are no longer used. The public app polls the version every 60 s. Documents move `pending → processing → published | failed`; failed ones show the error and can be retried (**Reindex**). Nothing is reported as synchronised before the operation has finished.

## Roles (enforced server-side)
`super_admin` all · `content_admin` interfaces, publish, images, About, analytics · `knowledge_admin` documents, analytics · `editor` edits and uploads images; changes are saved as **draft / pending review** and cannot be published. First super admin comes from `ADMIN_USER`/`ADMIN_PASSWORD` (no hard-coded credentials; a one-time random password is printed if none is set). Passwords: scrypt. Session: HMAC-signed HttpOnly SameSite=Strict cookie, 8 h. State-changing calls require `X-Requested-With`. Login throttling: 8 failures / 10 min / IP.

## Security notes
Images: PNG/JPEG/GIF/WEBP only (magic-byte check, ≤2 MB, random file names, served with `nosniff`; SVG refused). Documents: TXT/MD text ≤1.5 MB; PDFs are stored privately and never served. Links are limited to http(s)/mailto/tel; all dynamic text is escaped in the browser. An image used by a page cannot be deleted (409 with the list of pages). Deleting an interface never deletes media. Audit log keeps the last 500 actions.

## Verification policy
No person, e-mail, phone, course availability or social account is asserted without a source. See `VERIFICATION.md` for every entry, its status, sources and retrieval date. Highlights: the CEIL site could not be read, so the eight languages are *availability unconfirmed*; CRAPC and CSC are classified **external national research centres** (no formal UBMA affiliation found); social pages are links only.

## Tests that were actually run (headless Chromium + HTTP)
- `48/48` API/security/sync checks: auth, role matrix, CSRF header, upload validation (SVG/oversize), in-use image deletion, path traversal, draft→publish→KB, CEIL edit reaches the chatbot and the old text disappears, document versions/repeal/failed PDF/retry, audit, last-super-admin protection.
- Browser: admin login/tabs/CRUD/media/docs, public discover/detail/chat on desktop and mobile, XSS payload rendered as text, no console errors.
- Chat regression (wizard, pathways, feedback, export, theme, self-test) with a **context-echo stub**: 20/20 automatic checks. The **real Claude** answers can only be tested by you: open `index.html#selftest`, press *Run next 5* repeatedly (rate limit), and send the report.

## Known limits
JSON-file storage (single server, no concurrent multi-node writes) · no PDF text extraction (paste text or TXT/MD) · admin UI is English only and structured lists (services, people, links, items, sources) are edited as JSON · clubs/alumni profiles/events are items inside an interface (no dedicated profile pages; alumni personal data is intentionally not stored) · no drag-and-drop ordering (use the order number) · French/Arabic text of the new CEIL/SDASCS/labs content is partly English where no source text exists.

## Files
`index.html` · `admin.html` · `server.js` · `lib/core.js` · `api/{cms,chat,feedback,admin,_store}.js` · `seed.json` · `knowledge-base.md` · `VERIFICATION.md` · `schema.sql` (optional Supabase analytics table) · `.env.example`
