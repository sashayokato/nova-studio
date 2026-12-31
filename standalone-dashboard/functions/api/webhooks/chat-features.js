import { normalizeBotCommand } from "./command-aliases.js";
let schemaPromise=null;
const ensure=async env=>{if(!schemaPromise){schemaPromise=(async()=>{await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_wallets (platform TEXT NOT NULL,user_id TEXT NOT NULL,balance INTEGER NOT NULL DEFAULT 1000,bank INTEGER NOT NULL DEFAULT 0,donated INTEGER NOT NULL DEFAULT 0,vip_until INTEGER NOT NULL DEFAULT 0,last_daily TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,user_id))").run();await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_game_stats (platform TEXT NOT NULL,user_id TEXT NOT NULL,wins INTEGER NOT NULL DEFAULT 0,losses INTEGER NOT NULL DEFAULT 0,draws INTEGER NOT NULL DEFAULT 0,xp INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(platform,user_id))").run();for(const column of ["bank INTEGER NOT NULL DEFAULT 0","donated INTEGER NOT NULL DEFAULT 0","vip_until INTEGER NOT NULL DEFAULT 0"]){try{await env.NOVA_DB.prepare("ALTER TABLE nova_wallets ADD COLUMN "+column).run();}catch{}}})().catch(error=>{schemaPromise=null;throw error;});}await schemaPromise;};
const wallet=async(env,p,u)=>{await env.NOVA_DB.prepare("INSERT OR IGNORE INTO nova_wallets(platform,user_id,balance,bank) VALUES(?,?,1000,0)").bind(p,String(u)).run();return await env.NOVA_DB.prepare("SELECT balance,bank,donated,vip_until,last_daily FROM nova_wallets WHERE platform=? AND user_id=?").bind(p,String(u)).first();};
const stats=async(env,p,u)=>{await env.NOVA_DB.prepare("INSERT OR IGNORE INTO nova_game_stats(platform,user_id) VALUES(?,?)").bind(p,String(u)).run();return await env.NOVA_DB.prepare("SELECT wins,losses,draws,xp FROM nova_game_stats WHERE platform=? AND user_id=?").bind(p,String(u)).first();};
async function familyCommand(env,platform,userId,input){
 const m=input.match(/^\/семья(?:\s+([\s\S]+))?$/iu);if(!m)return null;
 const arg=(m[1]||"").trim(),parts=arg.split(/\s+/u).filter(Boolean),sub=(parts.shift()||"").toLowerCase(),id=String(userId);
 await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_families (platform TEXT NOT NULL,leader_id TEXT NOT NULL,name TEXT NOT NULL,rating INTEGER NOT NULL DEFAULT 100,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,leader_id),UNIQUE(platform,name))").run();
 await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_family_members (platform TEXT NOT NULL,leader_id TEXT NOT NULL,user_id TEXT NOT NULL,rank INTEGER NOT NULL DEFAULT 1,joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,user_id))").run();
 await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_family_invites (platform TEXT NOT NULL,leader_id TEXT NOT NULL,user_id TEXT NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(platform,user_id))").run();
 const own=await env.NOVA_DB.prepare("SELECT f.* FROM nova_families f JOIN nova_family_members m ON m.platform=f.platform AND m.leader_id=f.leader_id WHERE m.platform=? AND m.user_id=?").bind(platform,id).first();
 if(sub==="помощь"||sub==="help")return "🏠 СЕМЬИ NOVA\n/семья создать Название — создать семью\n/семья — состав семьи\n/семья пригласить ID — пригласить участника\n/семья принять или /семья отказаться\n/семья ранг ID 1-4 — изменить ранг\n/семья выгнать ID — исключить участника\n/семья выйти — покинуть семью\n/семья топ — рейтинг\n/семья удалить да — распустить семью (только глава).";
 if(sub==="топ"){
  const rows=await env.NOVA_DB.prepare("SELECT f.name,f.rating,COUNT(m.user_id) AS members FROM nova_families f LEFT JOIN nova_family_members m ON m.platform=f.platform AND m.leader_id=f.leader_id WHERE f.platform=? GROUP BY f.platform,f.leader_id ORDER BY f.rating DESC,f.name LIMIT 10").bind(platform).all();
  return "🏆 РЕЙТИНГ СЕМЕЙ\n"+((rows.results||[]).map((x,i)=>(i+1)+". "+x.name+" — "+x.rating+" · участников "+x.members).join("\n")||"Пока нет семей.");
 }
 if(sub==="создать"){
  if(own)return "Ты уже состоишь в семье «"+own.name+"».";
  const name=parts.join(" ").normalize("NFKC").trim();if(!/^[\p{L}\d][\p{L}\d _-]{0,29}$/u.test(name))return "Название: 1–30 символов, буквы, цифры, пробел, _ или -.";
  try{await env.NOVA_DB.prepare("INSERT INTO nova_families(platform,leader_id,name) VALUES(?,?,?)").bind(platform,id,name).run();await env.NOVA_DB.prepare("INSERT INTO nova_family_members(platform,leader_id,user_id,rank) VALUES(?,?,?,5)").bind(platform,id,id).run();return "🏠 Семья «"+name+"» создана. Приглашай участников: /семья пригласить ID.";}catch{return "Название уже занято или семья не создалась.";}
 }
 if(sub==="принять"||sub==="отказаться"){
  if(own)return "Ты уже состоишь в семье.";
  const inv=await env.NOVA_DB.prepare("SELECT leader_id FROM nova_family_invites WHERE platform=? AND user_id=? AND expires_at>?").bind(platform,id,Date.now()).first();
  if(!inv)return "Активное приглашение не найдено.";
  if(sub==="отказаться"){await env.NOVA_DB.prepare("DELETE FROM nova_family_invites WHERE platform=? AND user_id=?").bind(platform,id).run();return "Приглашение отклонено.";}
  const count=await env.NOVA_DB.prepare("SELECT COUNT(*) AS n FROM nova_family_members WHERE platform=? AND leader_id=?").bind(platform,inv.leader_id).first();
  if(Number(count?.n)>=50)return "В семье уже 50 участников.";
  await env.NOVA_DB.prepare("INSERT INTO nova_family_members(platform,leader_id,user_id,rank) VALUES(?,?,?,1)").bind(platform,inv.leader_id,id).run();await env.NOVA_DB.prepare("DELETE FROM nova_family_invites WHERE platform=? AND user_id=?").bind(platform,id).run();
  const f=await env.NOVA_DB.prepare("SELECT name FROM nova_families WHERE platform=? AND leader_id=?").bind(platform,inv.leader_id).first();return "Ты вступил в семью «"+(f?.name||"NOVA")+"».";
 }
 if(!own)return "Ты пока не состоишь в семье. Напиши /семья создать Название или дождись приглашения. /семья помощь — справка.";
 if(!sub){
  const rows=await env.NOVA_DB.prepare("SELECT user_id,rank FROM nova_family_members WHERE platform=? AND leader_id=? ORDER BY rank DESC,joined_at").bind(platform,own.leader_id).all();
  return "🏠 "+own.name+" · "+own.rating+" очков\n"+((rows.results||[]).map(x=>"ID "+x.user_id+" · "+(x.rank===5?"Глава":"Ранг "+x.rank)).join("\n")||"Нет участников.");
 }
 if(sub==="выйти"){if(id===String(own.leader_id))return "Глава не может выйти. Для роспуска: /семья удалить да.";await env.NOVA_DB.prepare("DELETE FROM nova_family_members WHERE platform=? AND user_id=?").bind(platform,id).run();return "Ты покинул семью «"+own.name+"».";}
 if(sub==="удалить"&&parts[0]==="да"){if(id!==String(own.leader_id))return "Распустить семью может только глава.";await env.NOVA_DB.prepare("DELETE FROM nova_family_invites WHERE platform=? AND leader_id=?").bind(platform,id).run();await env.NOVA_DB.prepare("DELETE FROM nova_family_members WHERE platform=? AND leader_id=?").bind(platform,id).run();await env.NOVA_DB.prepare("DELETE FROM nova_families WHERE platform=? AND leader_id=?").bind(platform,id).run();return "Семья «"+own.name+"» распущена.";}
 if(id!==String(own.leader_id))return "Управлять составом и рангами может только глава семьи.";
 const target=parts[0];if(!/^\d{1,20}$/.test(target||""))return "Укажи ID участника: /семья пригласить ID, /семья выгнать ID или /семья ранг ID 1-4.";
 if(sub==="пригласить"){
  if(target===id)return "Нельзя пригласить самого себя.";const exists=await env.NOVA_DB.prepare("SELECT user_id FROM nova_family_members WHERE platform=? AND user_id=?").bind(platform,target).first();if(exists)return "Участник уже состоит в семье.";
  const count=await env.NOVA_DB.prepare("SELECT COUNT(*) AS n FROM nova_family_members WHERE platform=? AND leader_id=?").bind(platform,id).first();if(Number(count?.n)>=50)return "В семье уже 50 участников.";
  await env.NOVA_DB.prepare("INSERT INTO nova_family_invites(platform,leader_id,user_id,expires_at) VALUES(?,?,?,?) ON CONFLICT(platform,user_id) DO UPDATE SET leader_id=excluded.leader_id,expires_at=excluded.expires_at").bind(platform,id,target,Date.now()+86400000).run();return "Приглашение отправлено ID "+target+". Оно действует 24 часа; участник должен написать /семья принять.";
 }
 if(sub==="выгнать"){if(target===id)return "Глава не может исключить себя. Используй /семья удалить да.";const del=await env.NOVA_DB.prepare("DELETE FROM nova_family_members WHERE platform=? AND leader_id=? AND user_id=?").bind(platform,id,target).run();return del.meta?.changes?"Участник "+target+" исключён из семьи.":"Участник не найден в твоей семье.";}
 if(sub==="ранг"){const rank=Number(parts[1]);if(!Number.isInteger(rank)||rank<1||rank>4)return "Ранг должен быть от 1 до 4.";const upd=await env.NOVA_DB.prepare("UPDATE nova_family_members SET rank=? WHERE platform=? AND leader_id=? AND user_id=?").bind(rank,platform,id,target).run();return upd.meta?.changes?"ID "+target+" получил ранг "+rank+".":"Участник не найден в твоей семье.";}
 return "Неизвестная команда семьи. Напиши /семья помощь.";
}
export async function processChatCommand(env,platform,userId,chatId,input,displayName="Игрок"){
 const raw=normalizeBotCommand(input);const m=raw.match(/^\/([\p{L}\p{N}_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]+))?$/u);if(!m)return null;
 const cmd=m[1].toLowerCase(),arg=(m[2]||"").trim();
 const aliases={balance:"баланс",wallet:"баланс",кошелек:"баланс",daily:"дейлик",bonus:"дейлик",profile:"профиль",me:"профиль",stats:"профиль",стата:"профиль",coin:"монетка",flip:"монетка",dice:"кубик",roll:"кубик",pay:"перевод",send:"перевод",передать:"перевод",deposit:"положить",withdraw:"снять",top:"топ",rating:"топ",help:"команды",помощь:"команды",menu:"команды",меню:"команды",games:"игры",tickets:"моиобращения",support:"моиобращения",applications:"моизаявки",myapps:"моизаявки"};
 const c=aliases[cmd]||cmd;
 if(c==="семья"){return await familyCommand(env,platform,userId,raw);}
 const known=["команды","игры","баланс","дейлик","профиль","монетка","кубик","перевод","топ","репутация","положить","снять","моиобращения","моизаявки","thanks","topthanks","buyvip","магазин","promo","helpstyle"];
 if(!known.includes(c))return null;
 await ensure(env);const w=await wallet(env,platform,userId);const s=await stats(env,platform,userId);
 if(c==="helpstyle"){
  await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_help_preferences (platform TEXT NOT NULL,user_id TEXT NOT NULL,style TEXT NOT NULL DEFAULT 'new',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,user_id))").run();
  const pref=await env.NOVA_DB.prepare("SELECT style FROM nova_help_preferences WHERE platform=? AND user_id=?").bind(platform,String(userId)).first();
  const next=pref?.style==="new"?"old":"new";
  await env.NOVA_DB.prepare("INSERT INTO nova_help_preferences(platform,user_id,style) VALUES(?,?,?) ON CONFLICT(platform,user_id) DO UPDATE SET style=excluded.style,updated_at=CURRENT_TIMESTAMP").bind(platform,String(userId),next).run();
  return "✦ Формат справки переключён: "+(next==="new"?"новый":"старый")+". Напиши /help, чтобы открыть справку.";
 }
 if(c==="команды"||c==="игры"){
  await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_help_preferences (platform TEXT NOT NULL,user_id TEXT NOT NULL,style TEXT NOT NULL DEFAULT 'new',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,user_id))").run();
  const pref=await env.NOVA_DB.prepare("SELECT style FROM nova_help_preferences WHERE platform=? AND user_id=?").bind(platform,String(userId)).first();
  if(pref?.style==="old")return "✦ NOVA · СПРАВКА\n\nПрофиль: /профиль · /stats · /getid\nЭкономика: /баланс · /дейлик · /передать ID сумма · /топ\nБанк: /положить сумма · /снять сумма · /благо сумма · /топблаго\nVIP: /buyvip месяцы · /магазин · /промо\nИгры: /монетка · /кубик\nСемьи: /семья помощь — создать семью, приглашать участников и управлять рангами.\nПоддержка: /bug · /жалоба текст\nМодерация для администраторов: /warn · /unwarn · /mute · /unmute · /ban · /unban · /staff · /alt\nФормат: /хелпрежим — переключить стиль справки.";
  return "✦ NOVA · МЕНЮ ИГРОКА\n\n👤 ПРОФИЛЬ\n/профиль или /me — статистика и баланс\n/ник Имя — привязать игровой ник\n/репутация — опыт и достижения\n\n💰 ЭКОНОМИКА\n/баланс — кошелёк\n/дейлик — ежедневная награда\n/перевод ID сумма — отправить монеты\n/топ — таблица лидеров\n/благо сумма — благотворительность · /топблаго — рейтинг\n/buyvip месяцы — купить VIP · /магазин — тарифы\n\n🎮 ИГРЫ\n/монетка [ставка] — орёл или решка\n/кубик — бросить кубик\n\n🏠 СЕМЬИ\n/семья помощь — создать семью, приглашать участников и управлять рангами\n\n🛟 ПОМОЩЬ\n/bug описание — сообщить о проблеме\n/жалоба текст — обращение в поддержку\n/правила — правила сообщества\n\n🛡 МОДЕРАЦИЯ ДЛЯ АДМИНОВ\n/warn · /unwarn · /mute · /unmute · /ban · /unban\n/warnhistory · /warnlist · /banlist · /mutelist · /staff\n\n/хелпрежим — переключить формат справки.";
 }
 if(c==="thanks"){
  const amount=Number(arg);
  if(!Number.isSafeInteger(amount)||amount<1||amount>w.balance)return "Укажи сумму от 1 до "+w.balance+" монет: /благо 100.";
  await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_charity_donations (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,user_id TEXT NOT NULL,amount INTEGER NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const debit=await env.NOVA_DB.prepare("UPDATE nova_wallets SET balance=balance-?,donated=donated+? WHERE platform=? AND user_id=? AND balance>=?").bind(amount,amount,platform,String(userId),amount).run();
  if(!debit.meta?.changes)return "Недостаточно монет на балансе.";
  await env.NOVA_DB.prepare("INSERT INTO nova_charity_donations(platform,user_id,amount) VALUES(?,?,?)").bind(platform,String(userId),amount).run();
  return "💜 В благотворительность отправлено "+amount+" монет. Всего от тебя — "+(Number(w.donated||0)+amount)+".";
 }
 if(c==="topthanks"){
  await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_charity_donations (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,user_id TEXT NOT NULL,amount INTEGER NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const rows=await env.NOVA_DB.prepare("SELECT user_id,SUM(amount) AS total FROM nova_charity_donations WHERE platform=? GROUP BY user_id ORDER BY total DESC LIMIT 10").bind(platform).all();
  return "💜 ТОП БЛАГОТВОРИТЕЛЕЙ\n"+((rows.results||[]).map((x,i)=>(i+1)+". ID "+x.user_id+" — "+x.total).join("\n")||"Пожертвований пока нет.");
 }
 if(c==="buyvip"){
  const months=arg?Number(arg):1;
  if(!Number.isSafeInteger(months)||months<1||months>12)return "VIP: /buyvip [месяцы]. Укажи от 1 до 12 месяцев. Стоимость — 100 000 монет за месяц.";
  const cost=100000*months,now=Date.now(),until=Math.max(Number(w.vip_until||0),now)+months*30*86400000;
  if(w.balance<cost)return "Недостаточно монет. VIP стоит "+cost+" монет.";
  const debit=await env.NOVA_DB.prepare("UPDATE nova_wallets SET balance=balance-?,vip_until=? WHERE platform=? AND user_id=? AND balance>=?").bind(cost,until,platform,String(userId),cost).run();
  if(!debit.meta?.changes)return "Не удалось списать оплату. Проверь баланс.";
  return "💎 VIP активирован до "+new Date(until).toLocaleString("ru-RU")+". Списано "+cost+" монет.";
 }
 if(c==="магазин")return "🛍 МАГАЗИН NOVA\nVIP — 100 000 монет за 30 дней. /buyvip 1 (до 12 месяцев).\nБанк — /положить сумма и /снять сумма.\nБлаготворительность — /благо сумма.\nВсе монеты игровые, не имеют денежной стоимости и не выводятся.";
 if(c==="promo"){
  await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_promos (platform TEXT NOT NULL,user_id TEXT NOT NULL,claimed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,user_id))").run();
  try{await env.NOVA_DB.prepare("INSERT INTO nova_promos(platform,user_id) VALUES(?,?)").bind(platform,String(userId)).run();}catch{return "Разовый промо-бонус уже получен.";}
  await env.NOVA_DB.prepare("UPDATE nova_wallets SET balance=balance+1000000 WHERE platform=? AND user_id=?").bind(platform,String(userId)).run();
  return "🎁 Промо-бонус +1 000 000 монет начислен. Баланс: "+(w.balance+1000000)+".";
 }
 if(c==="баланс")return "✦ Кошелёк NOVA\nИгрок: "+displayName+"\nБаланс: "+w.balance+" монет\nВ банке: "+Number(w.bank||0)+" монет";
 if(c==="профиль")return "✦ Профиль NOVA\n"+displayName+"\nБаланс: "+w.balance+" монет\nПобеды: "+s.wins+" · Поражения: "+s.losses+" · Ничьи: "+s.draws+"\nОпыт: "+s.xp+" XP";
 if(c==="дейлик"){if(w.last_daily){const last=Date.parse(w.last_daily.replace(" ","T")+"Z");if(Number.isFinite(last)&&Date.now()-last<86400000){const hours=Math.ceil((86400000-(Date.now()-last))/3600000);return "Ежедневная награда уже получена. Следующая будет доступна примерно через "+hours+" ч.";}}await env.NOVA_DB.prepare("UPDATE nova_wallets SET balance=balance+500,last_daily=CURRENT_TIMESTAMP WHERE platform=? AND user_id=?").bind(platform,String(userId)).run();return "✦ Ежедневная награда: +500 монет.\nБаланс: "+(w.balance+500)+" монет.";}
 if(c==="кубик"){const n=1+Math.floor(Math.random()*6);await env.NOVA_DB.prepare("UPDATE nova_game_stats SET xp=xp+5 WHERE platform=? AND user_id=?").bind(platform,String(userId)).run();return "🎲 Выпало: "+n+"\n+5 XP за игру.";}
 if(c==="монетка"){const stake=arg?Number(arg):0;if(!Number.isSafeInteger(stake)||stake<0||stake>w.balance)return "Укажи корректную ставку от 0 до "+w.balance+" монет.";const win=Math.random()<0.5,delta=stake?(win?stake:-stake):0;await env.NOVA_DB.prepare("UPDATE nova_wallets SET balance=balance+? WHERE platform=? AND user_id=?").bind(delta,platform,String(userId)).run();await env.NOVA_DB.prepare("UPDATE nova_game_stats SET xp=xp+5 WHERE platform=? AND user_id=?").bind(platform,String(userId)).run();return "🪙 "+(win?"Орёл! Победа.":"Решка. В этот раз не повезло.")+(stake?"\nИзменение баланса: "+(delta>0?"+":"")+delta:"") ;}
 if(c==="положить"||c==="снять"){const amount=Number(arg);if(!Number.isSafeInteger(amount)||amount<1||amount>1000000)return "Укажи сумму от 1 до 1 000 000 монет. Баланс: "+w.balance+" · банк: "+Number(w.bank||0)+".";const sql=c==="положить"?"UPDATE nova_wallets SET balance=balance-?,bank=bank+? WHERE platform=? AND user_id=? AND balance>=?":"UPDATE nova_wallets SET balance=balance+?,bank=bank-? WHERE platform=? AND user_id=? AND bank>=?";const result=await env.NOVA_DB.prepare(sql).bind(amount,amount,platform,String(userId),amount).run();if(!result.meta?.changes)return c==="положить"?"Недостаточно монет на балансе.":"В банке недостаточно монет.";return (c==="положить"?"📥 В банк внесено ":"📤 Из банка снято ")+amount+" монет. Баланс: "+(c==="положить"?w.balance-amount:w.balance+amount)+" · банк: "+(c==="положить"?Number(w.bank||0)+amount:Number(w.bank||0)-amount)+".";}
 if(c==="перевод"){const a=arg.match(/^(\d{1,20})\s+(\d{1,8})$/);if(!a)return "Формат: /перевод ID сумма";const target=a[1],amount=Number(a[2]);if(target===String(userId)||amount<1||amount>w.balance)return "Проверь получателя и сумму. На балансе: "+w.balance+" монет.";await wallet(env,platform,target);const debit=await env.NOVA_DB.prepare("UPDATE nova_wallets SET balance=balance-? WHERE platform=? AND user_id=? AND balance>=?").bind(amount,platform,String(userId),amount).run();if(!debit.meta?.changes)return "Недостаточно монет.";await env.NOVA_DB.prepare("UPDATE nova_wallets SET balance=balance+? WHERE platform=? AND user_id=?").bind(amount,platform,target).run();return "Перевод "+amount+" монет пользователю "+target+" выполнен.";}
 if(c==="топ"){const rows=await env.NOVA_DB.prepare("SELECT user_id,balance FROM nova_wallets WHERE platform=? ORDER BY balance DESC LIMIT 10").bind(platform).all();return "✦ ТОП NOVA · Богачи\n"+(rows.results||[]).map((r,i)=>(i+1)+". ID "+r.user_id+" — "+r.balance+" монет").join("\n");}
 if(c==="репутация")return "✦ Репутация и опыт\n"+s.xp+" XP · побед "+s.wins+" · поражений "+s.losses+" · ничьих "+s.draws;
 if(c==="моиобращения"){await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_tickets (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,user_id TEXT NOT NULL,chat_id TEXT NOT NULL,display_name TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,assigned_to TEXT,resolution TEXT)").run();const rows=await env.NOVA_DB.prepare("SELECT id,status,body FROM nova_tickets WHERE platform=? AND user_id=? ORDER BY id DESC LIMIT 10").bind(platform,String(userId)).all();return "✦ ВАШИ ОБРАЩЕНИЯ\n"+((rows.results||[]).length?(rows.results||[]).map(t=>"#"+t.id+" · "+({open:"Открыто",in_progress:"В работе",closed:"Закрыто",resolved:"Решено"}[t.status]||t.status)+"\n"+String(t.body||"").slice(0,100)).join("\n\n"):"У вас пока нет обращений.");}
 if(c==="моизаявки"){await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_factions (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_faction_applications (id INTEGER PRIMARY KEY AUTOINCREMENT,faction_id INTEGER NOT NULL,platform TEXT NOT NULL,user_id TEXT NOT NULL,chat_id TEXT NOT NULL,game_nick TEXT NOT NULL,answers TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',reviewer TEXT,review_note TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,reviewed_at TEXT)").run();const rows=await env.NOVA_DB.prepare("SELECT a.id,a.status,a.review_note,f.name AS faction_name FROM nova_faction_applications a LEFT JOIN nova_factions f ON f.id=a.faction_id WHERE a.platform=? AND a.user_id=? ORDER BY a.id DESC LIMIT 10").bind(platform,String(userId)).all();return "✦ ВАШИ ЗАЯВКИ\n"+((rows.results||[]).length?(rows.results||[]).map(a=>"#"+a.id+" · "+(a.faction_name||"Направление")+" — "+({pending:"На рассмотрении",approved:"Одобрена",rejected:"Отклонена"}[a.status]||a.status)+(a.review_note?"\nКомментарий: "+a.review_note:"")).join("\n\n"):"У вас пока нет заявок.");} return null;
}