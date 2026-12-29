import { randomInt } from "node:crypto";
import { audit, chatRole, isId, member, roles, stats } from "./bot-state.mjs";
import { advanceMenu, guide, labelCommand } from "./bot-menu.mjs";
export { keyboard } from "./bot-menu.mjs";
import { greet, handleChat, recordChat } from "./bot-chat.mjs";
import { handleAccess } from "./bot-access.mjs";
import { handleModeration, intercept } from "./bot-moderation.mjs";
import { handleFamily } from "./bot-family.mjs";
import { handleTeam } from "./bot-team.mjs";
import { handleEconomy } from "./bot-economy.mjs";
import { registryCommand, registryGate } from "./bot-registry.mjs";
const howToTag = "Набери @ и выбери человека из списка VK. Или ответь на его сообщение в чате и напиши команду без имени.";
const examples = {
  transfer:"перевести @Иван 25", warn:"предупредить @Иван спам", unwarn:"снять предупреждение @Иван",
  assign:"назначить @Иван модератор", remove:"снять роль @Иван", show:"роль @Иван",
  grant:"выдать монеты @Иван 50", set:"установить баланс @Иван 500"
};
const transferHelp = "💸 Перевод из твоего баланса\n\n" + examples.transfer +
  "\nИли ответь на сообщение участника командой «перевести 25».\n\n" + howToTag;
const manageHelp = (owner, moderator) => [
  "🛡 Управление NOVA", howToTag, "Проверить роль — «роль @Иван».",
  moderator ? "Предупреждения\n" + examples.warn + "\n" + examples.unwarn
    : "Предупреждения доступны с роли «Модератор».",
  owner ? "Роли\n" + examples.assign + "\n" + examples.remove +
    "\nДоступны " + roles.slice(0,-1).join(", ").toLowerCase() + ".\n\nМонеты\n" +
    examples.grant + " — добавить 50\n" + examples.set + " — заменить баланс на 500"
    : "Роли и начисление монет доступны владельцу бота.",
  "Роли и предупреждения общие для всех чатов NOVA. Права в самом VK не меняются."
].join("\n\n");
const direct = ["kick","ban","unban","mute","unmute","getban","getnick","nickhistory","removenick",
  "addmoder","removerole","addsenmoder","addzsa","aban","gsrole","gsrrole","gssnick","gsrnick","ssetnick","sremovenick","skick","getid","stats"];
