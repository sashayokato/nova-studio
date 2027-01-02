import {randomInt} from "node:crypto";
import {audit,chatRole,isId,roles} from "./bot-state.mjs";
import {linked} from "./bot-access.mjs";
import {executeRegistry,settleRegistry} from "./bot-registry.mjs";

const say = (message,menu="moderation")=>({message,menu});
const level={kick:2,ban:2,unban:3,mute:2,unmute:2,skick:4,delete:2,mclear:2,clear:2,
  zov:3,quiet:4,unpin:5,title:8,clearwarn:8,onlinelist:3};
const names={kick:"Исключить",ban:"Исключить и блокировать при входе",unban:"Снять бан",mute:"Включить мут",unmute:"Снять мут",skick:"Исключить из связанных бесед",delete:"Удалить сообщение",mclear:"Удалить сообщения",clear:"Удалить сообщения",quiet:"Режим тишины",unpin:"Открепить сообщение",title:"Сменить название",clearwarn:"Снять местные предупреждения у отсутствующих",zov:"Упомянуть всех"};
const rank=(state,peer,id,cfg)=>roles.indexOf(chatRole(state,peer,id,cfg));
const who=id=>"[id"+id+"|id"+id+"]";
const can=(state,cfg,job,p)=>{
  const {actor,target,op}=job;
  const r=rank(state,p,actor,cfg);
  const owner=cfg.owners.has(actor);
  return (owner || (!!cfg.owners.size && !state.registry?.blocks?.[actor] && !state.registry?.blocks?.[p] && r>=level[op])) &&
    (!target || (target!==actor && r>rank(state,p,target,cfg)));
};
const sendEffect=effect=>({effect,menu:"moderation"});
const time=t=>new Date(t).toISOString().slice(0,16).replace("T"," ")+" UTC";
const noRights="⛔ Проверь роль NOVA и старшинство относительно участника.";
const nativeRights="Действие не выполнено. Для модерации дай сообществу права администратора беседы VK и отправь команду от администратора этой беседы.";

export function intercept(state,m,cfg,now) {
  const peer=Number(m.peer_id), chat=state.chats?.[peer];
  if (!chat) return null;
  const target=Number(m.action ? m.action.member_id ?? (m.action.type==="chat_invite_user_by_link" ? m.from_id : 0) : m.from_id);
  if (!isId(target) || cfg.owners.has(target)) return null;
  const muted=chat.mutes?.[target], banned=chat.bans?.[target];
  if (muted && muted.until<=now) delete chat.mutes[target];
  const job=(op,actor,fields={})=>can(state,cfg,{op,actor,target},peer)?sendEffect({op,actor,peer,target,automatic:true,...fields}):null;
  if (banned && (m.action || !banned.retryAt || banned.retryAt<=now)) {
    banned.retryAt=now+60000;
    return job("ban",banned.actor,{since:banned.at});
  }
  if (m.action || !isId(m.conversation_message_id)) return null;
  if (muted && muted.until>now) return job("mute",muted.actor,{since:muted.at,cmid:m.conversation_message_id});
  if (chat.quiet?.until<=now) delete chat.quiet;
  if (chat.quiet && rank(state,peer,target,cfg)<2) return job("quiet",chat.quiet.actor,{since:chat.quiet.at,cmid:m.conversation_message_id});
  return null;
}

