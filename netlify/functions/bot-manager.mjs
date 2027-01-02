import { asRole, config, getBotStore, isId, readEnv, readState, receiptExpiry, stats, transact } from "../lib/bot-state.mjs";
import { bootstrap as bootstrapOwner, current as ownerSession, logout as ownerLogout } from "../lib/owner-auth.mjs";
import { handle } from "../lib/bot-commands.mjs";
import { execute, settle } from "../lib/bot-moderation.mjs";
import { executeRegistry, settleRegistry } from "../lib/bot-registry.mjs";
import { randomInt } from "node:crypto";

const origin="https://novastudion.netlify.app";
const json=(data,status=200,cookie)=>new Response(JSON.stringify(data),{status,headers:{
  "Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",
  "Referrer-Policy":"no-referrer","Cross-Origin-Resource-Policy":"same-origin",
  "Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'",
  ...(cookie?{"Set-Cookie":cookie}:{})
}});
const fail=(error,status=400)=>json({error},status);
const unauth=()=>fail("Войди через личные сообщения NOVA BOT в VK. Ссылка действует 5 минут.",401);

function chatInfo(state,id) {
  const local=state.chats?.[id];
  return {id:Number(id),title:state.registry?.known?.[id]?.title||"Беседа "+id,
    blocked:!!state.registry?.blocks?.[id],messages:local?.messages??0,server:local?.server??""};
}
// Explicit projections only. Never return the raw state, outbox, sessions,
// VK responses, pending confirmations, game secrets or environment variables.
function dashboard(state,cfg,owner){
  const knownIds=new Set([...Object.keys(state.chats??{}),...Object.keys(state.registry?.known??{})]);
  const known=[...knownIds].map(id=>chatInfo(state,id)).sort((a,b)=>b.messages-a.messages);
  const blocks=Object.entries(state.registry?.blocks??{}).map(([id,b])=>({
    id:Number(id),title:Number(id)>2e9?chatInfo(state,id).title:"Пользователь id"+id,at:b.at,by:b.by
  })).sort((a,b)=>b.at-a.at);
  const users=Object.values(state.users).map(u=>({id:u.id,role:asRole(u,cfg.owners),
    coins:u.coins,warns:u.warns,messages:u.messages})).sort((a,b)=>b.messages-a.messages);
  const issues=(state.issues??[]).slice(-100).reverse().map(({id,num,at,body})=>({id,num,at,body}));
  const audit=(state.audit??[]).slice(-100).reverse().map(({type,by,target,details,at})=>({
    type,by,target,at,peer:details?.peer??null
  }));
  return {owner,group:cfg.group,stats:stats(state),known,blocks,users,issues,audit};
}

// Only resolve entries visible in this owner's directory. The names live in
// the open page, never in the bot's state, receipts or public release data.
async function directoryNames(db,cfg,actor,ids,fetch) {
  if(!Array.isArray(ids) || !ids.length || ids.length>100 ||
     ids.some(id=>!Number.isSafeInteger(id) || id<1 || id===2e9 || id>2.1e9))
    return fail("Нужны числовые ID из панели, до 100 за запрос.");
  const state=await readState(db,cfg.group);
  const allowed=new Set([actor]);
  for(const entry of (state.audit??[]).slice(-100)) {
    allowed.add(entry.by);
    allowed.add(entry.target);
    allowed.add(entry.details?.peer);
  }
  for(const entry of (state.issues??[]).slice(-100)) allowed.add(entry.id);
  for(const entry of Object.values(state.registry?.blocks??{})) allowed.add(entry.by);
  const users=new Set(), chats=new Set();
  for(const id of ids) {
    if(!allowed.has(id) && !state.registry?.blocks?.[id] && !state.registry?.known?.[id] &&
       !state.users[id] && !state.chats?.[id]) continue;
    (id>2e9 ? chats : users).add(id);
  }
  const names={};
  const clean=value=>typeof value==="string" ? value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g," ")
    .replace(/\s+/gu," ").trim() : "";
  async function lookup(batch,chat) {
    if(!batch.size) return;
    const method=chat?"messages.getConversationsById":"users.get";
    try {
      const res=await fetch("https://api.vk.com/method/"+method,{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(3500),
        body:new URLSearchParams({access_token:cfg.token,v:"5.199",lang:"ru",
          [chat?"peer_ids":"user_ids"]:[...batch].join(",")})
      });
      if(!res.ok) return;
      const data=await res.json();
      const rows=chat?data?.response?.items:data?.response;
      if(data?.error || !Array.isArray(rows)) return;
      for(const row of rows) {
        const id=chat?row?.peer?.id:row?.id;
        if(!batch.has(id) || (chat && row.peer.type!=="chat")) continue;
        const text=chat?clean(row.chat_settings?.title):
          [clean(row.first_name),clean(row.last_name)].filter(Boolean).join(" ");
        if(text) names[id]=Array.from(text).slice(0,160).join("");
      }
    } catch { /* Leave IDs and previous labels usable if this VK method is unavailable. */ }
  }
  await Promise.all([lookup(users,false),lookup(chats,true)]);
  return json({names});
}

