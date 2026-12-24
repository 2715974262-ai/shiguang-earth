import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { Buffer } from "node:buffer";

const archiveLimit = 16 * 1024 * 1024;
const d1ArchiveLimit = 1_500_000;
const d1PhotoLimit = 750_000;
const photoLimitR2 = 30 * 1024 * 1024;
const photoLimitKv = 24 * 1024 * 1024;
const idPattern = /^[a-z0-9_-]{3,32}$/;
const photoPattern = /^travel-photo:[A-Za-z0-9_-]{3,120}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const demoPhotos = new Set([
  "demo-photos/kyoto-arashiyama.webp",
  "demo-photos/kyoto-inari.webp",
  "demo-photos/paris-eiffel.webp",
  "demo-photos/paris-seine.webp",
  "demo-photos/shanghai-bund.jpg"
]);
const photoTypes = new Set([
  "image/jpeg", "image/png", "image/gif", "image/webp", "image/avif",
  "image/bmp", "image/tiff", "image/heic", "image/heif", "image/x-ms-bmp"
]);
const noCache = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const emptySalt = "00000000000000000000000000000000";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const digestToken = value => createHash("sha256").update(value).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const salt = () => randomBytes(16).toString("hex");
const textEncoder = new TextEncoder();

async function pbkdf2Digest(password, saltValue) {
  const key = await crypto.subtle.importKey("raw", textEncoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: textEncoder.encode(saltValue), iterations: 60000, hash: "SHA-256" },
    key,
    512
  );
  return Buffer.from(bits);
}

async function hashPassword(password, saltValue) {
  return "pbkdf2$" + (await pbkdf2Digest(password, saltValue)).toString("hex");
}

async function verifyPassword(password, saltValue, storedDigest) {
  if (!storedDigest) {
    await pbkdf2Digest(password, emptySalt);
    return false;
  }
  if (storedDigest.startsWith("pbkdf2$")) {
    const expected = Buffer.from(storedDigest.slice(7), "hex");
    const actual = await pbkdf2Digest(password, saltValue);
    return expected.length === actual.length && timingSafeEqual(actual, expected);
  }
  const expected = Buffer.from(storedDigest, "hex");
  const actual = await new Promise((resolve, reject) => {
    scrypt(password, saltValue, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, value) => error ? reject(error) : resolve(value));
  });
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

const changeCount = result => result.meta.changes;
const normalizeId = value => typeof value === "string" ? value.trim().toLowerCase() : "";
const photosOf = archive => new Set((archive?.records || []).flatMap(record => (record.images || []).filter(ref => photoPattern.test(ref))));
const photoKey = (id, ref) => "photos/" + id + "/" + ref;
const json = (data, status = 200) => Response.json(data, { status, headers: noCache });

function checkPassword(value) {
  if (typeof value !== "string" || value.length < 8 || value.length > 128) {
    throw new HttpError(400, "密码需为 8–128 个字符。");
  }
}

function checkId(id) {
  if (!idPattern.test(id)) throw new HttpError(400, "账号需为 3–32 位字母、数字、下划线或短横线。");
}

