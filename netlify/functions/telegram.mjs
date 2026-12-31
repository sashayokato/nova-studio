import {createHmac,randomInt} from "node:crypto";
import {getBotStore,readEnv,sameSecret} from "../lib/bot-state.mjs";

export const origin="https://novastudion.netlify.app";
export const appUrl=origin+"/telegram.html";
export const endpoint=origin+"/.netlify/functions/telegram";

// Permanent owner identity: rank and Telegram group membership roles never override it.
export const NOVA_TELEGRAM_OWNER_ID = 5853805443;
const json=(data,status=200)=>Response.json(data,{status,headers:{
  "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"
}});
const error=(message,status=400)=>json({error:message},status);
const ok=()=>json({ok:true});
const positive=v=>Number.isSafeInteger(v)&&v>0;
const validUser=user=>positive(user?.id)&&user.is_bot!==true;
const displayName=user=>[user.first_name,user.last_name].filter(x=>typeof x==="string").join(" ")
  .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g," ").replace(/\s+/g," ").trim().slice(0,72)||"Участник";
const hmac=(key,text)=>createHmac("sha256",key).update(text).digest();
export function settings(env=readEnv){
  const token=(env("TELEGRAM_BOT_TOKEN")||"").trim();
  if(!/^[1-9]\d{3,15}:[A-Za-z0-9_-]{20,128}$/.test(token)) return null;
  const secret=(env("TELEGRAM_WEBHOOK_SECRET")||"").trim()||hmac(token,"nova.telegram.webhook.v1").toString("hex");
  if(!/^[a-zA-Z0-9_-]{16,256}$/.test(secret)) return null;
  return {token,secret,id:Number(token.split(":")[0])};
}

export async function telegramApi(fetch,cfg,method,params={}){
  // Never log upstream URLs, response bodies, credentials or message text.
  try {
    const response=await fetch("https://api.telegram.org/bot"+cfg.token+"/"+method,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(params),
      signal:AbortSignal.timeout(4200),redirect:"error"
    });
    const data=await response.json();
    if(response.ok && data?.ok===true) return {result:data.result};
    return {error:Number.isInteger(data?.error_code)?data.error_code:502};
  } catch {return {error:503};}
}

function verify(raw,token,now){
  if(typeof raw!=="string"||!raw||raw.length>10000) return null;
  const fields=new URLSearchParams(raw);
  if(new Set(fields.keys()).size!==fields.size) return null;
  const hash=fields.get("hash");
  if(!/^[a-f0-9]{64}$/.test(hash??"")) return null;
  fields.delete("hash");
  const check=[...fields.keys()].sort().map(k=>k+"="+fields.get(k)).join("\n");
  const signature=hmac(hmac("WebAppData",token),check).toString("hex");
  if(!sameSecret(hash,signature)) return null;
  const issued=Number(fields.get("auth_date")), age=Math.floor(now/1000)-issued;
  if(!positive(issued)||age>3600||age < -30) return null;
  let user;
  try {user=JSON.parse(fields.get("user"));} catch {return null;}
  return validUser(user)?user:null;
}

