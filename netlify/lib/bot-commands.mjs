import { randomInt } from "node:crypto";
import { asRole, audit, isId, member, roles, stats } from "./bot-state.mjs";

const main = [
  [["📊 Статистика","стата","primary"],["👤 Профиль","профиль"]],
  [["🎮 Игры","игры","positive"],["💰 Баланс","баланс"]],
  [["🏆 Топ","топ"],["🎁 Ежедневно","ежедневно","primary"]],
  [["🛡 Помощь","помощь"]]
];
const games = [
  [["🎲 Кубик","кубик","positive"],["🔢 Угадай число","число"]],
  [["↩ Главное меню","меню"]]
];
const guesses = [
  ...[[1,2,3],[4,5]].map(row => row.map(n => [String(n), "угадай " + n, "primary"])),
  [["↩ Главное меню", "меню"]]
];

export function keyboard(name, inline) {
  const rows = { main, games, guesses }[name];
  return JSON.stringify({
    ...(inline ? { inline: true } : { one_time: false, inline: false }),
    buttons: rows.map(row => row.map(([label, cmd, color = "secondary"]) => ({
      action: { type: "text", label, payload: JSON.stringify({ cmd }) }, color
    })))
  });
}
const help = `✦ КОМАНДЫ NOVA

Меню · помощь · стата · статистика
Профиль · баланс · ежедневно · топ
Перевод ID сумма

Игры · кубик · число · угадай 3

Модерация
варн ID причина
снятьварн ID

Владелец
роль ID название роли
монеты ID сумма

Роли: ${roles.slice(0, -1).reverse().join(", ")}.
Владелец задаётся отдельно в настройках.`;

function commandText(m, group) {
  let payload = m.payload;
  if (typeof payload === "string") {
    try { payload = JSON.parse(payload); } catch { payload = null; }
  }
  const text = typeof payload?.cmd === "string" && payload.cmd.trim()
    ? payload.cmd : typeof m.text === "string" ? m.text : "";
  return text.trim().toLowerCase().replace(/ё/g,"е")
    .replace(new RegExp(`^\\[(?:club|public)${group}\\|[^\\]]+\\][\\s,:!—-]*`, "u"), "")
    .replace(/^@novabots(?=[\s,:!]|$)[\s,:!]*/u, "")
    .replace(/^([/!]|[\p{Extended_Pictographic}\uFE0F↩]+\s*)/u, "")
    .replace(/\s+/g," ").trim();
}

const reply = (message, menu = "main") => ({ message, menu });
const number = s => /^(?:0|[1-9]\d*)$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : -1;
const denied = () => reply("⛔ Недостаточно прав.");