const aliases = new Map([
  ...direct.map(cmd=>[cmd,cmd]), ["передать","transfer"],["warn","warn"],["unwarn","unwarn"],
  ["кик","kick"],["бан","ban"],["разбан","unban"],["мут","mute"],["размут","unmute"],
  ["снять мут","unmute"],["снять бан","unban"],["варны","warnings"],["getwarn","warnings"],
  ["история","history"],["warnhistory","history"],["setnick","nick"],["ник","nick"],
  ["принять","enlist"],["уволить","dismiss"],["ранг","rank"],["повысить","promote"],
  ["понизить","demote"],["жалоба","complain"],["семья пригласить","famInvite"],
  ["семья ранг","famRank"],["семья выгнать","famKick"],["дуэль","duel"],["дуэльбиз","bizduel"],
  ["доступбиз","bizaccess"],["профиль","stats"],["айди","getid"],
  ["назначить","assign"], ["выдать роль","assign"], ["роль","assign"],
  ["снять роль","remove"], ["разжаловать","remove"],
  ["предупредить","warn"], ["выдать предупреждение","warn"], ["варн","warn"],
  ["снять предупреждение","unwarn"], ["снять варн","unwarn"], ["снятьварн","unwarn"],
  ["перевести","transfer"], ["перевод","transfer"],
  ["выдать монеты","grant"], ["добавить монеты","grant"], ["начислить","grant"],
  ["установить баланс","set"], ["монеты","set"]
]);
const roleAliases = new Map([
  ["модер","Модератор"], ["модером","Модератор"], ["админ","Администратор"],
  ["админом","Администратор"], ["главный админ","Главный администратор"],
  ["главным админом","Главный администратор"], ["главным администратором","Главный администратор"],
  ["помощником","Помощник"], ["пользователем","Пользователь"], ["заместителем","Заместитель"],
  ["создателем","Создатель"], ["модератором","Модератор"], ["администратором","Администратор"]
]);
const tag = /(?:^|\s)(?:\[id(\d+)\|[^\[\]|\r\n]+\]|[@*]id(\d+)|(?:https?:\/\/)?vk\.(?:ru|com)\/id(\d+)\/?)(?=[\s,:]|$)[,:]?/giu;
function participantCommand(text, message) {
  if (/^(?:принять (?:отчет|жалобу)|дуэль(?:биз)? (?:принять|отмена|отказаться))(?: |$)/u.test(text)) return null;
  // VK identifies the selected user by the number before the pipe. Neither
  // the displayed name nor a forwarded message identifies a recipient.
  const ids = [];
  const plain = text.replace(tag, (_,native,short,link) => {
    ids.push(native ?? short ?? link);
    return " ";
  }).trim().replace(/\s+/g," ");
  const words = plain.split(" ");
  const pair = words.slice(0,2).join(" ");
  const verb = aliases.has(pair) ? pair : words[0];
  let action = aliases.get(verb);
  if (!action) return null;
  const args = words.slice(verb.split(" ").length);
  const replyTo = message.peer_id >= 2_000_000_000 ? message.reply_message : null;
  const author = isId(replyTo?.from_id) ? Number(replyTo.from_id) : null;
  const money = ["grant","set","transfer"].includes(action);
  const bad = error => ({action,error});
  if (ids.length > 1) return bad("Укажи только одного участника. Команда не выполнена.");
  if (/[\[\]@]|(?:^|\s)\*|vk\.(com|ru)\//u.test(plain) || (ids.length && !isId(ids[0]))) {
    return bad("Не удалось распознать участника. " + howToTag);
  }
  // In a reply, the one number in «перевести 25» is the amount, not an ID.
  const amountReply=money || ["mute","rank","famRank","duel","bizduel","nick","enlist"].includes(action);
  if (!ids.length && isId(args[0]) && !(author && amountReply &&
      (args.length === 1 || action==="mute" || (args.length === 2 && /^монет[ыа]?$/.test(args[1]))))) {
    ids.push(args.shift());
  }
  const self = ["getid","stats","getnick","getban","warnings","history"].includes(action);
  const target = ids.length ? Number(ids[0]) : author ?? (self && !args.length ? Number(message.from_id) : null);
  if (replyTo?.peer_id && Number(replyTo.peer_id) !== Number(message.peer_id)) {
    return bad("Ответь на сообщение участника в этой беседе.");
  }
  if (author && target !== author) return bad("Имя и ответ указывают на разных людей. Выбери одного участника.");
  if (action === "assign" && verb === "роль" && !args.length) action = "show";
  if (!target) {
    const sample=examples[action]??(verb+" @Иван"+({mute:" 10м",nick:" Storm",famRank:" 2",rank:" 2",duel:" 25",gsrole:" Модератор"}[action]??""));
    return bad("Пример — «"+sample+"».\n"+howToTag);
  }
  if (money && /^монет[ыа]?$/.test(args.at(-1))) args.pop();
  return {verb,action,target,value:args.join(" "),who:"[id" + target + "|id" + target + "]"};
}

function commandText(m, group) {
  let payload = m.payload;
  if (typeof payload === "string") {
    try { payload = JSON.parse(payload); } catch { payload = null; }
  }
  const command = [payload?.cmd,payload?.command].find(x=>typeof x==="string" && x.trim());
  const text = (command ?? (typeof m.text==="string"?m.text:"")).trim()
    .replace(new RegExp(`^\\[(?:club|public)${group}\\|[^\\]]+\\][\\s,:!—-]*`, "iu"), "")
    .replace(/^@novabots(?=[\s,:!]|$)[\s,:!]*/iu, "")
    .replace(/^[!/]\s*/u,"").trim();
  const label = labelCommand(text);
  return {text:label ?? text.replace(/^[\p{Extended_Pictographic}\uFE0F↩]+\s*/u,"").trim(),
    button:Boolean(command || label)};
}