async function chatList(db,cfg,actor,page,fetch){
  if(!Number.isInteger(page)||page<1||page>999999) return fail("Неверная страница.");
  const job={op:"directory",actor,peer:actor,page};
  const result=await executeRegistry(job,cfg,fetch);
  if(!result.rows) return fail("VK не вернул беседы. Доступен список известных чатов.",502);
  const rows=await transact(db,cfg.group,state=>{
    state.registry??={known:{},blocks:{},pending:{}};
    settleRegistry(state,job,result);
    return result.rows.map(({id})=>chatInfo(state,id));
  });
  return json({chats:rows,more:result.more});
}
const answerJson=answer=>{
  if(!answer?.message) return fail("Проверь команду, права и состояние блокировки.");
  const challenge=/^confirm:(\d{6})$/.exec(answer.menu);
  return json({message:answer.message,...(challenge?{confirm:"/подтвердить "+challenge[1]}:{})});
};

async function runCommand(db,cfg,actor,body,fetch) {
  const {requestId,command}=body;
  if(typeof command!=="string"||!command.trim()||command.length>1700||
    typeof requestId!=="string"||!/^[a-zA-Z0-9_-]{12,80}$/.test(requestId)) return fail("Некорректная команда или идентификатор.");
  const peer=body.peer===0?actor:body.peer;
  if(!Number.isSafeInteger(peer) || (peer!==actor && (peer<=2e9 || peer>2.1e9))) return fail("Выбери беседу из списка.",403);
  const key="web:"+actor+":"+requestId;
  // Browser requests have a separate idempotency namespace. External commands
  // are claimed once, never replayed on write contention or network retries.
  const result=await transact(db,cfg.group,(state,now)=>{
    if(state.receipts[key]) return {skip:true,duplicate:true};
    if(peer!==actor && !state.chats?.[peer] && !state.registry?.known?.[peer]) return {skip:true,unknown:true};
    if(state.registry?.blocks?.[peer]) return {skip:true,blocked:true};
    const answer=handle(state,{from_id:actor,peer_id:peer,text:command.trim(),dashboard:true,
      conversation_message_id:Number.MAX_SAFE_INTEGER},cfg,now);
    if(!answer || answer.login || answer.effect?.automatic) return {skip:true};
    state.receipts[key]={until:receiptExpiry(now)};
    return {answer};
  });
  if(result.duplicate) return fail("Эта команда уже принята. Проверь результат в журнале.",409);
  if(result.unknown) return fail("Беседа не найдена. Обнови список VK.",403);
  if(result.blocked) return fail("Сначала разблокируй беседу из кабинета владельца.",409);
  const job=result.answer?.effect;
  if(!job) return answerJson(result.answer);
  const outcome=await execute(job,cfg,fetch);
  const answer=await transact(db,cfg.group,(state,now)=>settle(state,cfg,job,outcome,now));
  if(job.op==="zov" && outcome.ok && answer?.message){
    try{
      const res=await fetch("https://api.vk.com/method/messages.send",{method:"POST",redirect:"error",
        signal:AbortSignal.timeout(3000),body:new URLSearchParams({access_token:cfg.token,v:"5.199",
          peer_id:peer,message:answer.message,random_id:randomInt(1,2147483647)})});
      if(!res.ok || (await res.json()).response==null) throw Error();
      return json({message:"VK принял сообщение с упоминанием."});
    }catch{return fail("VK не подтвердил отправку сообщения.",502);}
  }
  return answerJson(answer);
}

export function createManager({store,env=readEnv,fetch=globalThis.fetch,bootstrap=bootstrapOwner,current=ownerSession,logout=ownerLogout}={}) {
  return async req=>{
    if(req.method!=="POST") return fail("Только POST.",405);
    if(req.headers.get("origin")!==origin || new URL(req.url).origin!==origin ||
       ![null,"same-origin"].includes(req.headers.get("sec-fetch-site"))) return fail("Запрос отклонён.",403);
    if(req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json") return fail("Ожидается JSON.",415);
    if(Number(req.headers.get("content-length"))>12000) return fail("Слишком большой запрос.",413);
    let body;
    try{
      const data=await req.text();
      if(data.length>12000) return fail("Слишком большой запрос.",413);
      body=JSON.parse(data);
    }catch{return fail("Некорректный запрос.");}
    if(!body || typeof body.action!=="string") return fail("Выбери действие.");
    try{
      const cfg=config(env);
      if(!isId(cfg.group)||!cfg.owners.size||!cfg.secret||!cfg.token) return fail("Вход пока недоступен.",503);
      const db=store??await getBotStore();
      await bootstrap();
      const authenticated=await current(req);
      if(!authenticated) return unauth();
      if(authenticated.mustChangePassword) return fail("Сначала установи новый пароль владельца.",403);
      // NOVA's password owner maps to the first configured VK owner identity.
      // This preserves existing bot command permissions while the dashboard
      // uses the password session as its sole browser login.
      const actor=[...cfg.owners][0];
      if(!actor) return fail("Владелец VK не настроен.",503);
      if(body.action==="login") return fail("Вход по коду VK отключён.",403);
      if(body.action==="logout") {
        const signedOut=await logout(req);
        return json({ok:true},200,signedOut.headers.get("Set-Cookie"));
      }
      if(body.action==="dashboard") return json(dashboard(await readState(db,cfg.group),cfg,actor));
      if(body.action==="names") return await directoryNames(db,cfg,actor,body.ids,fetch);
      if(body.action==="chats") return await chatList(db,cfg,actor,body.page??1,fetch);
      if(body.action==="command") return await runCommand(db,cfg,actor,body,fetch);
      return fail("Действие не найдено.",400);
    }catch{return fail("Не удалось выполнить запрос. Проверь состояние кабинета перед повтором.",503);}
  };
}
export default createManager();
