import { randomInt } from "node:crypto";
import { isId } from "./bot-state.mjs";

const day = 86_400_000, minute = 60_000;
const ranks = ["Новичок","Участник","Ветеран","Заместитель","Глава"];
const reply = message => ({message, menu:"family"});
const tag = id => "[id" + id + "|id" + id + "]";
const normal = value => value.trim().normalize("NFKC").replace(/\s+/gu," ").toLowerCase().replace(/ё/g,"е");
const valid = name => /^[\p{L}\d][\p{L}\d _-]{0,29}$/u.test(name);
const size = team => Object.keys(team.members).length;
const help = [
  "🏠 Семьи NOVA · общие для всех бесед",
  "«семья создать Север» — основать семью",
  "«семья» — состав и приглашение",
  "«семья принять» или «семья отказаться» — ответить за 24 часа",
  "«семья выйти» — покинуть семью",
  "«семья топ» — рейтинг семей",
  "", "Глава семьи может ответить на сообщение участника",
  "«семья пригласить» · «семья ранг 3» · «семья выгнать»",
  "", "«семья ранги» — список рангов",
  "«семья ранги 2 Боец» — назвать ранг",
  "«семья удалить да» — распустить семью",
  "«война» — правила и вызовы"
].join("\n");
const warHelp = [
  "⚔ Война семей", "Глава пишет «война Север». Глава соперника отвечает «война принять» или «война отклонить» за 15 минут.",
  "Победителя определяет жребий. Он получает от соперника до 10 очков рейтинга. Следующий бой — через 24 часа."
].join("\n");
const leaderOnly = "Эта команда доступна главе семьи.";
const wait = (until,now) => Math.ceil((until-now)/minute) + " мин.";

function war(db, team, sender, name, now) {
  const {teams, wars, cooldown} = db;
  const match = leader => wars[leader] ?? Object.values(wars).find(w => w.to === leader);
  const duel = team && match(team.leader);
  if (!name || name === "помощь") {
    let status = "";
    if (duel) status = "Вызов «" + teams[duel.from].name + "» → «" + teams[duel.to].name + "». Осталось " + wait(duel.until,now);
    else if (team?.result) status = team.result;
    return reply([warHelp,status].filter(Boolean).join("\n\n"));
  }
  if (team?.leader !== sender) return reply(leaderOnly);
  if (name === "принять" || name === "отклонить") {
    if (duel?.to !== sender) return reply("Нет входящего вызова. Срок ответа — 15 минут.");
    delete wars[duel.from];
    if (name === "отклонить") return reply("Вызов отклонён. Рейтинг не изменился.");
    const rival = teams[duel.from];
    const [winner, loser] = randomInt(2) ? [team,rival] : [rival,team];
    const points = Math.min(10,loser.rating);
    winner.rating += points;
    loser.rating -= points;
    cooldown[sender] = cooldown[duel.from] = now + day;
    team.result = rival.result = "🏆 Победа семьи «" + winner.name + "»!\n«" + winner.name + "» — " +
      winner.rating + " (+" + points + ") · «" + loser.name + "» — " + loser.rating + " (−" + points + ")";
    return reply(team.result);
  }
  const rival = Object.values(teams).find(t => normal(t.name) === name);
  if (!rival || rival === team) return reply("Укажи название другой семьи из «семья топ».");
  if (duel || match(rival.leader)) return reply("У одной из семей уже есть вызов. Напиши «война».");
  const until = Math.max(cooldown[sender] || 0,cooldown[rival.leader] || 0);
  if (until > now) return reply("До следующего боя нужно подождать " + wait(until,now));
  if (db.nextCall[sender] > now) return reply("Новый вызов через " + wait(db.nextCall[sender],now));
  db.nextCall[sender] = now + 15*minute;
  wars[sender] = {from:sender,to:rival.leader,until:now+15*minute};
  return reply("⚔ «" + team.name + "» вызывает «" + rival.name + "».\n" + tag(rival.leader) +
    ", ответь «война принять» или «война отклонить» в течение 15 минут. Ставка — до 10 очков рейтинга.");
}

