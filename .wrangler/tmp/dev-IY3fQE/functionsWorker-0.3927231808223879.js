var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// .wrangler/tmp/bundle-qJxERT/strip-cf-connecting-ip-header.js
function stripCfConnectingIPHeader(input, init) {
  const request = new Request(input, init);
  request.headers.delete("CF-Connecting-IP");
  return request;
}
__name(stripCfConnectingIPHeader, "stripCfConnectingIPHeader");
globalThis.fetch = new Proxy(globalThis.fetch, {
  apply(target, thisArg, argArray) {
    return Reflect.apply(target, thisArg, [
      stripCfConnectingIPHeader.apply(null, argArray)
    ]);
  }
});

// .wrangler/tmp/pages-FKyDUc/functionsWorker-0.3927231808223879.mjs
var __defProp2 = Object.defineProperty;
var __name2 = /* @__PURE__ */ __name((target, value) => __defProp2(target, "name", { value, configurable: true }), "__name");
function stripCfConnectingIPHeader2(input, init) {
  const request = new Request(input, init);
  request.headers.delete("CF-Connecting-IP");
  return request;
}
__name(stripCfConnectingIPHeader2, "stripCfConnectingIPHeader");
__name2(stripCfConnectingIPHeader2, "stripCfConnectingIPHeader");
globalThis.fetch = new Proxy(globalThis.fetch, {
  apply(target, thisArg, argArray) {
    return Reflect.apply(target, thisArg, [
      stripCfConnectingIPHeader2.apply(null, argArray)
    ]);
  }
});
var PBKDF2_ITER = 2e4;
var DAY = 864e5;
var ready = null;
function schema(env) {
  if (!ready)
    ready = env.DB.batch([
      env.DB.prepare("CREATE TABLE IF NOT EXISTS docs (path TEXT PRIMARY KEY, parent TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL)"),
      env.DB.prepare("CREATE INDEX IF NOT EXISTS docs_parent ON docs(parent)"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS users (uid TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL, role TEXT NOT NULL, ref TEXT, gen INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL)"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS fails (login TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)")
    ]).catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}
