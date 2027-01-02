import { audit, chatRole, roles } from "./bot-state.mjs";
import {getNickIds,setNick} from "./bot-team.mjs";
const say = message => ({message,menu:"moderation"});
const denied = () => say("⛔ Недостаточно прав или у участника равная или более высокая роль.");
const cmds = new Map([
  ["addmoder",3],["removerole",3],["addsenmoder",4],["addzsa",8],["aban",2],
  ["gsrole",5],["gsrrole",5],["gsrnick",5],["gssnick",5],["ssetnick",3],["sremovenick",4],
  ["srroleall",8],["srnickall",8],["server",8]
]);
export function linked(state,peer) {
  const name = state.chats?.[peer]?.server;
  if (!name) return [];
  return Object.keys(state.chats).filter(p=>state.chats[p].server===name).map(Number);
}
export function handleAccess({state,m,raw,request,cfg,now}) {
  const [cmd,...args]=raw.split(" ");
  const action=request?.action ?? cmd;
  if (!cmds.has(action)) return null;
  const peer=Number(m.peer_id), id=Number(m.from_id);
  if (peer<=2e9) return say("Эта команда работает в беседе.");
  const room=state.chats[peer];
  const rank=(p,u)=>roles.indexOf(chatRole(state,p,u,cfg));
  const min=cmds.get(action);
  if (action==="server" && !args.length) return say(room.server ? "Сервер «"+room.server+"» · бесед "+linked(state,peer).length : "Беседа не привязана. Пример — /server Север");
  if (!cfg.owners.has(id) && (!cfg.owners.size || rank(peer,id)<min)) return denied();
  if (action==="server") {
    const name=args.join(" ");
    if (name==="отвязать") { delete room.server; return say("Беседа отвязана. Местные роли и ники сохранены."); }
    if (!/^[\p{L}\d _-]{1,40}$/u.test(name)) return say("Укажи название до 40 символов. Пример — /server Север");
    const others=Object.entries(state.chats).filter(([p,r])=>r.server===name && Number(p)!==peer);
    if (others.some(([p])=>rank(p,id)<min)) return denied();
    if (others.length>=10) return say("К одному серверу можно подключить до 10 бесед.");
    room.server=name;
    return say("✅ Сервер «"+name+"» · бесед "+(others.length+1)+". Список команд — /серверы.");
  }
  const peers=action.startsWith("gs") || action.startsWith("s") ? linked(state,peer) : [peer];
  if (!peers.length) return say("Сначала привяжи беседу командой /server.");
  if (!peers.every(p=>rank(p,id)>=min)) return denied();
  const higher=(p,u)=>Number(u)!==id && !cfg.owners.has(Number(u)) &&
    rank(p,id)>Math.max(rank(p,u),roles.indexOf(state.users[u]?.role),roles.indexOf(state.chats[p].roles?.[u]));
  if (["srroleall","srnickall"].includes(action)) {
    if(args.join(" ")!=="да") return say("Будут сброшены "+(action==="srroleall"?"местные роли":"ники")+" младших участников в "+peers.length+" беседах. Для подтверждения — /"+action+" да");
    let n=0;
    for(const p of peers) {
      const byId=state.chats[p].roles??{};
      for(const uid of action==="srroleall"?Object.keys(byId).map(Number):getNickIds(state,p)){
        if(!higher(p,uid)) continue;
        if(action==="srroleall") delete byId[uid];
        else setNick(state,p,uid,"",id,now);
        n++;
      }
      audit(state,action,id,0,{peer:p},now);
    }
    return say("Изменено записей — "+n+". Общие права NOVA сохранены.");
  }
  const {target,value="",who}=request??{};
  if(!target) return say("Выбери участника через @ или ответь на его сообщение.");
  if(!peers.every(p=>higher(p,target))) return denied();
  if(action==="aban"){
    const current=Math.max(roles.indexOf(room.roles?.[target]),roles.indexOf(state.users[target]?.role));
    if(current>6 || (current<1 && !room.suspended?.[target])) return denied();
    if(value && value!=="снять") return say("/aban @Иван или /aban @Иван снять");
    room.suspended??={};
    if (value) delete room.suspended[target];
    else room.suspended[target]=true;
    audit(state,"aban",id,target,{peer,restore:!!value},now);
    return say(who+(value?" · ограничение снято.":" · права NOVA в этой беседе приостановлены."));
  }
  if(action.includes("nick")){
    const clear=["gsrnick","sremovenick"].includes(action);
    if(clear ? value : !value) return say("Проверь команду. Примеры — /gssnick @Иван Storm и /gsrnick @Иван.");
    // Validate all names before committing any change across rooms.
    const copy={teams:{}};
    for (const p of peers){
      if(state.teams?.[p]) copy.teams[p]=structuredClone(state.teams[p]);
      if(!setNick(copy,p,target,value,id,now)) return say("Ник не прошёл проверку или уже занят. Изменений нет.");
    }
    Object.assign(state.teams??={},copy.teams);
    return say("Ник "+who+(clear?" удалён":" обновлён")+". Бесед — "+peers.length+".");
  }
  const desired=action==="gsrole" ? roles.findIndex(r=>r.toLowerCase()===value.toLowerCase()) :
    ({addmoder:2,addsenmoder:3,addzsa:7,removerole:0,gsrrole:0})[action];
  if (desired==null || desired<0 || (action!=="gsrole" && value)) return say("Пример — /gsrole @Иван Модератор. Роли — "+roles.slice(0,-1).join(", ")+".");
  if(!peers.every(p=>desired<rank(p,id))) return denied();
  for(const p of peers){
    const map=state.chats[p].roles??={};
    if(desired) map[target]=roles[desired]; else delete map[target];
    audit(state,"chatRole",id,target,{peer:p,role:roles[desired]},now);
  }
  return say(who+" · "+(desired?"роль в беседе — "+roles[desired]:"роль беседы снята")+". Бесед — "+peers.length+".\nТекущая роль здесь — "+chatRole(state,peer,target,cfg)+".");
}
