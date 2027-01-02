import { normalizeBotCommand } from "./command-aliases.js";
import { getVkAdminToken } from "../integrations/vk-admin.js";
async function apiTelegram(token,method,data){const r=await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.description||"Telegram API error");return d.result;}
async function apiVk(token,method,data){const body=new URLSearchParams({access_token:token,v:"5.199",...Object.fromEntries(Object.entries(data).map(([k,v])=>[k,String(v)]))});const r=await fetch("https://api.vk.com/method/"+method,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body});const d=await r.json();if(!r.ok||d.error)throw Error(d.error?.error_msg||"VK API error");return d.response;}
let moderationAuditSchemaPromise=null;
async function ensureModerationAuditSchema(db){if(!moderationAuditSchemaPromise){moderationAuditSchemaPromise=(async()=>{await db.prepare("CREATE TABLE IF NOT EXISTS nova_audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL, platform TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, chat_id TEXT, actor_id TEXT, target_id TEXT)").run();for(const column of ["chat_id TEXT","actor_id TEXT","target_id TEXT"]){try{await db.prepare("ALTER TABLE nova_audit_logs ADD COLUMN "+column).run();}catch{}}await db.prepare("CREATE TABLE IF NOT EXISTS nova_users (platform TEXT NOT NULL,user_id TEXT NOT NULL,username TEXT,display_name TEXT,status TEXT NOT NULL DEFAULT 'active',first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,message_count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(platform,user_id))").run();await db.prepare("CREATE INDEX IF NOT EXISTS idx_nova_audit_chat_target ON nova_audit_logs(platform,chat_id,target_id,id DESC)").run();})().catch(error=>{moderationAuditSchemaPromise=null;throw error;});}return moderationAuditSchemaPromise;}
async function auditModeration(env,action,platform,chatId,actorId,targetId,reason){
 await ensureModerationAuditSchema(env.NOVA_DB);
 const users=await env.NOVA_DB.prepare("SELECT user_id,username,display_name FROM nova_users WHERE platform=? AND user_id IN (?,?)").bind(platform,String(actorId),String(targetId)).all();
 const byId=new Map((users.results||[]).map(x=>[String(x.user_id),x]));
 const profileUrl=id=>platform==="telegram"?(byId.get(String(id))?.username?"https://t.me/"+byId.get(String(id)).username:"tg://user?id="+String(id)):(byId.get(String(id))?.username?"https://vk.com/"+byId.get(String(id)).username:"https://vk.com/id"+String(id));
 const label=id=>{const user=byId.get(String(id));return (user?.display_name||"Участник")+(user?.username?" (@"+user.username+")":"")+" · "+profileUrl(id);};
 const details="Чат "+chatId+" · модератор "+label(actorId)+" · участник "+label(targetId)+(reason?" · причина: "+String(reason).slice(0,240):"");
 await env.NOVA_DB.prepare("INSERT INTO nova_audit_logs(action,platform,details,chat_id,actor_id,target_id) VALUES(?,?,?,?,?,?)").bind("moderation."+action,platform,details,String(chatId),String(actorId),String(targetId)).run();
}
async function resolveModerationTarget(env,platform,token,chatId,value){
 const raw=String(value||"").trim();
 if(/^\d{1,20}$/.test(raw))return raw;
 const vkMention=raw.match(/^\[id(\d{1,20})\|[^\]]+\]$/i);
 if(vkMention)return vkMention[1];
 let username=raw.replace(/^@/,"").replace(/^https?:\/\/(?:t\.me|vk\.com)\//i,"").split(/[?#/]/,1)[0].trim();
 const numericLink=username.match(/^id(\d{1,20})$/i);
 if(numericLink)return numericLink[1];
 if(!/^[a-zA-Z0-9_.]{3,64}$/.test(username))return null;
 const cached=await env.NOVA_DB.prepare("SELECT user_id FROM nova_users WHERE platform=? AND lower(username)=lower(?) LIMIT 1").bind(platform,username).first().catch(()=>null);
 if(cached?.user_id)return String(cached.user_id);
 if(platform==="vk"){try{const users=await apiVk(token,"users.get",{user_ids:username});const id=users?.[0]?.id;if(id)return String(id);}catch{}try{const users=await apiVk(token,"users.get",{screen_name:username});const id=users?.[0]?.id;if(id)return String(id);}catch{}}
 return null;
}
let moderationCommandSchemaPromise=null;
async function ensureModerationCommandSchema(db){if(!moderationCommandSchemaPromise){moderationCommandSchemaPromise=(async()=>{
 await db.prepare("CREATE TABLE IF NOT EXISTS nova_chat_roles (platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,role TEXT NOT NULL,rank INTEGER NOT NULL,granted_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,chat_id,user_id))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS nova_warnings (platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,moderator_id TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS nova_chat_sanctions (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,kind TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,moderator_id TEXT NOT NULL,reason TEXT NOT NULL DEFAULT '',expires_at TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS nova_users (platform TEXT NOT NULL,user_id TEXT NOT NULL,username TEXT,display_name TEXT,status TEXT NOT NULL DEFAULT 'active',first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,message_count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(platform,user_id))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS nova_audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT,action TEXT NOT NULL,platform TEXT NOT NULL,details TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,chat_id TEXT,actor_id TEXT,target_id TEXT)").run();
 for(const column of ["chat_id TEXT","actor_id TEXT","target_id TEXT"]){try{await db.prepare("ALTER TABLE nova_audit_logs ADD COLUMN "+column).run();}catch{}}
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_nova_warnings_chat_user_date ON nova_warnings(platform,chat_id,user_id,created_at DESC)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_nova_sanctions_chat_active ON nova_chat_sanctions(platform,chat_id,active,kind,expires_at)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_nova_audit_chat_target ON nova_audit_logs(platform,chat_id,target_id,id DESC)").run();
})().catch(error=>{moderationCommandSchemaPromise=null;throw error;});}return moderationCommandSchemaPromise;}
export async function processModeration(env,platform,token,message){
 const raw=normalizeBotCommand(message?.text);const m=raw.match(/^\/(бан|разбан|кик|мут|размут|варн|варны|unban|unwarn|kick|ban|mute|unmute|warn|warns|getwarn|getwarns|warnhistory|historywarns|whistory|warnlist|wlist|банлист|списокбанов|мутлист|списокмутов|предлист|списокпредупреждений|списки|staff|getban|checkban|getmute|checkmute|banlist|bans|mutelist|mutes|getnick|gnick|nlist|nicklist|nicks|nonick|nonicks|nonicklist|nolist|nnlist|getbynick|getacc|acc|setnick|snick|addnick|removenick|rnick|clearnick|cnick|delete|addmoder|removerole|addsenmoder|addadmin|addsenadmin|addzsa|role|settings|serverinfo|filter|quiet|clearwarn|aban|logadmin|rolelogs|kicklogs|banlogs|логадм|логкик|логбан|mutelogs|invlogs|userlogs|historymod|историямодерации|onlinelist|inactivelist|nickhistory|новаяроль|выдатьроль|роли|передать|зов|статс|админы|киклист|снятьварн|история|zov|chatstats|newrole|grantrole|roles)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]+))?$/iu);if(!m)return null;
 const map={unban:"разбан",kick:"кик",ban:"бан",mute:"мут",unmute:"размут",warn:"варн",warns:"варны",getwarn:"getwarn",getwarns:"getwarn",warnhistory:"warnhistory",historywarns:"warnhistory",whistory:"warnhistory",warnlist:"warnlist",wlist:"warnlist",банлист:"banlist",списокбанов:"banlist",мутлист:"mutelist",списокмутов:"mutelist",предлист:"warnlist",списокпредупреждений:"warnlist",списки:"lists",getban:"getban",checkban:"getban",getmute:"getmute",checkmute:"getmute",banlist:"banlist",bans:"banlist",mutelist:"mutelist",mutes:"mutelist",getnick:"getnick",gnick:"getnick",nicklist:"nlist",nicks:"nlist",nonicks:"nonick",nonicklist:"nonick",nolist:"nonick",nnlist:"nonick",getbynick:"getbynick",acc:"getacc",snick:"setnick",addnick:"setnick",rnick:"removenick",clearnick:"removenick",cnick:"removenick",delete:"delete",addmoder:"addmoder",removerole:"removerole",addsenmoder:"addsenmoder",addadmin:"addadmin",addsenadmin:"addsenadmin",addzsa:"addzsa",role:"role",настройки:"settings",настроки:"settings",serverinfo:"serverinfo",filter:"filter",quiet:"quiet",clearwarn:"clearwarn",aban:"бан",logadmin:"logadmin",логадм:"logadmin",rolelogs:"logadmin",kicklogs:"logkick",banlogs:"logban",логкик:"logkick",логбан:"logban",mutelogs:"mutelogs",invlogs:"invlogs",userlogs:"userlogs",historymod:"userlogs",историямодерации:"userlogs",новаяроль:"newrole",выдатьроль:"grantrole",роли:"roles",передать:"transferowner",зов:"zov",статс:"chatstats",админы:"staff",киклист:"kicklist",снятьварн:"unwarn",история:"logadmin"};const command=map[m[1].toLowerCase()]||m[1].toLowerCase();const args=(m[2]||"").trim();
 const chatId=platform==="telegram"?message?.chat?.id:message?.peer_id;const actorId=platform==="telegram"?message?.from?.id:message?.from_id;
 if(!chatId||!actorId)return "Команды модерации доступны только внутри беседы.";
 const botOwner=platform==="telegram"?String(actorId)==="5853805443":String(actorId)==="1109325000"||(!!(env.NOVA_OWNER_VK_ID||env.NOVA_OWNER_ID)&&String(actorId)===String(env.NOVA_OWNER_VK_ID||env.NOVA_OWNER_ID));let novaRank=botOwner?12:0;try{const role=await env.NOVA_DB.prepare("SELECT rank FROM nova_chat_roles WHERE platform=? AND chat_id=? AND user_id=?").bind(platform,String(chatId),String(actorId)).first();novaRank=Math.max(novaRank,Number(role?.rank||0));}catch{}const chatOwnerRow=await env.NOVA_DB.prepare("SELECT owner_user_id FROM nova_managed_chats WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first().catch(()=>null);const isChatOwner=String(chatOwnerRow?.owner_user_id||"")===String(actorId);if(isChatOwner)novaRank=Math.max(novaRank,11);try{if(platform==="telegram"){const actor=await apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:actorId});novaRank=Math.max(novaRank,actor.status==="creator"?11:actor.status==="administrator"?3:0);if(!botOwner&&!isChatOwner&&!["administrator","creator"].includes(actor.status)&&novaRank<2)return "Недостаточно прав: нужна роль NOVA «Младший модератор» или выше либо права администратора беседы.";}else{const members=await apiVk(token,"messages.getConversationMembers",{peer_id:chatId});const actor=(members.items||[]).find(x=>String(x.member_id)===String(actorId));novaRank=Math.max(novaRank,actor?.is_owner?11:actor?.is_admin?3:0);if(!botOwner&&!isChatOwner&&!actor?.is_admin&&novaRank<2)return "Недостаточно прав: нужна роль NOVA «Младший модератор» или выше либо права администратора беседы.";}}catch(error){if(!botOwner&&!isChatOwner)return "Не удалось проверить права модератора: "+String(error?.message||"ошибка API").slice(0,180);}
 let targetId=null,reason="Нарушение правил",minutes=30;
 if(platform==="telegram"){targetId=message.reply_to_message?.from?.id||null;}else{targetId=message.reply_message?.from_id||null;}
 let targetInput="",remainingArgs=args;
 if(!targetId&&platform==="vk"){const mention=args.match(/^\[id(\d{1,20})\|[^\]]+\](?:\s+|$)/i);if(mention){targetInput=mention[0].trim();remainingArgs=args.slice(mention[0].length).trim();}}
 const parts=remainingArgs.split(/\s+/).filter(Boolean);
 if(!targetId&&!targetInput&&parts[0]){targetInput=parts[0];parts.shift();}
 if(!targetId&&targetInput){const resolved=await resolveModerationTarget(env,platform,token,chatId,targetInput);if(resolved)targetId=resolved;else if(/^@|^https?:\/\/(?:t\.me|vk\.com)\//i.test(targetInput))return "Не удалось найти @username. В Telegram бот может разрешить только username участника, который уже писал в этой беседе или известен боту. В VK проверь username или ссылку.";}
 if(["getwarn","warnhistory","warnlist","getban","getmute","banlist","mutelist","lists","staff","getnick","nlist","nonick","getbynick","getacc","setnick","removenick","delete","addmoder","removerole","addsenmoder","addadmin","addsenadmin","addzsa","role","settings","serverinfo","filter","quiet","clearwarn","logadmin","logkick","logban","mutelogs","invlogs","userlogs","onlinelist","inactivelist","nickhistory","newrole","grantrole","roles","transferowner","zov","chatstats","kicklist"].includes(command)){
  await ensureModerationCommandSchema(env.NOVA_DB);
  if(command==="newrole"||command==="grantrole"||command==="roles"){
   await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_role_catalog (platform TEXT NOT NULL,chat_id TEXT NOT NULL,name TEXT NOT NULL,rank INTEGER NOT NULL DEFAULT 1,created_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,chat_id,name))").run();
   if(command==="roles"){
    const rows=await env.NOVA_DB.prepare("SELECT name,rank FROM nova_role_catalog WHERE platform=? AND chat_id=? ORDER BY rank DESC,name").bind(platform,String(chatId)).all();
    const assigned=await env.NOVA_DB.prepare("SELECT role,COUNT(*) AS total FROM nova_chat_roles WHERE platform=? AND chat_id=? GROUP BY role ORDER BY role").bind(platform,String(chatId)).all();
    return "✦ РОЛИ NOVA\\n"+((rows.results||[]).map(x=>"• "+x.name+" · уровень "+x.rank).join("\\n")||"Пользовательские роли ещё не созданы.")+"\\n\\nВыданные роли: "+((assigned.results||[]).map(x=>x.role+" — "+x.total).join(", ")||"нет");
   }
   if(novaRank<5)return "⛔ Управлять пользовательскими ролями может администратор NOVA уровня 5 или выше.";
   if(command==="newrole"){
    const match=args.match(/^(.{2,32}?)(?:\\s+(\\d+))?$/u);if(!match)return "Формат: /новаяроль Название [уровень 1-4].";
    const name=match[1].trim(),rank=Math.max(1,Math.min(4,Number(match[2]||1)));
    if(/[\\r\\n]/.test(name))return "Название роли должно быть в одну строку.";
    await env.NOVA_DB.prepare("INSERT INTO nova_role_catalog(platform,chat_id,name,rank,created_by) VALUES(?,?,?,?,?) ON CONFLICT(platform,chat_id,name) DO UPDATE SET rank=excluded.rank").bind(platform,String(chatId),name,rank,String(actorId)).run();
    await auditModeration(env,"newrole",platform,chatId,actorId,actorId,"Создана роль "+name+" · уровень "+rank);
    return "✅ Роль «"+name+"» создана. Уровень: "+rank+". Выдать: /выдатьроль @username "+name;
   }
   if(!targetId)return "Формат: /выдатьроль @username Название роли (или ответом на сообщение).";
   const roleName=parts.join(" ").trim();if(!roleName)return "Укажи название роли: /выдатьроль @username Название.";
   const role=await env.NOVA_DB.prepare("SELECT name,rank FROM nova_role_catalog WHERE platform=? AND chat_id=? AND lower(name)=lower(?)").bind(platform,String(chatId),roleName).first();
   if(!role)return "Такой роли нет. Посмотри список командой /роли.";
   const actorMember=platform==="telegram"?await apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:actorId}):(await apiVk(token,"messages.getConversationMembers",{peer_id:chatId})).items?.find(x=>String(x.member_id)===String(actorId));
   const chatOwner=await env.NOVA_DB.prepare("SELECT owner_user_id FROM nova_managed_chats WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first().catch(()=>null);const botOwner=platform==="telegram"?String(actorId)==="5853805443":String(actorId)==="1109325000"||(!!(env.NOVA_OWNER_VK_ID||env.NOVA_OWNER_ID)&&String(actorId)===String(env.NOVA_OWNER_VK_ID||env.NOVA_OWNER_ID));const isChatOwner=String(chatOwner?.owner_user_id||"")===String(actorId);const actorRank=botOwner?12:isChatOwner?11:Math.max(novaRank,platform==="telegram"?(actorMember?.status==="creator"?11:3):(actorMember?.is_owner?11:3));
   if(Number(role.rank)>=actorRank)return "⛔ Нельзя выдать роль своего или более высокого уровня.";
   await env.NOVA_DB.prepare("INSERT INTO nova_chat_roles(platform,chat_id,user_id,role,rank,granted_by) VALUES(?,?,?,?,?,?) ON CONFLICT(platform,chat_id,user_id) DO UPDATE SET role=excluded.role,rank=excluded.rank,granted_by=excluded.granted_by,updated_at=CURRENT_TIMESTAMP").bind(platform,String(chatId),String(targetId),role.name,Number(role.rank),String(actorId)).run();
   await auditModeration(env,"grantrole",platform,chatId,actorId,targetId,"Выдана роль "+role.name);
   return "✅ Участнику "+targetId+" выдана роль «"+role.name+"».";
  }
  if(command==="userlogs"&&!targetId)return "Укажи @username или ответь на сообщение: /историямодерации @username.";
  const target=targetId||actorId;
  if(command==="getwarn"||command==="warnhistory"){

   if(command==="getwarn"&&!targetId)return "Укажи @username или ответь на сообщение: /getwarn @username."; 
   const user=await env.NOVA_DB.prepare("SELECT username,display_name FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(target)).first();
   const rows=await env.NOVA_DB.prepare("SELECT reason,moderator_id,created_at FROM nova_warnings WHERE platform=? AND chat_id=? AND user_id=? "+(command==="getwarn"?"AND created_at>=datetime('now','-30 days') ":"")+"ORDER BY created_at DESC LIMIT 30").bind(platform,String(chatId),String(target)).all();
   const label=(user?.display_name||"Участник")+(user?.username?" · @"+user.username:"");
   return (command==="getwarn"?"🛡 Активные предупреждения ":"📜 История предупреждений ")+label+" · "+(rows.results||[]).length+"\n"+((rows.results||[]).map((x,i)=>(i+1)+". "+x.reason+" · модератор "+x.moderator_id+" · "+x.created_at).join("\n")||"Записей нет.");
  }
  if(command==="warnlist"){

   const rows=await env.NOVA_DB.prepare("SELECT w.user_id,COUNT(*) AS total,u.username,u.display_name FROM nova_warnings w LEFT JOIN nova_users u ON u.platform=w.platform AND u.user_id=w.user_id WHERE w.platform=? AND w.chat_id=? AND w.created_at>=datetime('now','-30 days') GROUP BY w.user_id,u.username,u.display_name ORDER BY total DESC LIMIT 30").bind(platform,String(chatId)).all();
   return "⚠️ Участники с предупреждениями\n"+((rows.results||[]).map(x=>(x.display_name||"Участник")+" · "+(x.username?"@"+x.username+" · ":"")+" — "+x.total).join("\n")||"Список пуст.");
  }
  if(command==="clearwarn"){
   if(!targetId)return "Укажи @username или ответь на сообщение: /clearwarn @username.";
   const removed=await env.NOVA_DB.prepare("DELETE FROM nova_warnings WHERE platform=? AND chat_id=? AND user_id=?").bind(platform,String(chatId),String(targetId)).run();
   await auditModeration(env,"clearwarn",platform,chatId,actorId,targetId,"Удалены предупреждения: "+Number(removed.meta?.changes||0));
   return "🧹 Предупреждения участника "+targetId+" очищены. Удалено записей: "+Number(removed.meta?.changes||0)+".";
  }
  if(["logadmin","logkick","logban","mutelogs","invlogs","userlogs"].includes(command)){

   const rows=command==="userlogs"
    ?await env.NOVA_DB.prepare("SELECT a.action,a.details,a.created_at,a.actor_id,a.target_id,actor.username AS actor_username,actor.display_name AS actor_name,target.username AS target_username,target.display_name AS target_name FROM nova_audit_logs a LEFT JOIN nova_users actor ON actor.platform=a.platform AND actor.user_id=a.actor_id LEFT JOIN nova_users target ON target.platform=a.platform AND target.user_id=a.target_id WHERE a.platform=? AND (a.chat_id=? OR (a.chat_id IS NULL AND a.details LIKE ?)) AND a.target_id=? ORDER BY a.id DESC LIMIT 30").bind(platform,String(chatId),"%Чат "+String(chatId)+" ·%",String(target)).all()
    :command==="logadmin"
    ?await env.NOVA_DB.prepare("SELECT a.action,a.details,a.created_at,a.actor_id,a.target_id,actor.username AS actor_username,actor.display_name AS actor_name,target.username AS target_username,target.display_name AS target_name FROM nova_audit_logs a LEFT JOIN nova_users actor ON actor.platform=a.platform AND actor.user_id=a.actor_id LEFT JOIN nova_users target ON target.platform=a.platform AND target.user_id=a.target_id WHERE a.platform=? AND a.action LIKE 'moderation.%' AND (a.chat_id=? OR (a.chat_id IS NULL AND a.details LIKE ?)) ORDER BY a.id DESC LIMIT 30").bind(platform,String(chatId),"%Чат "+String(chatId)+" ·%").all()
    :await env.NOVA_DB.prepare("SELECT a.action,a.details,a.created_at,a.actor_id,a.target_id,actor.username AS actor_username,actor.display_name AS actor_name,target.username AS target_username,target.display_name AS target_name FROM nova_audit_logs a LEFT JOIN nova_users actor ON actor.platform=a.platform AND actor.user_id=a.actor_id LEFT JOIN nova_users target ON target.platform=a.platform AND target.user_id=a.target_id WHERE a.platform=? AND a.action IN (?,?) AND (a.chat_id=? OR (a.chat_id IS NULL AND a.details LIKE ?)) ORDER BY a.id DESC LIMIT 30").bind(platform,command==="logkick"?"moderation.kick":command==="logban"?"moderation.ban":command==="mutelogs"?"moderation.mute":"moderation.invite",command==="logban"?"moderation.auto_ban":command==="mutelogs"?"moderation.auto_mute":"",String(chatId),"%Чат "+String(chatId)+" ·%").all();
   const label=(name,username,id)=>id?(name||"Участник")+(username?" (@"+username+")":""):null;
   return "📜 ЖУРНАЛ "+({userlogs:"УЧАСТНИКА",logadmin:"АДМИНИСТРАЦИИ",logkick:"КИКОВ",logban:"БЛОКИРОВОК",mutelogs:"МУТОВ",invlogs:"ПРИГЛАШЕНИЙ"}[command])+"\n"+((rows.results||[]).map(x=>x.created_at+" · "+x.action+"\n"+(x.actor_id?"Модератор: "+label(x.actor_name,x.actor_username,x.actor_id)+"\nУчастник: "+label(x.target_name,x.target_username,x.target_id)+(x.details.includes(" · причина:")?"\n│ 📝 Причина: "+x.details.slice(x.details.indexOf(" · причина:")+11):"\n│ 📝 Причина: не указана"):""+x.details)).join("\n")||"Записей в журнале NOVA пока нет.");
  }
  if(command==="getban"){
   if(!targetId)return "Укажи @username или ответь на сообщение: /getban @username.";

   const user=await env.NOVA_DB.prepare("SELECT username,display_name FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(target)).first();
   const row=await env.NOVA_DB.prepare("SELECT reason,moderator_id,created_at FROM nova_chat_sanctions WHERE platform=? AND chat_id=? AND user_id=? AND kind='ban' AND active=1 AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) ORDER BY id DESC LIMIT 1").bind(platform,String(chatId),String(target)).first();
   const label=(user?.display_name||"Участник")+(user?.username?" · @"+user.username:"");
   if(!row)return "В локальном журнале NOVA активный бан не найден для "+label+". Это не исключает блокировку, сделанную вне NOVA.";
   const moderator=await env.NOVA_DB.prepare("SELECT username,display_name FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(row.moderator_id)).first();
   return "⛔ Активная блокировка\nУчастник: "+label+"\nПричина: "+row.reason+"\nМодератор: "+(moderator?.display_name||"Участник")+(moderator?.username?" · @"+moderator.username:"")+"\nДата: "+row.created_at;
  }
  if(command==="lists"){
 
    const [bans,mutes,warns]=await Promise.all([
     env.NOVA_DB.prepare("SELECT s.user_id,s.reason,s.expires_at,u.username,u.display_name FROM nova_chat_sanctions s LEFT JOIN nova_users u ON u.platform=s.platform AND u.user_id=s.user_id WHERE s.platform=? AND s.chat_id=? AND s.kind='ban' AND s.active=1 AND (s.expires_at IS NULL OR s.expires_at>CURRENT_TIMESTAMP) ORDER BY s.id DESC LIMIT 15").bind(platform,String(chatId)).all(),
     env.NOVA_DB.prepare("SELECT s.user_id,s.reason,s.expires_at,u.username,u.display_name FROM nova_chat_sanctions s LEFT JOIN nova_users u ON u.platform=s.platform AND u.user_id=s.user_id WHERE s.platform=? AND s.chat_id=? AND s.kind='mute' AND s.active=1 AND (s.expires_at IS NULL OR s.expires_at>CURRENT_TIMESTAMP) ORDER BY s.id DESC LIMIT 15").bind(platform,String(chatId)).all(),
     env.NOVA_DB.prepare("SELECT w.user_id,COUNT(*) AS total,u.username,u.display_name FROM nova_warnings w LEFT JOIN nova_users u ON u.platform=w.platform AND u.user_id=w.user_id WHERE w.platform=? AND w.chat_id=? AND w.created_at>=datetime('now','-30 days') GROUP BY w.user_id,u.username,u.display_name ORDER BY total DESC LIMIT 15").bind(platform,String(chatId)).all()
    ]);
    const person=x=>(x.display_name||"Участник")+(x.username?" (@"+x.username+")":"");
    const section=(title,rows,warning=false)=>title+"\n"+((rows||[]).map(x=>person(x)+(warning?" — "+x.total+" предупрежд.":" — "+x.reason+(x.expires_at?" · до "+x.expires_at:""))).join("\n")||"Пусто");
    return "📋 СВОДКА МОДЕРАЦИИ\n"+section("⛔ БАНЫ",bans.results)+"\n\n"+section("🔇 МУТЫ",mutes.results)+"\n\n"+section("⚠️ ПРЕДУПРЕЖДЕНИЯ ЗА 30 ДНЕЙ",warns.results,true);
   }
   if(command==="getmute"){
    if(!targetId)return "Укажи @username или ответь на сообщение: /getmute @username.";
 
    const user=await env.NOVA_DB.prepare("SELECT username,display_name FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(target)).first();
    const row=await env.NOVA_DB.prepare("SELECT reason,moderator_id,created_at,expires_at FROM nova_chat_sanctions WHERE platform=? AND chat_id=? AND user_id=? AND kind='mute' AND active=1 AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) ORDER BY id DESC LIMIT 1").bind(platform,String(chatId),String(target)).first();
    const label=(user?.display_name||"Участник")+(user?.username?" · @"+user.username:"");
    if(!row)return "В локальном журнале NOVA активный мут не найден для "+label+". Это не исключает ограничение, выданное вне NOVA.";
    const moderator=await env.NOVA_DB.prepare("SELECT username,display_name FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(row.moderator_id)).first();
    return "🔇 Активный мут\nУчастник: "+label+"\nПричина: "+row.reason+"\nМодератор: "+(moderator?.display_name||"Участник")+(moderator?.username?" · @"+moderator.username:"")+"\nВыдан: "+row.created_at+"\nДо: "+(row.expires_at||"без срока");
   }
   if(command==="banlist"||command==="mutelist"){
   const kind=command==="banlist"?"ban":"mute";

   const rows=await env.NOVA_DB.prepare("SELECT s.user_id,s.reason,s.moderator_id,s.expires_at,s.created_at,u.username,u.display_name,mod.username AS moderator_username,mod.display_name AS moderator_name FROM nova_chat_sanctions s LEFT JOIN nova_users u ON u.platform=s.platform AND u.user_id=s.user_id LEFT JOIN nova_users mod ON mod.platform=s.platform AND mod.user_id=s.moderator_id WHERE s.platform=? AND s.chat_id=? AND s.kind=? AND s.active=1 AND (s.expires_at IS NULL OR s.expires_at>CURRENT_TIMESTAMP) ORDER BY s.id DESC LIMIT 50").bind(platform,String(chatId),kind).all();
   return (kind==="ban"?"⛔ БАН-ЛИСТ":"🔇 МУТ-ЛИСТ")+"\n"+((rows.results||[]).map(x=>(x.display_name||"Участник")+" · "+(x.username?"@"+x.username+" · ":"")+" · "+x.reason+" · модератор: "+(x.moderator_name||"Участник")+(x.moderator_username?" (@"+x.moderator_username+")":"")+(x.expires_at?" · до "+x.expires_at:"")).join("\n")||"Список пуст.");
  }
  if(command==="onlinelist"||command==="inactivelist"){

   const active=command==="onlinelist";
   const rows=await env.NOVA_DB.prepare("SELECT user_id,display_name,last_seen,message_count FROM nova_users WHERE platform=? AND "+(active?"last_seen>=datetime('now','-15 minutes')":"last_seen<datetime('now','-30 days')")+" ORDER BY last_seen "+(active?"DESC":"ASC")+" LIMIT 50").bind(platform).all();
   return (active?"🟢 АКТИВНЫЕ ЗА ПОСЛЕДНИЕ 15 МИНУТ":"💤 НЕАКТИВНЫЕ БОЛЕЕ 30 ДНЕЙ")+"\n"+((rows.results||[]).map(x=>(x.display_name||"Участник")+" · сообщений "+Number(x.message_count||0)).join("\n")||"Список пуст.")+"\n\nЭто оценка по последнему сообщению, а не точный статус присутствия.";
  }
  if(command==="nickhistory"){
   if(!targetId)return "Укажи @username или ответь на сообщение: /nickhistory @username.";
   await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_nick_history (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,old_nick TEXT,new_nick TEXT,changed_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
   const rows=await env.NOVA_DB.prepare("SELECT old_nick,new_nick,changed_by,created_at FROM nova_nick_history WHERE platform=? AND chat_id=? AND user_id=? ORDER BY id DESC LIMIT 20").bind(platform,String(chatId),String(targetId)).all();
   return "📜 ИСТОРИЯ НИКОВ\n"+((rows.results||[]).map(x=>x.created_at+" · "+(x.old_nick||"—")+" → "+(x.new_nick||"—")+" · "+x.changed_by).join("\n")||"История изменений не найдена.");
  }
  if(["getnick","nlist","nonick","getbynick","getacc"].includes(command)){

   try{await env.NOVA_DB.prepare("ALTER TABLE nova_users ADD COLUMN game_nick TEXT").run();}catch{}
   if(command==="getnick"){
    const row=await env.NOVA_DB.prepare("SELECT game_nick,display_name FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(target)).first();
    return  "🎮 Игровой ник: "+(row?.game_nick||"не установлен")+(row?.display_name?"\nИмя: "+row.display_name:"");
   }
   if(command==="getbynick"||command==="getacc"){
    if(!parts.length)return "Укажи часть ника: /getbynick текст.";
    const q="%"+parts.join(" ").slice(0,40)+"%";
    const rows=await env.NOVA_DB.prepare("SELECT user_id,game_nick,display_name FROM nova_users WHERE platform=? AND game_nick LIKE ? ORDER BY game_nick LIMIT 20").bind(platform,q).all();
    return "🔎 Поиск по нику\n"+((rows.results||[]).map(x=>(x.game_nick||"—")+(x.display_name?" · "+x.display_name:"")).join("\n")||"Совпадений нет.");
   }
   const has=command==="nlist";
   const rows=await env.NOVA_DB.prepare("SELECT user_id,game_nick FROM nova_users WHERE platform=? AND "+(has?"game_nick IS NOT NULL AND trim(game_nick)<>''":"(game_nick IS NULL OR trim(game_nick)='')")+" ORDER BY user_id LIMIT 50").bind(platform).all();
   return (has?"📋 СПИСОК НИКОВ":"👤 УЧАСТНИКИ БЕЗ НИКОВ")+"\n"+((rows.results||[]).map(x=>(x.game_nick||"—")+(x.display_name?" · "+x.display_name:"")).join("\n")||"Список пуст.");
  }
  if(command==="setnick"||command==="removenick"){
   if(!targetId)return "Ответь на сообщение участника или укажи @username: /setnick @username Новый_Ник.";
   const nick=parts.join(" ").trim();
   if(command==="setnick"&&(!nick||nick.length>32||!/^[\\p{L}\\p{N}_ .-]+$/u.test(nick)))return "Ник: 2–32 символа, буквы, цифры, пробел, _ . или -.";

   try{await env.NOVA_DB.prepare("ALTER TABLE nova_users ADD COLUMN game_nick TEXT").run();}catch{}
   await env.NOVA_DB.prepare("INSERT OR IGNORE INTO nova_users(platform,user_id) VALUES(?,?)").bind(platform,String(targetId)).run();
   const previous=await env.NOVA_DB.prepare("SELECT game_nick FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(targetId)).first();
   await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_nick_history (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,old_nick TEXT,new_nick TEXT,changed_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
   const nextNick=command==="setnick"?nick:null;
   if((previous?.game_nick||null)!==nextNick)await env.NOVA_DB.prepare("INSERT INTO nova_nick_history(platform,chat_id,user_id,old_nick,new_nick,changed_by) VALUES(?,?,?,?,?,?)").bind(platform,String(chatId),String(targetId),previous?.game_nick||null,nextNick,String(actorId)).run();
   await env.NOVA_DB.prepare("UPDATE nova_users SET game_nick=? WHERE platform=? AND user_id=?").bind(nextNick,platform,String(targetId)).run();
   await auditModeration(env,command,platform,chatId,actorId,targetId,command==="setnick"?nick:"Ник удалён");
   return command==="setnick"?"✅ Ник участника "+targetId+" изменён на "+nick+".":"✅ Ник участника "+targetId+" очищен.";
  }
  if(command==="delete"){
   const reply=platform==="telegram"?message.reply_to_message:message.reply_message;
   const messageId=platform==="telegram"?reply?.message_id:reply?.conversation_message_id;
   if(!messageId)return "Ответь на сообщение, которое нужно удалить: /delete.";
   if(platform==="telegram")await apiTelegram(token,"deleteMessage",{chat_id:chatId,message_id:messageId});
   else await apiVk(token,"messages.delete",{peer_id:chatId,conversation_message_ids:messageId,delete_for_all:1});
   await auditModeration(env,"delete",platform,chatId,actorId,reply?.from?.id??reply?.from_id??"unknown","Удалено сообщение "+messageId);
   return "🗑 Сообщение удалено.";
  }
  if(["addmoder","removerole","addsenmoder","addadmin","addsenadmin","addzsa","role"].includes(command)){
   if(!targetId)return "Ответь на сообщение участника или укажи @username.";
   await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_roles (platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,role TEXT NOT NULL,rank INTEGER NOT NULL,granted_by TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,chat_id,user_id))").run();
   const actorMember=platform==="telegram"?await apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:actorId}):(await apiVk(token,"messages.getConversationMembers",{peer_id:chatId})).items?.find(x=>String(x.member_id)===String(actorId));
   const actorRank=botOwner?12:isChatOwner?11:Math.max(novaRank,platform==="telegram"?(actorMember?.status==="creator"?11:3):(actorMember?.is_owner?11:3));
   const current=await env.NOVA_DB.prepare("SELECT role,rank FROM nova_chat_roles WHERE platform=? AND chat_id=? AND user_id=?").bind(platform,String(chatId),String(targetId)).first();
   if(command==="role")return  "✦ Роль пользователя: "+(current?.role||"Участник")+" · уровень "+Number(current?.rank||0)+".";
   const desired=({addmoder:{role:"Модератор",rank:2},addsenmoder:{role:"Старший модератор",rank:4},addadmin:{role:"Администратор",rank:5},addsenadmin:{role:"Старший администратор",rank:7},addzsa:{role:"Зам. спец. администратора",rank:8}})[command];
   if(current&&Number(current.rank)>=actorRank)return "⛔ Нельзя изменить роль участника с равным или более высоким уровнем.";
   if(command==="removerole"){
    if(!current)return "У участника нет назначенной роли NOVA в этой беседе.";
    if(Number(current.rank)>=actorRank)return "⛔ Нельзя снять роль равного или старшего участника.";
    await env.NOVA_DB.prepare("DELETE FROM nova_chat_roles WHERE platform=? AND chat_id=? AND user_id=?").bind(platform,String(chatId),String(targetId)).run();
    await auditModeration(env,"removerole",platform,chatId,actorId,targetId,"Снята роль "+current.role);
    return "✅ Роль "+current.role+" у участника "+targetId+" снята.";
   }
   if(actorRank<=desired.rank)return "⛔ Для назначения роли «"+desired.role+"» нужен более высокий уровень.";
   await env.NOVA_DB.prepare("INSERT INTO nova_chat_roles(platform,chat_id,user_id,role,rank,granted_by,updated_at) VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(platform,chat_id,user_id) DO UPDATE SET role=excluded.role,rank=excluded.rank,granted_by=excluded.granted_by,updated_at=CURRENT_TIMESTAMP").bind(platform,String(chatId),String(targetId),desired.role,desired.rank,String(actorId)).run();
   await auditModeration(env,command,platform,chatId,actorId,targetId,"Назначена роль "+desired.role);
   return "✅ Участнику "+targetId+" назначена роль «"+desired.role+"».";
  }
  if(command==="quiet"){
   if(novaRank<5)return "⛔ Режим тишины доступен старшему администратору или владельцу беседы.";
   await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_guard_settings (platform TEXT NOT NULL,chat_id TEXT NOT NULL,links_enabled INTEGER NOT NULL DEFAULT 1,flood_enabled INTEGER NOT NULL DEFAULT 1,flood_limit INTEGER NOT NULL DEFAULT 6,banned_words TEXT NOT NULL DEFAULT '',quiet_enabled INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(platform,chat_id))").run();
   try{await env.NOVA_DB.prepare("ALTER TABLE nova_chat_guard_settings ADD COLUMN quiet_enabled INTEGER NOT NULL DEFAULT 0").run();}catch{}
   const row=await env.NOVA_DB.prepare("SELECT quiet_enabled FROM nova_chat_guard_settings WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first();
   const next=row?.quiet_enabled===1?0:1;
   await env.NOVA_DB.prepare("INSERT INTO nova_chat_guard_settings(platform,chat_id,quiet_enabled) VALUES(?,?,?) ON CONFLICT(platform,chat_id) DO UPDATE SET quiet_enabled=excluded.quiet_enabled").bind(platform,String(chatId),next).run();
   return next?"🔇 Режим тишины включён. Писать могут администраторы и модераторы NOVA. Повтори /quiet для отключения.":"🔊 Режим тишины выключен.";
  }
  if(command==="settings"){
   await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_guard_settings (platform TEXT NOT NULL,chat_id TEXT NOT NULL,links_enabled INTEGER NOT NULL DEFAULT 1,flood_enabled INTEGER NOT NULL DEFAULT 1,flood_limit INTEGER NOT NULL DEFAULT 6,banned_words TEXT NOT NULL DEFAULT '',quiet_enabled INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(platform,chat_id))").run();
   const row=await env.NOVA_DB.prepare("SELECT links_enabled,flood_enabled,flood_limit,banned_words FROM nova_chat_guard_settings WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first();
   return "⚙️ НАСТРОЙКИ БЕСЕДЫ\nАнтиссылки: "+(row?.links_enabled===0?"выключены":"включены")+"\nАнтифлуд: "+(row?.flood_enabled===0?"выключен":"включён")+" · лимит "+Number(row?.flood_limit||6)+" сообщений\nЗапрещённых слов: "+(String(row?.banned_words||"").split("\\n").filter(Boolean).length)+"\n/filter add слово · /filter remove слово · /filter list";
  }
  if(command==="filter"){
   await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_guard_settings (platform TEXT NOT NULL,chat_id TEXT NOT NULL,links_enabled INTEGER NOT NULL DEFAULT 1,flood_enabled INTEGER NOT NULL DEFAULT 1,flood_limit INTEGER NOT NULL DEFAULT 6,banned_words TEXT NOT NULL DEFAULT '',PRIMARY KEY(platform,chat_id))").run();
   const row=await env.NOVA_DB.prepare("SELECT banned_words FROM nova_chat_guard_settings WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first();
   const words=String(row?.banned_words||"").split("\\n").map(x=>x.trim()).filter(Boolean),mode=(parts.shift()||"list").toLowerCase(),word=parts.join(" ").trim().toLocaleLowerCase("ru");
   if(mode==="list")return "🚫 ФИЛЬТР СЛОВ\n"+(words.join("\n")||"Список пуст.");
   if(!["add","remove","del"].includes(mode)||word.length<2||word.length>40||/[\\r\\n]/.test(word))return "Формат: /filter add слово · /filter remove слово · /filter list.";
   const next=mode==="add"?[...new Set([...words,word])]:words.filter(x=>x!==word);
   await env.NOVA_DB.prepare("INSERT INTO nova_chat_guard_settings(platform,chat_id,banned_words) VALUES(?,?,?) ON CONFLICT(platform,chat_id) DO UPDATE SET banned_words=excluded.banned_words").bind(platform,String(chatId),next.join("\\n")).run();
   return mode==="add"?"✅ Слово добавлено в фильтр.":"✅ Слово удалено из фильтра (если оно было в списке).";
  }
  if(command==="serverinfo"){
   await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_managed_chats (platform TEXT NOT NULL,chat_id TEXT NOT NULL,title TEXT,chat_type TEXT,owner_user_id TEXT,last_admin_user_id TEXT,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,chat_id))").run();
   const row=await env.NOVA_DB.prepare("SELECT title,chat_type,updated_at FROM nova_managed_chats WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first();
   const total=await env.NOVA_DB.prepare("SELECT COUNT(*) AS n FROM nova_managed_chats WHERE platform=?").bind(platform).first();
   return "✦ NOVA · ИНФОРМАЦИЯ О СЕРВЕРЕ\nЧат: "+(row?.title||"Текущая беседа")+"\nID: "+chatId+"\nТип: "+(row?.chat_type||platform)+"\nПодключённых бесед NOVA: "+Number(total?.n||0)+"\nПоследняя синхронизация: "+(row?.updated_at||"нет данных")+".";
  }
  if(command==="chatstats"){
   const tracked=await env.NOVA_DB.prepare("SELECT COUNT(*) AS users,COALESCE(SUM(message_count),0) AS messages,COUNT(CASE WHEN last_seen>=datetime('now','-7 days') THEN 1 END) AS active7 FROM nova_users WHERE platform=? AND user_id IN (SELECT user_id FROM nova_users WHERE platform=?)").bind(platform,platform).first();
   const roles=await env.NOVA_DB.prepare("SELECT COUNT(*) AS total FROM nova_chat_roles WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first();
   const sanctions=await env.NOVA_DB.prepare("SELECT kind,COUNT(*) AS total FROM nova_chat_sanctions WHERE platform=? AND chat_id=? AND active=1 AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) GROUP BY kind").bind(platform,String(chatId)).all();
   let memberCount=null;
   try{if(platform==="telegram")memberCount=await apiTelegram(token,"getChatMemberCount",{chat_id:chatId});else{const members=await apiVk(token,"messages.getConversationMembers",{peer_id:chatId,count:1});memberCount=members.count;}}catch{}
   const sanctionText=(sanctions.results||[]).map(x=>x.kind+": "+x.total).join(" · ")||"нет";
   return "╭━━ 📊 NOVA · СТАТИСТИКА\n│ 👥 Участников беседы: "+(memberCount??"недоступно")+"\n│ 👤 В базе NOVA (платформа): "+Number(tracked?.users||0)+"\n│ 💬 Учтено сообщений: "+Number(tracked?.messages||0)+"\n│ 🟢 Активны за 7 дней: "+Number(tracked?.active7||0)+"\n│ 🛡 Выдано ролей: "+Number(roles?.total||0)+"\n│ ⚖️ Активные санкции: "+sanctionText+"\n╰━━━━━━━━━━━━\nℹ️ Счётчики относятся к данным NOVA и не являются полной историей беседы.";
  }
  if(command==="kicklist"){
   const rows=await env.NOVA_DB.prepare("SELECT a.created_at,a.actor_id,a.target_id,a.details,actor.display_name AS actor_name,actor.username AS actor_username,target.display_name AS target_name,target.username AS target_username FROM nova_audit_logs a LEFT JOIN nova_users actor ON actor.platform=a.platform AND actor.user_id=a.actor_id LEFT JOIN nova_users target ON target.platform=a.platform AND target.user_id=a.target_id WHERE a.platform=? AND a.action='moderation.kick' AND (a.chat_id=? OR (a.chat_id IS NULL AND a.details LIKE ?)) ORDER BY a.id DESC LIMIT 30").bind(platform,String(chatId),"%Чат "+String(chatId)+" ·%").all();
   const label=(name,username,id)=>(name||username||"Участник")+(username?" (@"+username+")":"")+" · "+(platform==="telegram"?(username?"https://t.me/"+username:"tg://user?id="+id):(username?"https://vk.com/"+username:"https://vk.com/id"+id));
   return "╭━━ 📜 NOVA · ИСТОРИЯ КИКОВ\n"+((rows.results||[]).map(x=>x.created_at+"\n│ 👤 Кого исключили: "+label(x.target_name,x.target_username,x.target_id)+"\n│ 🛡 Модератор: "+label(x.actor_name,x.actor_username,x.actor_id)+(x.details.includes(" · причина:")?"\n"+x.details.slice(x.details.indexOf(" · причина:")+3):"")).join("\n├────────────\n")||"│ Записей о киках пока нет.")+"\n╰━━━━━━━━━━━━\nПоказаны последние 30 киков через NOVA.";
  }
  if(command==="zov"){
   const reason=args.trim()||"Собраться в беседе";
   const actor=platform==="telegram"?message?.from:null;
   const actorRow=await env.NOVA_DB.prepare("SELECT username,display_name FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(actorId)).first().catch(()=>null);
   const actorName=platform==="telegram"?([actor?.first_name,actor?.last_name].filter(Boolean).join(" ")||actorRow?.display_name||"Администратор"):(actorRow?.display_name||actorRow?.username||"Администратор");
   const actorLink=platform==="telegram"?(actor?.username?"https://t.me/"+actor.username:"tg://user?id="+String(actorId)):"https://vk.com/id"+String(actorId);
   const safeActorName=actorName.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
   const actorLabel=platform==="vk"?"[id"+String(actorId)+"|"+actorName+"]":'<a href="'+actorLink+'">'+safeActorName+"</a>";
   const body="🔔 Вы были вызваны администратором беседы\\n👮 Вызвал: "+actorLabel+"\\n\\n❗ Причина вызова: "+reason.slice(0,700);
   if(platform==="telegram"){
    await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_members (platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,username TEXT,display_name TEXT,last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,chat_id,user_id))").run();
    const rows=await env.NOVA_DB.prepare("SELECT user_id FROM nova_chat_members WHERE platform=? AND chat_id=? ORDER BY display_name LIMIT 500").bind(platform,String(chatId)).all();
    const names=(rows.results||[]).filter(x=>String(x.user_id)!==String(actorId)).map(x=>'<a href="tg://user?id='+String(x.user_id)+'">❤️</a>');
    if(!names.length)return "Пока нет сохранённых участников. Список наполняется по мере сообщений в группе.";
    return body+"\\n\\n"+names.join(" ")+"\\n\\nВызваны участники: "+names.length+".";
   }
   const members=await apiVk(token,"messages.getConversationMembers",{peer_id:chatId});
   const names=(members.items||[]).filter(x=>Number(x.member_id)>0&&String(x.member_id)!==String(actorId)).map(x=>"[id"+String(x.member_id)+"|❤️]");
   return body+"\\n\\n"+(names.join(" ")||"В беседе не найдены участники.")+"\\n\\nВызваны участники: "+names.length+".";
  }
  if(command==="staff"){

   const roles=await env.NOVA_DB.prepare("SELECT r.user_id,r.role,u.username,u.display_name FROM nova_chat_roles r LEFT JOIN nova_users u ON u.platform=r.platform AND u.user_id=r.user_id WHERE r.platform=? AND r.chat_id=? ORDER BY r.rank DESC").bind(platform,String(chatId)).all();
   const format=(id,name,role)=>(name||"Участник")+(role?" · "+role:"");
   if(platform==="telegram"){const rows=await apiTelegram(token,"getChatAdministrators",{chat_id:chatId});return "✦ АДМИНИСТРАТОРЫ БЕСЕДЫ\n"+(rows||[]).map(x=>format(x.user.id,[x.user.first_name,x.user.last_name].filter(Boolean).join(" ")+(x.user.username?" · @"+x.user.username:""),x.status)).join("\n")+"\n\n✦ РОЛИ NOVA\n"+((roles.results||[]).map(x=>format(x.user_id,(x.display_name||"")+(x.username?" · @"+x.username:""),x.role)).join("\n")||"Назначенных ролей нет.");}
   const rows=await apiVk(token,"messages.getConversationMembers",{peer_id:chatId});const profiles=new Map((rows.profiles||[]).map(x=>[String(x.id),[x.first_name,x.last_name].filter(Boolean).join(" ")+(x.screen_name?" · @"+x.screen_name:"")]));return "✦ АДМИНИСТРАТОРЫ БЕСЕДЫ\n"+(rows.items||[]).filter(x=>x.is_admin||x.is_owner).map(x=>format(x.member_id,profiles.get(String(x.member_id)),x.is_owner?"владелец":"администратор")).join("\n")+"\n\n✦ РОЛИ NOVA\n"+((roles.results||[]).map(x=>format(x.user_id,(x.display_name||"")+(x.username?" · @"+x.username:""),x.role)).join("\n")||"Назначенных ролей нет.");
  }
 }
 if(command==="варны"){
  const who=targetId||actorId;
  await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_warnings (platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,moderator_id TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_users (platform TEXT NOT NULL,user_id TEXT NOT NULL,username TEXT,display_name TEXT,status TEXT NOT NULL DEFAULT 'active',first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,message_count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(platform,user_id))").run();
  const user=await env.NOVA_DB.prepare("SELECT username,display_name FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(who)).first();
  const rows=await env.NOVA_DB.prepare("SELECT reason,moderator_id,created_at FROM nova_warnings WHERE platform=? AND chat_id=? AND user_id=? AND created_at>=datetime('now','-30 days') ORDER BY created_at DESC LIMIT 10").bind(platform,String(chatId),String(who)).all();
  const label=(user?.display_name||"Участник")+(user?.username?" · @"+user.username:"");
  return "✦ Предупреждения пользователя "+label+"\n"+((rows.results||[]).map((x,i)=>(i+1)+". "+x.reason+" · модератор "+x.moderator_id+" · "+x.created_at).join("\n")||"Предупреждений нет.");
 }
 if(command==="unwarn"){if(!targetId)return "Укажи @username участника: /unwarn @username.";await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_warnings (platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,moderator_id TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();const latest=await env.NOVA_DB.prepare("SELECT rowid FROM nova_warnings WHERE platform=? AND chat_id=? AND user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1").bind(platform,String(chatId),String(targetId)).first();if(!latest)return "У участника "+targetId+" нет предупреждений для снятия.";await env.NOVA_DB.prepare("DELETE FROM nova_warnings WHERE rowid=?").bind(latest.rowid).run();await auditModeration(env,"unwarn",platform,chatId,actorId,targetId,"Снято последнее предупреждение");return "✅ Последнее предупреждение участника "+targetId+" снято.";}
 if(command==="варн"){if(!targetId)return "Ответь на сообщение участника или укажи его @username: /варн @username причина.";reason=parts.join(" ")||reason;await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_warnings (platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,moderator_id TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();await env.NOVA_DB.prepare("INSERT INTO nova_warnings(platform,chat_id,user_id,moderator_id,reason) VALUES(?,?,?,?,?)").bind(platform,String(chatId),String(targetId),String(actorId),reason.slice(0,300)).run();await auditModeration(env,"warn",platform,chatId,actorId,targetId,reason);const count=await env.NOVA_DB.prepare("SELECT COUNT(*) AS n FROM nova_warnings WHERE platform=? AND chat_id=? AND user_id=? AND created_at>=datetime('now','-30 days')").bind(platform,String(chatId),String(targetId)).first();let automatic="";if(platform==="telegram"){await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_auto_moderation (platform TEXT NOT NULL,chat_id TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 0,mute_at INTEGER NOT NULL DEFAULT 3,mute_minutes INTEGER NOT NULL DEFAULT 30,ban_enabled INTEGER NOT NULL DEFAULT 0,ban_at INTEGER NOT NULL DEFAULT 5,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,chat_id))").run();const policy=await env.NOVA_DB.prepare("SELECT enabled,mute_at,mute_minutes,ban_enabled,ban_at FROM nova_auto_moderation WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first();if(policy?.enabled&&Number(count.n)===Number(policy.mute_at)&&!(await env.NOVA_DB.prepare("SELECT id FROM nova_audit_logs WHERE action=? AND platform=? AND details LIKE ? AND created_at>=datetime('now','-30 days') LIMIT 1").bind("moderation.auto_mute",platform,"%Чат "+chatId+" · модератор % · участник "+targetId+"%").first())){try{const me=await apiTelegram(token,"getMe",{});const target=await apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:targetId});const bot=await apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:me.id});if(["administrator","creator"].includes(target.status)){automatic=" Автоматическое наказание пропущено: участник является администратором или владельцем."; }else if(bot.status==="administrator"||bot.status==="creator"){const until=Math.floor(Date.now()/1000)+Number(policy.mute_minutes)*60;await apiTelegram(token,"restrictChatMember",{chat_id:chatId,user_id:targetId,until_date:until,permissions:{can_send_messages:false,can_send_audios:false,can_send_documents:false,can_send_photos:false,can_send_videos:false,can_send_video_notes:false,can_send_voice_notes:false,can_send_polls:false,can_send_other_messages:false,can_add_web_page_previews:false}});await env.NOVA_DB.prepare("INSERT INTO nova_chat_sanctions(platform,chat_id,user_id,kind,moderator_id,reason,expires_at) VALUES(?,?,?,'mute',?,?,datetime('now','+' || ? || ' minutes'))").bind(platform,String(chatId),String(targetId),String(actorId),reason,policy.mute_minutes).run();await auditModeration(env,"auto_mute",platform,chatId,actorId,targetId,"Автоматически после "+count.n+" предупреждений");automatic=" Автоматически выдан мут на "+policy.mute_minutes+" мин.";}else automatic=" Автомут не выдан: у бота нет прав администратора."; }catch(error){automatic=" Автомут не выполнен: "+String(error?.message||"ошибка API").slice(0,120);}}if(policy?.enabled&&policy?.ban_enabled&&Number(count.n)===Number(policy.ban_at)&&!(await env.NOVA_DB.prepare("SELECT id FROM nova_audit_logs WHERE action=? AND platform=? AND details LIKE ? AND created_at>=datetime('now','-30 days') LIMIT 1").bind("moderation.auto_ban",platform,"%Чат "+chatId+" · модератор % · участник "+targetId+"%").first())){try{const me=await apiTelegram(token,"getMe",{});const target=await apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:targetId});const bot=await apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:me.id});if(["administrator","creator"].includes(target.status)){automatic=" Автоматическое наказание пропущено: участник является администратором или владельцем."; }else if(bot.status==="administrator"||bot.status==="creator"){await apiTelegram(token,"banChatMember",{chat_id:chatId,user_id:targetId});await auditModeration(env,"auto_ban",platform,chatId,actorId,targetId,"Автоматически после "+count.n+" предупреждений");automatic+=" Автоматически заблокирован после достижения порога.";}else automatic+=" Автобан не выполнен: у бота нет прав администратора.";}catch(error){automatic+=" Автобан не выполнен: "+String(error?.message||"ошибка API").slice(0,120);}}}const targetName=await env.NOVA_DB.prepare("SELECT display_name,username FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(targetId)).first().catch(()=>null);return "⚠️ "+(targetName?.display_name||targetName?.username||"Участник")+" получил предупреждение №"+count.n+". Причина: "+reason+automatic;}
 if(command==="разбан"&&platform==="vk"){
  if(!targetId)return "Ответь на сообщение участника или укажи @username: /разбан @username.";
  try{
   await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_sanctions (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,kind TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,moderator_id TEXT NOT NULL,reason TEXT NOT NULL DEFAULT '',expires_at TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
   const integration=await env.NOVA_DB.prepare("SELECT external_id FROM bot_integrations WHERE platform='vk' LIMIT 1").first();
   const groups=await apiVk(token,"groups.getById",{});
   const groupId=Number(integration?.external_id||groups?.groups?.[0]?.id||groups?.[0]?.id||groups?.id);
   if(!groupId)return "Не удалось определить сообщество VK для снятия блокировки.";
   const adminToken=await getVkAdminToken(env);if(!adminToken)return "Сначала подключи пользовательский токен администратора VK в разделе VK → Авторизация администратора.";await apiVk(adminToken,"groups.unban",{group_id:groupId,owner_id:targetId});
   await env.NOVA_DB.prepare("UPDATE nova_chat_sanctions SET active=0 WHERE platform=? AND chat_id=? AND user_id=? AND kind='ban' AND active=1").bind(platform,String(chatId),String(targetId)).run();
   await auditModeration(env,"unban",platform,chatId,actorId,targetId,reason);
   return "🔓 Блокировка пользователя "+targetId+" в сообществе снята.";
  }catch(error){const detail=String(error?.message||"ошибка API");if(/Group authorization failed.*group auth|method is unavailable with group auth/i.test(detail))return "VK не разрешает снимать бан через ключ сообщества. Для /разбан нужен отдельный пользовательский токен администратора сообщества с правом управления сообществом. Текущий ключ NOVA подходит для сообщений и webhook, но не для groups.unban.";return "Не удалось снять блокировку VK: "+detail.slice(0,180);}
 }
 if(!targetId)return "Ответь на сообщение участника или укажи его @username. Например: /кик 123456.";
 await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_sanctions (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,kind TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,moderator_id TEXT NOT NULL,reason TEXT NOT NULL DEFAULT '',expires_at TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
 if(String(targetId)===String(actorId))return "Нельзя применить это действие к самому себе.";
 if(command==="мут"){const n=Number(parts[0]);if(Number.isFinite(n)&&n>=1&&n<=10080){minutes=Math.floor(n);parts.shift();}reason=parts.join(" ")||reason;}else reason=parts.join(" ")||reason;
 try{
  if(platform==="telegram"){
   const me=await apiTelegram(token,"getMe",{});const [actor,target,bot]=await Promise.all([apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:actorId}),apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:targetId}),apiTelegram(token,"getChatMember",{chat_id:chatId,user_id:me.id})]);
   if(!["administrator","creator"].includes(actor.status)&&novaRank<2)return "Недостаточно прав: нужна роль NOVA «Модератор» или выше.";
   if(!["administrator","creator"].includes(bot.status))return "Сначала выдай боту права администратора в этой группе.";
   if(["administrator","creator"].includes(target.status))return "Нельзя применить наказание к администратору или создателю чата.";
   if(command==="разбан"){await apiTelegram(token,"unbanChatMember",{chat_id:chatId,user_id:targetId,only_if_banned:true});await env.NOVA_DB.prepare("UPDATE nova_chat_sanctions SET active=0 WHERE platform=? AND chat_id=? AND user_id=? AND kind='ban' AND active=1").bind(platform,String(chatId),String(targetId)).run();await auditModeration(env,"unban",platform,chatId,actorId,targetId,reason);return "🔓 Блокировка участника "+targetId+" снята.";}if(command==="кик"||command==="бан"){await apiTelegram(token,"banChatMember",{chat_id:chatId,user_id:targetId});if(command==="бан")await env.NOVA_DB.prepare("INSERT INTO nova_chat_sanctions(platform,chat_id,user_id,kind,moderator_id,reason) VALUES(?,?,?,'ban',?,?)").bind(platform,String(chatId),String(targetId),String(actorId),reason).run();if(command==="кик")await apiTelegram(token,"unbanChatMember",{chat_id:chatId,user_id:targetId,only_if_banned:true});await auditModeration(env,command==="бан"?"ban":"kick",platform,chatId,actorId,targetId,reason);return (command==="бан"?"⛔ Участник заблокирован.":"👢 Участник удалён из чата.")+" @username: "+targetId+"\nПричина: "+reason;}
   if(command==="мут"){const until=Math.floor(Date.now()/1000)+minutes*60;await apiTelegram(token,"restrictChatMember",{chat_id:chatId,user_id:targetId,until_date:until,permissions:{can_send_messages:false,can_send_audios:false,can_send_documents:false,can_send_photos:false,can_send_videos:false,can_send_video_notes:false,can_send_voice_notes:false,can_send_polls:false,can_send_other_messages:false,can_add_web_page_previews:false}});await env.NOVA_DB.prepare("INSERT INTO nova_chat_sanctions(platform,chat_id,user_id,kind,moderator_id,reason,expires_at) VALUES(?,?,?,'mute',?,?,datetime('now','+' || ? || ' minutes'))").bind(platform,String(chatId),String(targetId),String(actorId),reason,minutes).run();await auditModeration(env,"mute",platform,chatId,actorId,targetId,reason+" · "+minutes+" мин.");return "🔇 Участник ограничен на "+minutes+" мин. @username: "+targetId+"\nПричина: "+reason;}
   if(command==="размут"){await apiTelegram(token,"restrictChatMember",{chat_id:chatId,user_id:targetId,permissions:{can_send_messages:true,can_send_audios:true,can_send_documents:true,can_send_photos:true,can_send_videos:true,can_send_video_notes:true,can_send_voice_notes:true,can_send_polls:true,can_send_other_messages:true,can_add_web_page_previews:true}});await env.NOVA_DB.prepare("UPDATE nova_chat_sanctions SET active=0 WHERE platform=? AND chat_id=? AND user_id=? AND kind='mute' AND active=1").bind(platform,String(chatId),String(targetId)).run();await auditModeration(env,"unmute",platform,chatId,actorId,targetId,reason);return "🔊 Ограничения сняты с участника "+targetId+".";}
  }else{
   const members=await apiVk(token,"messages.getConversationMembers",{peer_id:chatId});const actor=(members.items||[]).find(x=>String(x.member_id)===String(actorId));if(!actor?.is_admin&&novaRank<2)return "Недостаточно прав: нужна роль NOVA «Модератор» или выше.";
   if(command==="бан"){await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_sanctions (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,kind TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,moderator_id TEXT NOT NULL,reason TEXT NOT NULL DEFAULT '',expires_at TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();const integration=await env.NOVA_DB.prepare("SELECT external_id FROM bot_integrations WHERE platform='vk' LIMIT 1").first();const groups=await apiVk(token,"groups.getById",{});const groupId=Number(integration?.external_id||groups?.groups?.[0]?.id||groups?.[0]?.id||groups?.id);if(!groupId)return "Не удалось определить сообщество VK для блокировки.";const adminToken=await getVkAdminToken(env);if(!adminToken)return "Сначала подключи пользовательский токен администратора VK в разделе VK → Авторизация администратора.";await apiVk(adminToken,"groups.ban",{group_id:groupId,owner_id:targetId,comment:reason.slice(0,500)});await env.NOVA_DB.prepare("INSERT INTO nova_chat_sanctions(platform,chat_id,user_id,kind,moderator_id,reason) VALUES(?,?,?,'ban',?,?)").bind(platform,String(chatId),String(targetId),String(actorId),reason).run();await auditModeration(env,"ban",platform,chatId,actorId,targetId,reason);return "⛔ Пользователь заблокирован в сообществе. @username: "+targetId+"\nПричина: "+reason;}if(command==="кик"){await apiVk(token,"messages.removeChatUser",{chat_id:Number(chatId)-2000000000,user_id:targetId});await auditModeration(env,"kick",platform,chatId,actorId,targetId,reason);return "👢 Участник удалён из беседы. @username: "+targetId+"\nПричина: "+reason;}
   return "В VK сейчас доступны предупреждения и удаление участника. Мут и размут требуют отдельной поддержки со стороны VK API.";
  }
 }catch(error){const detail=String(error?.message||"ошибка API");if(platform==="vk"&&/Group authorization failed.*group auth|method is unavailable with group auth/i.test(detail))return "VK не разрешает бан через ключ сообщества. Для /бан нужен отдельный пользовательский токен администратора сообщества с правом управления сообществом. Текущий ключ NOVA подходит для сообщений и webhook, но не для groups.ban.";return "Не удалось выполнить действие: "+detail.slice(0,220);}
 return null;
}