__name(schema, "schema");
__name2(schema, "schema");
var enc = new TextEncoder();
function json(o, status) {
  return new Response(JSON.stringify(o), { status: status || 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
__name(json, "json");
__name2(json, "json");
function fail(status, msg, code) {
  return json({ error: msg, code: code || "" }, status);
}
__name(fail, "fail");
__name2(fail, "fail");
function b64u(buf) {
  let s = btoa(String.fromCharCode(...new Uint8Array(buf)));
  return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(b64u, "b64u");
__name2(b64u, "b64u");
function b64uStr(str) {
  return b64u(enc.encode(str));
}
__name(b64uStr, "b64uStr");
__name2(b64uStr, "b64uStr");
function unb64u(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4)
    s += "=";
  return atob(s);
}
__name(unb64u, "unb64u");
__name2(unb64u, "unb64u");
function rid(n) {
  const a = new Uint8Array(n || 15);
  crypto.getRandomValues(a);
  return b64u(a).slice(0, 20);
}
__name(rid, "rid");
__name2(rid, "rid");
function safeEq(a, b) {
  if (a.length !== b.length)
    return false;
  let r = 0;
  for (let i = 0; i < a.length; i++)
    r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
__name(safeEq, "safeEq");
__name2(safeEq, "safeEq");
async function hashPw(pass, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: PBKDF2_ITER }, key, 256);
  return b64u(bits);
}
__name(hashPw, "hashPw");
__name2(hashPw, "hashPw");
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
__name(hmac, "hmac");
__name2(hmac, "hmac");
async function makeToken(env, user, remember) {
  const body = b64uStr(JSON.stringify({ u: user.uid, g: user.gen, e: Date.now() + (remember === false ? DAY : 60 * DAY) }));
  return body + "." + await hmac(env.SESSION_SECRET, body);
}
__name(makeToken, "makeToken");
__name2(makeToken, "makeToken");
async function userFromToken(env, req) {
  const h = req.headers.get("authorization") || "", t = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!t || t.indexOf(".") < 0)
    return null;
  const [body, sig] = t.split(".");
  if (!safeEq(sig, await hmac(env.SESSION_SECRET, body)))
    return null;
  let p;
  try {
    p = JSON.parse(unb64u(body));
  } catch (e) {
    return null;
  }
  if (!p || p.e < Date.now())
    return null;
  if (p.q) {
    const q = await liveQuiz(env, p.q);
    if (!q)
      return null;
    return { uid: "live:" + p.s, login: "", role: "guest", ref: p.s, q: p.q, gen: 0 };
  }
  const u = await env.DB.prepare("SELECT uid, login, role, ref, gen FROM users WHERE uid = ?").bind(p.u).first();
  if (!u || u.gen !== p.g)
    return null;
  return u;
}
__name(userFromToken, "userFromToken");
__name2(userFromToken, "userFromToken");
function pub(u) {
  return { uid: u.uid, login: u.login, role: u.role, sid: u.role === "student" ? u.ref : null, tid: u.role === "teacher" ? u.ref : null };
}
__name(pub, "pub");
__name2(pub, "pub");
var LOGIN_RE = /^[a-z0-9._-]{3,30}$/;
var LIVE_MS = 12 * 36e5;
async function liveQuiz(env, qid) {
  if (typeof qid !== "string" || !/^[\w-]{3,40}$/.test(qid))
    return null;
  const q = await getDoc(env, "quizzes/" + qid);
  if (!q || !q.live || q.closed || Date.now() - (q.createdAt || 0) > LIVE_MS)
    return null;
  return q;
}
__name(liveQuiz, "liveQuiz");
__name2(liveQuiz, "liveQuiz");
async function liveRoster(env, q, qid) {
  const rows = (await env.DB.prepare("SELECT path, data FROM docs WHERE parent = 'students'").all()).results || [];
  const res = (await env.DB.prepare("SELECT path, data FROM docs WHERE parent = ?").bind("quizzes/" + qid + "/results").all()).results || [];
  const done = {};
  res.forEach((r) => {
    const d = JSON.parse(r.data);
    if (d.submittedAt)
      done[r.path.split("/").pop()] = true;
  });
  return rows.map((r) => ({ id: r.path.split("/").pop(), d: JSON.parse(r.data) })).filter((x) => q.studentId === "all" ? (x.d.teacherId || "") === (q.teacherId || "") : x.id === q.studentId).map((x) => ({ id: x.id, name: String(x.d.name || ""), done: !!done[x.id] })).sort((a, b) => a.name.localeCompare(b.name));
}
__name(liveRoster, "liveRoster");
__name2(liveRoster, "liveRoster");
function parentOf(path) {
  const s = path.split("/");
  s.pop();
  return s.join("/");
}
__name(parentOf, "parentOf");
__name2(parentOf, "parentOf");
function validPath(p, isDoc) {
  if (typeof p !== "string" || !p || p.length > 300 || p.startsWith("/") || p.endsWith("/") || p.indexOf("//") >= 0)
    return false;
  const n = p.split("/").length;
  return isDoc ? n % 2 === 0 : n % 2 === 1;
}
__name(validPath, "validPath");
__name2(validPath, "validPath");
async function getDoc(env, path) {
  const r = await env.DB.prepare("SELECT data FROM docs WHERE path = ?").bind(path).first();
  return r ? JSON.parse(r.data) : null;
}
__name(getDoc, "getDoc");
__name2(getDoc, "getDoc");
function isPlain(v) {
  return v && typeof v === "object" && !Array.isArray(v) && !v.__fv;
}
__name(isPlain, "isPlain");
__name2(isPlain, "isPlain");
function applyOps(base, patch, deep) {
  const out = Object.assign({}, base || {});
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (v && typeof v === "object" && v.__fv) {
      if (v.__fv === "del")
        delete out[k];
      else if (v.__fv === "inc")
        out[k] = (typeof out[k] === "number" ? out[k] : 0) + (+v.n || 0);
      else if (v.__fv === "union") {
        const a = Array.isArray(out[k]) ? out[k].slice() : [];
        (v.v || []).forEach((x) => {
          if (!a.some((y) => JSON.stringify(y) === JSON.stringify(x)))
            a.push(x);
        });
        out[k] = a;
      }
    } else if (deep && isPlain(v) && isPlain(out[k]))
      out[k] = applyOps(out[k], v, true);
    else
      out[k] = isPlain(v) ? applyOps({}, v, true) : v;
  }
  return out;
}
__name(applyOps, "applyOps");
__name2(applyOps, "applyOps");
function Ctx(env, u) {
  const cache = {};
  const c = {
    u,
    owner: !!u && u.role === "owner",
    teacher: !!u && u.role === "teacher",
    student: !!u && u.role === "student",
    guest: !!u && u.role === "guest",
    signed: !!u && u.role !== "guest",
    async stTeacher(sid) {
      if (!(sid in cache)) {
        const d = await getDoc(env, "students/" + sid);
        cache[sid] = d ? d.teacherId || "" : null;
      }
      return cache[sid];
    },
    async mgr(sid) {
      if (c.owner)
        return true;
      if (!c.teacher)
        return false;
      const t = await c.stTeacher(sid);
      return t !== null && t === u.ref;
    },
    self(sid) {
      return c.student && u.ref === sid;
    }
  };
  return c;
}
__name(Ctx, "Ctx");
__name2(Ctx, "Ctx");
async function canRead(c, path, data) {
  const s = path.split("/"), col = s[0], id = s[1];
  switch (col) {
    case "site":
      return id === "public" || c.signed;
    case "private":
      return c.owner;
    case "teachers":
      return c.owner || c.teacher && id === c.u.ref;
    case "students":
      return c.self(id) || await c.mgr(id);
    case "topics":
    case "assignments":
      return c.signed;
    case "quizzes":
      if (c.guest)
        return id === c.u.q && (s.length === 2 || s[3] === c.u.ref);
      if (s.length === 2)
        return c.signed;
      return c.self(s[3]) || await c.mgr(s[3]);
    case "posts":
      return c.owner || !!(data && data.published);
    case "postImages":
      return true;
    case "consents":
      return c.self(id) || await c.mgr(id);
    case "billing":
    case "bookings":
    case "outbox":
      return c.owner;
    case "reviews":
      return c.owner || !!(data && data.approved);
    case "chats":
    case "boards":
      return c.self(id) || await c.mgr(id);
    case "prefs":
      return (c.owner || c.teacher) && id === c.u.uid;
  }
  return false;
}
__name(canRead, "canRead");
__name2(canRead, "canRead");
function ownTeacherItem(c, before, after) {
  return c.owner || c.teacher && (!before || before.teacherId === c.u.ref) && (!after || after.teacherId === c.u.ref);
}
__name(ownTeacherItem, "ownTeacherItem");
__name2(ownTeacherItem, "ownTeacherItem");
async function canWrite(c, path, before, after) {
  const s = path.split("/"), col = s[0], id = s[1];
  switch (col) {
    case "site":
    case "private":
    case "teachers":
    case "posts":
    case "postImages":
    case "billing":
      return c.owner;
    case "students":
      if (s.length > 2)
        return c.self(id) || await c.mgr(id);
      if (c.owner)
        return true;
      if (c.teacher)
        return ownTeacherItem(c, before, after);
      if (c.self(id) && before && after) {
        const keys = new Set(Object.keys(before).concat(Object.keys(after)));
        for (const k of keys) {
          if (k !== "lastActive" && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
            return false;
        }
        return true;
      }
      return false;
    case "topics":
    case "assignments":
      return ownTeacherItem(c, before, after);
    case "quizzes":
      if (c.guest)
        return id === c.u.q && s.length === 4 && s[3] === c.u.ref && !!after && !(before && before.submittedAt);
      if (s.length === 2)
        return ownTeacherItem(c, before, after);
      if (c.self(s[3]))
        return !!after;
      return await c.mgr(s[3]);
    case "consents":
      if (!before && after)
        return true;
      return await c.mgr(id);
    case "reviews":
      if (!before && after)
        return after.approved !== true || c.owner;
      return c.owner;
    case "bookings":
      if (!before && after)
        return true;
      return c.owner;
    case "outbox":
      if (!before && after)
        return c.signed;
      return c.owner;
    case "chats":
    case "boards":
      return c.self(id) || await c.mgr(id);
    case "prefs":
      return (c.owner || c.teacher) && id === c.u.uid && s.length === 2;
  }
  return false;
}
__name(canWrite, "canWrite");
__name2(canWrite, "canWrite");
async function readBody(req) {
  try {
    return await req.json();
  } catch (e) {
    return {};
  }
}
__name(readBody, "readBody");
__name2(readBody, "readBody");
async function siteLogin(env) {
  const s = await getDoc(env, "site/public");
  return s && s.teacherLogin || "teacher";
}
__name(siteLogin, "siteLogin");
__name2(siteLogin, "siteLogin");
async function ownerExists(env) {
  return !!await env.DB.prepare("SELECT uid FROM users WHERE role = 'owner' LIMIT 1").first();
}
__name(ownerExists, "ownerExists");
__name2(ownerExists, "ownerExists");
async function newUser(env, login, pass, role, ref) {
  login = String(login || "").trim().toLowerCase();
  if (!LOGIN_RE.test(login))
    throw { status: 400, msg: "Login: 3 to 30 characters, only letters, numbers, dots, dashes or underscores." };
  if (String(pass || "").length < 6)
    throw { status: 400, msg: "The password should be at least 6 characters.", code: "auth/weak-password" };
  if (await env.DB.prepare("SELECT uid FROM users WHERE login = ?").bind(login).first())
    throw { status: 409, msg: "This login is already taken. Choose another one.", code: "auth/login-taken" };
  const uid = rid(), salt = rid();
  await env.DB.prepare("INSERT INTO users (uid, login, salt, hash, role, ref, gen, created) VALUES (?,?,?,?,?,?,1,?)").bind(uid, login, salt, await hashPw(pass, salt), role, ref || null, Date.now()).run();
  return { uid, login, role, ref: ref || null, gen: 1 };
}
__name(newUser, "newUser");
__name2(newUser, "newUser");
async function auth(env, req, action, u) {
  const b = req.method === "POST" ? await readBody(req) : {};
  if (action === "login") {
    const login = String(b.login || "").trim().toLowerCase(), now = Date.now();
    const f = await env.DB.prepare("SELECT n, until FROM fails WHERE login = ?").bind(login).first();
    if (f && f.n >= 8 && f.until > now)
      return fail(429, "Too many attempts. Please wait a few minutes and try again.", "auth/too-many-requests");
    const row = await env.DB.prepare("SELECT * FROM users WHERE login = ?").bind(login).first();
    if (!row) {
      if (!await ownerExists(env) && login === await siteLogin(env))
        return json({ setup: true });
      await env.DB.prepare("INSERT INTO fails (login, n, until) VALUES (?, 1, ?) ON CONFLICT(login) DO UPDATE SET n = CASE WHEN until < ? THEN 1 ELSE n + 1 END, until = ?").bind(login, now + 15 * 6e4, now, now + 15 * 6e4).run();
      return json({ ok: false });
    }
    if (!safeEq(row.hash, await hashPw(String(b.pass || ""), row.salt))) {
      await env.DB.prepare("INSERT INTO fails (login, n, until) VALUES (?, 1, ?) ON CONFLICT(login) DO UPDATE SET n = CASE WHEN until < ? THEN 1 ELSE n + 1 END, until = ?").bind(login, now + 15 * 6e4, now, now + 15 * 6e4).run();
      return json({ ok: false });
    }
    await env.DB.prepare("DELETE FROM fails WHERE login = ?").bind(login).run();
    return json({ ok: true, token: await makeToken(env, row, b.remember), user: pub(row) });
  }
  if (action === "setup") {
    if (await ownerExists(env))
      return fail(403, "The teacher account already exists.");
    const login = String(b.login || "").trim().toLowerCase();
    if (login !== await siteLogin(env))
      return fail(403, "Use the teacher login.");
    const row = await newUser(env, login, b.pass, "owner", null);
    return json({ ok: true, token: await makeToken(env, row, b.remember), user: pub(row) });
  }
  if (action === "exists") {
    if (!u || u.role === "student" || u.role === "guest")
      return fail(403, "You don't have permission to do that.", "permission-denied");
    const login = String(b.login || "").trim().toLowerCase();
    const taken = !!await env.DB.prepare("SELECT uid FROM users WHERE login = ?").bind(login).first() || !await ownerExists(env) && login === await siteLogin(env);
    return json({ taken });
  }
  if (action === "live-info" || action === "live-join") {
    const qid = String(b.qid || ""), q = await liveQuiz(env, qid);
    if (!q)
      return json({ ok: false, reason: "closed" });
    const roster = await liveRoster(env, q, qid);
    if (action === "live-info")
      return json({ ok: true, title: q.title || "Quiz", n: (q.questions || []).length, students: roster });
    const me = roster.find((x) => x.id === b.sid);
    if (!me)
      return fail(403, "This quiz is not for this student.", "permission-denied");
    if (me.done)
      return json({ ok: false, reason: "done" });
    const body = b64uStr(JSON.stringify({ q: qid, s: me.id, e: Date.now() + LIVE_MS }));
    return json({ ok: true, token: body + "." + await hmac(env.SESSION_SECRET, body), student: { id: me.id, name: me.name } });
  }
  if (!u)
    return fail(401, "Please sign in again.", "unauthenticated");
  if (u.role === "guest")
    return fail(403, "You don't have permission to do that.", "permission-denied");
  const c = Ctx(env, u);
  if (action === "me")
    return json({ user: pub(u) });
  if (action === "create") {
    const role = b.role === "teacher" ? "teacher" : "student";
    if (role === "teacher" && !c.owner)
      return fail(403, "You don't have permission to do that.", "permission-denied");
    if (role === "student" && !(c.owner || c.teacher))
      return fail(403, "You don't have permission to do that.", "permission-denied");
    if (!b.ref || typeof b.ref !== "string" || b.ref.length > 40)
      return fail(400, "Missing record id.");
    const row = await newUser(env, b.login, b.pass, role, b.ref);
    return json({ uid: row.uid });
  }
  let target = u;
  if (b.uid && b.uid !== u.uid) {
    target = await env.DB.prepare("SELECT uid, login, role, ref, gen FROM users WHERE uid = ?").bind(b.uid).first();
    if (!target)
      return fail(404, "Account not found.");
    const ok = c.owner ? target.role !== "owner" : c.teacher && target.role === "student" && await c.mgr(target.ref);
    if (!ok)
      return fail(403, "You don't have permission to do that.", "permission-denied");
  }
  if (action === "password") {
    const pass = String(b.pass || "");
    if (pass.length < 6)
      return fail(400, "The password should be at least 6 characters.", "auth/weak-password");
    const salt = rid();
    await env.DB.prepare("UPDATE users SET salt = ?, hash = ?, gen = gen + 1 WHERE uid = ?").bind(salt, await hashPw(pass, salt), target.uid).run();
    if (target.uid === u.uid) {
      const row = await env.DB.prepare("SELECT * FROM users WHERE uid = ?").bind(u.uid).first();
      return json({ ok: true, token: await makeToken(env, row, b.remember) });
    }
    return json({ ok: true });
  }
  if (action === "login-name") {
    const login = String(b.login || "").trim().toLowerCase();
    if (!LOGIN_RE.test(login))
      return fail(400, "Login: 3 to 30 characters, only letters, numbers, dots, dashes or underscores.");
    const other = await env.DB.prepare("SELECT uid FROM users WHERE login = ?").bind(login).first();
    if (other && other.uid !== target.uid)
      return fail(409, "This login is already taken. Choose another one.", "auth/login-taken");
    await env.DB.prepare("UPDATE users SET login = ? WHERE uid = ?").bind(login, target.uid).run();
    return json({ ok: true });
  }
  if (action === "delete") {
    if (target.uid === u.uid)
      return fail(400, "You can't delete your own account here.");
    await env.DB.prepare("DELETE FROM users WHERE uid = ?").bind(target.uid).run();
    return json({ ok: true });
  }
  return fail(404, "Unknown action.");
}
__name(auth, "auth");
__name2(auth, "auth");
async function dbApi(env, req, action, u) {
  const b = await readBody(req), c = Ctx(env, u);
  if (action === "get") {
    if (!validPath(b.path, true))
      return fail(400, "Bad path.");
    const data = await getDoc(env, b.path);
    if (!await canRead(c, b.path, data))
      return fail(403, "You don't have permission to do that.", "permission-denied");
    return json({ exists: !!data, data });
  }
  if (action === "query") {
    if (!validPath(b.path, false))
      return fail(400, "Bad path.");
    const rows = (await env.DB.prepare("SELECT path, data FROM docs WHERE parent = ?").bind(b.path).all()).results || [];
    let docs = rows.map((r) => ({ id: r.path.slice(b.path.length + 1), data: JSON.parse(r.data), path: r.path }));
    (b.where || []).forEach((w) => {
      docs = docs.filter((d) => JSON.stringify(d.data[w[0]]) === JSON.stringify(w[1]));
    });
    const out = [];
    for (const d of docs) {
      if (await canRead(c, d.path, d.data))
        out.push({ id: d.id, data: d.data });
    }
    if (b.orderBy) {
      const f = b.orderBy;
      out.sort((x, y) => x.data[f] > y.data[f] ? 1 : x.data[f] < y.data[f] ? -1 : 0);
    }
    let res = out;
    if (b.last)
      res = out.slice(-b.last);
    else if (b.limit)
      res = out.slice(0, b.limit);
    return json({ docs: res });
  }
  if (action === "write") {
    const ops = Array.isArray(b.ops) ? b.ops : [];
    if (!ops.length || ops.length > 500)
      return fail(400, "Bad write.");
    const state = {}, stmts = [], now = Date.now();
    for (const op of ops) {
      if (!validPath(op.path, true))
        return fail(400, "Bad path.");
      const before = op.path in state ? state[op.path] : await getDoc(env, op.path);
      let after;
      if (op.op === "delete")
        after = null;
      else if (op.op === "update") {
        if (!before)
          return fail(404, "No document to update.", "not-found");
        after = applyOps(before, op.data || {}, false);
      } else if (op.op === "set")
        after = op.merge ? applyOps(before, op.data || {}, true) : applyOps({}, op.data || {}, true);
      else
        return fail(400, "Bad write.");
      if (after && JSON.stringify(after).length > 15e5)
        return fail(400, "That is too large to save.");
      if (!await canWrite(c, op.path, before, after))
        return fail(403, "You don't have permission to do that.", "permission-denied");
      state[op.path] = after;
    }
    for (const p of Object.keys(state)) {
      if (state[p] === null)
        stmts.push(env.DB.prepare("DELETE FROM docs WHERE path = ?").bind(p));
      else
        stmts.push(env.DB.prepare("INSERT INTO docs (path, parent, data, updated) VALUES (?,?,?,?) ON CONFLICT(path) DO UPDATE SET data = excluded.data, updated = excluded.updated").bind(p, parentOf(p), JSON.stringify(state[p]), now));
    }
    await env.DB.batch(stmts);
    return json({ ok: true });
  }
  return fail(404, "Unknown action.");
}
__name(dbApi, "dbApi");
__name2(dbApi, "dbApi");
async function onRequest(ctx) {
  const { request: req, env, params } = ctx;
  const parts = [].concat(params.path || []);
  try {
    if (!env.DB || !env.SESSION_SECRET)
      return fail(503, "The server is not set up yet.", "unavailable");
    await schema(env);
    const u = await userFromToken(env, req);
    if (parts[0] === "auth")
      return await auth(env, req, parts[1], u);
    if (parts[0] === "db" && req.method === "POST")
      return await dbApi(env, req, parts[1], u);
    return fail(404, "Not found.");
  } catch (e) {
    if (e && e.status)
      return fail(e.status, e.msg, e.code);
    return fail(500, "Something went wrong on the server. Please try again.", "internal");
  }
}
__name(onRequest, "onRequest");
__name2(onRequest, "onRequest");
var BOTS = /TelegramBot|WhatsApp|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|Discordbot|vkShare|SkypeUriPreview|Viber|Pinterest|redditbot|Applebot|Googlebot|bingbot|Iframely|Embedly/i;
async function onRequest2(ctx) {
  const req = ctx.request, url = new URL(req.url);
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html") && BOTS.test(req.headers.get("user-agent") || "") && !/Googlebot|bingbot|Applebot/i.test(req.headers.get("user-agent") || "")) {
    const res = await ctx.next();
    const html = await res.text();
    const head = html.slice(0, html.indexOf("<style>"));
    const tags = (head.match(/<(title>[^<]*<\/title|meta [^>]*|link rel="canonical"[^>]*)>/g) || []).filter((t) => !/charset/i.test(t)).join("\n");
    return new Response(
      '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">\n' + tags + '\n</head><body><a href="https://maksudova.com/">Tutor Maksudova</a></body></html>',
      { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=600" } }
    );
  }
  return ctx.next();
}
__name(onRequest2, "onRequest2");
__name2(onRequest2, "onRequest");
var routes = [
  {
    routePath: "/api/:path*",
    mountPath: "/api",
    method: "",
    middlewares: [],
    modules: [onRequest]
  },
  {
    routePath: "/",
    mountPath: "/",
    method: "",
    middlewares: [onRequest2],
    modules: []
  }
];
function lexer(str) {
  var tokens = [];
  var i = 0;
  while (i < str.length) {
    var char = str[i];
    if (char === "*" || char === "+" || char === "?") {
      tokens.push({ type: "MODIFIER", index: i, value: str[i++] });
      continue;
    }
    if (char === "\\") {
      tokens.push({ type: "ESCAPED_CHAR", index: i++, value: str[i++] });
      continue;
    }
    if (char === "{") {
      tokens.push({ type: "OPEN", index: i, value: str[i++] });
      continue;
    }
    if (char === "}") {
      tokens.push({ type: "CLOSE", index: i, value: str[i++] });
      continue;
    }
    if (char === ":") {
      var name = "";
      var j = i + 1;
      while (j < str.length) {
        var code = str.charCodeAt(j);
        if (
          // `0-9`
          code >= 48 && code <= 57 || // `A-Z`
          code >= 65 && code <= 90 || // `a-z`
          code >= 97 && code <= 122 || // `_`
          code === 95
        ) {
          name += str[j++];
          continue;
        }
        break;
      }
      if (!name)
        throw new TypeError("Missing parameter name at ".concat(i));
      tokens.push({ type: "NAME", index: i, value: name });
      i = j;
      continue;
    }
    if (char === "(") {
      var count = 1;
      var pattern = "";
      var j = i + 1;
      if (str[j] === "?") {
        throw new TypeError('Pattern cannot start with "?" at '.concat(j));
      }
      while (j < str.length) {
        if (str[j] === "\\") {
          pattern += str[j++] + str[j++];
          continue;
        }
        if (str[j] === ")") {
          count--;
          if (count === 0) {
            j++;
            break;
          }
        } else if (str[j] === "(") {
          count++;
          if (str[j + 1] !== "?") {
            throw new TypeError("Capturing groups are not allowed at ".concat(j));
          }
        }
        pattern += str[j++];
      }
      if (count)
        throw new TypeError("Unbalanced pattern at ".concat(i));
      if (!pattern)
        throw new TypeError("Missing pattern at ".concat(i));
      tokens.push({ type: "PATTERN", index: i, value: pattern });
      i = j;
      continue;
    }
    tokens.push({ type: "CHAR", index: i, value: str[i++] });
  }
  tokens.push({ type: "END", index: i, value: "" });
  return tokens;
}
__name(lexer, "lexer");
__name2(lexer, "lexer");
function parse(str, options) {
  if (options === void 0) {
    options = {};
  }
  var tokens = lexer(str);
  var _a = options.prefixes, prefixes = _a === void 0 ? "./" : _a, _b = options.delimiter, delimiter = _b === void 0 ? "/#?" : _b;
  var result = [];
  var key = 0;
  var i = 0;
  var path = "";
  var tryConsume = /* @__PURE__ */ __name2(function(type) {
    if (i < tokens.length && tokens[i].type === type)
      return tokens[i++].value;
  }, "tryConsume");
  var mustConsume = /* @__PURE__ */ __name2(function(type) {
    var value2 = tryConsume(type);
    if (value2 !== void 0)
      return value2;
    var _a2 = tokens[i], nextType = _a2.type, index = _a2.index;
    throw new TypeError("Unexpected ".concat(nextType, " at ").concat(index, ", expected ").concat(type));
  }, "mustConsume");
  var consumeText = /* @__PURE__ */ __name2(function() {
    var result2 = "";
    var value2;
    while (value2 = tryConsume("CHAR") || tryConsume("ESCAPED_CHAR")) {
      result2 += value2;
    }
    return result2;
  }, "consumeText");
  var isSafe = /* @__PURE__ */ __name2(function(value2) {
    for (var _i = 0, delimiter_1 = delimiter; _i < delimiter_1.length; _i++) {
      var char2 = delimiter_1[_i];
      if (value2.indexOf(char2) > -1)
        return true;
    }
    return false;
  }, "isSafe");
  var safePattern = /* @__PURE__ */ __name2(function(prefix2) {
    var prev = result[result.length - 1];
    var prevText = prefix2 || (prev && typeof prev === "string" ? prev : "");
    if (prev && !prevText) {
      throw new TypeError('Must have text between two parameters, missing text after "'.concat(prev.name, '"'));
    }
    if (!prevText || isSafe(prevText))
      return "[^".concat(escapeString(delimiter), "]+?");
    return "(?:(?!".concat(escapeString(prevText), ")[^").concat(escapeString(delimiter), "])+?");
  }, "safePattern");
  while (i < tokens.length) {
    var char = tryConsume("CHAR");
    var name = tryConsume("NAME");
    var pattern = tryConsume("PATTERN");
    if (name || pattern) {
      var prefix = char || "";
      if (prefixes.indexOf(prefix) === -1) {
        path += prefix;
        prefix = "";
      }
      if (path) {
        result.push(path);
        path = "";
      }
      result.push({
        name: name || key++,
        prefix,
        suffix: "",
        pattern: pattern || safePattern(prefix),
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    var value = char || tryConsume("ESCAPED_CHAR");
    if (value) {
      path += value;
      continue;
    }
    if (path) {
      result.push(path);
      path = "";
    }
    var open = tryConsume("OPEN");
    if (open) {
      var prefix = consumeText();
      var name_1 = tryConsume("NAME") || "";
      var pattern_1 = tryConsume("PATTERN") || "";
      var suffix = consumeText();
      mustConsume("CLOSE");
      result.push({
        name: name_1 || (pattern_1 ? key++ : ""),
        pattern: name_1 && !pattern_1 ? safePattern(prefix) : pattern_1,
        prefix,
        suffix,
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    mustConsume("END");
  }
  return result;
}
__name(parse, "parse");
__name2(parse, "parse");
function match(str, options) {
  var keys = [];
  var re = pathToRegexp(str, keys, options);
  return regexpToFunction(re, keys, options);
}
__name(match, "match");
__name2(match, "match");
function regexpToFunction(re, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.decode, decode = _a === void 0 ? function(x) {
    return x;
  } : _a;
  return function(pathname) {
    var m = re.exec(pathname);
    if (!m)
      return false;
    var path = m[0], index = m.index;
    var params = /* @__PURE__ */ Object.create(null);
    var _loop_1 = /* @__PURE__ */ __name2(function(i2) {
      if (m[i2] === void 0)
        return "continue";
      var key = keys[i2 - 1];
      if (key.modifier === "*" || key.modifier === "+") {
        params[key.name] = m[i2].split(key.prefix + key.suffix).map(function(value) {
          return decode(value, key);
        });
      } else {
        params[key.name] = decode(m[i2], key);
      }
    }, "_loop_1");
    for (var i = 1; i < m.length; i++) {
      _loop_1(i);
    }
    return { path, index, params };
  };
}
__name(regexpToFunction, "regexpToFunction");
__name2(regexpToFunction, "regexpToFunction");
function escapeString(str) {
  return str.replace(/([.+*?=^!:${}()[\]|/\\])/g, "\\$1");
}
__name(escapeString, "escapeString");
__name2(escapeString, "escapeString");
function flags(options) {
  return options && options.sensitive ? "" : "i";
}
__name(flags, "flags");
__name2(flags, "flags");
function regexpToRegexp(path, keys) {
  if (!keys)
    return path;
  var groupsRegex = /\((?:\?<(.*?)>)?(?!\?)/g;
  var index = 0;
  var execResult = groupsRegex.exec(path.source);
  while (execResult) {
    keys.push({
      // Use parenthesized substring match if available, index otherwise
      name: execResult[1] || index++,
      prefix: "",
      suffix: "",
      modifier: "",
      pattern: ""
    });
    execResult = groupsRegex.exec(path.source);
  }
  return path;
}
__name(regexpToRegexp, "regexpToRegexp");
__name2(regexpToRegexp, "regexpToRegexp");
function arrayToRegexp(paths, keys, options) {
  var parts = paths.map(function(path) {
    return pathToRegexp(path, keys, options).source;
  });
  return new RegExp("(?:".concat(parts.join("|"), ")"), flags(options));
}
__name(arrayToRegexp, "arrayToRegexp");
__name2(arrayToRegexp, "arrayToRegexp");
function stringToRegexp(path, keys, options) {
  return tokensToRegexp(parse(path, options), keys, options);
}
__name(stringToRegexp, "stringToRegexp");
__name2(stringToRegexp, "stringToRegexp");
function tokensToRegexp(tokens, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.strict, strict = _a === void 0 ? false : _a, _b = options.start, start = _b === void 0 ? true : _b, _c = options.end, end = _c === void 0 ? true : _c, _d = options.encode, encode = _d === void 0 ? function(x) {
    return x;
  } : _d, _e = options.delimiter, delimiter = _e === void 0 ? "/#?" : _e, _f = options.endsWith, endsWith = _f === void 0 ? "" : _f;
  var endsWithRe = "[".concat(escapeString(endsWith), "]|$");
  var delimiterRe = "[".concat(escapeString(delimiter), "]");
  var route = start ? "^" : "";
  for (var _i = 0, tokens_1 = tokens; _i < tokens_1.length; _i++) {
    var token = tokens_1[_i];
    if (typeof token === "string") {
      route += escapeString(encode(token));
    } else {
      var prefix = escapeString(encode(token.prefix));
      var suffix = escapeString(encode(token.suffix));
      if (token.pattern) {
        if (keys)
          keys.push(token);
        if (prefix || suffix) {
          if (token.modifier === "+" || token.modifier === "*") {
            var mod = token.modifier === "*" ? "?" : "";
            route += "(?:".concat(prefix, "((?:").concat(token.pattern, ")(?:").concat(suffix).concat(prefix, "(?:").concat(token.pattern, "))*)").concat(suffix, ")").concat(mod);
          } else {
            route += "(?:".concat(prefix, "(").concat(token.pattern, ")").concat(suffix, ")").concat(token.modifier);
          }
        } else {
          if (token.modifier === "+" || token.modifier === "*") {
            throw new TypeError('Can not repeat "'.concat(token.name, '" without a prefix and suffix'));
          }
          route += "(".concat(token.pattern, ")").concat(token.modifier);
        }
      } else {
        route += "(?:".concat(prefix).concat(suffix, ")").concat(token.modifier);
      }
    }
  }
  if (end) {
    if (!strict)
      route += "".concat(delimiterRe, "?");
    route += !options.endsWith ? "$" : "(?=".concat(endsWithRe, ")");
  } else {
    var endToken = tokens[tokens.length - 1];
    var isEndDelimited = typeof endToken === "string" ? delimiterRe.indexOf(endToken[endToken.length - 1]) > -1 : endToken === void 0;
    if (!strict) {
      route += "(?:".concat(delimiterRe, "(?=").concat(endsWithRe, "))?");
    }
    if (!isEndDelimited) {
      route += "(?=".concat(delimiterRe, "|").concat(endsWithRe, ")");
    }
  }
  return new RegExp(route, flags(options));
}
__name(tokensToRegexp, "tokensToRegexp");
__name2(tokensToRegexp, "tokensToRegexp");
function pathToRegexp(path, keys, options) {
  if (path instanceof RegExp)
    return regexpToRegexp(path, keys);
  if (Array.isArray(path))
    return arrayToRegexp(path, keys, options);
  return stringToRegexp(path, keys, options);
}
__name(pathToRegexp, "pathToRegexp");
__name2(pathToRegexp, "pathToRegexp");
var escapeRegex = /[.+?^${}()|[\]\\]/g;
function* executeRequest(request) {
  const requestPath = new URL(request.url).pathname;
  for (const route of [...routes].reverse()) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult) {
      for (const handler of route.middlewares.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: mountMatchResult.path
        };
      }
    }
  }
  for (const route of routes) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: true
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult && route.modules.length) {
      for (const handler of route.modules.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: matchResult.path
        };
      }
      break;
    }
  }
}
__name(executeRequest, "executeRequest");
__name2(executeRequest, "executeRequest");
var pages_template_worker_default = {
  async fetch(originalRequest, env, workerContext) {
    let request = originalRequest;
    const handlerIterator = executeRequest(request);
    let data = {};
    let isFailOpen = false;
    const next = /* @__PURE__ */ __name2(async (input, init) => {
      if (input !== void 0) {
        let url = input;
        if (typeof input === "string") {
          url = new URL(input, request.url).toString();
        }
        request = new Request(url, init);
      }
      const result = handlerIterator.next();
      if (result.done === false) {
        const { handler, params, path } = result.value;
        const context = {
          request: new Request(request.clone()),
          functionPath: path,
          next,
          params,
          get data() {
            return data;
          },
          set data(value) {
            if (typeof value !== "object" || value === null) {
              throw new Error("context.data must be an object");
            }
            data = value;
          },
          env,
          waitUntil: workerContext.waitUntil.bind(workerContext),
          passThroughOnException: () => {
            isFailOpen = true;
          }
        };
        const response = await handler(context);
        if (!(response instanceof Response)) {
          throw new Error("Your Pages function should return a Response");
        }
        return cloneResponse(response);
      } else if ("ASSETS") {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      } else {
        const response = await fetch(request);
        return cloneResponse(response);
      }
    }, "next");
    try {
      return await next();
    } catch (error) {
      if (isFailOpen) {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      }
      throw error;
    }
  }
};
var cloneResponse = /* @__PURE__ */ __name2((response) => (
  // https://fetch.spec.whatwg.org/#null-body-status
  new Response(
    [101, 204, 205, 304].includes(response.status) ? null : response.body,
    response
  )
), "cloneResponse");
var drainBody = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
__name2(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = pages_template_worker_default;
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
__name2(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
__name2(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");
__name2(__facade_invoke__, "__facade_invoke__");
var __Facade_ScheduledController__ = /* @__PURE__ */ __name(class {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof __Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
}, "__Facade_ScheduledController__");
__name2(__Facade_ScheduledController__, "__Facade_ScheduledController__");
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name2(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name2(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
__name2(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = (request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    };
    #dispatcher = (type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    };
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
__name2(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;

// ../../../tmp/claude-0/wr/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default2 = drainBody2;

// ../../../tmp/claude-0/wr/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError2(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError2(e.cause)
  };
}
__name(reduceError2, "reduceError");
var jsonError2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError2(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default2 = jsonError2;

// .wrangler/tmp/bundle-qJxERT/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__2 = [
  middleware_ensure_req_body_drained_default2,
  middleware_miniflare3_json_error_default2
];
var middleware_insertion_facade_default2 = middleware_loader_entry_default;

// ../../../tmp/claude-0/wr/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__2 = [];
function __facade_register__2(...args) {
  __facade_middleware__2.push(...args.flat());
}
__name(__facade_register__2, "__facade_register__");
function __facade_invokeChain__2(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__2(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__2, "__facade_invokeChain__");
function __facade_invoke__2(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__2(request, env, ctx, dispatch, [
    ...__facade_middleware__2,
    finalMiddleware
  ]);
}
__name(__facade_invoke__2, "__facade_invoke__");

// .wrangler/tmp/bundle-qJxERT/middleware-loader.entry.ts
var __Facade_ScheduledController__2 = class {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof __Facade_ScheduledController__2)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
__name(__Facade_ScheduledController__2, "__Facade_ScheduledController__");
function wrapExportedHandler2(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__2(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__2(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler2, "wrapExportedHandler");
function wrapWorkerEntrypoint2(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
  }
  return class extends klass {
    #fetchDispatcher = (request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    };
    #dispatcher = (type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__2(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    };
    fetch(request) {
      return __facade_invoke__2(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint2, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY2;
if (typeof middleware_insertion_facade_default2 === "object") {
  WRAPPED_ENTRY2 = wrapExportedHandler2(middleware_insertion_facade_default2);
} else if (typeof middleware_insertion_facade_default2 === "function") {
  WRAPPED_ENTRY2 = wrapWorkerEntrypoint2(middleware_insertion_facade_default2);
}
var middleware_loader_entry_default2 = WRAPPED_ENTRY2;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__2 as __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default2 as default
};
//# sourceMappingURL=functionsWorker-0.3927231808223879.js.map