// One atomic record per Telegram bot. No VK profile migration, roles or shared identifiers.
async function update(store,botId,change){
  const path="nova/telegram/v1/"+botId+"/state";
  for(let tries=0;tries<8;tries++){
    const current=await store.getWithMetadata(path,{type:"json"});
    if(current && (!current.etag||current.data?.version!==1)) throw Error("Storage unavailable");
    const state=current?.data??{version:1,users:{},receipts:{},rooms:{}};
    const now=Date.now();
    for(const [key,r] of Object.entries(state.receipts)) if(r.until<=now) delete state.receipts[key];
    const value=change(state,now);
    if(value.skip) return value;
    const commit=await store.setJSON(path,state,current?{onlyIfMatch:current.etag}:{onlyIfNew:true});
    if(commit.modified) return value;
    await new Promise(resolve=>setTimeout(resolve,10+randomInt(24)*(tries+1)));
  }
  throw Error("Busy");
}
const day=now=>new Date(now).toISOString().slice(0,10);
function present(state,u,now){
  const {id,name,coins,xp,messages}=u;
  const top=Object.values(state.users).sort((a,b)=>b.coins-a.coins || a.id-b.id).slice(0,10)
    .map(({name,coins})=>({name,coins}));
  return {profile:{id,name,coins,xp,level:1+Math.floor(xp/100),messages,dailyAvailable:u.daily!==day(now)},top};
}
const miniActions=new Set(["profile","top","daily","dice","guess","transfer"]);
function apply(state,who,input,now,bot){
  const {action,target,amount,guess}=input;
  const u=state.users[who.id]??={id:who.id,name:displayName(who),coins:100,xp:0,messages:0};
  u.name=displayName(who);
  const info={message:""};
  let reward=0;
  if(action==="daily"){
    if(u.daily===day(now)) info.message="Сегодня приз уже получен. Следующий — после 00:00 UTC.";
    else {u.daily=day(now);reward=100;info.message="🎁 Ежедневный приз · +100 NOVA Coins";}
  }else if(action==="dice"||action==="guess"){
    if(action==="guess"&&(!positive(guess)||guess>5)) return {error:"Выбери число от 1 до 5."};
    if(u.played && now-u.played<1000) return {error:"Подожди секунду перед следующей игрой."};
    u.played=now;
    if(action==="dice"){
      info.roll=randomInt(1,7);
      reward=info.roll===6?30:5;
      info.message="🎲 Выпало "+info.roll+" · +"+reward+" NOVA Coins";
    }else{
      info.secret=randomInt(1,6);
      reward=guess===info.secret?50:0;
      info.message=reward?"Точно! +50 NOVA Coins.":"Загадано "+info.secret+". Попробуй ещё раз.";
    }
  }else if(action==="transfer"){
    if(!positive(target)||target===u.id) return {error:"Укажи Telegram ID другого участника."};
    const to=state.users[target];
    if(!to) return {error:"Получатель ещё не зарегистрирован. Попроси его открыть бота и нажать /start."};
    if(!positive(amount)||amount>u.coins||!Number.isSafeInteger(to.coins+amount)) return {error:"Проверь сумму и доступный баланс."};
    to.coins+=amount;
    u.coins-=amount;
    info.message="Перевод выполнен · "+amount+" NOVA Coins → "+to.name+" (ID "+target+").";
  }
  if(reward && !Number.isSafeInteger(u.coins+reward)) return {error:"Достигнут предел баланса."};
  u.coins+=reward;
  if(bot) u.messages++;
  if(bot || reward || action==="transfer") u.xp++;
  return {...present(state,u,now),...info};
}

async function appRequest(store,cfg,body){
  const user=verify(body.initData,cfg.token,Date.now());
  if(!user) return error("Сеанс Telegram недействителен или истёк. Заново открой приложение из бота.",401);
  if(!miniActions.has(body.action)||typeof body.requestId!=="string"||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.requestId)) return error("Неверное действие или номер запроса.");
  const key="web:"+user.id+":"+body.requestId.toLowerCase();
  const result=await update(store,cfg.id,(state,now)=>{
    if(state.receipts[key]) return {skip:true,duplicate:true};
    const data=apply(state,user,body,now,false);
    if(data.error) return {skip:true,error:data.error};
    if(!["profile","top"].includes(body.action)) state.receipts[key]={until:now+86400000};
    return {data};
  });
  if(result.duplicate) return error("Операция уже обработана. Обнови профиль.",409);
  return result.error?error(result.error):json(result.data);
}

