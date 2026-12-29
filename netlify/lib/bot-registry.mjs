import {randomInt} from "node:crypto";
import {audit,isId} from "./bot-state.mjs";

const ownerReply=message=>({menu:"owner",message});
const CHAT=2_000_000_000;
const PAGE=40, LOCAL=20;
const titleOf=s=>typeof s==="string" ? Array.from(s.normalize("NFKC").replace(/[^\p{L}\p{N} _–—-]/gu," ").replace(/\s+/g," ").trim()).slice(0,39).join("") : "";
const chatID=n=>isId(n)&&Number(n)>CHAT&&Number(n)<=CHAT+100_000_000;
const label=(db,id)=>Number(id)>CHAT ? (db?.known?.[id]?.title||"Беседа")+" · "+id : "Пользователь id"+id;
const notice=id=>id>CHAT?"⛔ Эта беседа заблокирована в базе данных NOVA BOT. Команды для всех участников отключены. Обратитесь к владельцу бота.":
  "⛔ Вы заблокированы в базе данных NOVA BOT. Доступ к командам отключён. По вопросам блокировки обратитесь к владельцу бота.";
const help="🔐 Кабинет владельца NOVA\n\n/чаты — беседы по данным VK\n/известные — где бот видел события\n/блокировки — действующие запреты\n/блокчат 2000000042 · /разблокчат 2000000042\n/блок @Иван · /разблок 123\n/ошибки — обращения из /bug\n\nУкажи ID из списка. Блокировка беседы отключает NOVA только в ней. Личная блокировка действует во всех беседах и в личке.";
const listCmd=/^(чаты|беседы|список бесед|известные|блокировки)(?:\s+(\d{1,6}))?$/u;
const blockCmd=/^(блокчат|разблокчат|блок|разблок|блокировка чата|разблокировка чата)(?:\s+(.+))?$/u;

