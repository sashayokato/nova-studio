import { chatRole, isId, roles } from "./bot-state.mjs";

const reply = message => ({ message, menu: "chat" });
const inChat = m => isId(m.peer_id) && Number(m.peer_id) > 2_000_000_000;
const tag = id => "[id" + id + "|id" + id + "]";
const settings = {
  "правила": { key: "rules", title: "Правила", limit: 1500 },
  "приветствие": { key: "welcome", title: "Приветствие", limit: 500 }
};
const shortcuts = new Map([["settings","настройки беседы"],["staff","админы"],["ping","пинг"]]);
const logs = new Map([
  ["логадм", ["Изменения прав", ["role","chatRole","aban"]]],
  ["логбан", ["Блокировки", ["ban","unban"]]],
  ["логкик", ["Исключения", ["kick"]]],
  ["mutelogs", ["Ограничения сообщений", ["mute","unmute"]]]
]);
const events = {
  role:"изменение роли NOVA", chatRole:"изменение роли в чате", aban:"ограничение прав",
  ban:"бан", unban:"снятие бана", kick:"исключение", mute:"мут", unmute:"снятие мута"
};
const stamp = t => {
  const date = new Date(t);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0,16).replace("T"," ") + " UTC" : "—";
};

function room(state, peer, now) {
  state.chats ??= {};
  const chat = state.chats[peer] ??= {};
  chat.since ??= now;
  chat.messages ??= 0;
  chat.counts ??= {};
  return chat;
}

// Called once inside the same transaction as the callback receipt. No message bodies.
export function recordChat(state, m, now) {
  if (!inChat(m) || !isId(m.from_id) || m.action || Number(m.out) === 1) return;
  const chat = room(state, m.peer_id, now);
  chat.messages++;
  chat.counts[m.from_id] = (chat.counts[m.from_id] ?? 0) + 1;
  (chat.lastSeen ??= {})[m.from_id] = now;
}

// VK interprets mentions and links even when embedded in otherwise plain text.
function unsafe(text) {
  const normalized = text.normalize("NFKC").toLowerCase().replace(/ё/g,"е");
  return /[\[\]@\p{Cf}\x00-\x08\x0b-\x1f]|&#|(?:https?|ftp|vk|mailto):|\/\/|\*(?:all|online|here|все|онлайн|здесь|id\d|club\d|public\d)/u.test(normalized)
    || /[\p{L}\d][-.\p{L}\d]*\.[\p{L}]{2,}/u.test(normalized);
}

