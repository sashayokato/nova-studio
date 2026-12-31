import { timingSafeEqual } from "node:crypto";

export const roles = [
  "Пользователь", "Помощник", "Модератор", "Старший модератор", "Администратор",
  "Старший администратор", "Главный администратор", "Зам. спец. администратора",
  "Специальный администратор", "Заместитель", "Создатель", "Владелец"
];
export const readEnv = key => globalThis.Netlify?.env?.get(key) ?? process.env[key] ?? "";

// Permanent cross-chat owner identity for the NOVA VK bot.
export const NOVA_VK_OWNER_ID = 1109325000;
export const getBotStore = async () => (await import("@netlify/blobs")).getStore({
  name: "nova-studio-data", consistency: "strong"
});
export const isId = value => ["number", "string"].includes(typeof value)
  && /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value));
export const sameSecret = (input, expected) => {
  if (!expected || typeof input !== "string") return false;
  const a = Buffer.from(input), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};
class OwnerSet extends Set {
  has(id) { return Number(id) === NOVA_VK_OWNER_ID || super.has(id); }
}

export function config(env = readEnv) {
  const value = key => (env(key) || "").trim();
  const group = value("VK_GROUP_ID");
  const ownerList = value("NOVA_OWNER_IDS").split(",").map(x => x.trim());
  const owners = new OwnerSet(ownerList.every(isId) ? ownerList.map(Number) : []);
  return {
    group: isId(group) ? Number(group) : null, owners,
    secret: value("VK_CALLBACK_SECRET"), code: value("VK_CONFIRMATION_CODE"),
    token: value("VK_GROUP_TOKEN")
  };
}

export function asRole(user, owners) {
  if (owners.has(user.id)) return roles.at(-1);
  // A stale saved role must never grant owner privileges.
  return roles.includes(user.role) && user.role !== roles.at(-1) ? user.role : roles[0];
}
export function chatRole(state, peer, id, cfg) {
  id = Number(id);
  if (cfg.owners.has(id)) return roles.at(-1);
  const global = asRole(state.users[id] || {id}, cfg.owners);
  const room = state.chats?.[peer];
  if (!room) return global;
  const local = room.roles?.[id];
  const rank = Math.max(roles.indexOf(global), local === roles.at(-1) ? 0 : roles.indexOf(local));
  return room.suspended?.[id] && rank <= 6 ? roles[0] : roles[rank];
}

export function member(state, id, now) {
  return state.users[id] ??= {
    id, role: roles[0], coins: 100, xp: 0, messages: 0, warns: 0,
    lastDaily: null, joinedAt: new Date(now).toISOString()
  };
}
export function stats(state) {
  const users = Object.values(state.users);
  return {
    users: users.length, messages: users.reduce((n, u) => n + u.messages, 0),
    warns: users.reduce((n, u) => n + u.warns, 0)
  };
}
export function audit(state, type, by, target, details, now) {
  state.audit.push({ type, by, target, details, at: new Date(now).toISOString() });
  if (state.audit.length > 500) state.audit.shift();
}

// Version 1 stored one blob per user. Load once without touching the old keys.
// The first successful conditional write publishes the migration and its event together.
async function legacyState(store, group, forWrite) {
  const state = { version: 2, users: {}, games: {}, receipts: {}, audit: [], activity: {} };
  const { blobs } = await store.list({ prefix: "nova/users/" });
  if (!blobs.length) return state;
  // The old layout had no group ID. Never reuse that data for a second group.
  const marker = "nova/v2/legacy-group";
  if (forWrite) await store.setJSON(marker, {group}, {onlyIfNew:true});
  const origin = await store.get(marker, {type:"json"});
  if (origin && origin.group !== group) return state;
  if (forWrite && !origin) throw new Error("Cannot verify legacy group");
  for (let i = 0; i < blobs.length; i += 16) {
    await Promise.all(blobs.slice(i, i + 16).map(async ({ key }) => {
      const id = key.slice("nova/users/".length);
      if (!isId(id)) return;
      const data = await store.get(key, { type: "json" });
      if (!data) return;
      const user = member(state, Number(id), Date.now());
      for (const field of ["coins", "xp", "messages", "warns"]) {
        const val = data[field] ?? user[field];
        if (!Number.isSafeInteger(val) || val < 0) throw new Error("Invalid legacy profile");
        user[field] = val;
      }
      user.role = data.role || roles[0];
      user.joinedAt = data.joinedAt || user.joinedAt;
      user.lastDaily = data.lastDaily || null;
    }));
  }
  return state;
}
const stateKey = group => `nova/v2/${group}/state`;
async function snapshot(store, group, forWrite = false) {
  if (!isId(group)) throw new Error("Missing group");
  const saved = await store.getWithMetadata(stateKey(group), { type: "json" });
  if (!saved) return { data: await legacyState(store, group, forWrite) };
  if (!saved.etag || saved.data?.version !== 2) throw new Error("Unrecognized bot state");
  return saved;
}
export async function readState(store, group) {
  return (await snapshot(store, group)).data;
}

// One atomic value for this small community. Never send messages or perform
// external side effects inside change(), because a conflicting write retries it.
export async function transact(store, group, change) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const { data, etag } = await snapshot(store, group, true);
    const now = Date.now();
    for (const [k, item] of Object.entries(data.receipts)) {
      if (item.until <= now) delete data.receipts[k];
    }
    for (const [k, game] of Object.entries(data.games)) {
      if (game.expires <= now) delete data.games[k];
    }
    const result = change(data, now);
    if (result?.skip) return result;
    const condition = etag ? { onlyIfMatch: etag } : { onlyIfNew: true };
    const write = await store.setJSON(stateKey(group), data, condition);
    if (write.modified) return result;
    await new Promise(resolve => setTimeout(resolve, 5 + Math.random() * 12 * (attempt + 1)));
  }
  throw new Error("Concurrent bot update");
}
export const receiptExpiry = now => now + 48 * 3600_000;