export function handle(state, m, cfg, now) {
  const id = Number(m.from_id), peer = Number(m.peer_id);
  const user = member(state, id, now);
  user.messages++;
  user.xp++;
  const parsed = commandText(m, cfg.group);
  const raw = /^(?:[а-яa-z]+|мой профиль|главное меню|угадай число)[!?.,]+$/u.test(parsed)
    ? parsed.replace(/[!?.,]+$/, "") : parsed;
  const [cmd, ...args] = raw.split(" ");
  const targetId = isId(args[0]) ? Number(args[0]) : null;
  const owner = cfg.owners.has(id);
  const role = asRole(user, cfg.owners);
  const gameKey = `${peer}:${id}`;
  if (["меню","старт","начать","главная","главное меню"].includes(raw)) {
    return reply("✦ NOVA BOT\nТвой чат. Твои правила. Твоя NOVA.\n\nВыбери раздел или напиши «помощь».");
  }
  if (["помощь","команды","help"].includes(cmd)) return reply(help);
  if (["стата","стат","статистика"].includes(cmd)) {
    const s = stats(state);
    return reply(`📊 СТАТИСТИКА NOVA\n\nУчастников в базе: ${s.users}\nСообщений обработано: ${s.messages}\nПредупреждений: ${s.warns}\n\nС момента подключения бота.`);
  }
  if (["профиль","мой профиль"].includes(raw)) {
    return reply(`👤 ПРОФИЛЬ NOVA\nID: ${id}\nРоль: ${role}\nУровень: ${Math.floor(user.xp/100)+1}\nОпыт: ${user.xp} XP\nСообщения: ${user.messages}\nПредупреждения: ${user.warns}\nБаланс: ${user.coins} NOVA Coins`);
  }
  if (["баланс","деньги"].includes(cmd)) return reply(`💰 ${user.coins} NOVA Coins\nДля награды используй «ежедневно».`);
  if (["ежедневно","дейлик","daily"].includes(cmd)) {
    const today = new Date(now).toISOString().slice(0,10);
    if (user.lastDaily === today) return reply("⏳ Ты уже получил ежедневную награду. Возвращайся завтра.");
    if (!Number.isSafeInteger(user.coins + 100)) return reply("Достигнут предел баланса.");
    user.lastDaily = today;
    user.coins += 100;
    return reply(`🎁 Ежедневная награда: +100 NOVA Coins\nБаланс: ${user.coins}`);
  }
  if (cmd === "перевод") {
    const amount = number(args[1]);
    if (args.length !== 2 || !targetId || amount < 1 || targetId === id) return reply("Формат: перевод ID сумма");
    if (user.coins < amount) return reply("Недостаточно NOVA Coins.");
    const target = member(state, targetId, now);
    if (!Number.isSafeInteger(target.coins + amount)) return reply("Достигнут предел баланса получателя.");
    user.coins -= amount;
    target.coins += amount;
    audit(state, "transfer", id, targetId, { amount }, now);
    return reply(`💸 Перевод выполнен: ${amount} NOVA Coins пользователю ${targetId}.`);
  }
  if (["топ","рейтинг"].includes(cmd)) {
    const top = Object.values(state.users).sort((a,b) => b.xp-a.xp || a.id-b.id).slice(0,10);
    return reply("🏆 ТОП NOVA\n\n" + top.map((u,i) => `${i+1}. ID ${u.id} — ${u.xp} XP`).join("\n"));
  }
  if (["игры","миниигры","мини"].includes(raw)) return reply("🎮 ИГРОВОЙ ЦЕНТР\n\n🎲 Кубик — бросок и награда\n🔢 Число — угадай число от 1 до 5", "games");
  if (raw === "кубик") {
    const roll = randomInt(1,7), reward = roll === 6 ? 30 : 5;
    if (!Number.isSafeInteger(user.coins + reward)) return reply("Достигнут предел баланса.");
    user.coins += reward;
    return reply(`🎲 Выпало: ${roll}\n${roll === 6 ? "✦ Джекпот!" : "Награда:"} +${reward} NOVA Coins\nБаланс: ${user.coins}`);
  }
  if (["число","угадай число"].includes(raw)) {
    state.games[gameKey] = { secret: randomInt(1,6), expires: now + 60_000 };
    return reply("🔢 Я загадал число от 1 до 5. Выбери кнопку или напиши «угадай 3». У тебя 60 секунд.", "guesses");
  }
  if (cmd === "угадай") {
    const game = state.games[gameKey];
    if (!game) return reply("Игра не найдена или время вышло. Напиши «игры».");
    const guess = number(args[0]);
    if (args.length !== 1 || guess < 1 || guess > 5) return reply("Напиши число от 1 до 5: угадай 3", "guesses");
    delete state.games[gameKey];
    if (guess !== game.secret) return reply(`Не угадал! Я загадал ${game.secret}. Попробуй ещё раз.`, "games");
    if (!Number.isSafeInteger(user.coins + 50)) return reply("Достигнут предел баланса.");
    user.coins += 50;
    return reply("🎉 Верно! +50 NOVA Coins.", "games");
  }
  if (cmd === "варн" || cmd === "снятьварн") {
    const rank = roles.indexOf(role);
    if (!cfg.owners.size || rank < 2) return denied();
    const add = cmd === "варн", reason = args.slice(1).join(" ");
    if (!targetId || (add ? !reason || reason.length > 250 : args.length !== 1)) {
      return reply(add ? "Формат: варн ID причина (до 250 символов)" : "Формат: снятьварн ID");
    }
    const current = state.users[targetId] || { id: targetId };
    if (rank <= roles.indexOf(asRole(current, cfg.owners))) return denied();
    if (!add && !current.warns) return reply("У пользователя нет предупреждений.");
    const target = member(state, targetId, now);
    target.warns += add ? 1 : -1;
    audit(state, add ? "warn" : "unwarn", id, targetId, add ? {reason} : {}, now);
    return reply(add ? `⚠️ Выдано предупреждение ID ${targetId}. Всего: ${target.warns}` : `Снято предупреждение. Осталось: ${target.warns}`);
  }
  if (cmd === "роль") {
    if (!owner) return denied();
    if (!targetId || !args[1]) return reply("Формат: роль ID название роли");
    const roleName = roles.slice(0,-1).find(r => r.toLowerCase() === args.slice(1).join(" "));
    if (!roleName) return reply("Неизвестная роль. Владельцы задаются в настройках. Напиши «помощь» для списка.");
    if (cfg.owners.has(targetId)) return reply("Нельзя менять роль владельца этой командой.");
    member(state, targetId, now).role = roleName;
    audit(state, "role", id, targetId, {role: roleName}, now);
    return reply(`👑 Пользователю ${targetId} назначена роль: ${roleName}`);
  }
  if (cmd === "монеты") {
    if (!owner) return denied();
    const amount = number(args[1]);
    if (!targetId || args.length !== 2 || amount < 0) return reply("Формат: монеты ID сумма");
    member(state, targetId, now).coins = amount;
    audit(state, "coins_set", id, targetId, {amount}, now);
    return reply(`💰 Баланс ID ${targetId} установлен: ${amount} NOVA Coins`);
  }
  // Unknown messages count towards XP, as before, but never trigger unsolicited replies.
  return null;
}