export function greet(state, m, cfg) {
  const action = m.action;
  if (!inChat(m) || Number(m.out) === 1 ||
      !["chat_invite_user", "chat_invite_user_by_link", "chat_invite_user_by_call", "chat_invite_user_by_message_request"].includes(action?.type)) return null;
  const id = action.member_id ?? (["chat_invite_user_by_link","chat_invite_user_by_call"].includes(action.type) ? m.from_id : null);
  if (!isId(id)) return null;
  const at = Number.isFinite(m.date) ? m.date * 1000 : Date.now();
  const chat = room(state, m.peer_id, at);
  const by = isId(m.from_id) && Number(m.from_id) !== Number(id) ? Number(m.from_id) : null;
  (chat.invites ??= []).unshift({ id:Number(id), by, at });
  if (chat.invites.length > 20) chat.invites.length = 20;
  const template = chat.welcome;
  if (!template || unsafe(template)) return null;
  const name = cfg?.guestName;
  const guest = typeof name === "string" && /^\p{L}[\p{L} '-]{0,39}$/u.test(name)
    ? "[id" + id + "|" + name + "]" : tag(id);
  return reply(template.replace(/\{имя\}/giu, guest));
}

function history(state, peer, target, page) {
  const rows = [];
  for (const entry of (state.audit ?? []).slice().reverse()) {
    if (Number(entry.details?.peer) !== Number(peer) || Number(entry.target) !== target) continue;
    const { reason, role } = entry.details;
    let what;
    if (entry.type === "warn") {
      what = "выдано предупреждение";
      if (typeof reason === "string" && reason && !unsafe(reason)) what += " — " + reason.slice(0,250);
    } else if (entry.type === "unwarn") what = "снято предупреждение";
    else if (entry.type === "role" && roles.includes(role)) what = "роль «" + role + "»";
    else continue;
    const date = Date.parse(entry.at);
    const when = Number.isFinite(date) ? new Date(date).toISOString().slice(0,10) + " · " : "";
    rows.push(when + what + (isId(entry.by) ? " · " + tag(entry.by) : ""));
  }
  return reply("📋 История модерации " + tag(target) + " в этой беседе · стр. "+page+"\n\n" +
    (rows.slice((page-1)*8,page*8).join("\n") || "Пока нет записей.")+
    (rows.length>page*8?"\nДалее — /warnhistory "+target+" "+(page+1):""));
}

export function handleChat({ state, m, raw, text = raw, request, cfg, now }) {
  raw = shortcuts.get(raw) ?? raw;
  if (raw === "пинг") return reply("🏓 Понг! NOVA BOT на связи.");
  if (raw === "правила" && !inChat(m)) return reply("✦ Правила NOVA\n\nУважай участников. Не рассылай спам, не публикуй чужие данные и не передавай пароли. В беседах действуют местные правила.");
  const setting = /^(удалить )?(правила|приветствие)(?:\s+([\s\S]+))?$/u.exec(raw);
  const lookup = ["history","warnhistory","warnings"].includes(request?.action);
  if (!setting && !lookup && !logs.has(raw) && !["беседа","настройки беседы","актив","админы","inactivelist","invlogs","warnlist"].includes(raw)) return null;
  if (lookup && (!isId(request.target) || (request.value && !(request.action==="history" && /^[1-9]\d?$/.test(request.value))))) return reply("Выбери одного участника или ответь на его сообщение.");
  if (request?.action === "warnings") {
    return reply("⚠️ " + tag(request.target) + "\nПредупреждений во всех чатах NOVA — " +
      (state.users[request.target]?.warns ?? 0));
  }
  if (!inChat(m)) return reply("Эта команда доступна в беседе. Добавь NOVA BOT в чат и напиши «беседа».");
  const chat = state.chats?.[m.peer_id];
  if (lookup) return history(state, m.peer_id, Number(request.target), Number(request.value)||1);
  if (setting) {
    const [, remove, command, argument] = setting;
    const { key, title, limit } = settings[command];
    if (!remove && !argument) return reply("✦ " + title + " беседы\n\n" + (chat?.[key] || "Текст пока не задан."));
    const id = Number(m.from_id);
    const level = chatRole(state, Number(m.peer_id), id, cfg);
    if (!isId(m.from_id) || roles.indexOf(level) < roles.indexOf("Администратор")) {
      return reply("⛔ Менять настройки может администратор NOVA или участник с более высокой ролью.");
    }
    if (remove) {
      if (argument) return reply("Для удаления напиши «удалить " + command + "».");
      if (chat) delete chat[key];
      return reply("Текст удалён. Изменения действуют только в этой беседе.");
    }
    const value = text.trim().replace(/^\S+\s+/u,"").replace(/\r\n?/g,"\n").trim();
    if (!value || value.length > limit || unsafe(value) || (value.match(/\{имя\}/giu) ?? []).length > 1) {
      return reply("Отправь до " + limit + " символов без ссылок и упоминаний. Можно использовать одну метку {имя} в приветствии.");
    }
    room(state, m.peer_id, now)[key] = value;
    return reply("Текст сохранён для этой беседы. Для просмотра напиши «" + command + "».");
  }
  if (raw === "настройки беседы") {
    return reply("⚙️ Настройки беседы\n\nДля администратора NOVA и выше\n" +
      "«правила Ваш текст» — до 1500 символов\n«приветствие Привет, {имя}!» — до 500 символов\n" +
      "«удалить правила» или «удалить приветствие»\n\nДля просмотра напиши «правила» или «приветствие».");
  }
  const users = Object.entries(chat?.counts ?? {});
  const listReply = (title, rows) => reply("✦ " + title + " · эта беседа\n\n" + (rows.join("\n") || "Пока нет записей."));
  if (raw === "inactivelist") {
    const seen = Object.entries(chat?.lastSeen ?? {}).sort(([a,x],[b,y]) => x - y || Number(a) - Number(b));
    return listReply("Кто дольше всех не писал", [
      "Учёт с " + stamp(chat?.since) + ". Указано время последнего сообщения.",
      ...seen.slice(0,10).map(([id,t]) => tag(id) + " · " + stamp(t))
    ]);
  }
  if (raw === "invlogs") {
    return listReply("Вступления", (chat?.invites ?? []).map(({id,by,at}) =>
      stamp(at) + " · " + tag(id) + (by ? " · пригласил " + tag(by) : "")));
  }
  if (raw === "warnlist") {
    const warned = users.map(([id]) => [id, state.users[id]?.warns ?? 0]).filter(([,n]) => n > 0);
    return listReply("Общие предупреждения NOVA у писавших здесь",
      warned.sort((a,b) => b[1]-a[1]).slice(0,30).map(([id,n]) => tag(id) + " — " + n));
  }
  if (logs.has(raw)) {
    const [title, kinds] = logs.get(raw);
    const rows = (state.audit ?? []).filter(e => Number(e.details?.peer) === Number(m.peer_id) &&
      kinds.includes(e.type) && isId(e.target)).slice(-10).reverse();
    return listReply(title, rows.map(e => stamp(e.at) + " · " + events[e.type] + " · " + tag(e.target) +
      (roles.includes(e.details.role) ? " · " + e.details.role : "") + (isId(e.by) ? " · от " + tag(e.by) : "")));
  }
  if (raw === "актив") {
    const list = users.sort(([a,x],[b,y]) => y - x || Number(a) - Number(b)).slice(0,10)
      .map(([id, n], i) => (i+1) + ". " + tag(id) + " — " + n);
    return reply("🏆 Активность в этой беседе · сообщения\n\n" + (list.join("\n") || "Пока нет сообщений."));
  }
  if (raw === "админы") {
    const staff = users.map(([id]) => [id, chatRole(state, Number(m.peer_id), Number(id), cfg)])
      .filter(([,role]) => role !== roles[0]).sort((a,b) => roles.indexOf(b[1]) - roles.indexOf(a[1]));
    const rows = staff.slice(0,30).map(([id,role]) => tag(id) + " · " + role);
    if (staff.length > rows.length) rows.push("И ещё " + (staff.length - rows.length));
    return reply("🛡 Команда NOVA · кто писал в этой беседе\nРоли бота могут отличаться от прав VK.\n\n" +
      (rows.join("\n") || "Пока никто из команды здесь не писал."));
  }
  return reply("✦ NOVA BOT · Беседа\n\nС тех пор, как бот ведёт учёт\n" +
    "Активных участников — " + users.length + "\nСообщений — " + (chat?.messages ?? 0) +
    "\n\nПравила · Приветствие · Актив · Админы\n«Настройки беседы» — как изменить текст.");
}
