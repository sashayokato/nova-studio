import { randomInt } from "node:crypto";
import { isId } from "./bot-state.mjs";
const home = ["↩ Меню","меню","primary"];
const back = [home];
const helpButton = ["📖 Команды","помощь"];
const profile = ["👤 Профиль","профиль"];
const games = ["🎮 Игры","игры"];
const money = ["💎 Баланс","баланс"];
const prize = ["🎁 Приз","ежедневно","positive"];
const family = ["🏠 Семья","семья"];
const control = ["🛡 Управление","управление","primary"];
const group = ["💬 Беседа","беседа","primary"];
const team = ["🎖 Состав","состав"];
const reports = ["📋 Отчёты","отчёты"];
const helpNav = [helpButton,home];
const cancel = ["Отменить ввод","отменить ввод","negative"];
const stop = [cancel,home];
const bank = ["🏦 Банк","банк"];
const transfer = ["💸 Перевод","как перевести"];
const amountButton = n=>["💰 "+n,"сумма "+n,"primary"];
const menus = {
  owner: [[["🌐 Вход на сайт","вход","primary"]],[["💬 Чаты VK","чаты","primary"],["📚 Известные","известные"]],[["⛔ Блокировки","блокировки"],["🔐 Как блокировать","владелец"]],[["📝 Ошибки","ошибки"],home]],
  main: [[profile,money],[prize,games],[family,transfer],[["🏆 Топ","топ"],["📊 Статистика","стата"]],[helpButton]],
  room: [[group,control],[team,family],[profile,money],[prize,games],[helpButton]],
  profile: [[["🪪 Мой ID","getid"],["🏆 Топ","топ"]],[money,prize],[["📊 Статистика","стата"],family],helpNav],
  chat: [[["📜 Правила","правила"],["👋 Приветствие","приветствие"]],[["⚡ Актив","актив"],["👑 Админы","staff"]],[team,reports],[["⚙ Настройки","settings"],control],back],
  moderation: [[["🛡 Санкции","санкции"],["🔑 Роли","права"]],[["⚠ Варны","warnlist"],["🔇 Муты","mutelist"]],[["⛔ Баны","banlist"],["📑 Журналы","журналы"]],[["🚩 Жалобы","жалобы"],["⚙ Сервер","серверы"]],[group,home]],
  team: [[team,["🪪 Мой ранг","карточка"]],[["➕ Управление составом","управление составом"]],[["✏ Ники","ники"],reports],[group,home]],
  reports: [[["📝 Как отчитаться","как отчитаться"],["🗂 Мои отчёты","мои отчёты"]],[reports,["🚩 Жалобы","жалобы"]],[team,home]],
  family: [[family,["🏅 Ранги","семья ранги"]],[["⚔ Войны","война"],["🏆 Топ семей","семья топ"]],[["🔑 Управление семьёй","семья помощь"]],back],
  money: [[bank,transfer],[["🏪 Бизнес","бизнес"],["💠 Магазин","магазин"]],[prize,["🏆 Топ","топ"]],[["🤝 Добрые дела","топблаго"],["📚 Экономика","экономика"]],back],
  bank: [[["📥 Положить","мастер положить","positive"],["📤 Снять","мастер снять"]],[transfer,money],back],
  sanctions: [[["⚠ Выдать варн","мастер warn"],["✅ Снять варн","мастер unwarn"]],[["🔇 Мут","мастер mute"],["🔊 Снять мут","мастер unmute"]],[["⛔ Бан","мастер ban"],["🔓 Разбан","мастер unban"]],[["👟 Исключить","мастер kick"],["📋 Варны","warnlist"]],[control,home]],
  roles: [[["👑 Админы","staff"],["🔎 Узнать роль","мастер роль"]],[["🛡 Дать модератора","мастер addmoder"],["➖ Снять роль","мастер removerole"]],[control,home]],
  select: [stop],
  amount: [[10,25,50].map(amountButton),[100,250,500].map(amountButton),stop],
  duration: [[["5 мин","срок 5"],["10 мин","срок 10"],["30 мин","срок 30"]],[["1 час","срок 60"],["1 день","срок 1440"]],stop],
  business: [[["🏪 Бизнес","бизнес"],["📊 Топ бизнеса","топбиз"]],[["🔨 Аукцион","аукцион"],["💠 Магазин","магазин"]],[["📚 Экономика","экономика"],money],back],
  games: [[["🎲 Кубик","кубик","positive"],["🔢 Число","число"]],[["⚔ Правила дуэли","дуэли"],["🎰 Правила рулетки","рулетки"]],[money,home]],
  guesses: [...[[1,2,3],[4,5]].map(row=>row.map(n=>[String(n),"угадай "+n,"primary"])),[games,home]],
  guide: [[["💬 Чат и ники","ники"],["🛡 Модерация","санкции"]],[["🔑 Права","права"],["⚙ Привязка","серверы"]],[["💰 Экономика","экономика"],["🏠 Семьи","семья помощь"]],[["📖 Формат справки","хелпрежим"],["🌐 Ссылки","info"]],back],
  logs: [[["🔇 История мутов","mutelogs"],["⛔ История банов","логбан"]],[["👟 Кики","логкик"],["👑 Роли","логадм"]],[["📩 Входы","invlogs"],["🕒 Неактивные","inactivelist"]],[control,home]]
};
menus.ownerMain=[...menus.main.slice(0,-1),[helpButton,["🔐 Владелец","владелец","primary"]]];
// Older VK clients sometimes deliver a text button without its payload.
// Match the entire label, not a prefix of a normal message.
const normalized = s=>s.replace(/\uFE0F/g,"").trim().replace(/\s+/g," ").toLowerCase().replace(/ё/g,"е");
const byLabel=new Map();
for(const rows of Object.values(menus)) for(const [label,cmd] of rows.flat()) {
  if(!/^\d+$/.test(label)) byLabel.set(normalized(label),cmd);
}
export const labelCommand = label=>typeof label==="string"?byLabel.get(normalized(label)):undefined;

