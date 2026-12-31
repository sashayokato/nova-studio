let schemaReady=false;
const ensure=async env=>{await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_reply_limits_v2 (platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,command_key TEXT NOT NULL,last_sent TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(platform,chat_id,user_id,command_key))").run();await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_guard_settings (platform TEXT NOT NULL,chat_id TEXT NOT NULL,links_enabled INTEGER NOT NULL DEFAULT 1,flood_enabled INTEGER NOT NULL DEFAULT 1,flood_limit INTEGER NOT NULL DEFAULT 6,banned_words TEXT NOT NULL DEFAULT '',PRIMARY KEY(platform,chat_id))").run();if(!schemaReady){try{await env.NOVA_DB.prepare("ALTER TABLE nova_chat_guard_settings ADD COLUMN public_cooldown INTEGER NOT NULL DEFAULT 30").run();}catch{}try{await env.NOVA_DB.prepare("ALTER TABLE nova_chat_guard_settings ADD COLUMN command_cooldown INTEGER NOT NULL DEFAULT 5").run();}catch{}schemaReady=true;}};
export async function allowChatReply(env,platform,chatId,userId,input){
 const raw=String(input||"").trim();
 const match=raw.match(/^\/([\p{L}\p{N}_]+)(?:@[a-zA-Z0-9_]+)?/u);
 if(!match)return true;
 const command=match[1].toLowerCase();
 const publicCommands=["start","help","команды","помощь","menu","меню","games","игры"];
 const publicReply=publicCommands.includes(command);
 if(publicReply)return true;
 const scopeUser=String(userId??"unknown");
 const commandKey=publicReply?"public":"user-global";
 await ensure(env);
 const settings=await env.NOVA_DB.prepare("SELECT public_cooldown,command_cooldown FROM nova_chat_guard_settings WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first().catch(()=>null);
 const configured=Number(publicReply?settings?.public_cooldown:settings?.command_cooldown);
 const cooldown=Number.isInteger(configured)&&configured>0?configured:(publicReply?30:5);
 const result=await env.NOVA_DB.prepare("INSERT INTO nova_chat_reply_limits_v2(platform,chat_id,user_id,command_key,last_sent) VALUES(?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(platform,chat_id,user_id,command_key) DO UPDATE SET last_sent=CURRENT_TIMESTAMP WHERE last_sent<=datetime('now','-' || ? || ' seconds')").bind(platform,String(chatId),scopeUser,commandKey,cooldown).run();
 return Number(result.meta?.changes||0)>0;
}