const aliases=new Map([
  ["start","start"],["меню","start"],["menu","start"],["app","start"],["начать","start"],
  ["profile","profile"],["профиль","profile"],["стата","profile"],["stats","profile"],["getid","profile"],["id","profile"],["myid","profile"],["мойid","profile"],
  ["balance","balance"],["баланс","balance"],["приз","daily"],["ежедневно","daily"],["daily","daily"],
  ["help","help"],["помощь","help"],["команды","help"],["commands","help"],["about","help"],["топ","top"],["top","top"],
  ["games","games"],["игры","games"],["кубик","dice"],["dice","dice"],["число","games"],
  ["угадай","guess"],["guess","guess"],["перевод","pay"],["pay","pay"],["transfer","pay"],
  ["правила","rules"],["rules","rules"],["варн","warn"],["warn","warn"],["снятьварн","unwarn"],
  ["unwarn","unwarn"],["getwarn","warnings"],["варны","warnings"],["warnings","warnings"],["chatid","chatid"],["ping","ping"],["пинг","ping"]
]);
const directButton=(text,action)=>({text,callback_data:"nova:"+action});
function menu(action,privateChat,username){
  const open=privateChat?{text:"✦ Открыть NOVA",web_app:{url:appUrl}}:
    username?{text:"✦ Открыть в личке",url:"https://t.me/"+username+"?start=app"}:null;
  const rows=["games","dice","guess"].includes(action)?
    [[directButton("🎲 Кубик","dice"),directButton("Меню","start")],
      [1,2,3,4,5].map(n=>directButton(String(n),"guess "+n))]:
    [[directButton("👤 Профиль","profile"),directButton("💎 Баланс","balance")],
      [directButton("🎁 Приз","daily"),directButton("🎮 Игры","games")],
      [directButton("🏆 Топ","top"),directButton("Помощь","help")]];
  if(!privateChat) rows.push([directButton("📜 Правила","rules"),directButton("⚠ Мои предупреждения","warnings")]);
  return {inline_keyboard:open?[[open],...rows]:rows};
}
function botText(action,data){
  if(data.error) return data.error;
  const {profile:p,top,message}=data;
  const wallet="💎 "+p.coins+" NOVA Coins";
  switch(action){
    case "start":return "✦ NOVA BOT  /  Telegram\n\n"+p.name+" · уровень "+p.level+"\n"+wallet+"\n\nОткрой NOVA для перевода и игр или выбери кнопку ниже.";
    case "profile":return "👤 "+p.name+"\nTelegram ID · "+p.id+"\nУровень "+p.level+" · "+p.xp+" XP\nКоманд · "+p.messages+"\n"+wallet;
    case "balance":return wallet+"\n"+(p.dailyAvailable?"Приз доступен · /daily":"Приз уже получен.");
    case "games":return "🎮 Игры NOVA\nБрось кубик или угадай число от 1 до 5. Каждая кнопка запускает новый раунд.";
    case "top":return "🏆 Топ NOVA\n\n"+top.map((u,i)=>(i+1)+". "+u.name+" · "+u.coins).join("\n");
    case "pay":return "💸 В личке нажми «Открыть NOVA», выбери перевод, укажи Telegram ID получателя и сумму. Проверь данные перед подтверждением.";
    case "help":return "✦ Команды NOVA\n/start · меню и приложение\n/profile или /myid · профиль и ID\n/balance · баланс\n/daily · приз раз в день\n/pay · перевод в приложении\n/top · рейтинг\n/games · игры\n/dice · кубик\n/guess 3 · угадай число\n/ping · проверка связи\n\nВ группах · /rules · /chatid · /getwarn. Администраторы могут ответить на сообщение командой /warn или /unwarn. Владелец NOVA может использовать /warn и /unwarn независимо от админ-статуса.";
    case "rules":return "Уважай участников. Без спама и чужих личных данных. NOVA Coins — игровые монеты без денежной стоимости.";
    case "ping":return "🏓 NOVA на связи.";
    default:return message+"\n"+wallet;
  }
}

async function warningContext(message,action,api,actor=message.from){
  if(message.chat.type==="private") return {error:"Предупреждения доступны только в группе."};
  const member=message.reply_to_message?.from;
  const change=action!=="warnings";
  if(change && (!validUser(member)||member.id===message.from.id||message.reply_to_message.sender_chat)){
    return {error:"Ответь командой /"+action+" на сообщение другого участника."};
  }
  const target=member??actor;
  if(!validUser(target)) return {error:"Выбери участника группы."};
  if(change && target.id===NOVA_TELEGRAM_OWNER_ID && actor.id!==NOVA_TELEGRAM_OWNER_ID)
    return {error:"Владелец NOVA защищён от предупреждений других участников."};
  if(change && actor.id!==NOVA_TELEGRAM_OWNER_ID){
    const role=async user=>(await api("getChatMember",{chat_id:message.chat.id,user_id:user.id})).result?.status;
    if(!["creator","administrator"].includes(await role(actor)))
      return {error:"Нужны права администратора группы. Проверь также права бота."};
    if(!["member","restricted"].includes(await role(target)))
      return {error:"Нельзя изменить предупреждения этого участника. Проверь его роль и права бота."};
  }
  return {target:target.id,name:displayName(target)};
}