export function keyboard(name,inline) {
  const match = /^confirm:(\d{6})$/.exec(name);
  const approval = /^approve:(\d{6})$/.exec(name);
  const rows = approval ? [[["Подтвердить №"+approval[1],"согласен "+approval[1],"positive"],cancel]]
    : match ? [[["Подтвердить "+match[1],"подтвердить "+match[1],"negative"],["Отмена","отмена"]]]
    : menus[name] ?? menus.main;
  return JSON.stringify({
    ...(inline ? {inline:true} : {one_time:false,inline:false}),
    buttons:rows.map(row=>row.map(([label,cmd,color])=>({
      action:{type:"text",label,payload:JSON.stringify({cmd})},...(color?{color}:{})
    })))
  });
}
const actions = new Map([
  ["перевести","Перевод"],["положить","Положить в банк"],["снять","Снять из банка"],
  ["warn","Выдать предупреждение"],["unwarn","Снять предупреждение"],["mute","Ограничить сообщения"],
  ["unmute","Снять мут"],["ban","Заблокировать в беседе"],["unban","Снять бан"],["kick","Исключить из беседы"],
  ["роль","Узнать роль"],["addmoder","Назначить модератором"],["removerole","Снять роль в беседе"]
]);
const requiresTarget = op=>!["положить","снять"].includes(op);
const targetPrompt = (op,chat)=>actions.get(op)+" · выбери участника\n\n"+
  "Отправь его упоминание из списка VK или id123 с его номером."+
  (chat?" Можно ответить на его сообщение словом «выбрать».\nЕсли бот видит только команды, напиши /выбрать @Иван.":"")+
  "\n\nНа выбор есть 2 минуты. Для отмены — /отмена.";
const amountPrompt = (step,user)=>actions.get(step.op)+(step.target?" · id"+step.target:"")+
  "\nДоступно "+(step.op==="снять" ? user.bank??0 : user.coins)+" NOVA Coins."+
  "\n\nВыбери сумму кнопкой или напиши /сумма 75. Монеты спишутся только после подтверждения.";

