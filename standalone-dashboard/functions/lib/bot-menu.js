// Port of netlify/lib/bot-menu.mjs menu definitions and guides for Cloudflare Workers.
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
// Older VK clients sometimes deliver a text button without its payload.
// Match the entire label, not a prefix of a normal message.
const normalized = s=>s.replace(/\uFE0F/g,"").trim().replace(/\s+/g," ").toLowerCase().replace(/ё/g,"е");
const byLabel=new Map();
for(const rows of Object.values(menus)) for(const [label,cmd] of rows.flat()) {
  if(!/^\d+$/.test(label)) byLabel.set(normalized(label),cmd);
}
export const labelCommand = label=>typeof label==="string"?byLabel.get(normalized(label)):undefined;

const commandAliases = {"ежедневно":"/дейлик","как перевести":"/перевод"};
export function keyboard(name,inline=true) {
  const match = /^confirm:(\d{6})$/.exec(name);
  const approval = /^approve:(\d{6})$/.exec(name);
  const rows = approval ? [[["Подтвердить №"+approval[1],"согласен "+approval[1],"positive"],cancel]]
    : match ? [[["Подтвердить "+match[1],"подтвердить "+match[1],"negative"],["Отмена","отмена"]]]
    : menus[name] ?? menus.main;
  return JSON.stringify({
    inline:true,
    buttons:rows.map(row=>row.map(([label,cmd,color])=>({
      action:{type:"callback",label,payload:JSON.stringify({cmd:commandAliases[cmd]||(cmd.startsWith("/")?cmd:"/"+cmd)})},...(color?{color}:{})
    })))
  });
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
const submenuHelp = {
  "семья": ["🏠 Семья NOVA\nРанги, войны, рейтинг семей и управление составом семьи. Выбери нужный пункт ниже.","family"],
  "семья ранги": ["🏅 Ранги семьи\nСправка по рангам и требованиям семьи.","family"],
  "война": ["⚔ Войны семей\nРаздел семейных войн и их правил.","family"],
  "семья топ": ["🏆 Топ семей\nРейтинг семей NOVA.","family"],
  "семья помощь": ["🔑 Управление семьёй\nКоманды и права руководства семьи.","family"],
  "как перевести": ["💸 Перевод\nВ личном сообщении укажи ID получателя и сумму: /перевод ID сумма.","money"],
  "банк": ["🏦 Банк NOVA Coins\nВ меню доступны действия пополнения, снятия и перевода.","bank"],
  "бизнес": ["🏪 Бизнес NOVA\nУправление бизнесом, аукционом и магазином.","business"],
  "магазин": ["💠 Магазин NOVA\nРаздел покупок и игровых предметов.","business"],
  "топбиз": ["📊 Топ бизнеса\nРейтинг игровых бизнесов.","business"],
  "аукцион": ["🔨 Аукцион NOVA\nРаздел ставок и игровых лотов.","business"],
  "состав": ["🎖 Состав\nКарточка ранга, управление участниками, ники и отчёты.","team"],
  "карточка": ["🪪 Карточка состава\nИнформация о ранге и участии в составе.","team"],
  "управление составом": ["➕ Управление составом\nИнструменты руководителя состава.","team"],
  "отчёты": ["📋 Отчёты\nСоздание и просмотр отчётов состава.","reports"],
  "отчеты": ["📋 Отчёты\nСоздание и просмотр отчётов состава.","reports"],
  "как отчитаться": ["📝 Как отчитаться\nУкажи выполненные задачи, дату и подтверждение результата.","reports"],
  "мои отчёты": ["🗂 Мои отчёты\nИстория отправленных отчётов.","reports"],
  "управление": ["🛡 Управление NOVA\nОткрой раздел санкций или ролей ниже.","moderation"],
  "беседа": ["💬 Управление беседой\nПравила, приветствие, активность, администраторы и настройки.","chat"],
  "staff": ["👑 Администраторы беседы\nСписок и роли администраторов.","chat"],
  "warnlist": ["⚠ Предупреждения\nИстория предупреждений доступна через /варны ID.","moderation"],
  "mutelist": ["🔇 Муты\nРаздел истории ограничений сообщений.","moderation"],
  "banlist": ["⛔ Баны\nРаздел истории блокировок участников.","moderation"],
  "жалобы": ["🚩 Жалобы\nДля обращения в поддержку напиши /жалоба и подробно опиши ситуацию.","reports"],
  "приветствие": ["👋 Приветствие\nНастройки приветствия находятся в панели управления сервером.","chat"],
  "актив": ["⚡ Актив\nСтатистика активности беседы.","chat"],
  "settings": ["⚙ Настройки беседы\nОткрой страницу «Сервер» в панели NOVA для управления защитой и параметрами чата.","chat"],
  "getid": ["🪪 ID участника\nИспользуй /id, чтобы получить свой VK ID и ID беседы.","profile"]
};
export function guide(raw,user) {
  if (submenuHelp[raw]) return {message:submenuHelp[raw][0],menu:submenuHelp[raw][1]};
  if (Object.hasOwn(guides,raw)) return {message:guides[raw],menu:raw==="экономика"?"money":raw==="ники"?"team":["alt","info"].includes(raw)?"guide":"moderation"};
  if (raw==="журналы") return {message:"📑 Журналы беседы\n/mutelogs · /логбан · /логкик · /логадм · /invlogs\n/warnhistory @Иван · /nickhistory @Иван",menu:"logs"};
  if (["дуэли","рулетки"].includes(raw)) return {message:"🎮 Игры на монеты NOVA\n/дуэль @Иван 10 · /дуэльбиз @Иван 1\nСоперник должен принять вызов.\n/рулетка 10 красное · /рулеткабиз\n\nУсловия и ограничения — /игровые команды.",menu:"games"};
  if (raw==="хелпрежим") user.compact=!user.compact;
  if (!["помощь","команды","help","все команды","хелпрежим"].includes(raw)) return null;
  const intro = user.compact ? "☰ Краткая справка\n/stats · /getid · /топ · /приз · /баланс · /игры\n/беседа · /семья · /состав · /отчёты\n/санкции · /права · /ники · /серверы · /экономика\n/alt · /info · /проверка · /bug · /хелпрежим" :
    "✦ NOVA  /  Команды\n\n👤 Профиль — /stats, /getid, /приз\n💬 Беседа — /start, /правила, /settings\n🎖 Состав — /состав, /отчёты, /жалобы\n🛡 Управление — /санкции, /права, /журналы\n💎 Игры — /игры, /семья, /экономика\n🔎 Ссылки — /info, /проверка адрес\n📝 Помощь — /bug, /alt, /хелпрежим";
  return {message:intro+"\n\nПеревод — «перевести @Иван 25». Выбери имя из списка VK или ответь на сообщение «перевести 25».",menu:"guide"};
}