async function webhook(store,cfg,body,api,identity){
  const cb=body.callback_query, m=cb?cb.message:body.message;
  const from=cb?cb.from:m?.from, chat=m?.chat;
  if(!validUser(from)||!Number.isSafeInteger(body.update_id)||body.update_id<0||
    !Number.isSafeInteger(chat?.id)||!["private","group","supergroup"].includes(chat.type)) return ok();
  const dm=chat.type==="private";
  if((dm && chat.id!==from.id)||(!dm && chat.id>=0)||(!cb && m.sender_chat)) return ok();
  if(cb && (typeof cb.id!=="string"||!/^nova:(?:start|profile|balance|daily|top|help|games|dice|rules|warnings|guess [1-5])$/.test(cb.data))) return ok();
  const text=cb?cb.data.slice(5):typeof m.text==="string"?m.text.trim():"";
  if(!text || text.length>200 || (!dm && !cb && !text.startsWith("/"))) return ok();
  const [head,arg,...rest]=text.toLowerCase().replace(/^\//,"").split(/\s+/);
  const [verb,address,extra]=head.split("@");
  if(extra!=null || (head.includes("@") && !address)) return ok();
  let action=aliases.get(verb);
  if(!action) {
    if(!dm) return ok();
    action="help";
  }
  if(arg && !["guess","start","warn","unwarn"].includes(action)) return ok();
  const username=dm&&!address?null:await identity();
  if(address && address!==username?.toLowerCase()) return ok();
  if(cb) await api("answerCallbackQuery",{callback_query_id:cb.id});
  const info=["warn","unwarn","warnings"].includes(action)?
    await warningContext(m,action,api,from):null;
  const key="tg:"+body.update_id;
  const result=await update(store,cfg.id,(state,now)=>{
    const old=state.receipts[key];
    if(old){
      if(!old.job||old.lease>now) return {skip:true};
      old.lease=now+8000;
      return {job:old.job};
    }
    let response;
    if(action==="chatid") response="💬 ID чата Telegram · "+chat.id;
    else if(info){
      if(info.error) response=info.error;
      else {
        const room=state.rooms[chat.id]??={};
        const delta=action==="warn"?1:action==="unwarn"?-1:0;
        const n=Math.max(0,(room[info.target]??0)+delta);
        if(delta) room[info.target]=n;
        response="🛡 "+info.name+" · предупреждений в этой группе — "+n;
      }
    }else{
      const data=apply(state,from,{action,guess:rest.length?0:Number(arg)},now,true);
      response=botText(action,data);
    }
    const job={chat_id:chat.id,text:response,reply_markup:menu(action,dm,username),
      link_preview_options:{is_disabled:true}};
    if(m.is_topic_message && positive(m.message_thread_id)) job.message_thread_id=m.message_thread_id;
    state.receipts[key]={until:now+172800000,lease:now+8000,job};
    return {job};
  });
  if(!result.job) return ok();
  const sent=await api("sendMessage",result.job);
  const retry=sent.error===429||sent.error>=500;
  await update(store,cfg.id,state=>{
    const entry=state.receipts[key];
    if(!entry) return {skip:true};
    entry.lease=0;
    if(!retry) delete entry.job;
    return {};
  });
  return retry?error("Повторите доставку.",503):ok();
}

export function createTelegram({store,env=readEnv,fetch=globalThis.fetch}={}){
  let cached;
  return async request=>{
    try {
      if(new URL(request.url).origin!==origin) return error("Недоступный адрес.",403);
      const cfg=settings(env);
      const api=(method,params)=>telegramApi(fetch,cfg,method,params);
      async function identity(){
        if(cached?.id===cfg.id && cached.until>Date.now()) return cached.username;
        const {result}=await api("getMe");
        if(result?.id!==cfg.id || !result.is_bot || !/^[A-Za-z0-9_]{5,32}$/.test(result.username??"")) return null;
        cached={id:cfg.id,username:result.username,until:Date.now()+300000};
        return result.username;
      }
      if(request.method==="GET"){
        const username=cfg?await identity():null;
        return json({configured:!!username,username});
      }
      if(request.method!=="POST") return error("Нужен POST.",405);
      if(!cfg) return error("Telegram ещё не подключён.",503);
      const header=request.headers.get("x-telegram-bot-api-secret-token");
      const hook=header!==null;
      if(hook?!sameSecret(header,cfg.secret):request.headers.get("origin")!==origin)
        return error("Нет доступа.",403);
      if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
        return error("Нужен JSON.",415);
      const max=hook?1000000:18000;
      if(Number(request.headers.get("content-length"))>max) return error("Слишком большой запрос.",413);
      const raw=await request.text();
      if(raw.length>max) return error("Слишком большой запрос.",413);
      let body;
      try {body=JSON.parse(raw);}catch{return error("Некорректный запрос.");}
      if(!body || typeof body!=="object"||Array.isArray(body)) return error("Некорректный запрос.");
      const db=store??await getBotStore();
      return hook?await webhook(db,cfg,body,api,identity):await appRequest(db,cfg,body);
    }catch{
      return error("Сервис временно недоступен. Обнови профиль перед повтором.",503);
    }
  };
}
export default createTelegram();
