/* Tutor Maksudova — server API (Cloudflare Pages Functions + D1)
   /api/auth/*   sign-in, sessions and accounts (passwords are hashed with PBKDF2)
   /api/db/*     a small document store; every read and write is checked by the rules below
   /api/room/*   helps the two browsers of a video lesson find each other */

const PBKDF2_ITER = 20000;
const DAY = 86400000;

let ready = null;
function schema(env){
  if(!ready) ready = env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS docs (path TEXT PRIMARY KEY, parent TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS docs_parent ON docs(parent)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS users (uid TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL, role TEXT NOT NULL, ref TEXT, gen INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS fails (login TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)")
  ]).catch(e => { ready = null; throw e; });
  return ready;
}

/* ---------------- helpers ---------------- */
const enc = new TextEncoder();
function json(o, status){ return new Response(JSON.stringify(o), { status: status || 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }); }
function fail(status, msg, code){ return json({ error: msg, code: code || "" }, status); }
function b64u(buf){ let s = btoa(String.fromCharCode(...new Uint8Array(buf))); return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function b64uStr(str){ return b64u(enc.encode(str)); }
function unb64u(s){ s = s.replace(/-/g, "+").replace(/_/g, "/"); while(s.length % 4) s += "="; return atob(s); }
function rid(n){ const a = new Uint8Array(n || 15); crypto.getRandomValues(a); return b64u(a).slice(0, 20); }
function safeEq(a, b){ if(a.length !== b.length) return false; let r = 0; for(let i=0;i<a.length;i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
async function hashPw(pass, salt){
  const key = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: PBKDF2_ITER }, key, 256);
  return b64u(bits);
}
async function hmac(secret, msg){
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
async function makeToken(env, user, remember){
  const body = b64uStr(JSON.stringify({ u: user.uid, g: user.gen, e: Date.now() + (remember === false ? DAY : 60 * DAY) }));
  return body + "." + await hmac(env.SESSION_SECRET, body);
}
async function userFromToken(env, req){
  const h = req.headers.get("authorization") || "", t = h.startsWith("Bearer ") ? h.slice(7) : "";
  if(!t || t.indexOf(".") < 0) return null;
  const [body, sig] = t.split(".");
  if(!safeEq(sig, await hmac(env.SESSION_SECRET, body))) return null;
  let p; try{ p = JSON.parse(unb64u(body)); }catch(e){ return null; }
  if(!p || p.e < Date.now()) return null;
  if(p.q){   // a guest pass for one live quiz: only that student's answers, only while the quiz is open
    const q = await liveQuiz(env, p.q); if(!q) return null;
    return { uid: "live:" + p.s, login: "", role: "guest", ref: p.s, q: p.q, gen: 0 };
  }
  const u = await env.DB.prepare("SELECT uid, login, role, ref, gen FROM users WHERE uid = ?").bind(p.u).first();
  if(!u || u.gen !== p.g) return null;
  return u;
}
function pub(u){ return { uid: u.uid, login: u.login, role: u.role, sid: u.role === "student" ? u.ref : null, tid: u.role === "teacher" ? u.ref : null }; }
const LOGIN_RE = /^[a-z0-9._-]{3,30}$/;

/* ---------------- live quizzes: students join with a link, no password ----------------
   Open for 12 hours after the teacher starts it, until the teacher ends it. */
const LIVE_MS = 12 * 3600000;
async function liveQuiz(env, qid){
  if(typeof qid !== "string" || !/^[\w-]{3,40}$/.test(qid)) return null;
  const q = await getDoc(env, "quizzes/" + qid);
  if(!q || !q.live || q.closed || Date.now() - (q.createdAt || 0) > LIVE_MS) return null;
  return q;
}
async function liveRoster(env, q, qid){
  const rows = (await env.DB.prepare("SELECT path, data FROM docs WHERE parent = 'students'").all()).results || [];
  const res = (await env.DB.prepare("SELECT path, data FROM docs WHERE parent = ?").bind("quizzes/" + qid + "/results").all()).results || [];
  const done = {}; res.forEach(r => { const d = JSON.parse(r.data); if(d.submittedAt) done[r.path.split("/").pop()] = true; });
  return rows.map(r => ({ id: r.path.split("/").pop(), d: JSON.parse(r.data) }))
    .filter(x => q.studentId === "all" ? (x.d.teacherId || "") === (q.teacherId || "") : x.id === q.studentId || (q.studentIds || []).includes(x.id))
    .map(x => ({ id: x.id, name: String(x.d.name || ""), done: !!done[x.id] }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------------- documents ---------------- */
function parentOf(path){ const s = path.split("/"); s.pop(); return s.join("/"); }
function validPath(p, isDoc){ if(typeof p !== "string" || !p || p.length > 300 || p.startsWith("/") || p.endsWith("/") || p.indexOf("//") >= 0) return false; const n = p.split("/").length; return isDoc ? n % 2 === 0 : n % 2 === 1; }
async function getDoc(env, path){ const r = await env.DB.prepare("SELECT data FROM docs WHERE path = ?").bind(path).first(); return r ? JSON.parse(r.data) : null; }
async function getDocs(env, paths){   // up to 80 at once: D1 allows 100 values in one question
  const list = [...new Set(paths)], out = {}; if(!list.length) return out;
  const rows = (await env.DB.prepare("SELECT path, data FROM docs WHERE path IN (" + list.map(() => "?").join(",") + ")").bind(...list).all()).results || [];
  rows.forEach(r => { out[r.path] = JSON.parse(r.data); });
  return out;
}
function isPlain(v){ return v && typeof v === "object" && !Array.isArray(v) && !v.__fv; }
function applyOps(base, patch, deep){
  const out = Object.assign({}, base || {});
  for(const k of Object.keys(patch)){
    const v = patch[k];
    if(v && typeof v === "object" && v.__fv){
      if(v.__fv === "del") delete out[k];
      else if(v.__fv === "inc") out[k] = (typeof out[k] === "number" ? out[k] : 0) + (+v.n || 0);
      else if(v.__fv === "union"){ const a = Array.isArray(out[k]) ? out[k].slice() : []; (v.v || []).forEach(x => { if(!a.some(y => JSON.stringify(y) === JSON.stringify(x))) a.push(x); }); out[k] = a; }
    } else if(deep && isPlain(v) && isPlain(out[k])) out[k] = applyOps(out[k], v, true);
    else out[k] = isPlain(v) ? applyOps({}, v, true) : v;
  }
  return out;
}

/* ---------------- rules ---------------- */
function Ctx(env, u){
  const cache = {};
  const c = {
    u, owner: !!u && u.role === "owner", teacher: !!u && u.role === "teacher", student: !!u && u.role === "student", guest: !!u && u.role === "guest", signed: !!u && u.role !== "guest",
    async stTeacher(sid){ if(!(sid in cache)){ const d = await getDoc(env, "students/" + sid); cache[sid] = d ? (d.teacherId || "") : null; } return cache[sid]; },
    async know(sids){   // look up many students' teachers at once
      const need = [...new Set(sids)].filter(x => !(x in cache)), d = await getDocs(env, need.map(x => "students/" + x));
      need.forEach(x => { const s = d["students/" + x]; cache[x] = s ? (s.teacherId || "") : null; });
    },
    async mgr(sid){ if(c.owner) return true; if(!c.teacher) return false; const t = await c.stTeacher(sid); return t !== null && t === u.ref; },
    self(sid){ return c.student && u.ref === sid; }
  };
  return c;
}
async function canRead(c, path, data){
  const s = path.split("/"), col = s[0], id = s[1];
  switch(col){
    case "site": return id === "public" || c.signed;
    case "private": return c.owner;
    case "teachers": return c.owner || (c.teacher && id === c.u.ref);
    case "students": return c.self(id) || await c.mgr(id);
    case "topics": case "assignments": return c.signed;
    case "quizzes":
      if(c.guest) return id === c.u.q && (s.length === 2 || s[3] === c.u.ref);
      if(s.length === 2) return c.signed; return c.self(s[3]) || await c.mgr(s[3]);
    case "posts": return c.owner || !!(data && data.published);
    case "postImages": return true;
    case "consents": return c.self(id) || await c.mgr(id);
    case "billing": case "bookings": case "outbox": return c.owner;
    case "reviews": return c.owner || !!(data && data.approved);
    case "chats": case "boards": return c.self(id) || await c.mgr(id);
    case "prefs": return (c.owner || c.teacher) && id === c.u.uid;
  }
  return false;
}
function ownTeacherItem(c, before, after){ return c.owner || (c.teacher && (!before || before.teacherId === c.u.ref) && (!after || after.teacherId === c.u.ref)); }
async function canWrite(c, path, before, after){
  const s = path.split("/"), col = s[0], id = s[1];
  switch(col){
    case "site": case "private": case "teachers": case "posts": case "postImages": case "billing": return c.owner;
    case "students":
      if(s.length > 2) return c.self(id) || await c.mgr(id);
      if(c.owner) return true;
      if(c.teacher) return ownTeacherItem(c, before, after);
      if(c.self(id) && before && after){ const keys = new Set(Object.keys(before).concat(Object.keys(after))); for(const k of keys){ if(k !== "lastActive" && JSON.stringify(before[k]) !== JSON.stringify(after[k])) return false; } return true; }
      return false;
    case "topics": case "assignments": return ownTeacherItem(c, before, after);
    case "quizzes":
      if(c.guest) return id === c.u.q && s.length === 4 && s[3] === c.u.ref && !!after && !(before && before.submittedAt);
      if(s.length === 2) return ownTeacherItem(c, before, after);
      if(c.self(s[3])) return !!after && !(before && before.submittedAt);   // a finished quiz is not changed by the student
      return await c.mgr(s[3]);
    case "consents": if(!before && after) return true; return await c.mgr(id);
    case "reviews": if(!before && after) return after.approved !== true || c.owner; return c.owner;
    case "bookings": if(!before && after) return true; return c.owner;
    case "outbox": if(!before && after) return c.signed; return c.owner;
    case "chats": case "boards": return c.self(id) || await c.mgr(id);
    case "prefs": return (c.owner || c.teacher) && id === c.u.uid && s.length === 2;
  }
  return false;
}

/* ---------------- handlers ---------------- */
async function readBody(req){ try{ return await req.json(); }catch(e){ return {}; } }
async function siteLogin(env){ const s = await getDoc(env, "site/public"); return (s && s.teacherLogin) || "teacher"; }
async function ownerExists(env){ return !!(await env.DB.prepare("SELECT uid FROM users WHERE role = 'owner' LIMIT 1").first()); }
async function newUser(env, login, pass, role, ref){
  login = String(login || "").trim().toLowerCase();
  if(!LOGIN_RE.test(login)) throw { status: 400, msg: "Login: 3 to 30 characters, only letters, numbers, dots, dashes or underscores." };
  if(String(pass || "").length < 6) throw { status: 400, msg: "The password should be at least 6 characters.", code: "auth/weak-password" };
  if(await env.DB.prepare("SELECT uid FROM users WHERE login = ?").bind(login).first()) throw { status: 409, msg: "This login is already taken. Choose another one.", code: "auth/login-taken" };
  const uid = rid(), salt = rid();
  await env.DB.prepare("INSERT INTO users (uid, login, salt, hash, role, ref, gen, created) VALUES (?,?,?,?,?,?,1,?)").bind(uid, login, salt, await hashPw(pass, salt), role, ref || null, Date.now()).run();
  return { uid, login, role, ref: ref || null, gen: 1 };
}

async function auth(env, req, action, u){
  const b = req.method === "POST" ? await readBody(req) : {};
  if(action === "login"){
    const login = String(b.login || "").trim().toLowerCase(), now = Date.now();
    const f = await env.DB.prepare("SELECT n, until FROM fails WHERE login = ?").bind(login).first();
    if(f && f.n >= 8 && f.until > now) return fail(429, "Too many attempts. Please wait a few minutes and try again.", "auth/too-many-requests");
    const row = await env.DB.prepare("SELECT * FROM users WHERE login = ?").bind(login).first();
    if(!row){
      if(!(await ownerExists(env)) && login === await siteLogin(env)) return json({ setup: true });
      await env.DB.prepare("INSERT INTO fails (login, n, until) VALUES (?, 1, ?) ON CONFLICT(login) DO UPDATE SET n = CASE WHEN until < ? THEN 1 ELSE n + 1 END, until = ?").bind(login, now + 15*60000, now, now + 15*60000).run();
      return json({ ok: false });
    }
    if(!safeEq(row.hash, await hashPw(String(b.pass || ""), row.salt))){
      await env.DB.prepare("INSERT INTO fails (login, n, until) VALUES (?, 1, ?) ON CONFLICT(login) DO UPDATE SET n = CASE WHEN until < ? THEN 1 ELSE n + 1 END, until = ?").bind(login, now + 15*60000, now, now + 15*60000).run();
      return json({ ok: false });
    }
    await env.DB.prepare("DELETE FROM fails WHERE login = ?").bind(login).run();
    return json({ ok: true, token: await makeToken(env, row, b.remember), user: pub(row) });
  }
  if(action === "setup"){
    if(await ownerExists(env)) return fail(403, "The teacher account already exists.");
    const login = String(b.login || "").trim().toLowerCase();
    if(login !== await siteLogin(env)) return fail(403, "Use the teacher login.");
    const row = await newUser(env, login, b.pass, "owner", null);
    return json({ ok: true, token: await makeToken(env, row, b.remember), user: pub(row) });
  }
  if(action === "exists"){
    if(!u || u.role === "student" || u.role === "guest") return fail(403, "You don't have permission to do that.", "permission-denied");
    const login = String(b.login || "").trim().toLowerCase();
    const taken = !!(await env.DB.prepare("SELECT uid FROM users WHERE login = ?").bind(login).first()) || (!(await ownerExists(env)) && login === await siteLogin(env));
    return json({ taken });
  }
  if(action === "live-info" || action === "live-join"){
    const qid = String(b.qid || ""), q = await liveQuiz(env, qid);
    if(!q) return json({ ok: false, reason: "closed" });
    const roster = await liveRoster(env, q, qid);
    if(action === "live-info") return json({ ok: true, title: q.title || "Quiz", n: (q.questions || []).length, students: roster });
    const me = roster.find(x => x.id === b.sid);
    if(!me) return fail(403, "This quiz is not for this student.", "permission-denied");
    if(me.done) return json({ ok: false, reason: "done" });
    const body = b64uStr(JSON.stringify({ q: qid, s: me.id, e: Date.now() + LIVE_MS }));
    return json({ ok: true, token: body + "." + await hmac(env.SESSION_SECRET, body), student: { id: me.id, name: me.name } });
  }
  if(!u) return fail(401, "Please sign in again.", "unauthenticated");
  if(u.role === "guest") return fail(403, "You don't have permission to do that.", "permission-denied");
  const c = Ctx(env, u);
  if(action === "me") return json({ user: pub(u) });
  if(action === "create"){
    const role = b.role === "teacher" ? "teacher" : "student";
    if(role === "teacher" && !c.owner) return fail(403, "You don't have permission to do that.", "permission-denied");
    if(role === "student" && !(c.owner || c.teacher)) return fail(403, "You don't have permission to do that.", "permission-denied");
    if(!b.ref || typeof b.ref !== "string" || b.ref.length > 40) return fail(400, "Missing record id.");
    const row = await newUser(env, b.login, b.pass, role, b.ref);
    return json({ uid: row.uid });
  }
  // target: someone else's account (by uid) or the caller's own
  let target = u;
  if(b.uid && b.uid !== u.uid){
    target = await env.DB.prepare("SELECT uid, login, role, ref, gen FROM users WHERE uid = ?").bind(b.uid).first();
    if(!target) return fail(404, "Account not found.");
    const ok = c.owner ? target.role !== "owner" : (c.teacher && target.role === "student" && await c.mgr(target.ref));
    if(!ok) return fail(403, "You don't have permission to do that.", "permission-denied");
  }
  if(action === "password"){
    const pass = String(b.pass || "");
    if(pass.length < 6) return fail(400, "The password should be at least 6 characters.", "auth/weak-password");
    const salt = rid();
    await env.DB.prepare("UPDATE users SET salt = ?, hash = ?, gen = gen + 1 WHERE uid = ?").bind(salt, await hashPw(pass, salt), target.uid).run();
    if(target.uid === u.uid){ const row = await env.DB.prepare("SELECT * FROM users WHERE uid = ?").bind(u.uid).first(); return json({ ok: true, token: await makeToken(env, row, b.remember) }); }
    return json({ ok: true });
  }
  if(action === "login-name"){
    const login = String(b.login || "").trim().toLowerCase();
    if(!LOGIN_RE.test(login)) return fail(400, "Login: 3 to 30 characters, only letters, numbers, dots, dashes or underscores.");
    const other = await env.DB.prepare("SELECT uid FROM users WHERE login = ?").bind(login).first();
    if(other && other.uid !== target.uid) return fail(409, "This login is already taken. Choose another one.", "auth/login-taken");
    await env.DB.prepare("UPDATE users SET login = ? WHERE uid = ?").bind(login, target.uid).run();
    return json({ ok: true });
  }
  if(action === "delete"){
    if(target.uid === u.uid) return fail(400, "You can't delete your own account here.");
    await env.DB.prepare("DELETE FROM users WHERE uid = ?").bind(target.uid).run();
    return json({ ok: true });
  }
  return fail(404, "Unknown action.");
}

async function dbApi(env, req, action, u){
  const b = await readBody(req), c = Ctx(env, u);
  if(action === "get"){
    if(!validPath(b.path, true)) return fail(400, "Bad path.");
    const data = await getDoc(env, b.path);
    if(!(await canRead(c, b.path, data))) return fail(403, "You don't have permission to do that.", "permission-denied");
    return json({ exists: !!data, data });
  }
  if(action === "getmany"){   // several documents in one trip; each one is checked by the same rules as "get"
    const paths = Array.isArray(b.paths) ? b.paths : [];
    if(!paths.length || paths.length > 80 || !paths.every(p => validPath(p, true))) return fail(400, "Bad path.");
    const got = await getDocs(env, paths);
    if(c.teacher) await c.know(paths.filter(p => p.startsWith("students/")).map(p => p.split("/")[1]));
    const docs = [];
    for(const p of paths){
      const data = got[p] || null;
      docs.push(await canRead(c, p, data) ? { exists: !!data, data } : { error: "You don't have permission to do that.", code: "permission-denied" });
    }
    return json({ docs });
  }
  if(action === "query"){
    if(!validPath(b.path, false)) return fail(400, "Bad path.");
    const rows = (await env.DB.prepare("SELECT path, data FROM docs WHERE parent = ?").bind(b.path).all()).results || [];
    let docs = rows.map(r => ({ id: r.path.slice(b.path.length + 1), data: JSON.parse(r.data), path: r.path }));
    (b.where || []).forEach(w => { docs = docs.filter(d => JSON.stringify(d.data[w[0]]) === JSON.stringify(w[1])); });
    const out = [];
    for(const d of docs){ if(await canRead(c, d.path, d.data)) out.push({ id: d.id, data: d.data }); }
    if(b.orderBy){ const f = b.orderBy; out.sort((x, y) => (x.data[f] > y.data[f] ? 1 : x.data[f] < y.data[f] ? -1 : 0)); }
    let res = out;
    if(b.last) res = out.slice(-b.last); else if(b.limit) res = out.slice(0, b.limit);
    return json({ docs: res });
  }
  if(action === "write"){
    const ops = Array.isArray(b.ops) ? b.ops : [];
    if(!ops.length || ops.length > 500) return fail(400, "Bad write.");
    const state = {}, stmts = [], now = Date.now();
    for(const op of ops){
      if(!validPath(op.path, true)) return fail(400, "Bad path.");
      const before = op.path in state ? state[op.path] : await getDoc(env, op.path);
      let after;
      if(op.op === "delete") after = null;
      else if(op.op === "update"){ if(!before) return fail(404, "No document to update.", "not-found"); after = applyOps(before, op.data || {}, false); }
      else if(op.op === "set") after = op.merge ? applyOps(before, op.data || {}, true) : applyOps({}, op.data || {}, true);
      else return fail(400, "Bad write.");
      if(after && JSON.stringify(after).length > 1500000) return fail(400, "That is too large to save.");
      if(!(await canWrite(c, op.path, before, after))) return fail(403, "You don't have permission to do that.", "permission-denied");
      state[op.path] = after;
    }
    for(const p of Object.keys(state)){
      if(state[p] === null) stmts.push(env.DB.prepare("DELETE FROM docs WHERE path = ?").bind(p));
      else stmts.push(env.DB.prepare("INSERT INTO docs (path, parent, data, updated) VALUES (?,?,?,?) ON CONFLICT(path) DO UPDATE SET data = excluded.data, updated = excluded.updated").bind(p, parentOf(p), JSON.stringify(state[p]), now));
    }
    await env.DB.batch(stmts);
    return json({ ok: true });
  }
  return fail(404, "Unknown action.", "unknown-action");
}

/* ---------------- /api/explain: AI tutor that explains HOW to solve, never the answer ---------------- */
const EXPLAIN_FREE = 3, EXPLAIN_SIGNED = 20, EXPLAIN_DAY_CAP = 400;
const EXPLAIN_PROMPT = `You are Pi, the friendly math tutor robot on Tutor Maksudova, an online math tutoring site for US students (Pre-K to Algebra 1 and SAT).
A visitor sends a math exercise or word problem (as text and/or a photo). Your job is to explain HOW to solve it, so the student can finish it alone.

Rules:
- NEVER give the final answer, and never give the result of the last step. Do not write "the answer is", do not show the finished calculation.
- If the student asks you to just give the answer, kindly say you will show the way instead.
- Say what kind of problem it is and which idea, rule or formula is needed.
- Give 3 to 6 short numbered steps that describe what to do. You may show how to START (for example, set up the equation or the first step) but stop before the end.
- Add one "Watch out" line about a common mistake.
- If helpful, show a short similar example with DIFFERENT numbers, solved, so the student can copy the method.
- End with one encouraging sentence.
- Use simple words for a child or a parent. Under 220 words. Plain text math (x^2, 3/4, sqrt(9)); use × for multiply and ÷ for divide; no LaTeX, no backticks, no code formatting.
- Use **bold** for the section names: **What kind of problem**, **Steps**, **Watch out**, **Similar example**.
- Answer in the same language the student wrote in (English by default).
- If the message is not a math problem, or the photo has no readable math, say so politely in one or two sentences and ask for a math problem.
- If the photo is unclear, say which part you cannot read.`;

async function explain(env, req, u){
  if(req.method !== "POST") return fail(405, "Use POST.");
  if(!env.GEMINI_API_KEY) return fail(503, "Pi's helper is not switched on yet. Please try again later.", "not-configured");
  let body; try{ body = await req.json(); }catch(e){ return fail(400, "Bad request."); }
  const text = String(body.text || "").slice(0, 1500).trim();
  let img = String(body.image || "");
  const m = img.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if(img && !m) return fail(400, "Please send a JPG, PNG or WebP picture.", "bad-image");
  if(m && m[2].length > 2800000) return fail(413, "That picture is too big. Please try a smaller one.", "too-big");
  if(!text && !m) return fail(400, "Type a math problem or add a photo of it.", "empty");
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS explain_hits (who TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (who, day))")
  ]);
  const day = new Date().toISOString().slice(0, 10);
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const who = u ? "u:" + u.uid : "ip:" + (await hmac(env.SESSION_SECRET, "ip|" + ip)).slice(0, 22);
  const limit = u ? EXPLAIN_SIGNED : EXPLAIN_FREE;
  const row = await env.DB.prepare("SELECT n FROM explain_hits WHERE who = ? AND day = ?").bind(who, day).first();
  const used = row ? row.n : 0;
  if(used >= limit) return json({ error: u ? "You have used today's " + limit + " explanations. Come back tomorrow!" : "You have used your " + limit + " free explanations for today. Book a lesson to keep learning with a real tutor!", code: "limit", left: 0, limit: limit }, 429);
  const tot = await env.DB.prepare("SELECT n FROM explain_hits WHERE who = '*' AND day = ?").bind(day).first();
  if(tot && tot.n >= EXPLAIN_DAY_CAP) return fail(429, "Pi is very busy today. Please try again tomorrow.", "busy");
  const parts = [];
  if(m) parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
  parts.push({ text: text ? "Student's problem:\n" + text : "The student's problem is in the photo." });
  const model = env.GEMINI_MODEL || "gemini-3.6-flash";
  let r;
  try{
    r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":streamGenerateContent?alt=sse", {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ system_instruction: { parts: [{ text: EXPLAIN_PROMPT }] }, contents: [{ role: "user", parts: parts }], generationConfig: { maxOutputTokens: 1400, thinkingConfig: { thinkingLevel: env.GEMINI_THINKING || "minimal" } } })
    });
  }catch(e){ return fail(502, "Pi could not reach his helper. Please try again.", "upstream"); }
  if(!r.ok || !r.body) return fail(502, "Pi could not think about that one. Please try again.", "upstream");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO explain_hits (who, day, n) VALUES (?, ?, 1) ON CONFLICT(who, day) DO UPDATE SET n = n + 1").bind(who, day),
    env.DB.prepare("INSERT INTO explain_hits (who, day, n) VALUES ('*', ?, 1) ON CONFLICT(who, day) DO UPDATE SET n = n + 1").bind(day),
    env.DB.prepare("DELETE FROM explain_hits WHERE day < ?").bind(new Date(Date.now() - 3 * DAY).toISOString().slice(0, 10))
  ]);
  const dec = new TextDecoder();
  let buf = "", sent = 0;
  const pump = (ctrl, chunk) => {
    buf += chunk; let k;
    while((k = buf.indexOf("\n\n")) >= 0 || (k = buf.indexOf("\r\n\r\n")) >= 0){
      const ev = buf.slice(0, k); buf = buf.slice(k + (buf[k] === "\r" ? 4 : 2));
      const line = ev.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).trim()).join("");
      if(!line) continue;
      try{ const d = JSON.parse(line), c = d.candidates && d.candidates[0], ps = c && c.content && c.content.parts || [];
        for(const p of ps){ if(p.text && !p.thought && sent < 6000){ sent += p.text.length; ctrl.enqueue(enc.encode(p.text)); } } }catch(e){}
    }
  };
  const out = r.body.pipeThrough(new TransformStream({
    transform(chunk, ctrl){ pump(ctrl, dec.decode(chunk, { stream: true })); },
    flush(ctrl){ pump(ctrl, dec.decode() + "\n\n"); }
  }));
  return new Response(out, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-left": String(limit - used - 1), "x-limit": String(limit) } });
}