async function readBytes(request, limit) {
  if (Number(request.headers.get("Content-Length")) > limit) throw new HttpError(413, "上传内容超过大小限制。");
  if (!request.body) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  const reader = request.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new HttpError(413, "上传内容超过大小限制。");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

async function readJson(request, limit) {
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    throw new HttpError(415, "请求需要 JSON 格式。");
  }
  const bytes = await readBytes(request, limit);
  try {
    const value = JSON.parse(bytes.toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw Error();
    return value;
  } catch {
    throw new HttpError(400, "无法识别请求内容。");
  }
}

function validateArchive(archive) {
  if (!Array.isArray(archive?.records) || archive.records.length > 20_000 || !["zh", "en"].includes(archive.language)) {
    throw new HttpError(400, "旅行存档格式不正确。");
  }
  const ids = new Set();
  for (const record of archive.records) {
    if (!record || typeof record.id !== "string" || !record.id || record.id.length > 180 || ids.has(record.id) ||
        typeof record.name !== "string" || typeof record.date !== "string" ||
        ![record.lat, record.lng].every(value => Number.isFinite(Number(value))) ||
        Math.abs(Number(record.lat)) > 90 || Math.abs(Number(record.lng)) > 180 ||
        (record.rating && (!Number.isInteger(+record.rating) || +record.rating < 0 || +record.rating > 5)) ||
        (record.status != null && !["visited", "wishlist"].includes(record.status)) ||
        (record.images != null && (!Array.isArray(record.images) || !record.images.every(ref => typeof ref === "string" &&
          (photoPattern.test(ref) || demoPhotos.has(ref) || /^https?:\/\//i.test(ref) || /^data:image\/(?:jpeg|png|gif|webp|avif|bmp|tiff|heif|heic);base64,/i.test(ref)))))) {
      throw new HttpError(400, "旅行存档包含无法识别的记录。");
    }
    ids.add(record.id);
  }
}

async function limitAuth(db, rateKey) {
  const minute = Math.floor(Date.now() / 60_000);
  const result = await db.prepare(
    "INSERT INTO login_budget(owner,minute,count) VALUES(?,?,1) ON CONFLICT(owner) DO UPDATE SET " +
    "count=CASE WHEN minute=excluded.minute THEN count+1 ELSE 1 END,minute=excluded.minute RETURNING count"
  ).bind(rateKey, minute).first();
  if (result.count > 16) throw new HttpError(429, "操作过于频繁，请稍后重试。");
}

async function authorize(request, db) {
  const key = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!key) throw new HttpError(401, "登录已过期，请重新登录。");
  const hashed = digestToken(key);
  const account = await db.prepare(
    "SELECT a.id,a.salt,a.digest FROM sessions s JOIN accounts a ON a.id=s.account " +
    "WHERE s.token=? AND s.expires>?"
  ).bind(hashed, Date.now()).first();
  if (!account) throw new HttpError(401, "登录已过期，请重新登录。");
  return { ...account, session: hashed };
}

async function login(request, db, rateKey, register) {
  await limitAuth(db, rateKey);
  const body = await readJson(request, 4096);
  const id = normalizeId(body.id);
  checkId(id);
  checkPassword(body.password);
  let account;
  if (register) {
    const saltValue = salt();
    const digest = await hashPassword(body.password, saltValue);
    const result = await db.prepare("INSERT OR IGNORE INTO accounts(id,salt,digest) VALUES(?,?,?)")
      .bind(id, saltValue, digest).run();
    if (!changeCount(result)) throw new HttpError(409, "此账号已注册，请直接登录。");
    account = { salt: saltValue, digest };
  } else {
    account = await db.prepare("SELECT salt,digest FROM accounts WHERE id=?").bind(id).first();
    const valid = await verifyPassword(body.password, account?.salt ?? emptySalt, account?.digest ?? null);
    if (!account || !valid) {
      throw new HttpError(401, "账号或密码不正确。");
    }
  }
  const issued = token();
  const result = await db.prepare(
    "INSERT INTO sessions(token,account,expires) SELECT ?,id,? FROM accounts WHERE id=? AND salt=?"
  ).bind(digestToken(issued), Date.now() + 7 * 86400000, id, account.salt).run();
  if (!changeCount(result)) throw new HttpError(401, "账号或密码不正确。");
  return json({ id, token: issued });
}

async function changePassword(request, db, account, rateKey) {
  await limitAuth(db, rateKey);
  const { currentPassword, newPassword } = await readJson(request, 4096);
  checkPassword(newPassword);
  if (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 128) {
    throw new HttpError(400, "当前密码不正确。");
  }
  const valid = await verifyPassword(currentPassword, account.salt, account.digest);
  if (!valid) throw new HttpError(400, "当前密码不正确。");
  if (currentPassword === newPassword) throw new HttpError(400, "新密码需要与当前密码不同。");
  const nextSalt = salt();
  const nextDigest = await hashPassword(newPassword, nextSalt);
  const [updated] = await db.batch([
    db.prepare("UPDATE accounts SET salt=?,digest=? WHERE id=? AND salt=? " +
      "AND EXISTS (SELECT 1 FROM sessions WHERE token=? AND expires>?)")
      .bind(nextSalt, nextDigest, account.id, account.salt, account.session, Date.now()),
    db.prepare("DELETE FROM sessions WHERE account=? AND token<>? AND EXISTS (SELECT 1 FROM accounts WHERE id=? AND salt=?)")
      .bind(account.id, account.session, account.id, nextSalt)
  ]);
  if (!changeCount(updated)) throw new HttpError(409, "账号已在其他窗口更新，请重新登录后再试。");
  return json({});
}

async function currentArchive(env, id) {
  const select = env.DB.prepare("SELECT version,archive_key FROM accounts WHERE id=?").bind(id);
  let row = await select.first();
  if (!row) throw new HttpError(404, "没有这个账号。");
  for (let retry = 0; retry < 2; retry++) {
    if (!row.archive_key) return { version: row.version, key: null, archive: null };
    if (env.BUCKET) {
      const object = await env.BUCKET.get(row.archive_key);
      if (object) return { version: row.version, key: row.archive_key, archive: await object.json() };
    } else {
      const stored = await env.DB.prepare("SELECT content FROM archives WHERE key=? AND account=?")
        .bind(row.archive_key, id).first();
      if (stored) {
        if (stored.content != null) {
          return { version: row.version, key: row.archive_key, archive: JSON.parse(stored.content) };
        }
        if (env.STORAGE) {
          const kvData = await env.STORAGE.get(row.archive_key, "json");
          if (kvData) return { version: row.version, key: row.archive_key, archive: kvData };
        }
      }
    }
    row = await select.first();
  }
  throw new HttpError(503, "暂时无法读取存档，请重试。");
}

function archiveSummary(id, version, archive) {
  return {
    id, version, records: archive?.records.length || 0,
    photos: archive?.records.reduce((sum, record) => sum + (record.images?.length || 0), 0) || 0
  };
}

async function verifyPhotoRefs(env, id, archive, current) {
  const existing = photosOf(current);
  const required = [...photosOf(archive)].filter(ref => !existing.has(ref));
  if (!required.length) return;
  if (env.BUCKET) {
    for (let offset = 0; offset < required.length; offset += 10) {
      const results = await Promise.all(required.slice(offset, offset + 10).map(ref => env.BUCKET.head(photoKey(id, ref))));
      if (results.some(object => !object)) throw new HttpError(409, "有照片尚未完成上传。");
    }
    return;
  }
  for (let offset = 0; offset < required.length; offset += 50) {
    const batch = required.slice(offset, offset + 50);
    const placeholders = batch.map(() => "?").join(",");
    const result = await env.DB.prepare(
      `SELECT ref FROM photos WHERE account=? AND ref IN (${placeholders})`
    ).bind(id, ...batch).all();
    if ((result.results?.length || 0) !== batch.length) throw new HttpError(409, "有照片尚未完成上传。");
  }
}

async function deleteArchiveData(env, key) {
  if (env.BUCKET) {
    await env.BUCKET.delete(key);
    return;
  }
  const row = await env.DB.prepare("SELECT content FROM archives WHERE key=?").bind(key).first();
  await env.DB.prepare("DELETE FROM archives WHERE key=?").bind(key).run();
  if (row && row.content === null && env.STORAGE) {
    await env.STORAGE.delete(key);
  }
}

async function writeArchive(request, env, ctx, account) {
  const { version, archive } = await readJson(request, archiveLimit);
  validateArchive(archive);
  const current = await currentArchive(env, account.id);
  if (version !== current.version) throw new HttpError(409, "存档已在另一个窗口更新。");
  await verifyPhotoRefs(env, account.id, archive, current.archive);
  const nextKey = "archives/" + account.id + "/" + randomUUID();
  const serialized = JSON.stringify(archive);
  if (env.BUCKET) {
    await env.BUCKET.put(nextKey, serialized);
  } else if (serialized.length <= d1ArchiveLimit) {
    await env.DB.prepare("INSERT INTO archives(key,account,content) VALUES(?,?,?)")
      .bind(nextKey, account.id, serialized).run();
  } else {
    if (!env.STORAGE) throw new HttpError(503, "存档存储服务未就绪。");
    await env.STORAGE.put(nextKey, serialized);
    await env.DB.prepare("INSERT INTO archives(key,account,content) VALUES(?,?,NULL)")
      .bind(nextKey, account.id).run();
  }
  const result = await env.DB.prepare(
    "UPDATE accounts SET version=version+1,archive_key=? WHERE id=? AND version=? " +
    "AND EXISTS (SELECT 1 FROM sessions WHERE token=? AND expires>?)"
  ).bind(nextKey, account.id, version, account.session, Date.now()).run();
  if (!changeCount(result)) {
    ctx.waitUntil(deleteArchiveData(env, nextKey));
    throw new HttpError(409, "存档已在另一个窗口更新，请重试。");
  }
  if (current.key) ctx.waitUntil(deleteArchiveData(env, current.key));
  return json({ version: version + 1, archive });
}

async function putPhoto(request, env, id, ref) {
  if (request.headers.get("Content-Type") !== "application/octet-stream") throw new HttpError(415, "照片格式不正确。");
  let name;
  try { name = decodeURIComponent(request.headers.get("X-Photo-Name") || "").trim().slice(0, 180); } catch {}
  const submittedType = request.headers.get("X-Photo-Type");
  const type = photoTypes.has(submittedType) ? submittedType : "application/octet-stream";
  const limit = env.BUCKET ? photoLimitR2 : photoLimitKv;
  const body = await readBytes(request, limit);
  if (!body.byteLength) throw new HttpError(400, "照片是空的。");
  const photoName = name || "旅行照片";
  if (env.BUCKET) {
    await env.BUCKET.put(photoKey(id, ref), body, {
      onlyIf: { etagDoesNotMatch: "*" }, customMetadata: { name: photoName, type }
    });
    return json({});
  }
  const exists = await env.DB.prepare("SELECT 1 AS ok FROM photos WHERE account=? AND ref=?").bind(id, ref).first();
  if (exists) return json({});
  if (body.byteLength <= d1PhotoLimit) {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO photos(account,ref,name,type,size,data) VALUES(?,?,?,?,?,?)"
    ).bind(id, ref, photoName, type, body.byteLength, body.toString("base64")).run();
    return json({});
  }
  if (!env.STORAGE) throw new HttpError(503, "照片存储服务未就绪。");
  await env.STORAGE.put(photoKey(id, ref), body, { metadata: { name: photoName, type } });
  await env.DB.prepare(
    "INSERT OR IGNORE INTO photos(account,ref,name,type,size,data) VALUES(?,?,?,?,?,NULL)"
  ).bind(id, ref, photoName, type, body.byteLength).run();
  return json({});
}

async function getPhoto(env, id, ref) {
  const current = await currentArchive(env, id);
  if (!photosOf(current.archive).has(ref)) throw new HttpError(404, "账号中没有这张照片。");
  if (env.BUCKET) {
    const file = await env.BUCKET.get(photoKey(id, ref));
    if (!file) throw new HttpError(404, "账号中没有这张照片。");
    return new Response(file.body, {
      headers: {
        ...noCache, "Content-Type": "application/octet-stream",
        "Content-Length": String(file.size),
        "X-Photo-Name": encodeURIComponent(file.customMetadata?.name || "旅行照片"),
        "X-Photo-Type": file.customMetadata?.type || "application/octet-stream"
      }
    });
  }
  const meta = await env.DB.prepare("SELECT name,type,size,data FROM photos WHERE account=? AND ref=?")
    .bind(id, ref).first();
  if (!meta) throw new HttpError(404, "账号中没有这张照片。");
  const headers = {
    ...noCache, "Content-Type": "application/octet-stream",
    "Content-Length": String(meta.size),
    "X-Photo-Name": encodeURIComponent(meta.name || "旅行照片"),
    "X-Photo-Type": meta.type || "application/octet-stream"
  };
  if (meta.data != null) {
    return new Response(Buffer.from(meta.data, "base64"), { headers });
  }
  if (!env.STORAGE) throw new HttpError(503, "照片存储服务未就绪。");
  const stream = await env.STORAGE.get(photoKey(id, ref), "stream");
  if (!stream) throw new HttpError(404, "账号中没有这张照片。");
  return new Response(stream, { headers });
}

async function migration(request, env, url, ctx) {
  const supplied = request.headers.get("X-Travel-Import-Key") || "";
  if (!env.TRAVEL_IMPORT_KEY || !tokenPattern.test(supplied) ||
      !timingSafeEqual(Buffer.from(digestToken(supplied)), Buffer.from(digestToken(env.TRAVEL_IMPORT_KEY)))) {
    throw new HttpError(403, "迁移请求未获授权。");
  }
  const completed = await env.DB.prepare("SELECT account FROM migration_state WHERE id=1").first();
  if (request.method === "GET" && url.pathname === "/api/migration") {
    if (!completed) return json({ migrated: false });
    const { version, archive } = await currentArchive(env, completed.account);
    await verifyPhotoRefs(env, completed.account, archive, null);
    return json({ migrated: true, ...archiveSummary(completed.account, version, archive) });
  }
  if (completed) throw new HttpError(409, "账号已完成迁移。");

  const photoPath = /^\/api\/migration\/photos\/([a-z0-9_-]{3,32})\/(travel-photo:[A-Za-z0-9_-]{3,120})$/.exec(url.pathname);
  if (request.method === "PUT" && photoPath) return putPhoto(request, env, photoPath[1], photoPath[2]);
  if (request.method !== "POST" || url.pathname !== "/api/migration") throw new HttpError(404, "找不到这项迁移操作。");
  const { id, salt: sourceSalt, digest, version, archive } = await readJson(request, archiveLimit);
  checkId(normalizeId(id));
  if (id !== normalizeId(id) || !/^[a-f0-9]{32}$/.test(sourceSalt) || !/^[a-f0-9]{128}$/.test(digest) ||
      !Number.isSafeInteger(version) || version < 1) throw new HttpError(400, "本机账号格式不正确。");
  validateArchive(archive);
  await verifyPhotoRefs(env, id, archive, null);
  const key = "archives/" + id + "/" + randomUUID();
  const serialized = JSON.stringify(archive);
  if (env.BUCKET) {
    await env.BUCKET.put(key, serialized);
  } else if (serialized.length <= d1ArchiveLimit) {
    await env.DB.prepare("INSERT INTO archives(key,account,content) VALUES(?,?,?)").bind(key, id, serialized).run();
  } else if (env.STORAGE) {
    await env.STORAGE.put(key, serialized);
    await env.DB.prepare("INSERT INTO archives(key,account,content) VALUES(?,?,NULL)").bind(key, id).run();
  }
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO accounts(id,salt,digest,version,archive_key) VALUES(?,?,?,?,?)")
        .bind(id, sourceSalt, digest, version, key),
      env.DB.prepare("INSERT INTO migration_state(id,account) VALUES(1,?)").bind(id)
    ]);
  } catch (error) {
    ctx.waitUntil(deleteArchiveData(env, key));
    throw error;
  }
  return json({ migrated: true, ...archiveSummary(id, version, archive) }, 201);
}