const reply = (message, menu = "main") => ({ message, menu });
const number = s => /^(?:0|[1-9]\d*)$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : -1;
const denied = () => reply("⛔ Недостаточно прав.");

// Static URL inspection only. Never fetch user URLs or forward their query strings.
function inspectLink(input){
  const help="Укажи адрес сайта без паролей и личных ссылок. Пример — /проверка https://novastudion.netlify.app/";
  if(!input || input.length>1500 || /\s/.test(input)) return reply(help);
  try{
    const url=new URL(input);
    if(!/^https?:$/.test(url.protocol)) return reply(help);
    const flags=[];
    if(url.protocol!=="https:") flags.push("нет HTTPS");
    if(url.username||url.password) flags.push("в адресе есть данные входа");
    if(/(^|\.)xn--/.test(url.hostname)) flags.push("международный домен, проверь похожие символы");
    if(/^[\d.]+$|:/.test(url.hostname)) flags.push("IP вместо домена");
    if(!url.hostname.includes(".") || url.port) flags.push("локальный адрес или нестандартный порт");
    if(/^(?:vk\.cc|t\.co|bit\.ly|tinyurl\.com)$/.test(url.hostname)) flags.push("ссылка сокращена");
    return reply("🔎 Проверка формы адреса\n"+(flags.join("\n")||"Явных признаков в адресе не найдено.")+
      "\nСайт не открывался. Это не проверка содержимого и не гарантия безопасности.");
  }catch{return reply(help);}
}

export function handle(state, m, cfg, now) {
  const result=route(state,m,cfg,now);
  if(result?.menu==="main") {
    if(Number(m.peer_id)>2e9) result.menu="room";
    else if(cfg.owners.has(Number(m.from_id))) result.menu="ownerMain";
  }
  return result;
}

