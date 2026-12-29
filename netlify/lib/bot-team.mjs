import { chatRole, isId, roles } from "./bot-state.mjs";

const rosterActions = new Set(["enlist", "dismiss", "rank", "promote", "demote"]);
const nickActions = new Set(["nick", "removenick", "getnick", "nickhistory"]);
const help = [
  "🏢 Организация этой беседы", "организация Север — задать название",
  "состав — список участников", "карточка · мой ранг — твои данные",
  "", "Управление с роли «Администратор»",
  "принять @Иван Иван Северный", "ник @Иван Иван Новый", "ранг @Иван 3",
  "повысить @Иван", "понизить @Иван", "уволить @Иван", "",
  "Выбери человека из списка VK или ответь на его сообщение без упоминания.",
  "Игровой ранг от 1 до 10 не меняет права в боте и VK.",
  "", "Ники всей беседы", "/nlist · /nonick · /getnick @Иван · /nickhistory @Иван",
  "/getacc Иван Новый · /getbynick Иван", "С роли «Модератор» — /setnick @Иван Иван Новый · /removenick @Иван"
].join("\n");
const how = [
  "📋 Отчёты и жалобы", "отчёт Провёл тренировку — для участников состава",
  "жалоба @Иван Спам — сообщить о проблеме", "мои отчёты · мои жалобы — проверить статус",
  "отчёты · жалобы — список для руководителя", "показать отчёт 1 · показать жалобу 2",
  "принять отчёт 1 · отклонить отчёт 1", "закрыть жалобу 2 · отклонить жалобу 2",
  "", "Сообщения и ответы видны всей беседе. Не пиши личные данные."
].join("\n");

// Never replay a VK mention, mass tag or formatting control from user input.
const clean = value => String(value ?? "").normalize("NFKC")
  .replace(/[\p{Cc}\p{Cf}@*\[\]|&]/gu, " ").replace(/\s+/g, " ").trim();
const unsafe = value => /[@*\[\]|&]|:\/\/|[\p{L}\d]\.\p{L}{2}/u.test(value.normalize("NFKC"));
const fold = value => clean(value).toLowerCase().replace(/ё/g,"е");
const newTeam = () => ({ name: "Организация", members: {}, reports: [], nextId: 1 });
export const getNick = (state, peer, id) => state.teams?.[peer]?.nicks?.[id] ?? "";
export const getNickIds = (state, peer) => Object.keys(state.teams?.[peer]?.nicks ?? {}).map(Number);

// Trusted callers check role hierarchy before writing. Nicknames belong to
// the chat, so leaving an in-game organisation does not erase the VK alias.
export function setNick(state, peer, id, name, actor, now) {
  if (!isId(peer) || Number(peer) <= 2_000_000_000 || !isId(id) || !isId(actor) || typeof name !== "string") return false;
  const nick = clean(name), old = getNick(state, peer, id);
  if (name !== "" && (!nick || nick.length > 32 || unsafe(name) || unsafe(nick))) return false;
  if (old === nick) return true;
  if (nick && getNickIds(state, peer).some(uid => uid !== Number(id) && fold(getNick(state, peer, uid)) === fold(nick))) return false;
  const team = (state.teams ??= {})[peer] ??= newTeam();
  team.nicks ??= {};
  if (nick) team.nicks[id] = nick;
  else delete team.nicks[id];
  (team.history ??= []).push({ id: Number(id), old, nick, actor: Number(actor), at: now });
  if (team.history.length > 150) team.history.shift();
  return true;
}
const teamReply = message => ({ message, menu: "team" });
const reportReply = message => ({ message, menu: "reports" });
const page = (rows, n, command, render) => {
  const max = Math.max(1, Math.ceil(rows.length / 10));
  if (!Number.isSafeInteger(n) || n < 1 || n > max) return "Выбери страницу от 1 до " + max + ".";
  if (!rows.length) return "Пока пусто.";
  return rows.slice((n - 1) * 10, n * 10).map(render).join("\n") +
    (n < max ? "\n\nДалее — «" + command + " " + (n + 1) + "»." : "");
};

