import release from "../../.netlify/nova-release.mjs";
import { config as credentials, getBotStore, isId, readEnv, sameSecret } from "../lib/bot-state.mjs";

const address = "https://novastudion.netlify.app/.netlify/functions/vk-callback";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const enabled = flag => [true,1,"1"].includes(flag);
const serverId = id => isId(id) || id === 0 || id === "0";
const validStatus = status => ["ok","wait","failed","unconfigured"].includes(status);

// No request handler, no user-supplied method, URL or group. Diagnostics contain
// only enumerated states and the public wall permalink, never a VK response.
function client(fetch, token) {
  return async (method, fields) => {
    try {
      const req = await fetch("https://api.vk.com/method/" + method, {
        method:"POST", redirect:"error", signal:AbortSignal.timeout(4200),
        body:new URLSearchParams({...fields, access_token:token, v:"5.199"})
      });
      if (!req.ok) return {error:"HTTP_" + req.status};
      const json = await req.json();
      const code = json?.error?.error_code;
      if (code || json?.response == null) return {error:isId(code) ? "VK_" + Number(code) : "FORMAT"};
      return {data:json.response};
    } catch { return {error:"NETWORK"}; }
  };
}

async function configureCallback(call, cfg, result, setup) {
  const list = async () => {
    const {data,error} = await call("getCallbackServers");
    if (error) return {error};
    if (!Array.isArray(data?.items) || Number(data.count) !== data.items.length ||
        data.items.some(row => typeof row?.url !== "string" || !serverId(row.id))) {
      return {error:"SERVER_LIST"};
    }
    const matches = data.items.filter(row => row.url === address);
    if (matches.length > 1) return {error:"DUPLICATE_URL"};
    if (!matches.length && data.items.some(row => row.url.startsWith(address))) return {error:"CHECK_URL"};
    return {server:matches[0]};
  };
  const initial = await list();
  if (initial.error) { result.callback = initial.error; return; }
  let server = initial.server;
  const status = () => !server ? "absent" : validStatus(server.status) ? server.status : "unverified";
  result.callback = status();
  const keyState = () => typeof server?.secret_key !== "string" ? "unverified" :
    sameSecret(server.secret_key, cfg.secret) ? "match" : "check";
  const confirm = await call("getCallbackConfirmationCode");
  result.confirmation = confirm.error ?? (sameSecret(confirm.data?.code, cfg.code) ? "match" : "check");
  const params = {url:address, secret_key:cfg.secret};
  if (setup && result.confirmation === "match" && cfg.secret.length <= 50 &&
      (!server || ["failed","unconfigured"].includes(server.status))) {
    const change = server
      ? await call("editCallbackServer", {...params,server_id:server.id,title:server.title || "NOVA BOT"})
      : await call("addCallbackServer", {...params,title:"NOVA BOT"});
    if (change.error) { result.registration = change.error; return; }
    const id = server?.id ?? change.data?.server_id;
    if (!serverId(id)) { result.registration = "NO_ID"; return; }
    result.registration = server ? "updated" : "added";
    await delay(550);
    const verified = await list();
    if (verified.error || String(verified.server?.id) !== String(id)) {
      result.callback = verified.error ?? "not_verified";
      if (server) return;
      // Newly created server IDs may become visible in the list slightly later.
      server = {id};
    } else {
      server = verified.server;
      result.callback = status();
    }
  }
  if (!server) return;
  result.secret = keyState();
  const server_id = server.id;
  const settings = await call("getCallbackSettings", {server_id});
  const rawEvents = settings.data?.events;
  const events = result.registration === "added" && Array.isArray(rawEvents) && !rawEvents.length
    ? {} : rawEvents;
  if (settings.error || !events || typeof events !== "object" || Array.isArray(events)) {
    result.incoming = settings.error ?? "UNKNOWN_EVENTS";
    return;
  }
  if (enabled(events.message_new)) { result.incoming = "on"; return; }
  result.incoming = "off";
  if (!setup || (status() !== "ok" && result.registration !== "added") || keyState() === "check") return;
  // VK replaces the flag set, so keep every previously enabled event and its API version.
  const api_version = settings.data.api_version || (result.registration === "added" ? "5.199" : "");
  const flags = {};
  if (!/^5\.\d{1,3}$/.test(api_version)) { result.incoming = "CHECK_VERSION"; return; }
  for (const [name,val] of Object.entries(events)) {
    if (!/^[a-z][a-z0-9_]+$/.test(name) ||
        ["access_token","group_id","server_id","api_version"].includes(name) ||
        ![0,1,"0","1",true,false].includes(val)) { result.incoming = "CHECK_EVENTS"; return; }
    if (enabled(val)) flags[name] = 1;
  }
  const saved = await call("setCallbackSettings", {...flags,api_version,server_id,message_new:1});
  if (saved.error || !enabled(saved.data)) { result.incoming = saved.error ?? "not_saved"; return; }
  const check = await call("getCallbackSettings", {server_id});
  result.incoming = enabled(check.data?.events?.message_new) ? "on" : check.error ?? "not_verified";
}

