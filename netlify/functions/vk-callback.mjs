import { getStore } from "@netlify/blobs";

const store = getStore({ name: "nova-studio-data", consistency: "strong" });
const env = (key) => Netlify.env.get(key) || "";
const owners = () => (env("NOVA_OWNER_IDS") || "").split(",").map(x => Number(x.trim())).filter(Boolean);
const norm = (s = "") => String(s).toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}\s@_-]/gu, " ").trim().replace(/\s+/g, " ");
const json = (body, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

async function vk(method, params = {}) {
  const token = env("VK_GROUP_TOKEN");
  if (!token) throw new Error("Не задан VK_GROUP_TOKEN");
  const form = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k,v]) => [k, String(v)])), access_token: token, v: "5.199" });
  const response = await fetch(`https://api.vk.com/method/${method}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
  const data = await response.json();
  if (data.error) throw new Error(data.error.error_msg || "VK API error");
  return data.response;
}
const kb = (rows, inline = false) => JSON.stringify({ one_time: false, inline, buttons: rows.map(row => row.map(([label, cmd, color = "secondary"]) => ({ action: { type: "text", label, payload: JSON.stringify({ cmd }) }, color }))) });
const mainKb = () => kb([
  [["📊 Статистика","стата","primary"],["👤 Профиль","профиль"]],
  [["🎮 Игры","игры","positive"],["💰 Баланс","баланс"]],
  [["🏆 Топ","топ"],["🛡️ Помощь","помощь"]]
]);
const gameKb = () => kb([[["🎲 Кубик","кубик","positive"],["🔢 Угадай число","число"]],[["↩ Главное меню","меню"]]]);
async function send(peer, message, keyboard = mainKb()) {
  return vk("messages.send", { peer_id: peer, random_id: Math.floor(Math.random() * 2147483647), message, keyboard });
}
const userKey = id => `nova/users/${id}`;
async function getUser(id) {
  return (await store.get(userKey(id), { type: "json" })) || { id, role: owners().includes(id) ? "Владелец" : "Пользователь", coins: 100, xp: 0, messages: 0, warns: 0, lastDaily: null, joinedAt: new Date().toISOString() };
}
async function saveUser(user) { await store.setJSON(userKey(user.id), user); }
const rolePower = { "Пользователь": 0, "Помощник": 1, "Модератор": 2, "Администратор": 3, "Главный администратор": 4, "Заместитель": 5, "Создатель": 6, "Владелец": 7 };
function isOwner(id) { return owners().includes(id); }
async function isStaff(id) { const u = await getUser(id); return isOwner(id) || (rolePower[u.role] || 0) >= 2; }
async function log(type, by, target, details = {}) {
  await store.setJSON(`nova/logs/${Date.now()}-${Math.random().toString(36).slice(2,7)}`, { type, by, target, details, at: new Date().toISOString() });
}
async function listUsers(limit = 500) {
  const result = await store.list({ prefix: "nova/users/" });
  const users = [];
  for (const item of (result.blobs || []).slice(0, limit)) {
    const u = await store.get(item.key, { type: "json" });
    if (u) users.push(u);
  }
  return users;
}
async function handle(m) {
  const peer = Number(m.peer_id), id = Number(m.from_id);
  if (!peer || !id || id < 1 || m.action?.type === "chat_kick_user") return;
  const user = await getUser(id);
  user.messages = (user.messages || 0) + 1;
  user.xp = (user.xp || 0) + 1;
  await saveUser(user);
  let payload = "";
  try { payload = JSON.parse(m.payload || "{}").cmd || ""; } catch {}
  const raw = norm(payload || m.text || "");
  if (!raw) return;
  const [cmd, ...args] = raw.split(" ");
  const targetId = Number(args[0]);
  if (["меню","старт","начать","главная"].includes(raw)) return send(peer, "✦ NOVA BOT\nТвой чат. Твои правила. Твоя NOVA.\n\nВыбери раздел:", mainKb());
  if (["помощь","команды","help"].includes(cmd)) return send(peer,
    "✦ КОМАНДЫ NOVA\n\nОБЩИЕ\nстата — статистика\nпрофиль — профиль участника\nбаланс — NOVA Coins\nежедневно — награда\nперевод ID сумма — перевод монет\nтоп — рейтинг\nигры — игровой центр\nменю — кнопочная панель\n\nМОДЕРАЦИЯ\nварн ID причина\nснятьварн ID\n\nУПРАВЛЕНИЕ (владелец)\nроль ID название роли\nмонеты ID сумма\n\nРоли: Владелец, Создатель, Заместитель, Главный администратор, Администратор, Модератор, Помощник, Пользователь.");
  if (["стата","стат","статистика"].includes(cmd)) {
    const users = await listUsers();
    const messages = users.reduce((n,u)=>n+(u.messages||0),0);
    const warns = users.reduce((n,u)=>n+(u.warns||0),0);
    return send(peer, `📊 СТАТИСТИКА NOVA\n\n👥 Участников в базе: ${users.length}\n💬 Сообщений обработано: ${messages}\n⚠️ Предупреждений: ${warns}\n\nДанные собираются после подключения бота.`);
  }
  if (["профиль","мой профиль"].includes(raw)) return send(peer, `👤 ПРОФИЛЬ NOVA\nID: ${id}\nРоль: ${user.role}\nУровень: ${Math.floor((user.xp||0)/100)+1}\nОпыт: ${user.xp||0} XP\nСообщения: ${user.messages||0}\nПредупреждения: ${user.warns||0}\nБаланс: ${user.coins||0} NOVA Coins`);
  if (["баланс","деньги"].includes(cmd)) return send(peer, `💰 ${user.coins||0} NOVA Coins\nДля награды используй «ежедневно».`);
  if (["ежедневно","дейлик","daily"].includes(cmd)) {
    const today = new Date().toISOString().slice(0,10);
    if (user.lastDaily === today) return send(peer, "⏳ Ты уже получил ежедневную награду. Возвращайся завтра.");
    user.lastDaily = today; user.coins = (user.coins||0)+100; await saveUser(user);
    return send(peer, `🎁 Ежедневная награда: +100 NOVA Coins\nБаланс: ${user.coins}`);
  }
  if (cmd === "перевод") {
    const amount = Number(args[1]);
    if (!targetId || !Number.isInteger(amount) || amount < 1 || targetId === id) return send(peer, "Формат: перевод ID сумма");
    if ((user.coins||0) < amount) return send(peer, "Недостаточно NOVA Coins.");
    const target = await getUser(targetId); user.coins -= amount; target.coins = (target.coins||0)+amount;
    await saveUser(user); await saveUser(target); await log("transfer",id,targetId,{amount});
    return send(peer, `💸 Перевод выполнен: ${amount} NOVA Coins пользователю ${targetId}.`);
  }
  if (["топ","рейтинг"].includes(cmd)) {
    const users = (await listUsers()).sort((a,b)=>(b.xp||0)-(a.xp||0)).slice(0,10);
    return send(peer, "🏆 ТОП NOVA\n\n"+users.map((u,i)=>`${i+1}. ID ${u.id} — ${u.xp||0} XP`).join("\n"));
  }
  if (["игры","миниигры","мини"].includes(raw)) return send(peer, "🎮 ИГРОВОЙ ЦЕНТР\n\n🎲 Кубик — случайный бросок и награда\n🔢 Число — угадай число от 1 до 5", gameKb());
  if (["кубик","🎲 кубик"].includes(raw)) {
    const roll = 1+Math.floor(Math.random()*6), reward = roll===6?30:5;
    user.coins=(user.coins||0)+reward; await saveUser(user);
    return send(peer,`🎲 Выпало: ${roll}\n${roll===6?"✦ Джекпот!":"Награда:"} +${reward} NOVA Coins\nБаланс: ${user.coins}`);
  }
  if (["число","🔢 угадай число"].includes(raw)) {
    const secret = 1+Math.floor(Math.random()*5);
    await store.setJSON(`nova/games/${peer}/${id}`,{secret,expires:Date.now()+60000});
    return send(peer,"🔢 Я загадал число от 1 до 5. Напиши: угадай ЧИСЛО (у тебя 60 секунд).",null);
  }
  if (cmd === "угадай") {
    const game = await store.get(`nova/games/${peer}/${id}`,{type:"json"});
    if (!game || game.expires<Date.now()) return send(peer,"Игра не найдена или время вышло. Напиши «игры».");
    const guess=Number(args[0]);
    if (!Number.isInteger(guess)||guess<1||guess>5) return send(peer,"Напиши число от 1 до 5: угадай 3",null);
    await store.delete(`nova/games/${peer}/${id}`);
    if (guess===game.secret) { user.coins=(user.coins||0)+50; await saveUser(user); return send(peer,"🎉 Верно! +50 NOVA Coins."); }
    return send(peer,`Не угадал! Я загадал ${game.secret}. Попробуй ещё раз.`);
  }
  if (cmd === "варн") {
    if (!(await isStaff(id))) return send(peer,"⛔ Недостаточно прав.");
    if (!targetId) return send(peer,"Формат: варн ID причина",null);
    const target=await getUser(targetId); target.warns=(target.warns||0)+1; await saveUser(target);
    await log("warn",id,targetId,{reason:args.slice(1).join(" ")});
    return send(peer,`⚠️ Выдано предупреждение ID ${targetId}. Всего: ${target.warns}`);
  }
  if (cmd === "снятьварн") {
    if (!(await isStaff(id))) return send(peer,"⛔ Недостаточно прав.");
    if (!targetId) return send(peer,"Формат: снятьварн ID",null);
    const target=await getUser(targetId); target.warns=Math.max(0,(target.warns||0)-1); await saveUser(target);
    await log("unwarn",id,targetId); return send(peer,`Снято предупреждение. Осталось: ${target.warns}`);
  }
  if (cmd === "роль") {
    if (!isOwner(id)) return send(peer,"⛔ Назначать роли может только владелец.");
    if (!targetId || !args[1]) return send(peer,"Формат: роль ID название роли",null);
    const roleName=args.slice(1).join(" ");
    if (!(roleName in rolePower)) return send(peer,"Неизвестная роль. Напиши «помощь» для списка.",null);
    if (targetId===id) return send(peer,"Нельзя менять собственную роль этой командой.",null);
    const target=await getUser(targetId); target.role=roleName; await saveUser(target); await log("role",id,targetId,{role:roleName});
    return send(peer,`👑 Пользователю ${targetId} назначена роль: ${roleName}`);
  }
  if (cmd === "монеты") {
    if (!isOwner(id)) return send(peer,"⛔ Команда доступна владельцу.");
    const amount=Number(args[1]); if (!targetId||!Number.isInteger(amount)||amount<0) return send(peer,"Формат: монеты ID сумма",null);
    const target=await getUser(targetId); target.coins=amount; await saveUser(target); await log("coins_set",id,targetId,{amount});
    return send(peer,`💰 Баланс ID ${targetId} установлен: ${amount} NOVA Coins`);
  }
  if (raw.startsWith("варн ") || raw.startsWith("роль ")) return;
  // Bot deliberately ignores unknown conversation messages; no unsolicited AI replies.
}
export default async (req) => {
  if (req.method !== "POST") return json("method not allowed",405);
  let body; try { body=await req.json(); } catch { return json("bad request",400); }
  const secret=env("VK_CALLBACK_SECRET");
  if (secret && body.secret !== secret) return json("forbidden",403);
  if (body.type==="confirmation") {
    if (Number(body.group_id)!==Number(env("VK_GROUP_ID"))) return json("wrong group",403);
    return json(env("VK_CONFIRMATION_CODE"));
  }
  if (body.type==="message_new") {
    const message=body.object?.message || body.object;
    try { await handle(message||{}); } catch(error) { console.error("NOVA BOT:",error); }
  }
  return json("ok");
};