export function handleModeration({state,m,raw,text,request,cfg,now}) {
  const actor=Number(m.from_id),peer=Number(m.peer_id), chat=state.chats?.[peer];
  if(raw==="подписка") return state.users[actor].subGift ? say("Бонус за подписку уже получен.","money") :
    sendEffect({op:"subscribe",actor,peer});
  const [cmd,...args]=raw.split(" ");
  const {target,value=""}=request??{};
  const op=request?.action??cmd;
  if (!Object.hasOwn(level,op) && !["banlist","mutelist","getban","подтвердить","отмена"].includes(op)) return null;
  if (peer<=2e9 || !chat) return say("Эта команда доступна внутри беседы VK.","main");
  if(op==="отмена" || op==="подтвердить"){
    const pending=chat.pending?.[actor];
    if(!pending || pending.expiry<=now) return say("Нет активного подтверждения. Повтори команду.");
    if(op==="отмена"){delete chat.pending[actor];return say("Действие отменено.");}
    if(args.join(" ")!==pending.nonce) return say("Код не подходит. Нажми свою кнопку подтверждения.");
    delete chat.pending[actor];
    if(!pending.peers.every(p=>can(state,cfg,pending,p)) ||
       (pending.op==="skick" && pending.peers.join()!==linked(state,peer).join())) return say(noRights);
    return sendEffect(pending);
  }
  if(["mutelist","banlist","getban"].includes(op)){
    if(rank(state,peer,actor,cfg)<2) return say(noRights);
    if(op==="getban") return say(chat.bans?.[target]?who(target)+" · бан с "+time(chat.bans[target].at)+" · "+chat.bans[target].reason: "Действующего бана в беседе нет.");
    const mute=op==="mutelist", rows=Object.entries((mute?chat.mutes:chat.bans)??{})
      .filter(([,v])=>!mute||v.until>now).map(([id,v])=>who(id)+(mute?" до "+time(v.until):" с "+time(v.at)));
    return say((mute?"🔇 Муты":"⛔ Баны")+" · "+rows.length+"\n"+(rows.slice(0,30).join("\n")||"Список пуст."));
  }
  const peers=op==="skick"?linked(state,peer):[peer];
  const job={op,peer,peers,actor,target};
  if(!peers.length) return say("У беседы нет привязки — /server.");
  if(!peers.every(p=>can(state,cfg,job,p))) return say(noRights);
  if(op==="onlinelist") return sendEffect(job);
  let detail=target?who(target):"";
  if(op==="mute") {
    const d=/^([1-9]\d{0,3})(м|мин|ч|д|m|h|d)?(?:\s+(.+))?$/u.exec(value);
    const minutes=d && Number(d[1])*({ч:60,h:60,д:1440,d:1440}[d[2]]??1);
    if(!minutes || minutes>10080) return say("Пример — /mute @Иван 10м флуд. От 1 минуты до 7 дней.");
    job.minutes=minutes;
    job.reason=d[3]||"без причины";
    detail+=" · "+minutes+" мин. Бот будет удалять сообщения участника из этой беседы.";
  }
  if(["kick","skick","ban"].includes(op)) job.reason=value || "без причины";
  if(job.reason && (job.reason.length>120 || /[\[\]@*&\p{Cf}]/u.test(job.reason))) return say("Укажи причину до 120 символов без упоминаний.");
  if(job.reason) detail+="\nПричина — "+job.reason;
  if(op==="skick") detail+="\nБесед — "+peers.length;
  if(op==="unban" && !chat.bans?.[target]) return say("Участник не заблокирован.");
  if(op==="unmute" && !(chat.mutes?.[target]?.until>now)) return say("Нет активного мута.");
  if(op==="quiet"){
    job.enable=!chat.quiet;
    detail=job.enable?"Включить на 15 мин. Бот будет удалять новые сообщения обычных участников. Повтори /quiet для отключения.":"Отключить";
  }
  if(op==="title"){
    job.title=text.split(/\s+/).slice(1).join(" ");
    if(!/^[\p{L}\d _.,!()—-]{1,60}$/u.test(job.title)) return say("Пример — /title Отдел NOVA. До 60 символов без ссылок и упоминаний.");
    detail=job.title;
  }
  if(op==="zov" && chat.lastCall && now-chat.lastCall<600000) return say("Всех можно позвать раз в 10 минут.");
  if(op==="delete"){
    const r=m.reply_message;
    if(!isId(r?.conversation_message_id)||!isId(r?.from_id)||r.action||(r.peer_id && Number(r.peer_id)!==peer)) return say("Ответь на нужное сообщение командой /delete.");
    job.items=[{cmid:Number(r.conversation_message_id),id:Number(r.from_id)}];
    detail="От "+who(r.from_id)+" · сообщение № "+r.conversation_message_id;
  }
  if(["clear","mclear"].includes(op)){
    const count=Number(args.join(" "));
    if(!/^(?:[1-9]|1\d|20)$/.test(args.join(" "))) return say("Укажи от 1 до 20 сообщений. Пример — /mclear 3.");
    job.items=(chat.recent??[]).filter(x=>x.cmid<m.conversation_message_id &&
      (x.id===actor||rank(state,peer,x.id,cfg)<rank(state,peer,actor,cfg))).slice(-count);
    if(!job.items.length) return say("Нет доступных сообщений в недавней истории.");
    detail="Для всех · "+job.items.length+" шт. · № "+job.items.map(x=>x.cmid).join(", ");
  }
  const nonce=String(randomInt(100000,1000000));
  (chat.pending??={})[actor]={...job,nonce,expiry:now+90000};
  return say("⚠ "+names[op]+(detail?"\n"+detail:"")+"\n\nПодтверди за 90 секунд — /подтвердить "+nonce+". Отменить — /отмена.","confirm:"+nonce);
}

