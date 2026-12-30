const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const text=(value,status=200)=>new Response(value,{status,headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
const enc=new TextEncoder();
const unhex=s=>new Uint8Array((s.match(/../g)||[]).map(x=>parseInt(x,16)));
async function key(env){if(!env.NOVA_ENCRYPTION_KEY||env.NOVA_ENCRYPTION_KEY.length<32)throw Error("Encryption key unavailable");const raw=await crypto.subtle.digest("SHA-256",enc.encode(env.NOVA_ENCRYPTION_KEY));return crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["decrypt"]);}
async function decrypt(value,env){const [iv,data]=value.split(".");const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unhex(iv)},await key(env),unhex(data));return new TextDecoder().decode(plain);}
async function reply(token,peerId,message){const randomId=crypto.getRandomValues(new Uint32Array(1))[0]&0x7fffffff;const body=new URLSearchParams({access_token:token,v:"5.199",peer_id:String(peerId),random_id:String(randomId),message});const r=await fetch("https://api.vk.com/method/messages.send",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body});const d=await r.json();if(!r.ok||d.error)throw Error(d.error?.error_msg||"VK messages.send failed");}
async function createTicket(env,platform,userId,chatId,displayName,body){await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_tickets (id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT NOT NULL,user_id TEXT NOT NULL,chat_id TEXT NOT NULL,display_name TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,assigned_to TEXT,resolution TEXT)").run();const r=await env.NOVA_DB.prepare("INSERT INTO nova_tickets(platform,user_id,chat_id,display_name,body) VALUES(?,?,?,?,?)").bind(platform,String(userId),String(chatId),String(displayName||"Игрок"),body).run();return r.meta?.last_row_id;}
function nickCommand(text){const m=String(text||"").trim().match(/^\/?(?:ник|nick)(?:\s+([\s\S]+))?$/iu);return m?(m[1]||"").trim():null;}
async function saveGameNick(env,platform,userId,nick){await env.NOVA_DB.prepare("ALTER TABLE nova_users ADD COLUMN game_nick TEXT").run().catch(()=>{});await env.NOVA_DB.prepare("UPDATE nova_users SET game_nick=? WHERE platform=? AND user_id=?").bind(nick,platform,String(userId)).run();}
async function getGameNick(env,platform,userId){try{const row=await env.NOVA_DB.prepare("SELECT game_nick FROM nova_users WHERE platform=? AND user_id=?").bind(platform,String(userId)).first();return row?.game_nick||null;}catch{return null;}}
function ticketCommand(text){const m=String(text||"").trim().match(/^\/?(?:жалоба|report|support|репорт|обращение)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]+))?$/iu);return m?{body:(m[1]||"").trim()}:null;}
function commandReply(text,message){const cmd=String(text||"").trim().toLowerCase().split(/\s+/,1)[0].split("@")[0];if(["/start","начать"].includes(cmd))return "Привет! Я NOVA — чат-менеджер сообщества Elite Russia. Напиши /help, чтобы увидеть команды.";if(["/help","помощь","!help"].includes(cmd))return "Команды NOVA · ELITE RUSSIA:\n/start — начать работу\n/help — список команд\n/id — показать ваш VK ID и ID диалога.\n/жалоба — отправить обращение в поддержку.\n/ник [игровой ник] — привязать игровой ник.";if(cmd==="/id")return "Ваш VK ID: "+String(message?.from_id??"—")+"\nID диалога: "+String(message?.peer_id??"—");return null;}
async function saveUser(env,message,token){const id=Number(message?.from_id);if(!Number.isSafeInteger(id)||id<=0)return;await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_users (platform TEXT NOT NULL,user_id TEXT NOT NULL,username TEXT,display_name TEXT,status TEXT NOT NULL DEFAULT 'active',first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,message_count INTEGER NOT NULL DEFAULT 0,messaging_allowed INTEGER,PRIMARY KEY(platform,user_id))").run();try{await env.NOVA_DB.prepare("ALTER TABLE nova_users ADD COLUMN messaging_allowed INTEGER").run();}catch{}try{await env.NOVA_DB.prepare("ALTER TABLE nova_users ADD COLUMN game_nick TEXT").run();}catch{}let name=null;try{const params=new URLSearchParams({user_ids:String(id),access_token:token,v:"5.199",name_case:"nom"});const response=await fetch("https://api.vk.com/method/users.get",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:params});const data=await response.json();const user=data.response?.[0];if(response.ok&&user?.first_name)name=[user.first_name,user.last_name].filter(Boolean).join(" ");}catch(error){console.warn("NOVA VK profile lookup failed",error?.message);}await env.NOVA_DB.prepare("INSERT INTO nova_users(platform,user_id,display_name,last_seen,message_count) VALUES('vk',?,?,CURRENT_TIMESTAMP,1) ON CONFLICT(platform,user_id) DO UPDATE SET display_name=COALESCE(excluded.display_name,nova_users.display_name),last_seen=CURRENT_TIMESTAMP,message_count=nova_users.message_count+1").bind(String(id),name||"Пользователь VK").run();}

export async function onRequest({request,env}){
 if(request.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const row=await env.NOVA_DB.prepare("SELECT encrypted_token,enabled,external_id FROM bot_integrations WHERE platform='vk'").first();
  if(!row)return json({error:"Bot not configured"},404);
  const stored=JSON.parse(await decrypt(row.encrypted_token,env));
  const raw=await request.text();
  if(new TextEncoder().encode(raw).byteLength>262144)return json({error:"Payload too large"},413);
  let update;try{update=JSON.parse(raw);}catch{return json({error:"Invalid JSON"},400);}
  if(update.type==="confirmation"){
   if(String(update.group_id)!==String(row.external_id))return text("forbidden",403);
   return text(stored.confirmationCode||"",stored.confirmationCode?200:403);
  }
  if(String(update.group_id)!==String(row.external_id))return text("forbidden",403);
  if(!row.enabled)return text("ok");
  const supplied=String(update.secret||"");
  if(!stored.webhookSecret||supplied.length!==stored.webhookSecret.length)return text("forbidden",403);
  let diff=0;for(let i=0;i<supplied.length;i++)diff|=supplied.charCodeAt(i)^stored.webhookSecret.charCodeAt(i);
  if(diff!==0)return text("forbidden",403);
  if(typeof update.type!=="string"||!update.type||typeof update.event_id!=="string"||!update.event_id)return text("retry",500);
  const eventKey=update.event_id;
  const saved=await env.NOVA_DB.prepare("INSERT OR IGNORE INTO bot_events(platform,event_key,event_type) VALUES('vk',?,?)").bind(eventKey,update.type).run();
  if(saved.meta?.changes){
   if(update.type==="message_new"){
    const message=update.object?.message;await saveUser(env,message,stored.token);
    const gameNick=nickCommand(message?.text);const report=ticketCommand(message?.text);let answer=null;if(gameNick!==null){if(gameNick.length<2||gameNick.length>32||!/^[\\p{L}\\p{N}_ .-]+$/u.test(gameNick))answer="Ник должен содержать 2–32 символа: буквы, цифры, пробел, _ . или -.";else{await saveGameNick(env,"vk",message.from_id,gameNick);answer="✦ Игровой ник сохранён: "+gameNick;}}else if(report){if(report.body.length<10)answer="Чтобы отправить обращение, напиши:\n/жалоба подробно опиши проблему\n\nУкажи игровой ник, сервер и суть ситуации. Не отправляй пароли и коды входа.";else if(report.body.length>2000)answer="Обращение слишком длинное. Максимум — 2000 символов.";else{const ticketId=await createTicket(env,"vk",message.from_id,message.peer_id,(await getGameNick(env,"vk",message.from_id))||("VK ID "+message.from_id),report.body);answer="✦ NOVA · Обращение #"+ticketId+" принято.\nКоманда поддержки рассмотрит его. Ответ придёт сюда.";}}else answer=commandReply(message?.text,message);
    if(answer&&message?.peer_id!==undefined){try{await reply(stored.token,message.peer_id,answer);}catch(error){console.error("NOVA VK reply error",error?.message);await env.NOVA_DB.prepare("INSERT INTO bot_events(platform,event_key,event_type) VALUES('vk',?,'error:reply')").bind("reply-"+eventKey).run();}}
   }else if(update.type==="message_allow"||update.type==="message_deny"){
    const userId=String(update.object?.user_id||"");
    if(/^\d{1,20}$/.test(userId)){
     await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_users (platform TEXT NOT NULL,user_id TEXT NOT NULL,username TEXT,display_name TEXT,status TEXT NOT NULL DEFAULT 'active',first_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,message_count INTEGER NOT NULL DEFAULT 0,messaging_allowed INTEGER,PRIMARY KEY(platform,user_id))").run();
     try{await env.NOVA_DB.prepare("ALTER TABLE nova_users ADD COLUMN messaging_allowed INTEGER").run();}catch{}
     await env.NOVA_DB.prepare("INSERT INTO nova_users(platform,user_id,display_name,messaging_allowed) VALUES('vk',?,?,?) ON CONFLICT(platform,user_id) DO UPDATE SET messaging_allowed=excluded.messaging_allowed").bind(userId,"Пользователь VK",update.type==="message_allow"?1:0).run();
    }
   }
  }
  return text("ok");
 }catch(error){
  console.error("NOVA VK webhook error",error?.message);
  try{await env.NOVA_DB.prepare("INSERT INTO bot_events(platform,event_key,event_type) VALUES(?,?,?)").bind("vk","err-"+crypto.randomUUID(),"error:webhook").run();}catch{}
  return text("retry",500);
 }
}