// Menu steps never store free-form chat messages. Only the same sender in the
// same conversation can continue. Final commands use the ordinary permission,
// amount and VK confirmation checks in the main dispatcher.
export function advanceMenu({state,m,raw,now,rank,button}) {
  const peer=Number(m.peer_id), id=Number(m.from_id), chat=peer>2e9;
  const key=peer+":"+id, user=state.users[id];
  const steps=state.menuSteps;
  let step=steps?.[key];
  if(step?.until<=now){ delete steps[key]; step=null; }
  const say=(message,menu="main")=>({message,menu});
  const finish=command=>{delete state.menuSteps[key];return {command};};
  const expired=()=>say("Этот шаг уже завершён или время вышло. Открой меню и выбери действие ещё раз.");
  const start = raw==="как перевести" || raw==="перевод" ? "перевести" :
    raw.startsWith("мастер ") ? raw.slice(7) : "";
  if(actions.has(start)) {
    if(!["перевести","положить","снять"].includes(start)){
      if(!chat) return say("Выбери «Управление» в меню нужной беседы.");
      const need=["unban","addmoder","removerole"].includes(start)?3:start==="роль"?0:2;
      if(rank<need) return say(need===3?"Нужна роль старшего модератора или выше.":"Нужна роль модератора или выше.","chat");
    }
    const pending=state.menuSteps??={};
    for (const [k,v] of Object.entries(pending)) if(v.until<=now) delete pending[k];
    step=pending[key]={op:start,until:now+120000,stage:requiresTarget(start)?"target":"amount"};
    return step.stage==="target"?say(targetPrompt(start,chat),"select"):say(amountPrompt(step,user),"amount");
  }
  const approve=/^(?:согласен |подтвердить №)(\d{6})$/.exec(raw);
  if (approve) {
    if(!step || step.stage!=="confirm" || step.nonce!==approve[1]) return expired();
    return finish([step.op,step.target,step.amount].filter(Boolean).join(" "));
  }
  if(raw==="отменить ввод" || (step && raw==="отмена")) {
    if(step) delete steps[key];
    return say("Ввод отменён. Ничего не изменилось.");
  }
  const value=/^(сумма|срок) (\d+)$/.exec(raw);
  if(!step) return value && (m.payload || /^(?:[!/]|💰)/u.test(m.text??"")) ? expired() : null;
  const confirm=()=>{
    step.stage="confirm";
    step.nonce=String(randomInt(100000,1000000));
    const detail=(step.target?"\nУчастник · [id"+step.target+"|id"+step.target+"]":"")+
      (step.amount?"\nСумма · "+step.amount+" NOVA Coins":"");
    return say(actions.get(step.op)+detail+"\n\nПроверь данные и нажми «Подтвердить» или напиши /согласен "+step.nonce+".","approve:"+step.nonce);
  };
  if(step.stage==="target"){
    const arg=raw.replace(/^выбрать(?: |$)/u,"");
    const match=/^(?:\[id(\d+)\|[^\[\]|]+\]|(?:[@*]?id|(?:https?:\/\/)?vk\.(?:ru|com)\/id)(\d+)\/?)$/iu.exec(arg);
    const reply=chat?m.reply_message:null;
    const author=Number(reply?.from_id);
    const explicit=raw.startsWith("выбрать ") || raw==="выбрать";
    if(match || explicit || (!chat && isId(arg))){
      const target=match?Number(match[1]??match[2]):arg?Number(arg):author;
      if(!isId(target)||target>=2e9 || (!match && arg && !isId(arg)) ||
         (reply && author>0 && (author!==target || (reply.peer_id && Number(reply.peer_id)!==peer))))
        return say("Укажи одного человека. "+targetPrompt(step.op,chat),"select");
      if(target===id && step.op!=="роль") return say("Выбери другого участника.","select");
      step.target=target;
      if(step.op==="перевести") {
        step.stage="amount";
        return say(amountPrompt(step,user),"amount");
      }
      if(step.op==="mute") {
        step.stage="duration";
        return say("Мут · id"+target+"\nВыбери срок кнопкой или напиши /срок 15. Время в минутах.","duration");
      }
      if(["ban","unban","kick","unmute","роль"].includes(step.op)) return finish(step.op+" "+target);
      return confirm();
    }
  }
  if(value || (!chat && /^\d+$/.test(raw) && ["amount","duration"].includes(step.stage))) {
    const duration=step.stage==="duration";
    if(!["amount","duration"].includes(step.stage) || (value && value[1]!== (duration?"срок":"сумма")))
      return say("Это кнопка другого шага. Используй последнее сообщение бота или /меню.");
    const n=Number(value?.[2]??raw);
    if(duration) {
      if(!isId(n)||n>10080) return say("Укажи от 1 до 10 080 минут. Пример — /срок 15.","duration");
      return finish("mute "+step.target+" "+n+"м");
    }
    if(!isId(n) || n>(step.op==="снять" ? user.bank??0 : user.coins))
      return say("Недоступная сумма. "+amountPrompt(step,user),"amount");
    step.amount=n;
    return confirm();
  }
  if(button || /^(?:меню|menu|старт|start|начать|помощь|игры|банк|баланс|профиль|управление|беседа|главная|главное меню)$/.test(raw)
     || /^[!/]/.test(m.text??"")) delete steps[key];
  return null;
}