// No VK calls inside the transaction. Only jobs with an authenticated callback,
// a unique receipt and, for destructive operations, a consumed challenge arrive here.
export async function execute(effect,cfg,fetch) {
  const {op,actor,peer,target,automatic}=effect;
  if(op==="directory"||op==="notifyBlock") return executeRegistry(effect,cfg,fetch);
  const call=async(method,fields)=>{
    const res=await fetch("https://api.vk.com/method/"+method,{
      method:"POST",body:new URLSearchParams({...fields,access_token:cfg.token,v:"5.199"}),
      signal:AbortSignal.timeout(2700),redirect:"error"
    });
    if(!res.ok) throw Error();
    const data=await res.json();
    if(data.error) throw Error();
    return data.response;
  };
  if(op==="subscribe"){
    try {
      const ok=await call("groups.isMember",{group_id:cfg.group,user_id:actor});
      return {ok:ok===1,message:"Сначала подпишись на vk.ru/novabots и повтори /подписка."};
    } catch {return {message:"Не удалось проверить подписку в VK. Попробуй позже."};}
  }
  async function one(p){
    const members=await call("messages.getConversationMembers",{peer_id:p,count:1000,extended:op==="onlinelist"?1:0});
    const byId=new Map(members.items.map(row=>[Number(row.member_id),row]));
    const flag=v=>v===1||v===true;
    const admin=id=>flag(byId.get(id)?.is_admin)||flag(byId.get(id)?.is_owner);
    if(op==="onlinelist"){
      const online=(members.profiles??[]).filter(u=>flag(u.online)&&isId(u.id)).map(u=>who(u.id));
      return {ok:true,message:"🟢 Онлайн по данным VK · "+online.length+"\n"+(online.slice(0,40).join(", ")||"Нет доступных данных.")};
    }
    if(!admin(actor)||!admin(-cfg.group)) return {message:nativeRights};
    if(target && (admin(target) || cfg.owners.has(target))) return {protected:true,message:"Участник защищён правами администратора."};
    if(op==="clearwarn"){
      if(Number(members.count)!==byId.size) return {message:"VK вернул неполный состав. Варны сохранены."};
      return {ok:true,present:[...byId.keys()]};
    }
    const chat_id=p-2e9;
    if(["kick","skick","ban"].includes(op)){
      const user=byId.get(target);
      if(!user || user.can_kick===false || user.can_kick===0) return {message:"Участник отсутствует или VK запрещает исключение."};
      return {ok:await call("messages.removeChatUser",{chat_id,member_id:target})===1};
    }
    if(effect.items || automatic){
      const items=effect.items??[{id:target,cmid:effect.cmid}];
      if(items.some(x=>x.id!==actor && (admin(x.id)||!byId.has(x.id)))) return {protected:true,message:"В выборке есть защищённые или неизвестные участники. Удаление отменено."};
      const response=await call("messages.delete",{peer_id:p,cmids:items.map(x=>x.cmid).join(","),delete_for_all:1});
      const deleted=Array.isArray(response)?response.filter(x=>x.response===1 && !x.error && Number(x.peer_id)===p && items.some(i=>i.cmid===Number(x.conversation_message_id))).length:0;
      return {ok:deleted===items.length,message:"VK подтвердил удаление "+deleted+" из "+items.length+" сообщений."};
    }
    if(op==="title") return {ok:!!await call("messages.editChat",{chat_id,title:effect.title})};
    if(op==="unpin") return {ok:!!await call("messages.unpin",{peer_id:p})};
    if(op==="mute" && !byId.has(target)) return {message:"Участник не найден в беседе."};
    return {ok:["mute","unmute","unban","quiet","zov"].includes(op)};
  }
  const attempt=async p=>{try{return await one(p);}catch{return {message:"VK не подтвердил действие. Проверь права бота и результат в самой беседе."};}};
  if(op==="skick"){
    const done=[];
    for(const p of effect.peers){
      if((await attempt(p)).ok) done.push(p);
    }
    return {ok:true,done,message:"Исключение "+who(target)+" подтверждено в "+done.length+" из "+effect.peers.length+" бесед."};
  }
  return attempt(peer);
}

