const COOKIE="__Host-nova-owner";
const CLIENT_ID="55010645";
const REDIRECT_URI="https://nova-dashboard-7i9.pages.dev/api/integrations/vk-admin/callback";
const enc=new TextEncoder();
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
const unhex=s=>new Uint8Array((s.match(/../g)||[]).map(x=>parseInt(x,16)));
async function digest(s){return hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));}
function readCookie(request){const raw=request.headers.get("cookie")||"";const found=raw.split(";").map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+"="));return found.length===1?found[0].slice(COOKIE.length+1):"";}
async function ownerSession(request,env){const token=readCookie(request);if(!/^[a-f0-9]{64}$/.test(token))return null;const hash=await digest(token);const row=await env.NOVA_DB.prepare("SELECT expires_at,role FROM sessions WHERE token_hash=?").bind(hash).first();return row&&Number(row.expires_at)>Date.now()&&(row.role||"owner")==="owner"?{tokenHash:hash}:null;}
async function ownerHashActive(env,hash){const row=await env.NOVA_DB.prepare("SELECT expires_at,role FROM sessions WHERE token_hash=?").bind(hash).first();return !!row&&Number(row.expires_at)>Date.now()&&(row.role||"owner")==="owner";}
async function key(env){if(!env.NOVA_ENCRYPTION_KEY||env.NOVA_ENCRYPTION_KEY.length<32)throw Error("NOVA_ENCRYPTION_KEY secret missing or too short");const raw=await crypto.subtle.digest("SHA-256",enc.encode(env.NOVA_ENCRYPTION_KEY));return crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]);}
async function encrypt(value,env){const iv=crypto.getRandomValues(new Uint8Array(12)),k=await key(env),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},k,enc.encode(value));return hex(iv)+"."+hex(cipher);}
async function decrypt(value,env){const [iv,data]=value.split(".");const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unhex(iv)},await key(env),unhex(data));return new TextDecoder().decode(plain);}
function random(bytes=32){return Array.from(crypto.getRandomValues(new Uint8Array(bytes)),x=>x.toString(16).padStart(2,"0")).join("");}
async function vkApi(token,method,params={}){const body=new URLSearchParams({access_token:token,v:"5.199",...Object.fromEntries(Object.entries(params).map(([k,v])=>[k,String(v)]))});const r=await fetch("https://api.vk.com/method/"+method,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body});const d=await r.json().catch(()=>({}));if(!r.ok||d.error)throw Error(d.error?.error_msg||"VK API отклонил запрос "+method);return d.response;}
async function ensure(env){await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_vk_admin_oauth_states (state_hash TEXT PRIMARY KEY,verifier_encrypted TEXT NOT NULL,owner_token_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_vk_admin_tokens (id INTEGER PRIMARY KEY CHECK(id=1),encrypted_data TEXT NOT NULL,vk_user_id TEXT NOT NULL,expires_at INTEGER NOT NULL,scope TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();}
function redirect(url,status=302){return new Response(null,{status,headers:{location:url,"cache-control":"no-store"}});}
function resultUrl(kind,message=""){const u=new URL("/vk.html",REDIRECT_URI);u.searchParams.set("vkAdmin",kind);if(message)u.searchParams.set("vkAdminMessage",message.slice(0,220));return u.toString();}
async function start(request,env){
 const owner=await ownerSession(request,env);if(!owner)return json({error:"Требуется вход владельца NOVA."},401);
 const state=random(32);
 await env.NOVA_DB.prepare("DELETE FROM nova_vk_admin_oauth_states WHERE expires_at<?").bind(Date.now()).run();
 await env.NOVA_DB.prepare("INSERT INTO nova_vk_admin_oauth_states(state_hash,verifier_encrypted,owner_token_hash,expires_at) VALUES(?,?,?,?)").bind(await digest(state),await encrypt("legacy-auth-code",env),owner.tokenHash,Date.now()+10*60*1000).run();
 const auth=new URL("https://oauth.vk.com/authorize");
 auth.searchParams.set("client_id",CLIENT_ID);auth.searchParams.set("display","page");auth.searchParams.set("redirect_uri",REDIRECT_URI);auth.searchParams.set("response_type","code");auth.searchParams.set("scope","groups");auth.searchParams.set("state",state);
 return redirect(auth.toString());
}
export async function handleVkAdminCallback(request,env){
 const url=new URL(request.url),state=url.searchParams.get("state")||"",code=url.searchParams.get("code")||"",error=url.searchParams.get("error_description")||url.searchParams.get("error")||"";
 if(error)return redirect(resultUrl("error","VK OAuth: "+error));
 if(!/^[a-f0-9]{64}$/.test(state)||!code)return redirect(resultUrl("error","VK не вернул код авторизации. Повтори подключение."));
 const stateHash=await digest(state),row=await env.NOVA_DB.prepare("SELECT owner_token_hash,expires_at FROM nova_vk_admin_oauth_states WHERE state_hash=?").bind(stateHash).first();
 if(!row||Number(row.expires_at)<Date.now()||!(await ownerHashActive(env,row.owner_token_hash))){if(row)await env.NOVA_DB.prepare("DELETE FROM nova_vk_admin_oauth_states WHERE state_hash=?").bind(stateHash).run();return redirect(resultUrl("error","Сессия авторизации истекла. Запусти подключение ещё раз из панели NOVA."));}
 await env.NOVA_DB.prepare("DELETE FROM nova_vk_admin_oauth_states WHERE state_hash=?").bind(stateHash).run();
 if(!env.VK_APP_CLIENT_SECRET)return redirect(resultUrl("error","В Cloudflare не задан секрет VK_APP_CLIENT_SECRET. Добавь защищённый ключ приложения VK в Pages → Settings → Variables and Secrets, затем повтори подключение."));
 const tokenUrl=new URL("https://oauth.vk.com/access_token");
 tokenUrl.searchParams.set("client_id",CLIENT_ID);tokenUrl.searchParams.set("client_secret",env.VK_APP_CLIENT_SECRET);tokenUrl.searchParams.set("redirect_uri",REDIRECT_URI);tokenUrl.searchParams.set("code",code);
 const response=await fetch(tokenUrl.toString(),{method:"GET",headers:{"cache-control":"no-store"}});
 const tokens=await response.json().catch(()=>({}));
 if(!response.ok||tokens.error||!tokens.access_token||!tokens.user_id)return redirect(resultUrl("error","VK не выдал серверный токен: "+String(tokens.error_description||tokens.error||"неполный ответ").slice(0,140)));
 const integration=await env.NOVA_DB.prepare("SELECT external_id FROM bot_integrations WHERE platform='vk' AND enabled=1").first();
 if(!integration?.external_id)return redirect(resultUrl("error","Сначала подключи сообщество VK в NOVA, затем повтори авторизацию."));
 try{
  const managers=await vkApi(tokens.access_token,"groups.getMembers",{group_id:integration.external_id,filter:"managers",count:1000,fields:""});
  const manager=(managers.items||[]).find(x=>String(x.id||x.user_id)===String(tokens.user_id));
  const role=String(manager?.role||"").toLowerCase();
  if(!manager||!["administrator","admin","creator"].includes(role))return redirect(resultUrl("error","Этот VK-аккаунт не найден среди администраторов сообщества с правом управления. Проверь роль в настройках сообщества."));
 }catch(e){return redirect(resultUrl("error","Серверный VK API не подтвердил права администратора: "+String(e.message||"ошибка").slice(0,140)));}
 const expiresAt=Date.now()+Math.max(60,Number(tokens.expires_in)||86400)*1000;
 const encrypted=await encrypt(JSON.stringify({accessToken:tokens.access_token,userId:String(tokens.user_id),scope:"groups"}),env);
 await env.NOVA_DB.prepare("INSERT INTO nova_vk_admin_tokens(id,encrypted_data,vk_user_id,expires_at,scope,updated_at) VALUES(1,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET encrypted_data=excluded.encrypted_data,vk_user_id=excluded.vk_user_id,expires_at=excluded.expires_at,scope=excluded.scope,updated_at=CURRENT_TIMESTAMP").bind(encrypted,String(tokens.user_id),expiresAt,"groups").run();
 return redirect(resultUrl("connected","VK-администратор подключён. Серверный токен хранится в зашифрованном виде."));
}
export async function getVkAdminToken(env){
 await ensure(env);const row=await env.NOVA_DB.prepare("SELECT encrypted_data,expires_at FROM nova_vk_admin_tokens WHERE id=1").first();if(!row)return null;
 if(Number(row.expires_at)<=Date.now()+5*60*1000){await env.NOVA_DB.prepare("DELETE FROM nova_vk_admin_tokens WHERE id=1").run();throw Error("Срок серверного VK-токена истёк. Переподключи VK ID администратора в панели NOVA.");}
 const data=JSON.parse(await decrypt(row.encrypted_data,env));return data.accessToken;
}
export async function onRequest({request,env}){
 try{
  if(!env.NOVA_DB)return json({error:"D1 binding missing"},503);await ensure(env);const url=new URL(request.url),action=url.searchParams.get("action")||"";
  if(!await ownerSession(request,env))return json({error:"Требуется вход владельца NOVA."},401);
  if(request.method==="GET"&&action==="start")return await start(request,env);
  if(request.method==="GET"&&action==="status"){const row=await env.NOVA_DB.prepare("SELECT vk_user_id,expires_at,scope,updated_at FROM nova_vk_admin_tokens WHERE id=1").first();return json({connected:!!row&&Number(row.expires_at)>Date.now(),userId:row?.vk_user_id||null,expiresAt:row?.expires_at||null,scope:row?.scope||"",updatedAt:row?.updated_at||null});}
  if(request.method==="POST"&&action==="disconnect"){if(request.headers.get("origin")!==url.origin)return json({error:"Запрос отклонён."},403);await env.NOVA_DB.prepare("DELETE FROM nova_vk_admin_tokens WHERE id=1").run();return json({ok:true});}
  return json({error:"Неизвестное действие."},404);
 }catch(error){console.error("NOVA VK admin OAuth",error?.message);return json({error:String(error?.message||"Ошибка VK OAuth").slice(0,220)},503);}
}