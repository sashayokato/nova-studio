const LINK_RE=/(?:https?:\/\/|www\.|t\.me\/|vk\.com\/|discord\.gg\/)[^\s]+/iu;
const WINDOW_SECONDS=10;
async function ensure(env){
 await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_guard (platform TEXT NOT NULL,chat_id TEXT NOT NULL,user_id TEXT NOT NULL,created_at INTEGER NOT NULL)").run();
 await env.NOVA_DB.prepare("CREATE INDEX IF NOT EXISTS idx_nova_chat_guard_recent ON nova_chat_guard(platform,chat_id,user_id,created_at)").run();
 await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_chat_guard_settings (platform TEXT NOT NULL,chat_id TEXT NOT NULL,links_enabled INTEGER NOT NULL DEFAULT 1,flood_enabled INTEGER NOT NULL DEFAULT 1,flood_limit INTEGER NOT NULL DEFAULT 6,banned_words TEXT NOT NULL DEFAULT '',quiet_enabled INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(platform,chat_id))").run();try{await env.NOVA_DB.prepare("ALTER TABLE nova_chat_guard_settings ADD COLUMN quiet_enabled INTEGER NOT NULL DEFAULT 0").run();}catch{}
}
async function removeMessage(token,platform,message){
 try{
  if(platform==="telegram"){
   const r=await fetch("https://api.telegram.org/bot"+token+"/deleteMessage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:message.chat.id,message_id:message.message_id})});
   const d=await r.json();return !!(r.ok&&d.ok);
  }
  const body=new URLSearchParams({access_token:token,v:"5.199",peer_id:String(message.peer_id),message_id:String(message.id),delete_for_all:"1"});
  const r=await fetch("https://api.vk.com/method/messages.delete",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body});
  const d=await r.json();return !!(r.ok&&!d.error&&d.response);
 }catch{return false;}
}
async function send(token,platform,chatId,text){
 try{
  if(platform==="telegram"){
   await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:chatId,text})});
  }else{
   const body=new URLSearchParams({access_token:token,v:"5.199",peer_id:String(chatId),random_id:String(crypto.getRandomValues(new Uint32Array(1))[0]&0x7fffffff),message:text});
   await fetch("https://api.vk.com/method/messages.send",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body});
  }
 }catch{}
}
export async function processChatProtection(env,platform,token,message){
 const text=String(message?.text||"").trim();
 const chatId=platform==="telegram"?message?.chat?.id:message?.peer_id;
 const userId=platform==="telegram"?message?.from?.id:message?.from_id;
 if(!text||!chatId||!userId)return null;
 if(platform==="telegram"&&!["group","supergroup"].includes(message.chat?.type))return null;
 if(platform==="vk"&&Number(chatId)<2000000000)return null;
 try{
  await ensure(env);
  try{const ownerBan=await env.NOVA_DB.prepare("SELECT owner_blocked FROM nova_managed_chats WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first();if(Number(ownerBan?.owner_blocked||0)===1)return "blocked";}catch{}
  const settings=await env.NOVA_DB.prepare("SELECT links_enabled,flood_enabled,flood_limit,banned_words,quiet_enabled FROM nova_chat_guard_settings WHERE platform=? AND chat_id=?").bind(platform,String(chatId)).first();
  if(settings?.quiet_enabled===1){
   let exempt=false;
   try{const role=await env.NOVA_DB.prepare("SELECT rank FROM nova_chat_roles WHERE platform=? AND chat_id=? AND user_id=?").bind(platform,String(chatId),String(userId)).first();exempt=Number(role?.rank||0)>=2;}catch{}
   if(!exempt){
    try{
     if(platform==="telegram"){const r=await fetch("https://api.telegram.org/bot"+token+"/getChatMember",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:chatId,user_id:userId})});const d=await r.json();exempt=!!(r.ok&&d.ok&&["creator","administrator"].includes(d.result?.status));}
     else{const body=new URLSearchParams({access_token:token,v:"5.199",peer_id:String(chatId)});const r=await fetch("https://api.vk.com/method/messages.getConversationMembers",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body});const d=await r.json();const member=(d.response?.items||[]).find(x=>String(x.member_id)===String(userId));exempt=!!(member?.is_admin||member?.is_owner);}
    }catch{}
   }
   if(!exempt){const removed=await removeMessage(token,platform,message);if(removed)return "blocked";return null;}
  }
  const linksEnabled=settings?settings.links_enabled===1:true;
  const floodEnabled=settings?settings.flood_enabled===1:true;
  const floodLimit=Math.max(3,Math.min(20,Number(settings?.flood_limit)||6));
  const bannedWords=String(settings?.banned_words||"").split("\\n").map(x=>x.trim().toLocaleLowerCase("ru")).filter(x=>x.length>=2).slice(0,100);
  const normalizedText=text.toLocaleLowerCase("ru");
  if(bannedWords.some(word=>normalizedText.includes(word))){const removed=await removeMessage(token,platform,message);if(removed){await send(token,platform,chatId,"🚫 Сообщение удалено: в беседе включён фильтр запрещённых слов.");return "blocked";}return null;}
  if(linksEnabled&&LINK_RE.test(text)){
   const removed=await removeMessage(token,platform,message);
   if(removed){await send(token,platform,chatId,"🔗 Ссылки в этой беседе запрещены.");return "blocked";}
   return null;
  }
  if(!floodEnabled)return null;
  const now=Math.floor(Date.now()/1000),since=now-WINDOW_SECONDS;
  await env.NOVA_DB.prepare("DELETE FROM nova_chat_guard WHERE platform=? AND chat_id=? AND created_at<?").bind(platform,String(chatId),now-120).run();
  await env.NOVA_DB.prepare("INSERT INTO nova_chat_guard(platform,chat_id,user_id,created_at) VALUES(?,?,?,?)").bind(platform,String(chatId),String(userId),now).run();
  const count=await env.NOVA_DB.prepare("SELECT COUNT(*) AS n FROM nova_chat_guard WHERE platform=? AND chat_id=? AND user_id=? AND created_at>=?").bind(platform,String(chatId),String(userId),since).first();
  if(Number(count?.n||0)>=floodLimit){
   const removed=await removeMessage(token,platform,message);
   if(removed){await send(token,platform,chatId,"⏳ Пожалуйста, не отправляй сообщения так часто. Сработала защита от флуда.");return "blocked";}
  }
 }catch(error){console.error("NOVA chat protection error",error?.message);}
 return null;
}