export function settle(state,cfg,e,result,now) {
  const {op,actor,target,peer,automatic}=e;
  if(op==="directory"||op==="notifyBlock") return settleRegistry(state,e,result);
  if(op==="subscribe"){
    const u=state.users[actor];
    if(!result.ok) return say(result.message,"money");
    if(u.subGift) return say("Бонус уже получен.","money");
    if(!Number.isSafeInteger(u.coins+500)) return say("Баланс слишком велик.","money");
    u.subGift=true;u.coins+=500;
    return say("🎁 За подписку начислено 500 NOVA Coins.","money");
  }
  const chat=state.chats[peer];
  if(automatic){
    if(result.ok || result.protected) return null;
    const current=op==="quiet"?chat.quiet:op==="mute"?chat.mutes?.[target]:chat.bans?.[target];
    if(!current || current.at!==e.since) return null;
    if(op==="ban"){
      if(current.notified) return null;
      current.notified=true;
      return say("VK не подтвердил повторное исключение. Проверь присутствие участника и права бота.");
    }
    if(op==="quiet") delete chat.quiet;
    else delete chat.mutes[target];
    return say("VK не подтвердил удаление. "+(op==="quiet"?"Тишина отключена.":"Мут снят.")+" Проверь права бота.");
  }
  if(!result.ok) return say(result.message||"VK не подтвердил действие. Проверь результат в беседе.");
  if(op==="onlinelist") return say(result.message);
  if(op==="skick"){
    for(const p of result.done) audit(state,"kick",actor,target,{peer:p,reason:e.reason},now);
    return say(result.message);
  }
  if(op==="clearwarn"){
    let n=0;
    const present=new Set(result.present);
    for(const u of Object.values(state.users)){
      if(present.has(u.id)||!u.roomWarns?.[peer]||rank(state,peer,u.id,cfg)>=rank(state,peer,actor,cfg))continue;
      const removed=Math.min(u.warns,u.roomWarns[peer]);
      u.warns-=removed; n+=removed;
      delete u.roomWarns[peer];
      if(removed) audit(state,"unwarn",actor,u.id,{peer,removed},now);
    }
    return say("Снято местных предупреждений у отсутствующих участников — "+n+".");
  }
  if(op==="ban") (chat.bans??={})[target]={actor,at:now,reason:e.reason};
  if(op==="unban") delete (chat.bans??={})[target];
  if(op==="mute") (chat.mutes??={})[target]={actor,at:now,until:now+e.minutes*60000,reason:e.reason};
  if(op==="unmute") delete (chat.mutes??={})[target];
  if(op==="quiet") chat.quiet=e.enable?{actor,at:now,until:now+900000}:null;
  if(op==="zov") chat.lastCall=now;
  audit(state,op,actor,target??0,{peer,reason:e.reason},now);
  const title=target?who(target)+" · ":"";
  const messages={ban:"участник исключён. Бот проверит повторный вход.",unban:"бан снят. Для возвращения нужно приглашение.",kick:"участник исключён.",
    mute:"мут на "+e.minutes+" мин. Бот попробует удалять новые сообщения.",unmute:"мут снят.",
    quiet:e.enable?"Тишина на 15 мин. Повторный /quiet отключит её.":"Тишина отключена.",
    title:"Название беседы изменено.",unpin:"Сообщение откреплено.",zov:"@all, внимание к беседе!"};
  return say(result.message||title+messages[op]);
}