async function verifyWall(db, id, vk, result) {
  const history = (await db.get("nova/releases/" + id + "/wall-v1",{type:"json"}))?.history;
  const last = Object.values(history ?? {}).reverse().find(p => p.status === "posted" && isId(p.postId));
  if (!last) { result.wall = "no_receipt"; return; }
  const posts = "-" + id + "_" + last.postId;
  result.link = "https://vk.ru/wall" + posts;
  const {data,error} = await vk("wall.getById", {posts});
  if (error) { result.wall = error; return; }
  const items = data?.items ?? data;
  if (!Array.isArray(items)) { result.wall = "unknown"; return; }
  const post = items.find(row => Number(row?.owner_id) === -Number(id) && Number(row.id) === Number(last.postId));
  if (!post || enabled(post.is_deleted)) { result.wall = "not_found"; return; }
  result.wall = ["post","suggest","postpone"].includes(post.post_type) ? post.post_type : "unverified";
}

export async function connect(event, {manifest=release, store, env=readEnv, fetch=globalThis.fetch}={}) {
  const {site,deploy:d} = event ?? {};
  if (site?.name !== "novastudion" || !site.id || d?.siteId !== site.id ||
      d.context !== "production" || d.branch !== "main" || d.state !== "ready" ||
      !d.id || !Number.isFinite(Date.parse(d.publishedAt)) || !/^[a-f0-9]{40}$/i.test(d.commitRef) ||
      d.commitRef !== manifest.commit || (manifest.deployId && d.id !== manifest.deployId) ||
      env("NOVA_CONNECT") === "off") return {status:"skip"};
  const cfg = credentials(env);
  if (!cfg.group || !cfg.token || !cfg.code || !cfg.secret) return {status:"missing_config"};
  const vk = client(fetch,cfg.token);
  const lookup = await vk("groups.getById", {group_id:"novabots"});
  const group = (lookup.data?.groups ?? lookup.data)?.[0];
  if (Number(group?.id) !== cfg.group || group?.screen_name?.toLowerCase() !== "novabots") {
    return {status:lookup.error ?? "wrong_community"};
  }
  const call = (name,fields={}) => vk("groups."+name, {...fields,group_id:cfg.group});
  const db = store ?? await getBotStore();
  const key = "nova/connection/" + cfg.group + "/setup-v1";
  const prev = await db.getWithMetadata(key,{type:"json"});
  if (prev && (!prev.etag || prev.data.until > Date.now())) return {status:"busy"};
  const state = prev?.data ?? {};
  const lock = await db.setJSON(key,{...state,until:Date.now()+90000},
    prev ? {onlyIfMatch:prev.etag} : {onlyIfNew:true});
  if (!lock.modified) return {status:"busy"};
  const result = {};
  try {
    const perms = await vk("groups.getTokenPermissions",{});
    if (Array.isArray(perms.data?.permissions)) {
      for (const name of ["messages","manage"]) {
        result[name] = perms.data.permissions.some(p => p.name === name);
      }
    }
    // Apply each requested feature once. Subsequent deployments only diagnose
    // completed steps, so a later manual opt-out is respected.
    if (!state.chats) {
      const settings = await call("setSettings", {messages:1,bots_capabilities:1,bots_add_to_chat:1});
      state.chats = enabled(settings.data);
      result.chats = state.chats ? "enabled" : settings.error ?? "unverified";
    } else result.chats = "previously_enabled";
    await configureCallback(call,cfg,result,!state.callback);
    if (result.callback === "ok" && result.incoming === "on" && result.secret !== "check") state.callback = true;
    await verifyWall(db,Number(group.id),vk,result);
    const activity = (await db.get("nova/v2/" + cfg.group + "/state", {type:"json"}))?.activity;
    result.replyRecorded = Boolean(activity?.lastSentAt);
    if (/^(VK_[0-9]+|VK_NETWORK|HTTP_[0-9]+)$/.test(activity?.lastErrorCode) &&
        (!activity.lastSentAt || activity.lastErrorAt > activity.lastSentAt)) {
      result.sendError = activity.lastErrorCode;
    }
  } finally {
    if (lock.etag) await db.setJSON(key,{...state,until:0,result},{onlyIfMatch:lock.etag});
  }
  return result;
}

export default {
  async deploySucceeded(event) {
    try {
      const result = await connect(event);
      console.log("NOVA_CONNECT", JSON.stringify(result));
    } catch { console.error("NOVA_CONNECT unavailable"); }
  }
};
