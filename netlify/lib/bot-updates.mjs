import { createHash } from "node:crypto";
import { getBotStore, isId, readEnv } from "./bot-state.mjs";

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const areas = {
  menu: "Изменились кнопки, подсказки или разбор команд в меню.",
  profile: "Обновлены команды профиля и статистики.",
  coins: "Изменилась работа с балансом, наградами или переводами NOVA Coins.",
  games: "Обновлён раздел «Игры» с кубиком и угадыванием числа.",
  roles: "Обновлены команды модерации и управления участниками.",
  callback: "Обновлена обработка сообщений VK в личке и беседах.",
  state: "Изменилось хранение игровых данных и профилей.",
  updates: "Обновлена публикация новостей о новых версиях бота."
};

export function newsText(manifest, previous) {
  const {parts, notes} = manifest;
  const changed = key => parts[key] && previous?.parts?.[key] !== parts[key];
  const lines = Object.keys(areas).filter(changed).map(key => areas[key]);
  if (changed("commands") && !["menu","profile","coins","games","roles"].some(changed)) {
    lines.unshift("Обновлена обработка команд бота.");
  }
  const bullets = notes.length && previous?.notesHash !== digest(notes) ? notes : lines;
  return ["✦ NOVA BOT  /  Обновление", "", ...bullets.map(line => "▸ " + line),
    "", "Напиши «меню» в сообщениях сообщества, чтобы открыть бота.", "", "#NOVA_BOT #Обновление"].join("\n");
}

// Only a definite rejection can be retried on a later deploy. A lost response
// to wall.post might already have created a post.
async function vk(fetch, method, params, token) {
  try {
    const res = await fetch("https://api.vk.com/method/" + method, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(6000),
      body: new URLSearchParams({ ...params, access_token:token, v:"5.199" })
    });
    if (!res.ok) return { code: "HTTP_" + res.status };
    const data = await res.json();
    const error = data?.error?.error_code;
    if (Number.isSafeInteger(error) && error > 0) return { code:"VK_" + error, rejected:true };
    return { response: data?.response };
  } catch { return { code:"NETWORK" }; }
}

const ignored = code => ({status:"skipped", code});
export async function announce(event, {manifest, store, env=readEnv, fetch=globalThis.fetch}) {
  const { deploy:d, site } = event ?? {};
  const time = Date.parse(d?.publishedAt);
  if (!site?.id || site.name !== "novastudion" || d?.siteId !== site.id ||
      !d.id || d.context !== "production" || d.branch !== "main" || d.state !== "ready" ||
      !Number.isFinite(time) || !/^[a-f0-9]{40}$/i.test(d.commitRef) ||
      d.commitRef !== manifest.commit || (manifest.deployId && d.id !== manifest.deployId)) {
    return ignored("NOT_LIVE_RELEASE");
  }
  const value = key => (env(key) || "").trim();
  if (/^(off|false|0)$/i.test(value("NOVA_AUTOPOST"))) return ignored("DISABLED");
  const group = value("VK_GROUP_ID");
  const token = value("VK_WALL_TOKEN") || value("VK_GROUP_TOKEN");
  if (!isId(group) || !token) return {status:"blocked",code:"CONFIG"};

  const db = store ?? await getBotStore();
  const key = "nova/releases/" + group + "/wall-v1";
  const hash = digest(Object.entries(manifest.parts).sort(([a],[b]) => a.localeCompare(b)));
  const read = () => db.getWithMetadata(key, {type:"json"});
  const initial = await read();
  const skip = record => {
    if (record?.data?.latest > time) return ignored("STALE");
    const prior = record?.data?.history?.[hash];
    if (prior && (prior.status !== "rejected" || prior.deploy === d.id)) {
      return ignored(prior.status === "posted" ? "DUPLICATE" : "CHECK_WALL");
    }
  };
  const early = skip(initial);
  if (early) return early;

  // An incorrect environment variable must never redirect announcements to
  // another community, a personal wall or a target from a callback payload.
  const lookup = await vk(fetch, "groups.getById", {group_id:"novabots"}, token);
  if (lookup.code) return {status:"blocked",code:lookup.code};
  const target = (lookup.response?.groups ?? lookup.response)?.[0];
  if (String(target?.id) !== group || target?.screen_name?.toLowerCase() !== "novabots") {
    return {status:"blocked",code:"COMMUNITY_MISMATCH"};
  }

  // Acquire a durable conditional reservation before the only call with a side effect.
  const record = await read();
  const duplicate = skip(record);
  if (duplicate) return duplicate;
  const state = record?.data ?? { history:{} };
  const message = newsText(manifest, state.last);
  if (record && !record.etag) return ignored("NO_ETAG");
  state.latest = time;
  state.history[hash] = { deploy:d.id, status:"sending" };
  const claim = await db.setJSON(key, state, record ? {onlyIfMatch:record.etag} : {onlyIfNew:true});
  if (!claim.modified) return ignored("CONCURRENT");
  const result = await vk(fetch, "wall.post", {
    owner_id:"-" + group, from_group:"1", signed:"0", message,
    guid:digest([group,hash]).slice(0,32)
  }, token);
  const postId = result.response?.post_id;
  const outcome = isId(postId) ? {status:"posted",postId:Number(postId)}
    : {status:result.rejected ? "rejected" : "unknown",code:result.code ?? "NO_POST_ID"};
  for (let i=0; i<5; i++) {
    const current = await read();
    if (!current?.etag || current.data.history[hash]?.deploy !== d.id) break;
    current.data.history[hash] = {deploy:d.id,...outcome};
    if (outcome.status === "posted" && time >= (current.data.last?.time ?? 0)) {
      current.data.last = {time,parts:manifest.parts,notesHash:digest(manifest.notes)};
    }
    if ((await db.setJSON(key,current.data,{onlyIfMatch:current.etag})).modified) return outcome;
  }
  return { ...outcome, warning:"CHECK_WALL" };
}
