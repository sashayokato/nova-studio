const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const enc=new TextEncoder();
const unhex=s=>new Uint8Array((s.match(/../g)||[]).map(x=>parseInt(x,16)));
async function key(env){if(!env.NOVA_ENCRYPTION_KEY||env.NOVA_ENCRYPTION_KEY.length<32)throw Error("Encryption key unavailable");const raw=await crypto.subtle.digest("SHA-256",enc.encode(env.NOVA_ENCRYPTION_KEY));return crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["decrypt"]);}
async function decrypt(value,env){const [iv,data]=value.split(".");const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unhex(iv)},await key(env),unhex(data));return new TextDecoder().decode(plain);}
async function vkApi(token,method,params){const body=new URLSearchParams({...params,access_token:token,v:"5.199"});const response=await fetch("https://api.vk.com/method/"+method,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body});const data=await response.json();if(!response.ok||data.error)throw Error(data.error?.error_msg||"VK "+method+" failed");return data.response;}
export async function onRequest({request,env}) {
 if(request.method!=="POST")return json({error:"Method not allowed"},405);
 const expected=String(env.NOVA_RELEASE_SECRET||""),supplied=String(request.headers.get("authorization")||"").replace(/^Bearer\\s+/i,"");
 if(expected.length<32||supplied.length!==expected.length)return json({error:"Forbidden"},403);
 let diff=0;for(let i=0;i<supplied.length;i++)diff|=supplied.charCodeAt(i)^expected.charCodeAt(i);if(diff)return json({error:"Forbidden"},403);
 try{
  const body=await request.json(),sha=String(body?.sha||"").trim(),subject=String(body?.subject||"Обновление бота").trim().slice(0,180);
  if(!/^[a-f0-9]{7,40}$/i.test(sha))return json({error:"Invalid commit SHA"},400);
  await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_release_announcements (commit_sha TEXT PRIMARY KEY,posted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,vk_post_url TEXT,sent INTEGER NOT NULL DEFAULT 0,failed INTEGER NOT NULL DEFAULT 0)").run();
  const prior=await env.NOVA_DB.prepare("SELECT commit_sha FROM nova_release_announcements WHERE commit_sha=?").bind(sha).first();
  if(prior)return json({ok:true,duplicate:true});
  const vkRow=await env.NOVA_DB.prepare("SELECT encrypted_token,enabled FROM bot_integrations WHERE platform='vk'").first();
  if(!vkRow?.encrypted_token||Number(vkRow.enabled)!==1)throw Error("VK bot integration is disabled");
  const vkStored=JSON.parse(await decrypt(vkRow.encrypted_token,env)),vkToken=vkStored.token;
  if(!vkToken)throw Error("VK token is missing");
  const announcement="🆕 NOVA ОБНОВЛЕНА\\n\\n"+subject+"\\n\\nВерсия: "+sha.slice(0,8)+"\\nСледите за новостями!";
  let vkPostUrl=null,vkPostError=null;
  try{const groups=await vkApi(vkToken,"groups.getById",{group_ids:"novabots"}),groupId=Number(groups?.[0]?.id);if(!Number.isSafeInteger(groupId)||groupId<=0)throw Error("Сообщество novabots не найдено");const post=await vkApi(vkToken,"wall.post",{owner_id:String(-groupId),from_group:"1",message:announcement});vkPostUrl="https://vk.ru/wall-"+groupId+"_"+post.post_id;}catch(error){vkPostError=String(error?.message||"VK wall post failed").slice(0,180);}
  const rows=await env.NOVA_DB.prepare("SELECT platform,chat_id FROM nova_managed_chats WHERE (platform='vk' AND chat_type='chat') OR (platform='telegram' AND chat_type IN ('group','supergroup')) ORDER BY updated_at DESC").all();
  const tgRow=await env.NOVA_DB.prepare("SELECT encrypted_token,enabled FROM bot_integrations WHERE platform='telegram'").first().catch(()=>null);
  let tgToken=null;try{if(tgRow?.encrypted_token&&Number(tgRow.enabled)===1)tgToken=JSON.parse(await decrypt(tgRow.encrypted_token,env)).token;}catch{}
  let sent=0,failed=0;
  for(const chat of rows.results||[]){try{if(chat.platform==="vk"){await vkApi(vkToken,"messages.send",{peer_id:String(chat.chat_id),random_id:crypto.getRandomValues(new Uint32Array(1))[0]&0x7fffffff,message:announcement});}else if(chat.platform==="telegram"&&tgToken){const r=await fetch("https://api.telegram.org/bot"+tgToken+"/sendMessage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:chat.chat_id,text:announcement})});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.description||"Telegram send failed");}else throw Error("Telegram bot unavailable");sent++;}catch{failed++;}}
  await env.NOVA_DB.prepare("INSERT INTO nova_release_announcements(commit_sha,vk_post_url,sent,failed) VALUES(?,?,?,?)").bind(sha,vkPostUrl,sent,failed).run();
  return json({ok:true,posted:Boolean(vkPostUrl),vkPostUrl,vkPostError,sent,failed,total:(rows.results||[]).length});
 }catch(error){console.error("NOVA release announcement failed",String(error?.message||error));return json({error:String(error?.message||"Release announcement failed").slice(0,200)},500);}
}