// This check runs before XP, automated punishments, greetings or any commands.
// An undelivered notice can be retried on a later interaction in that destination.
export function registryGate(state,m,cfg,now) {
  const db=state.registry;
  const peer=Number(m.peer_id),sender=Number(m.from_id);
  const target=db?.blocks?.[peer]?peer:!cfg.owners.has(sender)&&db?.blocks?.[sender]?sender:null;
  if(!target || cfg.owners.has(target)) return;
  const block=db.blocks[target];
  if(target===peer && !m.action && !block.sent && now>=block.retryAt &&
      (m.payload || /^(?:[!/]|\[club\d+\||@novabots\b|меню$|помощь$|начать$)/iu.test(m.text?.trim()??""))){
    block.retryAt=now+3600000;
    return {menu:null,effect:{op:"notifyBlock",peer,actor:block.by,target,at:block.at,
      rid:randomInt(1,2147483647),silent:true}};
  }
  return null;
}

function localList(state,db,page,blocks) {
  const ids=(blocks?Object.keys(db.blocks):[...new Set([...Object.keys(state.chats??{}),...Object.keys(db.known)])].filter(chatID))
    .sort((a,b)=>Number(a)-Number(b));
  const rows=ids.slice((page-1)*LOCAL,page*LOCAL).map(id=>(db.blocks[id]?"⛔ ":"")+label(db,id));
  return ownerReply((blocks?"⛔ Блокировки":"📚 Известные беседы · возможны вышедшие")+
    " · "+ids.length+"\n"+(rows.join("\n")||"Нет записей на этой странице.")+
    (ids.length>page*LOCAL?"\nДалее — /"+(blocks?"блокировки ":"известные ")+(page+1):"")+
    "\n\n/владелец — команды блокировки");
}
export function registryCommand(state,m,cfg,raw,now) {
  const list=listCmd.exec(raw), block=blockCmd.exec(raw);
  const actor=Number(m.from_id), peer=Number(m.peer_id);
  const direct=actor===peer && peer<CHAT && cfg.owners.has(actor);
  const confirm=/^подтвердить (\d{6})$/.exec(raw);
  if(!block && !list && raw!=="владелец" && !(direct && (confirm||raw==="отмена"))) return;
  if(!direct) return {menu:"main",message:"🔒 Доступно только владельцу в личных сообщениях NOVA BOT."};
  const db=state.registry??={known:{},blocks:{},pending:{}};
  if(raw==="владелец") return ownerReply(help);
  if(list){
    const page=Number(list[2]||1);
    if(page<1) return ownerReply("Страницы начинаются с 1.");
    if(["известные","блокировки"].includes(list[1])) return localList(state,db,page,list[1]==="блокировки");
    return {menu:"owner",effect:{op:"directory",actor,peer,page}};
  }
  if(block){
    const chat=block[1].endsWith("чат")||block[1].endsWith("чата");
    const undo=block[1].startsWith("раз");
    const input=block[2]??"";
    const tag=chat?null:/^(?:\[id(\d+)\|[^\[\]|]+\]|(?:[@*]?id|(?:https?:\/\/)?vk\.(?:ru|com)\/id)(\d+)\/?)$/iu.exec(input);
    const value=tag?(tag[1]??tag[2]):input;
    const target=Number(value);
    if(!isId(value)||(chat?!chatID(value):target>=CHAT)) return ownerReply(chat?"Укажи один полный ID из /чаты. Пример — /блокчат 2000000042.":"Выбери одно имя через @ или введи числовой ID VK.");
    if(cfg.owners.has(target)) return ownerReply("Нельзя заблокировать владельца NOVA.");
    if(!undo && chat && !db.known[target] && !state.chats?.[target]) return ownerReply("Эта беседа не найдена. Сначала открой /чаты и сверь ID.");
    if(Boolean(db.blocks[target])!==undo) return ownerReply(undo?"Такой блокировки нет.":"Блокировка уже действует. Уведомление повторно не отправлено.");
    const nonce=String(randomInt(100000,1000000));
    db.pending[actor]={target,undo,nonce,expiry:now+90000};
    return {menu:"confirm:"+nonce,message:"⚠ "+(undo?"Разблокировать":"Заблокировать")+" · "+label(db,target)+
      (undo?"\nДоступ к NOVA будет восстановлен.":"\n"+(chat?"Все в этой беседе увидят уведомление":"Бот попробует отправить уведомление в личку")+" —\n"+notice(target))+
      "\n\nПодтверди за 90 секунд — /подтвердить "+nonce+". Отменить — /отмена."};
  }
  const task=db.pending[actor];
  if(!task || task.expiry<=now) return ownerReply("Нет ожидающего действия. Повтори команду.");
  if(raw==="отмена"){delete db.pending[actor];return ownerReply("Действие отменено.");}
  if(confirm[1]!==task.nonce) return ownerReply("Код не подходит. Используй свою кнопку подтверждения.");
  delete db.pending[actor];
  const {target,undo}=task;
  if(cfg.owners.has(target)||Boolean(db.blocks[target])!==undo) return ownerReply("Статус изменился. Проверь /блокировки.");
  audit(state,undo?"registryUnblock":"registryBlock",actor,target,{peer},now);
  if(undo){delete db.blocks[target];return ownerReply("✅ Доступ восстановлен · "+label(db,target));}
  db.blocks[target]={by:actor,at:now,retryAt:now+30000};
  // The block and its unique notification job are committed in the same receipt.
  return {menu:"owner",effect:{op:"notifyBlock",peer,actor,target,at:now,rid:randomInt(1,2147483647)}};
}

export async function executeRegistry(e,cfg,fetch){
  const read=e.op==="directory";
  const method=read?"messages.getConversations":"messages.send";
  const args=read?{filter:"all",offset:(e.page-1)*PAGE,count:PAGE,extended:0}:
    {peer_id:e.target,random_id:e.rid,message:notice(e.target)};
  try{
    const res=await fetch("https://api.vk.com/method/"+method,{method:"POST",redirect:"error",signal:AbortSignal.timeout(3500),
      body:new URLSearchParams({...args,access_token:cfg.token,v:"5.199"})});
    if(!res.ok) return {};
    const data=await res.json();
    if(data.error || data.response==null) return {};
    if(!read) return {sent:Number.isInteger(data.response)&&data.response>=0};
    const {items,count}=data.response;
    if(!Array.isArray(items)) return {};
    const rows=[];
    for(const {conversation:c} of items){
      if(c?.peer?.type!=="chat" || !chatID(c.peer.id) || c.chat_settings?.state!=="in") continue;
      rows.push({id:Number(c.peer.id),title:titleOf(c.chat_settings.title)});
    }
    return {rows,more:e.page*PAGE<Number(count)};
  }catch{return {};}
}

export function settleRegistry(state,e,result){
  const db=state.registry;
  if(e.op==="directory"){
    if(!result.rows) return ownerReply("VK не вернул список бесед. Посмотри /известные — список по событиям бота.");
    for(const {id,title} of result.rows) db.known[id]={title};
    const lines=result.rows.map(({id})=>(db.blocks[id]?"⛔ ":"💬 ")+label(db,id));
    return ownerReply("✦ NOVA · Беседы VK · стр. "+e.page+"\n"+
      (lines.join("\n")||"На этой странице диалогов VK нет активных бесед.")+
      (result.more?"\nДалее — /чаты "+(e.page+1):"")+
      "\n\n/блокчат ID · /разблокчат ID\n/известные — история бесед NOVA.");
  }
  const entry=db.blocks[e.target];
  if(entry?.at===e.at){
    entry.sent=!!result.sent;
    if(!entry.sent && !e.silent) entry.retryAt=0;
  }
  if(e.silent) return null;
  return ownerReply("⛔ Заблокировано · "+label(db,e.target)+"\n"+(result.sent?"VK принял уведомление.":"VK не подтвердил доставку. Блокировка действует. Напомню при следующем обращении по этому адресу.")+"\n/блокировки — список запретов.");
}
