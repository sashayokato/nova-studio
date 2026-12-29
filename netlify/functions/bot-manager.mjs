import { asRole, config, getBotStore, isId, readEnv, readState, receiptExpiry, stats, transact } from "../lib/bot-state.mjs";
import { exchangeLogin, sessionOwner, signOut } from "../lib/bot-auth.mjs";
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

export function createManager({store,env=readEnv,fetch=globalThis.fetch}={}) {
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
      if(body.action==="login"){
        const session=await exchangeLogin(db,cfg,body.code);
        return session?json({ok:true},200,session.cookie):unauth();
      }
      const actor=await sessionOwner(db,cfg,req);
      if(!actor || !cfg.owners.has(actor)) return unauth();
      if(body.action==="logout") return json({ok:true},200,await signOut(db,cfg,req));
      if(body.action==="dashboard") return json(dashboard(await readState(db,cfg.group),cfg,actor));
      if(body.action==="chats") return await chatList(db,cfg,actor,body.page??1,fetch);
      if(body.action==="command") return await runCommand(db,cfg,actor,body,fetch);
      return fail("Действие не найдено.",400);
    }catch{return fail("Не удалось выполнить запрос. Проверь состояние кабинета перед повтором.",503);}
  };
}
export default createManager();
