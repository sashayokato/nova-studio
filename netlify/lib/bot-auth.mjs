import { createHash, randomBytes } from "node:crypto";
import { isId, sameSecret } from "./bot-state.mjs";

const COOKIE = "__Host-nova-session";
const LOGIN_MS = 5 * 60_000, SESSION_MS = 60 * 60_000;
const cookie = token => `${COOKIE}=${token}; Path=/; Max-Age=${token ? SESSION_MS / 1000 : 0}; HttpOnly; Secure; SameSite=Strict`;
const authorized = (cfg, actor) => isId(cfg?.group) && isId(actor) && cfg.owners?.has(Number(actor));
const keyFor = (cfg, actor, kind) => `nova/auth/v1/${cfg.group}/${actor}/${kind}`;
const digest = (key, token) => createHash("sha256").update(key).update("\0").update(token).digest("hex");
const validTime = now => Number.isSafeInteger(now) && now >= 0 && Number.isSafeInteger(now + SESSION_MS);

function mint(actor) {
  // The final eight bytes select the owner's bounded slot. They grant no authority.
  const bytes = randomBytes(32);
  bytes.writeBigUInt64BE(BigInt(actor), 24);
  return bytes.toString("base64url");
}

function readCookie(req) {
  const header = req?.headers?.get?.("cookie") ?? "";
  const matches = header.split(";").map(item => item.trim()).filter(item => item.startsWith(COOKIE + "="));
  return matches.length === 1 ? matches[0].slice(COOKIE.length + 1) : null;
}

async function verify(store, cfg, kind, token, now) {
  if (!validTime(now) || typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const bytes = Buffer.from(token, "base64url");
  if (bytes.toString("base64url") !== token) return null;
  const actor = Number(bytes.readBigUInt64BE(24));
  if (!authorized(cfg, actor)) return null;
  const key = keyFor(cfg, actor, kind);
  const entry = await store.getWithMetadata(key, { type:"json" });
  const { hash, expires } = entry?.data ?? {};
  const ttl = kind === "login" ? LOGIN_MS : SESSION_MS;
  if (!entry?.etag || !Number.isSafeInteger(expires) || expires <= now || expires > now + ttl ||
      typeof hash !== "string" || !sameSecret(hash, digest(key, token))) return null;
  return { actor, key, etag:entry.etag };
}

// A tombstone, not an unconditional delete, preserves any concurrent replacement.
const consume = (store, slot) => store.setJSON(slot.key, { expires:0 }, { onlyIfMatch:slot.etag });

export async function issueLogin(store, cfg, actor, now = Date.now()) {
  if (!authorized(cfg, actor) || !validTime(now)) return null;
  const key = keyFor(cfg, actor, "login");
  const code = mint(actor);
  const write = await store.setJSON(key, { hash:digest(key, code), expires:now + LOGIN_MS });
  return write?.modified ? { code } : null;
}

export async function exchangeLogin(store, cfg, code, now = Date.now()) {
  const login = await verify(store, cfg, "login", code, now);
  if (!login) return null;
  const { actor } = login;
  const key = keyFor(cfg, actor, "session");
  // An older redemption must never overwrite a newer browser session.
  const previous = await store.getWithMetadata(key, { type:"json" });
  if (previous && !previous.etag) return null;
  if (!(await consume(store, login))?.modified) return null;
  const token = mint(actor);
  const write = await store.setJSON(key, { hash:digest(key, token), expires:now + SESSION_MS },
    previous ? { onlyIfMatch:previous.etag } : { onlyIfNew:true });
  return write?.modified ? { actor, cookie:cookie(token) } : null;
}

export async function sessionOwner(store, cfg, req, now = Date.now()) {
  const slot = await verify(store, cfg, "session", readCookie(req), now);
  return slot?.actor ?? null;
}

export async function signOut(store, cfg, req, now = Date.now()) {
  const slot = await verify(store, cfg, "session", readCookie(req), now);
  if (slot) await consume(store, slot);
  return cookie("");
}
