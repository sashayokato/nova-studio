import { getStore } from "@netlify/blobs";

const store = getStore({ name: "nova-studio-data", consistency: "strong" });
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
});
const env = (key) => Netlify.env.get(key) || "";
const OWNER_IDS = (env("NOVA_OWNER_IDS") || "").split(",").map(x => Number(x.trim())).filter(Boolean);
const norm = (s = "") => String(s).toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}\s@_-]/gu, " ").trim().replace(/\s+/g, " ");

async function vk(method, params = {}) {
  const token = env("VK_GROUP_TOKEN");
  if (!token) throw new Error("Не настроен VK_GROUP_TOKEN");
  const body = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k,v]) => [k, String(v)])), access_token: token, v: "5.199" });
  const response = await fetch(`https://api.vk.com/method/${method}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  const data = await response.json();
  if (data.error) throw new Error(data.error.error_msg || "VK API error");
  return data.response;
}

const keyboard = (buttons, inline = false) => JSON.stringify({
  one_time: false, inline,
  buttons: buttons.map(row => row.map(([label, payload, color = "secondary"]) => ({
    action: { type: "text", label, payload: JSON.stringify({ cmd: payload }) }, color
  })))
});
const mainKeyboard = () => keyboard([
  [["📊 Статистика", "стата", "primary"], ["👤 Профиль", "профиль"]],
  [["🎮 Игры", "игры", "positive"], ["💰 Баланс", "баланс"]],
  [["🏆 Топ", "топ"], ["❔ Помощь", "помощь"]]
]);
async function send(peerId, message, kb) {
  return vk("messages.send", { peer_id: peerId, random_id: Math.floor(Math.random() * 2 ** 31), message, ...(kb ? { keyboard: kb } : {}) });
}
async function getUser(id) {
  return (await store.get(`nova/users/${id}`, { type: "json" })) || { id, coins: 100, xp: 0, messages: 0, warns: 0, role: OWNER_IDS.includes(id) ? "Владелец" : "Пользователь", joined: new Date().toISOString() };
}
async function saveUser(user) { await store.setJSON(`nova/users/${user.id}`, user); }
async function handleMessage(m) {
  const peerId = Number(m.peer_id), userId = Number(m.from_id), text = norm(m.text || "");
  if (!peerId || !userId || userId < 0) return;
  const user = await getUser(userId);
  user.messages = (user.messages || 0) + 1; user.xp = (user.xp || 0) + 1;
  await saveUser(user);
  const payload = (() => { try { return JSON.parse(m.payload || "{}").cmd; } catch { return ""; } })();
  const cmd = payload || text;
  if (!cmd) return;
  const isOwner = OWNER_IDS.includes(userId);
  if (["меню", "старт", "начать", "главная"].includes(cmd)) return send(peerId, "✦ NOVA BOT\nТвой чат. Твои правила. Твоя NOVA.\n\nВыбери нужный раздел:", mainKeyboard());
  if (["помощь", "команды", "help"].includes(cmd)) return send(peerId, "✦ КОМАНДЫ NOVA\n\nстата — статистика\nпрофиль — твой профиль\nбаланс — NOVA Coins\nтоп — рейтинг\nигры — мини-игры\nменю — кнопочная панель\n\nАдмин-команды: варн ID причина, снятьварн ID. Доступны владельцу.");
  if (["стата", "стат", "статистика"].includes(cmd)) {
    const all = await store.list({ prefix: "nova/users/" });
    const users = [];
    for (const item of (all.blobs || []).slice(0, 500)) {
      const u = await store.get(item.key, { type: "json" });
      if (u) users.push(u);
    }
    const totalMessages = users.reduce((n, u) => n + (u.messages || 0), 0);
    return send(peerId, `📊 СТАТИСТИКА NOVA\n\n👥 Известных участников: ${users.length}\n💬 Сообщений учтено: ${totalMessages}\n\nСтатистика собирается с момента подключения бота.`, mainKeyboard());
  }
  if (["профиль", "мой профиль"].includes(cmd)) return send(peerId, `👤 ПРОФИЛЬ NOVA\nID: ${userId}\nРоль: ${user.role}\nУровень: ${Math.floor((user.xp || 0) / 100) + 1}\nОпыт: ${user.xp || 0}\nСообщения: ${user.messages || 0}\nПредупреждения: ${user.warns || 0}`, mainKeyboard());
  if (["баланс", "деньги"].includes(cmd)) return send(peerId, `💰 ТВОЙ БАЛАНС\n${user.coins || 0} NOVA Coins\n\nНаграды и игры появятся в следующих модулях.`, mainKeyboard());
  if (["топ", "рейтинг"].includes(cmd)) {
    const listed = await store.list({ prefix: "nova/users/" });
    const rows = [];
    for (const item of (listed.blobs || []).slice(0, 100)) { const u = await store.get(item.key, { type: "json" }); if (u) rows.push(u); }
    rows.sort((a,b)=>(b.xp||0)-(a.xp||0));
    return send(peerId, "🏆 ТОП NOVA\n\n" + rows.slice(0,10).map((u,i)=>`${i+1}. ID ${u.id} — ${u.xp||0} XP`).join("\n"), mainKeyboard());
  }
  if (["игры", "мини игры", "миниигры"].includes(cmd)) return send(peerId, "🎮 ИГРОВОЙ ЦЕНТР\n\n🎲 кубик — бросить кубик\n🔢 число — угадай число (скоро)\n⚔ дуэль — вызов игроку (скоро)\n\nПока доступна игра «кубик».", keyboard([[["🎲 Бросить кубик", "кубик", "positive"]],[["↩ В меню", "меню"]]]));
  if (["кубик", "🎲 бросить кубик"].includes(cmd)) {
    const roll = 1 + Math.floor(Math.random()*6);
    user.coins = (user.coins || 0) + (roll === 6 ? 30 : 5);
    await saveUser(user);
    return send(peerId, `🎲 Выпало: ${roll}\n${roll === 6 ? "Джекпот! +30" : "+5"} NOVA Coins\nБаланс: ${user.coins}`, mainKeyboard());
  }
  if (cmd.startsWith("варн ")) {
    if (!isOwner) return send(peerId, "⛔ Недостаточно прав. Команда доступна владельцу.");
    const [, idText, ...reasonParts] = cmd.split(" ");
    const targetId = Number(idText);
    if (!targetId) return send(peerId, "Формат: варн ID причина");
    const target = await getUser(targetId); target.warns = (target.warns || 0) + 1; await saveUser(target);
    await store.setJSON(`nova/logs/${Date.now()}`, { type:"warn", by:userId, target:targetId, reason:reasonParts.join(" "), at:new Date().toISOString() });
    return send(peerId, `⚠ Предупреждение выдано пользователю ${targetId}. Всего: ${target.warns}`);
  }
  if (cmd === "снятьварн") return send(peerId, "Формат: снятьварн ID. Функция будет добавлена в следующем обновлении.");
  if (cmd === "стата") return;
  // Unknown natural-language messages are intentionally not treated as commands.
}
export default async (req) => {
  if (req.method !== "POST") return json("method not allowed", 405);
  let body; try { body = await req.json(); } catch { return json("bad request", 400); }
  const secret = env("VK_CALLBACK_SECRET");
  if (secret && body.secret !== secret) return json("forbidden", 403);
  if (body.type === "confirmation") {
    if (Number(body.group_id) !== Number(env("VK_GROUP_ID"))) return json("wrong group", 403);
    return new Response(env("VK_CONFIRMATION_CODE"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (body.type === "message_new") {
    const m = body.object?.message || body.object;
    try { await handleMessage(m || {}); } catch (e) { console.error("NOVA BOT:", e); }
  }
  return json("ok");
};