function route(state, m, cfg, now) {
  const id = Number(m.from_id), peer = Number(m.peer_id);
  const chat = peer>2e9;
  const gate=registryGate(state,m,cfg,now);
  if(gate!==undefined) return gate;
  const blocked=!m.dashboard && intercept(state,m,cfg,now);
  if(blocked) return blocked;
  if(m.action) return greet(state,m,cfg);
  if(m.dashboard && chat) (state.chats??={})[peer]??={};
  if(!m.dashboard) recordChat(state,m,now);
  if(!m.dashboard && chat && isId(m.conversation_message_id)){
    const recent=state.chats[peer].recent??=[];
    recent.push({cmid:Number(m.conversation_message_id),id});
    if(recent.length>50) recent.shift();
  }
  const user = member(state,id,now);
  if(!m.dashboard) {
    user.messages++;
    user.xp++;
  }
  const role=chatRole(state,peer,id,cfg);
  const gameKey=peer+":"+id;
  const input=commandText(m,cfg.group);
  let text=input.text;
  if(!m.dashboard){
    const raw=text.toLowerCase().replace(/ё/g,"е").replace(/\s+/g," ");
    const step=advanceMenu({state,m,raw,now,rank:cfg.owners.size?roles.indexOf(role):0,button:input.button});
    if(step?.message) return step;
    if(step?.command){
      text=step.command;
      m={...m,reply_message:null};
    } else if(/^[1-5]$/.test(text) && state.games[gameKey]?.expires>now) text="угадай "+text;
  }
  const parsed=text.toLowerCase().replace(/ё/g,"е").replace(/\s+/g," ");
  const raw=/^(?:[а-яa-z]+|мой профиль|главное меню|угадай число)[!?.,]+$/u.test(parsed)
    ? parsed.replace(/[!?.,]+$/, "") : parsed;
  const [cmd,...args]=raw.split(" ");
  const owner=cfg.owners.has(id);
  if(raw==="вход"){
    if(!owner || peer!==id || m.dashboard) return reply("🔒 Вход на сайт доступен владельцу только в личных сообщениях NOVA BOT.");
    return {login:true,menu:null};
  }
  const registry=registryCommand(state,m,cfg,raw,now);
  if(registry) return registry;
  const moderator=!!cfg.owners.size && roles.indexOf(role)>=2;
  const today=new Date(now).toISOString().slice(0,10);
  if (["меню","старт","start","начать","главная","главное меню","menu"].includes(raw)) {
    if(chat && ["start","старт"].includes(raw)) state.chats[peer].activatedAt??=now;
    const xp=user.xp%100;
    return reply("✦ NOVA BOT  /  "+(chat?"БЕСЕДА":"ЛИЧНЫЙ КАБИНЕТ")+
      "\n"+role+" · уровень "+(Math.floor(user.xp/100)+1)+"\n"+"▰".repeat(Math.floor(xp/10))+"▱".repeat(10-Math.floor(xp/10))+"  "+xp+" / 100 XP"+
      "\n\n💎 "+user.coins+" NOVA Coins · "+(user.lastDaily===today?"приз получен":"приз +100 доступен")+
      (chat?"\n\n/start · /правила · /состав · /управление":"\n\n/профиль · /игры · /семья · /баланс")+
      "\nВсе разделы — /помощь."+(owner&&!chat?"\n🔐 /чаты · /блокировки":""),chat?"room":owner?"ownerMain":"main");
  }
  const page=guide(raw,user);
  if(page) {
    if(!chat && ["moderation","logs","team"].includes(page.menu)) page.menu="guide";
    if(chat && raw==="санкции") {
      page.menu="sanctions";
      if(input.button) page.message="🛡 Санкции\nВыбери действие, затем отправь упоминание участника. Для мута выбери срок. Проверь данные и подтверди действие.\n\nСписок текстовых команд — /санкции.";
    }
    if(chat && raw==="права") {
      page.menu="roles";
      if(input.button) page.message="🔑 Роли в этой беседе\nВыбери действие и укажи участника. Для назначения нужна роль старшего модератора или выше.\n\nВсе команды — /права.";
    }
    return page;
  }
  if (["управление","роли","модерация","админка"].includes(raw)) {
    if(chat && input.button) return reply("🛡 Управление беседой\n\nСанкции — выбрать участника и действие.\nРоли — проверить или назначить права.\nЖурналы — посмотреть историю.\n\n"+(moderator?"Для действий в VK нужны права администратора беседы.":"Для модерации нужна роль модератора NOVA или выше."),"moderation");
    return reply(manageHelp(owner,moderator)+"\n\n/санкции · /права · /журналы · /серверы",chat?"moderation":"guide");
  }
  if (["как перевести","перевести","перевод","передать"].includes(raw)) return reply(transferHelp,"money");
  if(cmd==="проверка") return inspectLink(text.split(/\s+/).slice(1).join(" "));
  if(cmd==="bug"){
    if(chat||!args.length) return reply("Напиши в личные сообщения NOVA «/bug описание проблемы». Без паролей, ключей и личных данных. Заявка попадёт владельцу бота.");
    if(text.length>504 || /(?:vk[12]\.|[a-zA-Z0-9_-]{32,}|[\[\]@*&]|пароль|токен|секрет)/i.test(text)) return reply("До 500 символов, без ключей и упоминаний.");
    if(user.lastBug && now-user.lastBug<60000) return reply("Подожди минуту перед новым сообщением.");
    user.lastBug=now;
    const issues=state.issues??=[];
    const num=(issues.at(-1)?.num??0)+1;
    issues.push({num,id,body:text.slice(3).trim(),at:now});
    if(issues.length>100) issues.shift();
    return reply("Заявка № "+num+" записана. Она доступна владельцу NOVA.");
  }
  if(cmd==="ошибки" && owner && !chat){
    const rows=(state.issues??[]).slice().reverse().filter(x=>!args.length||Number(args[0])===x.num);
    return reply("Заявки /bug · "+rows.length+"\n"+rows.slice(0,5).map(x=>"#"+x.num+" · id"+x.id+" · "+x.body).join("\n")+"\n/ошибки номер — открыть заявку.");
  }
  const request = participantCommand(raw,m);
  const { action,target:targetId,value,who }=request??{};
  if(request?.error) return reply(request.error);
  const high = ["логадм","invlogs","inactivelist"].includes(raw) || action==="nickhistory";
  const restricted = ["warnlist","mutelogs","логкик","логбан","nlist","nonick","getacc","getbynick"].includes(cmd) ||
    (["history","warnings"].includes(action) && targetId!==id);
  if ((high && (!moderator || roles.indexOf(role)<3)) || (restricted && !moderator)) return denied();
  if(request && value && ["nick","enlist","complain","gssnick","ssetnick"].includes(action)) {
    const body = text.replace(tag," ").trim().replace(/\s+/g," ");
    request.value = body.slice(-value.length);
  }
  const ctx={state,m,raw,text,request,cfg,now,role};
  for(const handler of [handleModeration,handleAccess,handleChat,handleTeam,handleFamily,handleEconomy]){
    const answer=handler(ctx);
    if(answer) {
      if(["банк","положить","снять"].includes(cmd) && answer.menu==="money") answer.menu="bank";
      if(!chat && ["moderation","chat","reports","team"].includes(answer.menu)) answer.menu="guide";
      return answer;
    }
  }
  if(action==="getid") return reply("🪪 "+who+" · ID VK — "+targetId,"profile");
  if (["стата","стат","статистика"].includes(cmd)) {
    const s = stats(state);
    return reply(`📊 СТАТИСТИКА NOVA\n\nУчастников в базе: ${s.users}\nСообщений обработано: ${s.messages}\nПредупреждений: ${s.warns}\n\nС момента подключения бота.`);
  }
  if (action==="stats" || raw==="мой профиль") {
    const uid=targetId??id, u=state.users[uid];
    if(!u && !cfg.owners.has(uid)) return reply("Участник ещё не пользовался NOVA.","profile");
    const xp=u?.xp??0;
    return reply("👤 ПРОФИЛЬ NOVA · ID "+uid+"\nРоль: "+chatRole(state,peer,uid,cfg)+
      "\nУровень: "+(Math.floor(xp/100)+1)+" · "+xp+" XP\nСообщения: "+(u?.messages??0)+
      "\nПредупреждения: "+(u?.warns??0)+(uid===id?"\nБаланс: "+user.coins+" NOVA Coins":"")+
      (u?.vipUntil>now?"\n✦ VIP":""),"profile");
  }
  if (["баланс","деньги"].includes(cmd)) return reply("💎 Кошелёк · "+user.coins+" NOVA Coins\nБанк · "+(user.bank??0)+"\n\n/приз · /банк · /магазин · /экономика","money");
  if (["приз","ежедневно","дейлик","daily","бонус","забрать бонус"].includes(raw)) {

    if (user.lastDaily === today) return reply("⏳ Ты уже получил ежедневную награду. Возвращайся завтра.");
    if (!Number.isSafeInteger(user.coins + 100)) return reply("Достигнут предел баланса.");
    user.lastDaily = today;
    user.coins += 100;
    return reply(`🎁 Ежедневная награда: +100 NOVA Coins\nБаланс: ${user.coins}`);
  }
  const usage = () => reply("Пример — «" + examples[action] + "».\n" + howToTag);
  if (action === "transfer") {
    const amount = number(value);
    if (targetId === id) return reply("Нельзя перевести монеты самому себе.");
    if (amount < 1) return usage();
    if (user.coins < amount) return reply("Недостаточно NOVA Coins. У тебя " + user.coins + ".");
    const target = member(state, targetId, now);
    if (!Number.isSafeInteger(target.coins + amount)) return reply("Достигнут предел баланса получателя.");
    user.coins -= amount;
    target.coins += amount;
    audit(state, "transfer", id, targetId, { amount }, now);
    return reply("💸 " + who + " получил " + amount + " NOVA Coins. У тебя осталось " + user.coins + ".");
  }
  if (["топ опыта","рейтинг"].includes(raw)) {
    const top = Object.values(state.users).sort((a,b) => b.xp-a.xp || a.id-b.id).slice(0,10);
    return reply("🏆 ТОП NOVA\n\n" + top.map((u,i) => `${i+1}. ID ${u.id} — ${u.xp} XP`).join("\n"));
  }
  if (["игры","миниигры","мини"].includes(raw)) return reply("🎮 ИГРОВОЙ ЦЕНТР\n\n🎲 Кубик — бросок и награда\n🔢 Число — угадай число от 1 до 5", "games");
  if (raw === "кубик") {
    const roll = randomInt(1,7), reward = roll === 6 ? 30 : 5;
    if (!Number.isSafeInteger(user.coins + reward)) return reply("Достигнут предел баланса.");
    user.coins += reward;
    return reply(`🎲 Выпало: ${roll}\n${roll === 6 ? "✦ Джекпот!" : "Награда:"} +${reward} NOVA Coins\nБаланс: ${user.coins}`, "games");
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
  if (action === "warn" || action === "unwarn") {
    if (!moderator) return denied();
    const add = action === "warn";
    if (add ? value.length > 250 : value) return usage();
    const current = state.users[targetId] || { id: targetId };
    if (roles.indexOf(role) <= Math.max(roles.indexOf(chatRole(state,peer,targetId,cfg)),roles.indexOf(current.role))) {
      return reply("Можно предупреждать только участников с ролью ниже твоей.");
    }
    if (!add && !current.warns) return reply("У участника нет предупреждений.");
    const target = member(state, targetId, now);
    target.warns += add ? 1 : -1;
    target.roomWarns??={};
    if(add) target.roomWarns[peer]=(target.roomWarns[peer]??0)+1;
    else if(target.roomWarns[peer]) target.roomWarns[peer]--;
    audit(state,add?"warn":"unwarn",id,targetId,{peer,...(add?{reason:value||"без причины"}:{})},now);
    return reply((add ? "⚠️ Выдано предупреждение" : "✅ Снято предупреждение") +
      " · " + who + "\nПредупреждений осталось — " + target.warns);
  }
  if (action === "show") {
    return reply("👤 " + who + " · " + chatRole(state,peer,targetId,cfg));
  }
  if (action === "assign" || action === "remove") {
    if (!owner) return denied();
    if (cfg.owners.has(targetId)) return reply("Нельзя менять роль владельца этой командой.");
    if (action === "remove" && value) return usage();
    const roleName = action === "remove" ? roles[0] :
      roleAliases.get(value) ?? roles.slice(0,-1).find(r => r.toLowerCase() === value);
    if (!roleName) return reply("Напиши «назначить @Иван модератор» или ответь участнику «назначить модератор».\n" +
      "Доступны " + roles.slice(0,-1).join(", ").toLowerCase() + ".");
    member(state, targetId, now).role = roleName;
    audit(state, "role", id, targetId, {role:roleName,peer}, now);
    return reply("👑 " + who + " · " + roleName + "\nРоль действует во всех беседах NOVA BOT.");
  }
  if (action === "set" || action === "grant") {
    if (!owner) return denied();
    const amount = number(value), grant = action === "grant";
    if (amount < (grant ? 1 : 0)) return usage();
    const total = grant ? (state.users[targetId]?.coins ?? 100) + amount : amount;
    if (!Number.isSafeInteger(total)) return reply("Слишком большая сумма. Баланс не изменён.");
    member(state, targetId, now).coins = total;
    audit(state, grant ? "coins_grant" : "coins_set", id, targetId, {amount}, now);
    return reply("💰 " + who + (grant ? " · начислено " + amount : "") + "\nБаланс — " + total + " NOVA Coins.");
  }
  if (/^\s*\//.test(m.text??"")) return reply("Команда не найдена. Напиши /помощь или выбери раздел.","guide");
  // Unknown messages count towards XP, as before, but never trigger unsolicited replies.
  return null;
}