const guides = {
  "санкции": "🛡 Модерация беседы\n/warn @Иван спам · /unwarn @Иван\n/getwarn @Иван · /warnhistory @Иван\n/kick @Иван причина\n/mute @Иван 10м флуд · /unmute @Иван\n/ban @Иван причина · /unban @Иван\n/getban @Иван · /banlist · /mutelist\n/delete в ответ · /mclear 3 · /clear 5\n/quiet · /unpin · /title Название\n\nДля действий в VK нужны права администратора беседы у тебя и бота. Бан исключает при входе, мут удаляет новые сообщения, которые видит бот. При отказе VK бот сообщит об этом.",
  "права": "🔑 Роли NOVA в беседе\n/staff · /addmoder @Иван\n/addsenmoder @Иван · /addzsa @Иван\n/removerole @Иван — снять роль беседы\n/aban @Иван — приостановить права до уровня 6\n/aban @Иван снять — вернуть права\n\nУ владельца NOVA есть общие команды «назначить @Иван модератор», «снять роль @Иван», «выдать монеты @Иван 50». Права VK и игровой ранг задаются отдельно.",
  "ники": "🪪 Участники беседы\n/setnick @Иван Ivan_Storm · /removenick @Иван\n/getnick @Иван · /nickhistory @Иван\n/nlist · /nonick · /getacc Ivan_Storm\n/getbynick Storm · /rnickall да\n/staff · /onlinelist · /inactivelist\n/zov — позвать всех после подтверждения\n/пинг · /settings · /правила · /приветствие\n\nЖалоба в беседе видна её участникам. Пример — «жалоба @Иван флуд».",
  "серверы": "⚙ Привязка бесед\n/server — посмотреть группу бесед\n/server Север — связать беседы по одному имени\n/server отвязать — отключить эту беседу\n/ssetnick @Иван Ник · /sremovenick @Иван\n/gssnick @Иван Ник · /gsrnick @Иван\n/gsrole @Иван Модератор · /gsrrole @Иван\n/skick @Иван причина\n/srroleall да · /srnickall да\n/clearwarn — проверка отсутствующих участников\n\nОбщие действия требуют прав во всех затронутых беседах.",
  "экономика": "💎 Только игровые монеты NOVA\n/баланс · /приз · /подписка · /промо\n/передать @Иван 25 · /топ\n/положить 50 · /снять 20 · /благо 5 · /топблаго\n/магазин · /buyvip 3 · /снятьвип\n/открытьдепозит 100 · /закрытьдепозит\n/купитьбиз · /продатьбиз 1 · /бизнес\n/ппрод · /снятьбиз · /топбиз · /налог\n/аукцион · /ставка 100 · /игровые команды",
  "alt": "🎛 Быстрые команды\n/kick = кик · /ban = бан · /mute = мут\n/warn = предупредить · /unwarn = снять варн\n/unban = разбан · /unmute = размут\n/getwarn = варны · /staff = админы\n/stats = профиль · /приз = бонус\n/передать = перевести · /help = помощь\n\nВместо @имени ответь на сообщение участника.",
  "info": "✦ NOVA STUDIO\nСообщество — https://vk.ru/novabots\nСайт — https://novastudion.netlify.app/\nКоманды — https://novastudion.netlify.app/nova-bot-preview.html\n\nО проблеме сообщи в личке командой /bug и опиши её без ключей и личных данных."
};
export function guide(raw,user) {
  if (Object.hasOwn(guides,raw)) return {message:guides[raw],menu:raw==="экономика"?"money":raw==="ники"?"team":["alt","info"].includes(raw)?"guide":"moderation"};
  if (raw==="журналы") return {message:"📑 Журналы беседы\n/mutelogs · /логбан · /логкик · /логадм · /invlogs\n/warnhistory @Иван · /nickhistory @Иван",menu:"logs"};
  if (["дуэли","рулетки"].includes(raw)) return {message:"🎮 Игры на монеты NOVA\n/дуэль @Иван 10 · /дуэльбиз @Иван 1\nСоперник должен принять вызов.\n/рулетка 10 красное · /рулеткабиз\n\nУсловия и ограничения — /игровые команды.",menu:"games"};
  if (raw==="хелпрежим") user.compact=!user.compact;
  if (!["помощь","команды","help","все команды","хелпрежим"].includes(raw)) return null;
  const intro = user.compact ? "☰ Краткая справка\n/stats · /getid · /топ · /приз · /баланс · /игры\n/беседа · /семья · /состав · /отчёты\n/санкции · /права · /ники · /серверы · /экономика\n/alt · /info · /проверка · /bug · /хелпрежим" :
    "✦ NOVA  /  Команды\n\n👤 Профиль — /stats, /getid, /приз\n💬 Беседа — /start, /правила, /settings\n🎖 Состав — /состав, /отчёты, /жалобы\n🛡 Управление — /санкции, /права, /журналы\n💎 Игры — /игры, /семья, /экономика\n🔎 Ссылки — /info, /проверка адрес\n📝 Помощь — /bug, /alt, /хелпрежим";
  return {message:intro+"\n\nПеревод — «перевести @Иван 25». Выбери имя из списка VK или ответь на сообщение «перевести 25».",menu:"guide"};
}