async function api(request, env, ctx, url) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) throw new HttpError(403, "请在拾光地球站点内操作。");
  const route = url.pathname;
  const method = request.method;
  const rateKey = request.headers.get("CF-Connecting-IP") || "global";
  if (route === "/api/identity" && method === "GET") return json({ authenticated: true });
  if (route === "/api/status" && method === "GET") {
    await env.DB.prepare("SELECT 1 AS ready FROM accounts LIMIT 1").all();
    return json({ service: "travel-account", storage: Boolean(env.BUCKET || env.STORAGE) });
  }
  if (route === "/api/migration" || route.startsWith("/api/migration/")) return migration(request, env, url, ctx);
  if ((route === "/api/login" || route === "/api/register") && method === "POST") {
    return login(request, env.DB, rateKey, route.endsWith("register"));
  }
  const account = await authorize(request, env.DB);
  if (route === "/api/password" && method === "POST") return changePassword(request, env.DB, account, rateKey);
  if (route === "/api/logout" && method === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE token=?").bind(account.session).run();
    return json({});
  }
  if (route === "/api/archive") {
    if (method === "PUT") return writeArchive(request, env, ctx, account);
    if (method === "GET") {
      const { version, archive } = await currentArchive(env, account.id);
      return json({ id: account.id, version, archive });
    }
  }
  const ref = route.startsWith("/api/photos/") && route.slice("/api/photos/".length);
  if (ref && photoPattern.test(ref)) {
    if (method === "PUT") return putPhoto(request, env, account.id, ref);
    if (method === "GET") return getPhoto(env, account.id, ref);
  }
  throw new HttpError(404, "找不到此操作。");
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/")) return await api(request, env, ctx, url);
      if (env.ASSETS) return await env.ASSETS.fetch(request);
      throw new HttpError(404, "找不到这个页面。");
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error(JSON.stringify({
        message: "travel_site_request_failed",
        path: url.pathname,
        name: error?.name || "Error",
        error: error?.message || String(error)
      }));
      return json({ error: "服务暂时不可用，请稍后重试。" }, 500);
    }
  }
};