export function handleFamily({ state, m, raw, text = raw, request, now }) {
  if (!/^(семья|война)(?:\s|$)/u.test(raw)) return null;
  if (!isId(m.from_id)) return null;
  const sender = Number(m.from_id);
  if (raw === "семья помощь") return reply(help);
  const db = state.families ??= { teams:{}, invites:{}, wars:{}, cooldown:{}, nextCall:{} };
  const {teams, invites, wars} = db;
  for (const map of [invites,wars,db.cooldown,db.nextCall]) {
    for (const [k,v] of Object.entries(map)) if ((v.until ?? v) <= now) delete map[k];
  }
  const all = Object.values(teams);
  const familyOf = id => all.find(t => t.members[id]);
  const team = familyOf(sender);
  if (raw.startsWith("война")) return war(db,team,sender,normal(raw.slice(5)),now);
  const cmd = raw.slice(5).trim();
  if (cmd === "топ") {
    const rows = all.sort((a,b) => b.rating-a.rating || a.leader-b.leader).slice(0,10)
      .map((t,i) => (i+1) + ". " + t.name + " — " + t.rating + " · участников " + size(t));
    return reply("🏆 Рейтинг семей NOVA\n\n" + (rows.join("\n") || "Пока нет семей. Напиши «семья создать Север»."));
  }
  if (/^создать(?: |$)/u.test(cmd)) {
    if (team) return reply("Ты уже состоишь в семье.");
    const name = text.trim().split(/\s+/u).slice(2).join(" ").normalize("NFKC");
    if (!valid(name) || ["принять","отклонить","помощь"].includes(normal(name))) {
      return reply("Напиши «семья создать Север». До 30 символов — буквы, цифры, пробелы, дефис или подчёркивание.");
    }
    if (all.some(t => normal(t.name) === normal(name))) return reply("Такое название уже занято.");
    teams[sender] = { leader:sender,name,members:{[sender]:5},ranks:[...ranks],rating:100 };
    delete invites[sender];
    return reply("🏠 Семья «" + name + "» создана. Ответь на сообщение друга командой «семья пригласить».");
  }
  if (!team) {
    const invite = invites[sender], offered = teams[invite?.from];
    if (!offered) return reply("У тебя пока нет семьи или активного приглашения. Напиши «семья помощь».");
    if (cmd === "отказаться") {
      delete invites[sender];
      return reply("Приглашение отклонено.");
    }
    if (cmd !== "принять") return reply("🏠 Тебя зовут в семью «" + offered.name + "». Ответь «семья принять» или «семья отказаться». Осталось " + wait(invite.until,now));
    if (size(offered) >= 50) return reply("В семье уже 50 участников.");
    offered.members[sender] = 1;
    delete invites[sender];
    return reply("Ты вступил в семью «" + offered.name + "».");
  }
  if (!cmd) {
    const rows = Object.entries(team.members).sort((a,b) => b[1]-a[1])
      .map(([id,n]) => tag(id) + " · " + team.ranks[n-1] + (n===5 ? " 👑" : ""));
    return reply("🏠 " + team.name + " · " + team.rating + " очков\nУчастников — " + rows.length + "\n\n" + rows.join("\n"));
  }
  if (cmd === "ранги") return reply(team.ranks.map((r,i) => (i+1)+". "+r).join("\n") + "\n\nГлава может написать «семья ранги 2 Боец».");
  if (cmd === "выйти") {
    if (sender === team.leader) return reply("Глава не может выйти. Для роспуска напиши «семья удалить да».");
    delete team.members[sender];
    return reply("Ты покинул семью «" + team.name + "».");
  }
  if (team.leader !== sender) return reply(leaderOnly);
  if (cmd === "удалить да") {
    for (const [id,i] of Object.entries(invites)) if (i.from === sender) delete invites[id];
    for (const w of Object.values(wars)) if ([w.from,w.to].includes(sender)) delete wars[w.from];
    delete teams[sender];
    return reply("Семья «" + team.name + "» распущена.");
  }
  if (cmd.startsWith("удалить")) return reply("Для роспуска семьи напиши «семья удалить да».");
  if (cmd.startsWith("ранги ")) {
    const [, ,n,...words] = text.trim().split(/\s+/u);
    const title = words.join(" ").normalize("NFKC");
    if (!/^[1-5]$/.test(n) || !valid(title)) return reply("Напиши «семья ранги 2 Боец». Название до 30 символов.");
    team.ranks[Number(n)-1] = title;
    return reply("Ранг " + n + " теперь называется «" + title + "».");
  }
  const {action,target,value=""} = request ?? {};
  if (!["famInvite","famRank","famKick"].includes(action)) return reply(help);
  if (!isId(target) || Number(target) === sender || (action !== "famRank" && value)) {
    return reply("Ответь на сообщение другого участника.");
  }
  if (action === "famInvite") {
    if (familyOf(target)) return reply("Участник уже состоит в семье.");
    if (invites[target]) return reply("У участника уже есть действующее приглашение.");
    if (size(team) >= 50) return reply("В семье уже 50 участников.");
    invites[target] = {from:sender,until:now+day};
    return reply(tag(target) + ", тебя зовут в семью «" + team.name + "». Напиши «семья принять» или «семья отказаться» в течение 24 часов.");
  }
  if (!team.members[target]) return reply("Участника нет в твоей семье.");
  if (action === "famKick") {
    delete team.members[target];
    return reply(tag(target) + " исключён из семьи.");
  }
  if (!/^[1-4]$/.test(value)) return reply("Ответь на сообщение участника командой «семья ранг 3». Доступны ранги от 1 до 4.");
  team.members[target] = Number(value);
  return reply(tag(target) + " получает ранг «" + team.ranks[Number(value)-1] + "».");
}