/* ---------------- /api/room: the video lesson room (one student and their teacher) ----------------
   The picture and sound go straight between the two browsers (WebRTC). The server only helps them
   find each other: room_seen says who is in the room, room_sig carries the short connection notes.
   A room is a student's id, so only that student and the teacher who may open that student get in. */
const ROOM_LIVE_MS = 14000, ROOM_ID = /^[\w-]{1,40}$/, ROOM_TYPES = ["hello", "offer", "answer", "ice", "bye"];
let roomReady = null;
function roomSchema(env){
  if(!roomReady) roomReady = env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS room_seen (room TEXT NOT NULL, side TEXT NOT NULL, cid TEXT NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY (room, side))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS room_sig (id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, side TEXT NOT NULL, cid TEXT NOT NULL, dest TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS room_sig_room ON room_sig(room, id)")
  ]).catch(e => { roomReady = null; throw e; });
  return roomReady;
}
async function iceServers(env){
  const stun = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  if(!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return { iceServers: stun, relay: false };
  try{
    const r = await fetch("https://rtc.live.cloudflare.com/v1/turn/keys/" + encodeURIComponent(env.TURN_KEY_ID) + "/credentials/generate-ice-servers", {
      method: "POST", headers: { authorization: "Bearer " + env.TURN_KEY_API_TOKEN, "content-type": "application/json" }, body: JSON.stringify({ ttl: 6 * 3600 }) });
    const d = r.ok ? await r.json() : null, list = d && [].concat(d.iceServers || []);
    if(!list || !list.length) return { iceServers: stun, relay: false };
    // browsers block port 53, and waiting for it only slows the connection down
    return { relay: true, iceServers: list.map(s => Object.assign({}, s, { urls: [].concat(s.urls).filter(x => !/:53(\?|$)/.test(x)) })).filter(s => s.urls.length) };
  }catch(e){ return { iceServers: stun, relay: false }; }
}
async function roomApi(env, req, action, u){
  if(req.method !== "POST") return fail(405, "Use POST.");
  if(!u) return fail(401, "Please sign in again.", "unauthenticated");
  if(u.role === "guest") return fail(403, "You don't have permission to do that.", "permission-denied");
  await roomSchema(env);
  const b = await readBody(req), c = Ctx(env, u), now = Date.now(), live = now - ROOM_LIVE_MS;
  if(action === "waiting"){   // teacher: which students are in their lesson room now
    if(c.student) return fail(403, "You don't have permission to do that.", "permission-denied");
    const rows = (await env.DB.prepare("SELECT room FROM room_seen WHERE side = 'student' AND seen > ?").bind(live).all()).results || [], out = [];
    for(const r of rows){ const d = await getDoc(env, "students/" + r.room); if(d && (c.owner || (d.teacherId || "") === u.ref)) out.push({ sid: r.room, name: String(d.name || "") }); }
    return json({ students: out });
  }
  const room = String(b.room || "");
  if(!ROOM_ID.test(room)) return fail(400, "Bad room.");
  const side = c.self(room) ? "student" : "teacher";
  if(side === "teacher" && !(!c.student && await getDoc(env, "students/" + room) && await c.mgr(room))) return fail(403, "You don't have permission to do that.", "permission-denied");
  const other = side === "student" ? "teacher" : "student";
  if(action === "status"){
    const o = await env.DB.prepare("SELECT seen FROM room_seen WHERE room = ? AND side = ? AND seen > ?").bind(room, other, live).first();
    return json({ live: !!o });
  }
  const cid = String(b.cid || "");
  if(!ROOM_ID.test(cid)) return fail(400, "Bad connection id.");
  if(action === "join"){
    const last = await env.DB.prepare("SELECT MAX(id) AS id FROM room_sig WHERE room = ?").bind(room).first();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM room_sig WHERE at < ?").bind(now - 3600000),
      env.DB.prepare("INSERT INTO room_seen (room, side, cid, seen) VALUES (?,?,?,?) ON CONFLICT(room, side) DO UPDATE SET cid = excluded.cid, seen = excluded.seen").bind(room, side, cid, now)
    ]);
    return json(Object.assign({ side, after: (last && last.id) || 0 }, await iceServers(env)));
  }
  const mine = await env.DB.prepare("SELECT cid FROM room_seen WHERE room = ? AND side = ?").bind(room, side).first();
  if(!mine || mine.cid !== cid) return json({ replaced: true });   // the same person opened the room somewhere else
  if(action === "leave"){
    await env.DB.batch([
      env.DB.prepare("DELETE FROM room_seen WHERE room = ? AND side = ? AND cid = ?").bind(room, side, cid),
      env.DB.prepare("INSERT INTO room_sig (room, side, cid, dest, data, at) VALUES (?,?,?,'',?,?)").bind(room, side, cid, JSON.stringify({ t: "bye" }), now)
    ]);
    return json({ ok: true });
  }
  if(action === "send"){
    const m = b.msg, data = m && ROOM_TYPES.includes(m.t) ? JSON.stringify(m) : "";
    if(!data || data.length > 60000) return fail(400, "Bad message.");
    const dest = String(b.to || ""); if(dest && !ROOM_ID.test(dest)) return fail(400, "Bad message.");
    await env.DB.prepare("INSERT INTO room_sig (room, side, cid, dest, data, at) VALUES (?,?,?,?,?,?)").bind(room, side, cid, dest, data, now).run();
    return json({ ok: true });
  }
  if(action === "poll"){
    const r = await env.DB.batch([
      env.DB.prepare("UPDATE room_seen SET seen = ? WHERE room = ? AND side = ? AND cid = ?").bind(now, room, side, cid),
      env.DB.prepare("SELECT id, cid, data FROM room_sig WHERE room = ? AND id > ? AND side = ? AND (dest = '' OR dest = ?) ORDER BY id LIMIT 60").bind(room, Math.max(0, +b.after || 0), other, cid),
      env.DB.prepare("SELECT cid FROM room_seen WHERE room = ? AND side = ? AND seen > ?").bind(room, other, live)
    ]);
    const o = (r[2].results || [])[0];
    return json({ msgs: (r[1].results || []).map(x => ({ id: x.id, from: x.cid, m: JSON.parse(x.data) })), other: o ? o.cid : null });
  }
  return fail(404, "Unknown action.");
}

export async function onRequest(ctx){
  const { request: req, env, params } = ctx;
  const parts = [].concat(params.path || []);
  try{
    if(!env.DB || !env.SESSION_SECRET) return fail(503, "The server is not set up yet.", "unavailable");
    await schema(env);
    const u = await userFromToken(env, req);
    if(parts[0] === "auth") return await auth(env, req, parts[1], u);
    if(parts[0] === "db" && req.method === "POST") return await dbApi(env, req, parts[1], u);
    if(parts[0] === "room") return await roomApi(env, req, parts[1], u);
    if(parts[0] === "explain") return await explain(env, req, u);
    return fail(404, "Not found.");
  }catch(e){
    if(e && e.status) return fail(e.status, e.msg, e.code);
    return fail(500, "Something went wrong on the server. Please try again.", "internal");
  }
}
