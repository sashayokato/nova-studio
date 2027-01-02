const groups={
users:{
info:["info"],helpstyle:["хелпрежим","видхелп"],stats:["stats","стата","статистика","статистикабеседы","stata","statistic"],getid:["getid","id","ид","гетид","получитьид","giveid"],balance:["баланс","balance"],thanks:["благо","thanks","спасибо"],topthanks:["топблаго","topthanks"],buyvip:["buyvip","купитьвипку"],rules:["правила","rules"],shop:["магазин","shop"],begin:["начать"],help:["help","помощь","хелп","команды","commands"],thelp:["тхелп","thelp"],bug:["bug","баг"],
prize:["приз"],duel:["дуэль"],businessduel:["дуэльбиз"],family:["семья"],transfer:["передать"],top:["топ"],deposit:["положить"],withdraw:["снять"],promo:["промо"],depositopen:["открытьдепозит"],depositclose:["закрытьдепозит"],roulette:["рулетка"],businessroulette:["рулеткабиз"],buybusiness:["купитьбиз"],sellbusiness:["продатьбиз"],business:["бизнес"],restock:["ппрод"],businesswithdraw:["снятьбиз"],businesstop:["топбиз"],securitycheck:["проверка"],auction:["аукцион"],bid:["ставка"],tax:["налог"],subscribe:["подписка"],vipremove:["снятьвип"]
},
moderators:{
kick:["kick","кик","исключить"],mute:["mute","мут","мьют","муте","addmute"],unmute:["unmute","снятьмут","анмут","анмьют","унмут"],warn:["warn","пред","варн","pred","предупреждение"],unwarn:["unwarn","унварн","анварн","снятьпред","снятьварн","минуспред"],getban:["getban","чекбан","гетбан","checkban"],ban:["ban","aban","бан","блокировка"],getwarn:["getwarn","getwarns","gwarn","гетварн","гварн"],warnhistory:["warnhistory","historywarns","whistory","историяварнов","историяпредов"],staff:["staff","стафф","админы","администрация","роли"],setnick:["setnick","snick","nick","addnick","ник","сетник","аддник"],removenick:["removenick","rnick","clearnick","cnick","рник","удалитьник","снятьник"],nlist:["nlist","никлист","ники","всеники","nickslist","nicklist","nicks"],nonick:["nonick","nonicks","nonicklist","nolist","nnlist","безников","ноникс"],getnick:["getnick","gnick","гник","гетник"],alt:["alt","альт","альтернативные"],getacc:["getacc","acc","гетакк","аккаунт","account"],warnlist:["warnlist","warns","wlist","варны","варнлист"],clear:["clear","очистка","чистка","очистить"],mutelist:["mutelist","mutes","муты","мутлист"],mutelogs:["mutelogs","логмут"],mclear:["mclear","сспам"],getbynick:["getbynick","поискника"],delete:["delete","удалить"],banlogs:["логбан","banlogs"],ping:["пинг"]
},
seniorModerators:{
unban:["unban","унбан","снятьбан","разбан"],addmoder:["addmoder","moder","модер"],removerole:["removerole","rrole","снятьроль"],zov:["zov","зов","вызов"],onlinelist:["onlinelist","olist","олист"],banlist:["banlist","bans","банлист","баны"],inactivelist:["inactivelist","inactive","ilist"],rolelogs:["логадм","rolelogs","история"],ssetnick:["ssetnick","ssnick"],nickhistory:["nickhistory"],newrole:["новаяроль"],grantrole:["выдатьроль"],roles:["роли"],invlogs:["invlogs"]
},
admins:{
quiet:["quiet","silence","тишина"],addsenmoder:["addsenmoder","senmoder","смодер"],rnickall:["rnickall","allrnick","arnick","mrnick"],sremovenick:["sremovenick","srnick"],skick:["skick","снятый","скик"],kicklogs:["логкик","kicklogs","кик-лист"]
},
seniorAdmins:{
addadmin:["addadmin","admin","админ"],serverinfo:["serverinfo","serveri"],filter:["filter","фильтр"],sban:["sban","сбан"],sunban:["sunban"],szov:["szov","serverzov","сзов","gzovpl"],srole:["srole","prole","pullrole","grolepl"],sremoverole:["sremoverole","srrole"]
},
deputySpecialAdmins:{
addsenadmin:["addsenadmin","addsenadm","senadm","senadmin","садмин"],sync:["sync"],pin:["pin","закреп"],unpin:["unpin","откреп"],gsrnick:["gsrnick"],gssnick:["gssnick","gssetnick"],gsrole:["gsrole"],gsrrole:["gsrrole"],points:["тбаллы","баллы"]
},
specialAdmins:{
addzsa:["addzsa","зса"],server:["server"],settings:["настройки","настроки"],clearwarn:["clearwarn","очиститьварны"],title:["title","название"],srroleall:["srroleall"],srnickall:["srnickall"],businessrate:["ткурсбиз"]
}
};
const aliases=new Map();
for(const [role,commands] of Object.entries(groups))for(const [canonical,names] of Object.entries(commands))for(const name of names)aliases.set(name.toLowerCase(),canonical);
export function normalizeBotCommand(input){
 const raw=String(input||"").trim();const match=raw.match(/^\/([\p{L}\p{N}_]+)(@[a-zA-Z0-9_]+)?([\s\S]*)$/u);
 if(!match)return raw;
 const name=match[1].toLowerCase().replace(/ё/g,"е"),canonical=aliases.get(name);
 return canonical?"/"+canonical+(match[2]||"")+match[3]:raw;
}
export function botCommandAliases(name){
 const key=String(name||"").replace(/^\//,"").toLowerCase();
 for(const [role,commands] of Object.entries(groups))if(commands[key])return commands[key];
 return [];
}

const rankNames=["Пользователь","Помощник модератора","Младший модератор","Модератор","Старший модератор","Администратор","Старший администратор","Заместитель главного администратора","Главный администратор","Руководитель администрации беседы","Владелец беседы","Владелец NOVA"];
const rankCommands=[
["/команды","/профиль","/баланс","/дейлик","/перевод @username сумма","/топ","/ник Имя","/правила","/семья помощь","/жалоба текст","Участников указывай через @username или упоминание","/фракции","/заявка номер_направления текст","/моиобращения","/моизаявки"],
["/варн @username причина","/мут @username минуты причина","/бан @username причина","/кик @username причина","/зов — вызвать участников беседы","/роль @username"],
["/модер @username — назначить модератора"],
["/снятьварн @username","/снятьмут @username","/снятьбан @username","/варнлист","/банлист","/мутлист","/админы","/киклист"],
["/статс","/история","/роли","/новаяроль Название","/выдатьроль @username Название","/смодер @username"],
["/снятьроль @username","/админ @username — назначить администратора"],
["/снятьроль @username","/админ @username","/тишина","/фильтр","/сбан","/серверинфо","/логи","/киклист"],
["/садмин @username — назначить главного администратора","/синхронизация — синхронизировать роли","/закреп — закрепить сообщение","/откреп — снять закреп","/баллы — управление баллами"],
["/зса @username — назначить заместителя главного администратора","/настроки — настройки беседы","/сервер — информация и управление сервером","/очиститьварны @username — очистить предупреждения","/название текст — изменить название беседы"],
["Права владельца беседы платформы","/роли — управление ролями беседы","/назначить @username роль — выдать роль","/снятьроль @username — снять роль","/зов — вызвать участников беседы","/статс — статистика беседы"],
["Управление NOVA — специальные права владельца",,"/сервер — управление серверными модулями","/синхронизация — синхронизация данных и ролей","/закреп и /откреп — управление закрепом","/очиститьварны @username — очистка предупреждений","/название текст — название беседы","/ткурсбиз — настройка курса бизнеса"],
["Полные права основателя NOVA","Все команды и уровни управления NOVA","Назначение и снятие любых ролей","Управление настройками, доступами и интеграциями","Аудит действий и системные журналы","Экстренное управление беседами и модерацией"]
];
export function botRankHelp(rank=1){
 const level=Math.max(1,Math.min(12,Number(rank)||1));
 const sections=rankCommands.slice(0,level).map((commands,index)=>"├─ РАНГ "+(index+1)+" · "+rankNames[index]+"\n"+commands.map(x=>"│  "+x).join("\n"));
 return "╭━━ ✦ NOVA · КОМАНДЫ ПО РАНГУ\n│ Твой ранг: "+level+"/12 · "+rankNames[level-1]+"\n│ Команды ниже доступны на твоём и младших рангах.\n│ Владелец беседы определяется платформой: Telegram — создатель группы, VK — владелец беседы.\n"+sections.join("\n")+"\n╰━━━━━━━━━━━━";
}


export function botRankHelpEnglish(rank=1){
 const level=Math.max(1,Math.min(12,Number(rank)||1));
 const names=["User","Assistant Moderator","Junior Moderator","Moderator","Senior Moderator","Administrator","Senior Administrator","Deputy Chief Administrator","Chief Administrator","Chat Administration Lead","Chat Owner","NOVA Owner"];
 const sections=rankCommands.slice(0,level).map((commands,index)=>"├─ RANK "+(index+1)+" · "+names[index]+"\n"+commands.map(x=>"│  "+x.replace("— назначить","— appoint").replace("— посмотреть свой или чужой профиль","— view your or another user's profile").replace("— перевести монеты","— transfer coins").replace("— настройки беседы","— conversation settings").replace("— вызвать участников беседы","— notify all chat members").replace("причина","reason").replace("минуты","minutes").replace("сумма","amount").replace("уровень","level")).join("\n"));
 return "╭━━ ✦ NOVA · COMMANDS BY RANK\n│ Your rank: "+level+"/12 · "+names[level-1]+"\n│ Commands below are available at your rank and lower.\n"+sections.join("\n")+"\n╰━━━━━━━━━━━━";
}

export function botAlternativeHelp(){
 const titles={users:"Команды пользователей",moderators:"Команды модераторов",seniorModerators:"Команды старших модераторов",admins:"Команды администраторов",seniorAdmins:"Команды старших администраторов",deputySpecialAdmins:"Команды зама спец. администратора",specialAdmins:"Команды спец. администратора"};
 return Object.entries(groups).map(([role,commands])=>"✦ "+titles[role]+"\n"+Object.entries(commands).map(([canonical,names])=>"/"+canonical+" — "+names.filter(x=>x!==canonical).join(", ")).join("\n")).join("\n\n");
}