export function handleTeam({ state, m, raw, text = raw, request, cfg, now }) {
  raw = raw.replace(/ё/g, "е");
  const { action, target, value = "" } = request ?? {};
  const nickCmd = /^(nlist|nonick|getacc|getbynick|rnickall)(?: (.+))?$/.exec(raw);
  const lineup = /^(организация|состав|карточка|моя карточка|мой ранг|мой ник|управление составом)(?: (.+))?$/.exec(raw);
  const list = /^(мои )?(отчеты|жалобы)(?: (\d+))?$/.exec(raw);
  const review = /^(показать|принять|отклонить|закрыть) (отчет|жалобу)(?: #?(\d+))?$/.exec(raw);
  const submit = /^отчет(?: |$)/.test(raw);
  const reports = submit || list || review || action === "complain" || raw === "как отчитаться";
  if (!reports && !lineup && !nickCmd && !nickActions.has(action) && !rosterActions.has(action)) return null;
  const reply = reports ? reportReply : teamReply;
  const id = Number(m.from_id), peer = Number(m.peer_id);
  if (!isId(id) || !isId(peer) || peer <= 2_000_000_000) return reply("Эта команда доступна только в беседе.");
  if (raw === "управление составом") return teamReply(help);
  if (raw === "как отчитаться") return reportReply(how);

  const level = uid => roles.indexOf(chatRole(state, peer, Number(uid), cfg));
  const rank = level(id);
  const manager = cfg.owners.size > 0 && rank >= roles.indexOf("Администратор");
  const canEdit = uid => (cfg.owners.has(id) && id === Number(uid)) ||
    rank > Math.max(level(uid), roles.indexOf(state.users[uid]?.role), roles.indexOf(state.chats?.[peer]?.roles?.[uid]));
  const denied = () => reply("Управление доступно с роли «Администратор» в NOVA BOT.");
  const team = state.teams?.[peer] ?? newTeam();
  const save = () => (state.teams ??= {})[peer] ??= team;
  const self = team.members[id];
  const nickOf = uid => getNick(state, peer, uid);
  const label = u => nickOf(u.id) ? nickOf(u.id) + " (id" + u.id + ")" : "id" + u.id;
  const nickError = () => reply("Укажи свободный ник до 32 символов без ссылок и упоминаний.");
  if (nickActions.has(action)) {
    if (!isId(target) || (action !== "nick" && value)) return reply("Укажи одного участника.");
    if (action === "getnick") return reply(nickOf(target) ? label({id:target}) : "Ник не задан.");
    if (action === "nickhistory") {
      const history = (team.history ?? []).filter(h => h.id === Number(target)).slice(-10).reverse();
      return reply("История ников id" + target + "\n" + (history.map(h =>
        (h.old || "без ника") + " → " + (h.nick || "без ника")).join("\n") || "Пока нет записей."));
    }
    if (!cfg.owners.size || rank < roles.indexOf("Модератор")) return reply("Менять ники можно с роли «Модератор».");
    if (!canEdit(target)) return reply("Можно менять ники только участникам с ролью ниже твоей.");
    if (action === "nick" && !value) return nickError();
    if (!setNick(state, peer, target, value, id, now)) return nickError();
    return reply(action === "nick" ? "✅ Новый ник — " + label({id:target}) : "Ник id" + target + " снят.");
  }
  if (nickCmd || raw === "мой ник") {
    if (!nickCmd) return reply(nickOf(id) || "Ник не задан.");
    const [, cmd, arg] = nickCmd;
    const ids = getNickIds(state, peer);
    if (cmd === "rnickall") {
      if (!manager) return denied();
      if (arg !== "да") return reply("Подтверди сброс доступных тебе ников в этой беседе командой «/rnickall да».");
      const editable = ids.filter(canEdit);
      for (const uid of editable) setNick(state, peer, uid, "", id, now);
      return reply("Снято ников в этой беседе — " + editable.length + ".");
    }
    if (cmd === "getacc" || cmd === "getbynick") {
      const query = fold(arg);
      if (!query) return reply("Напиши «/" + cmd + " Иван».");
      const matches = ids.filter(uid => cmd === "getacc" ? fold(nickOf(uid)) === query : fold(nickOf(uid)).includes(query));
      return reply(matches.slice(0, 15).map(uid => label({id:uid})).join("\n") +
        (matches.length > 15 ? "\nУточни запрос, чтобы увидеть остальные совпадения." : "") || "Ник не найден.");
    }
    const missing = cmd === "nonick";
    const known = missing ? [...new Set([...Object.keys(state.chats?.[peer]?.counts ?? {}), ...Object.keys(team.members)])]
      .filter(uid => isId(uid) && !nickOf(uid)) : ids;
    return reply((missing ? "Без ника среди известных участников" : "Ники беседы") + " · " + known.length + "\n" +
      page(known, Number(arg ?? 1), "/" + cmd, uid => label({id:uid})));
  }
  const original = text.trim().match(/^(?:организация|отч[её]т)\s+(.+)$/isu)?.[1];
  if (lineup) {
    const [, cmd, arg] = lineup;
    const people = Object.values(team.members);
    if (cmd === "организация") {
      if (arg) {
        if (!manager) return denied();
        const name = clean(original ?? arg);
        if (!name || name.length > 50 || unsafe(name)) return reply("Укажи название до 50 символов без ссылок.");
        team.name = name;
        save();
      }
      return reply("🏢 " + team.name + "\nВ составе — " + people.length + "\nСостав · управление составом · отчёты");
    }
    if (cmd === "состав") {
      people.sort((a,b) => b.rank - a.rank || a.id - b.id);
      return reply("👥 " + team.name + " · " + people.length + "\n" +
        page(people, Number(arg ?? 1), cmd, u => "Ранг " + u.rank + " · " + label(u)));
    }
    if (arg) return null;
    return reply(self ? "🪪 " + team.name + "\n" + label(self) + "\nРанг " + self.rank + " из 10" :
      "Тебя пока нет в составе этой беседы. Обратись к администратору.");
  }
  if (rosterActions.has(action)) {
    if (!manager) return denied();
    if (!isId(target)) return reply(help);
    if (!canEdit(target)) {
      return reply("Можно управлять только участниками с ролью ниже твоей.");
    }
    const u = team.members[target];
    if (action !== "enlist" && !u) return reply("Участника нет в составе этой беседы.");
    if (["dismiss", "promote", "demote"].includes(action) && value) return reply(help);
    if (action === "dismiss") {
      delete team.members[target];
      return reply("Участник " + label(u) + " исключён из состава этой беседы.");
    }
    if (action === "enlist") {
      if (u) return reply("Участник уже в составе. Для смены ника напиши «ник @Иван Иван Новый».");
      if (value && !setNick(state, peer, target, value, id, now)) return nickError();
      const person = { id: Number(target), rank: 1 };
      save().members[target] = person;
      return reply("✅ В составе — " + label(person));
    }
    const rank = action === "rank" ? (/^(?:[1-9]|10)$/.test(value) ? Number(value) : 0) :
      u.rank + (action === "promote" ? 1 : -1);
    if (rank < 1 || rank > 10) return reply("Допустимый ранг от 1 до 10. Ранг не изменён.");
    u.rank = rank;
    return reply("🎖 " + label(u) + " · ранг " + rank);
  }

  // IDs are shared across both queues within this chat. Keep pending items
  // when trimming the archive, and never recycle a previously issued number.
  const complaint = action === "complain" || list?.[2] === "жалобы" || review?.[2] === "жалобу";
  const kind = complaint ? "Жалоба" : "Отчёт";
  const records = team.reports.filter(r => r.complaint === complaint);
  if (submit || action === "complain") {
    if (!complaint && !self) return reply("Сдавать отчёты могут только участники состава этой беседы.");
    if (complaint && (!isId(target) || Number(target) === id)) return reply("Укажи другого участника и причину жалобы.");
    const body = clean(complaint ? value : original ?? raw.slice(5));
    if (!body || body.length > 500 || unsafe(body)) return reply("Укажи текст до 500 символов без ссылок.\n" + how);
    if (records.filter(r => !r.done && r.by === id).length >= 5) return reply("На проверке уже пять твоих заявок. Дождись решения.");
    if (records.length >= 100) {
      const old = records.find(r => r.done);
      if (!old) return reply("Очередь заполнена. Попроси администратора проверить заявки.");
      team.reports.splice(team.reports.indexOf(old), 1);
    }
    const number = team.nextId++;
    team.reports.push({ id: number, by: id, at: now, complaint, target: complaint ? Number(target) : null, body });
    save();
    return reply("📨 " + kind + " №" + number + " на проверке.\nСтатус — «" + (complaint ? "мои жалобы" : "мои отчёты") + "».");
  }
  const summary = r => "№" + r.id + " · id" + r.by + (r.complaint ? " → id" + r.target : "") + " · " + (r.done || "на проверке");
  if (list) {
    const mine = !!list[1] || !manager;
    const title = (mine ? "мои " : "") + (complaint ? "жалобы" : "отчёты");
    const rows = records.filter(r => !mine || r.by === id).sort((a,b) => Number(!!a.done) - Number(!!b.done) || b.id - a.id);
    return reply("📋 " + title + "\n" + page(rows, Number(list[3] ?? 1), title, summary) +
      "\n\n" + (rows.length ? "Подробнее — «показать " + (complaint ? "жалобу " : "отчёт ") + rows[0].id + "»." : "Напиши «как отчитаться»."));
  }
  const [, verb, , number] = review;
  if (!number || (verb === "принять" && complaint) || (verb === "закрыть" && !complaint)) return reply(how);
  if (!manager && verb !== "показать") return denied();
  const r = records.find(item => item.id === Number(number) && (manager || item.by === id));
  if (!r) return reply("Такой записи нет в доступном тебе списке.");
  if (verb === "показать") return reply(kind + " " + summary(r) + "\n" + r.body);
  if (r.done) return reply(kind + " " + summary(r));
  if (r.target === id) return reply("Жалобу на тебя должен рассмотреть другой администратор.");
  r.done = verb === "отклонить" ? (complaint ? "отклонена" : "отклонён") : complaint ? "закрыта" : "принят";
  r.manager = id;
  r.decidedAt = now;
  return reply(kind + " " + summary(r));
}
