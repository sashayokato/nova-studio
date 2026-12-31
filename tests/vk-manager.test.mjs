import test from "node:test";
import assert from "node:assert/strict";
import { createCallback } from "../netlify/functions/vk-callback.mjs";
import { createStore } from "./store.mjs";

const owner = 10, reader = 20, target = 30, room = 2_000_000_042;
const env = { VK_GROUP_ID:"123", VK_GROUP_TOKEN:"test-only", VK_CALLBACK_SECRET:"test-secret", NOVA_OWNER_IDS:"10,11" };
const mention = "[id30|Иван]";

function fixture() {
  const store = createStore(), calls = [];
  const members = [{member_id:owner,is_owner:true}, {member_id:-123,is_admin:1},
    {member_id:reader}, {member_id:target,can_kick:true}];
  const vk = { subscribed:1, denied:false, partial:false };
  let seq = 0;
  const api = name => calls.filter(c => c.name === name).map(c => c.params);
  const callback = createCallback({
    store, env:key=>env[key] || "",
    fetch: async (url,{method, body}) => {
      const name = String(url).split("/").pop(), params = Object.fromEntries(body);
      calls.push({name,params,method,url:String(url)});
      let response = 1;
      if(name==="messages.send" && vk.noDelivery===Number(params.peer_id)) return Response.json({error:{error_code:901}});
      if (name === "messages.getConversations") {
        const chat = (id,title,state) => ({
          conversation:{peer:{type:"chat",id,local_id:id-2e9},chat_settings:{title,state}},
          last_message:{text:"PRIVATE_CHAT_TEXT"}
        });
        const items = [chat(room,"Вечерний чат","in"),chat(room+1,"Игры @all [id42|Ловушка]","in"),
          chat(room+2,"Бывшая беседа","left"),chat(room+3,"Исключены","kicked"),
          {conversation:{peer:{type:"user",id:reader}},last_message:{text:"PRIVATE_DM_TEXT"}}];
        response = {count:items.length,items};
      } else if (name === "messages.getConversationMembers") {
        response = { count:members.length + Number(vk.partial), items:members,
          profiles:[{id:reader,online:0},{id:target,online:1}] };
      } else if (name === "messages.delete") {
        response = params.cmids.split(",").map(n => ({conversation_message_id:Number(n),peer_id:Number(params.peer_id),response:1}));
      } else if (name === "groups.isMember") response = vk.subscribed;
      else if (name === "messages.removeChatUser" && vk.denied) return Response.json({error:{error_code:15}});
      return Response.json({ response });
    }
  });
  function event(text, from = owner, fields = {}) {
    const n = ++seq;
    return { type:"message_new", event_id:"manager-" + n, group_id:123, secret:env.VK_CALLBACK_SECRET,
      object:{client_info:{keyboard:true,inline_keyboard:true,button_actions:["text"]},
        message:{id:0,conversation_message_id:n,from_id:from,peer_id:room,text,out:0,...fields}} };
  }
  async function post(data) {
    const count = api("messages.send").length;
    const result = await callback(new Request("https://example.test/.netlify/functions/vk-callback", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data)
    }));
    assert.equal(result.status,200);
    assert.equal(await result.text(),"ok");
    for (const call of calls) {
      assert.equal(call.method,"POST");
      assert.equal(call.params.access_token,env.VK_GROUP_TOKEN);
      assert.match(call.url,/^https:\/\/api\.vk\.com\/method\/(messages\.(send|getConversations|getConversationMembers|delete|removeChatUser)|groups\.isMember)$/);
    }
    return api("messages.send").slice(count).at(-1)?.message;
  }
  const send = (...args) => post(event(...args));
  const dm = (text,from = owner) => send(text,from,{peer_id:from});
  async function dmChallenge(text) {
    const output = await dm(text);
    const code = output?.match(/подтвердить (\d{6})/u)?.[1];
    assert.ok(code,text+" → "+output);
    return "/подтвердить "+code;
  }
  const sentTo = peer => api("messages.send").filter(p=>p.peer_id===String(peer));
  async function challenge(text, fields = {}) {
    const output = await send(text, owner, fields);
    const code = output?.match(/\/подтвердить (\d{6})/u)?.[1];
    assert.ok(code,text+" → "+output);
    const keyboard = JSON.parse(api("messages.send").at(-1).keyboard);
    assert.equal(keyboard.inline,true);
    const cmd = "подтвердить " + code;
    const button = keyboard.buttons.flat().find(b=>JSON.parse(b.action.payload).cmd === cmd);
    assert.ok(button);
    return {cmd:"/"+cmd,payload:button.action.payload};
  }
  async function confirm(text, fields) {
    const {cmd} = await challenge(text, fields);
    return send(cmd);
  }
  const state = () => store.get("nova/v2/123/state");
  return {api, event, post, send, challenge, confirm, state, members, vk, dm, dmChallenge, sentTo};
}

test("отдельное меню владельца удалено, служебные команды и уведомления сохраняются",async()=>{
  const f=fixture();
  await f.dm("меню");
  assert.doesNotMatch(f.sentTo(owner).at(-1).keyboard,/Владелец|ownerMain|Кабинет владельца/);
  await f.dm("меню",reader);
  assert.doesNotMatch(f.sentTo(reader).at(-1).keyboard,/Владелец/);
  f.vk.noDelivery=target;
  const answer=await f.dm(await f.dmChallenge("/блок 30"));
  assert.match(answer,/не подтвердил доставку/);
  f.vk.noDelivery=null;
  const notice=await f.dm("/меню",target);
  assert.match(notice,/заблокированы/);
  assert.equal(f.sentTo(target).at(-1).keyboard,undefined);
  assert.equal((await f.state()).registry.blocks[target].sent,true);
  await f.dm("/меню",target);
  assert.equal(f.sentTo(target).length,2);
  assert.match(await f.dm("/блокировки"),/id30/);
});

test("исключение по кнопке требует подтверждения от автора в той же беседе и выполняется один раз", async () => {
  const f = fixture();
  const {cmd,payload} = await f.challenge("/kick "+mention+" спам");
  await f.send(cmd, reader);
  await f.send(cmd, owner, {peer_id:room+1});
  await f.send("/подтвердить 000000");
  assert.equal(f.api("messages.removeChatUser").length,0);
  const click = f.event("Кнопка",owner,{payload});
  assert.match(await f.post(click),/исключён/i);
  assert.equal(await f.post(click),undefined);
  await f.send(cmd);
  const kicks = f.api("messages.removeChatUser");
  assert.equal(kicks.length,1);
  assert.equal(kicks[0].chat_id,"42");
  assert.equal(kicks[0].member_id,"30");
});

test("права VK и прямой отказ API исключают ложный отчёт о бане", async () => {
  const f = fixture();
  const {cmd} = await f.challenge("/ban "+mention+" спам");
  f.members[1].is_admin = 0;
  assert.match(await f.send(cmd),/права администратора/i);
  f.members[1].is_admin = 1;
  f.members[0].is_owner = false;
  assert.match(await f.confirm("/ban "+mention),/права администратора/i);
  assert.equal(f.api("messages.removeChatUser").length,0);
  f.members[0].is_owner = true;
  f.vk.denied = true;
  assert.match(await f.confirm("/ban "+mention),/не подтвердил/i);
  assert.equal((await f.state()).chats[room].bans?.[target],undefined);
});

test("отмена и повышение цели до администратора VK останавливают исключение", async () => {
  const f = fixture();
  const first = await f.challenge("/kick "+mention);
  await f.send("/отмена");
  await f.send(first.cmd);
  const next = await f.challenge("/kick "+mention);
  f.members.at(-1).is_admin = true;
  assert.match(await f.send(next.cmd),/защищён/i);
  assert.equal(f.api("messages.removeChatUser").length,0);
});

test("бан с подтверждением текстом срабатывает на повторный вход вплоть до /unban", async () => {
  const f = fixture();
  const join = {action:{type:"chat_invite_user",member_id:target}};
  await f.confirm("/ban "+mention+" спам");
  await f.send("",reader,{...join,peer_id:room+1});
  assert.equal(f.api("messages.removeChatUser").length,1);
  const incoming = f.event("",reader,join);
  await f.post(incoming);
  await f.post(incoming);
  assert.equal(f.api("messages.removeChatUser").length,2);
  await f.confirm("/unban "+mention);
  await f.send("",reader,join);
  assert.equal(f.api("messages.removeChatUser").length,2);
});

test("мут удаляет только входящие сообщения цели в одной беседе и снимается командой", async () => {
  const f = fixture();
  await f.confirm("/mute "+mention+" 5м флуд");
  const mute = (await f.state()).chats[room].mutes[target];
  assert.equal(mute.until - mute.at,300_000);
  await f.send("текст",reader);
  await f.send("текст",target,{peer_id:room+1});
  await f.send("исходящее",target,{out:1});
  const data = f.event("флуд",target);
  await f.post(data);
  await f.post(data);
  await f.confirm("/unmute "+mention);
  await f.send("текст",target);
  const deleted = f.api("messages.delete");
  assert.equal(deleted.length,1);
  assert.equal(deleted[0].cmids,String(data.object.message.conversation_message_id));
  assert.equal(deleted[0].peer_id,String(room));
  assert.equal(deleted[0].delete_for_all,"1");
});

test("тишина не затрагивает владельца и прекращается после второго подтверждения", async () => {
  const f = fixture();
  await f.confirm("/quiet");
  await f.send("обычный текст",owner);
  await f.send("обычный текст",reader);
  assert.equal(f.api("messages.delete").length,1);
  await f.confirm("/quiet");
  await f.send("обычный текст",reader);
  assert.equal(f.api("messages.delete").length,1);
});

test("удаление по ответу использует номер сообщения из текущей беседы", async () => {
  const f = fixture();
  const reply_message = {from_id:target,conversation_message_id:711,peer_id:room};
  await f.send("/delete",owner,{reply_message:{...reply_message,peer_id:room+1}});
  await f.confirm("/delete",{reply_message});
  assert.deepEqual(f.api("messages.delete").map(c=>c.cmids),["711"]);
});

test("разовый бонус за подписку проверяет членство и не дублируется между чатами", async () => {
  const f = fixture();
  f.vk.subscribed = 0;
  await f.send("/подписка",reader);
  const before = (await f.state()).users[reader].coins;
  f.vk.subscribed = 1;
  const data = f.event("/подписка",reader,{peer_id:reader});
  await f.post(data);
  await f.post(data);
  await f.send("/подписка",reader);
  assert.equal((await f.state()).users[reader].coins,before+500);
  assert.deepEqual(f.api("groups.isMember").map(p=>[p.group_id,p.user_id]),[["123","20"],["123","20"]]);
});

test("список онлайн отбирает только активные профили VK", async () => {
  const f = fixture();
  const message = await f.send("/onlinelist");
  assert.match(message,/id30/);
  assert.doesNotMatch(message,/id20/);
  assert.equal(f.api("messages.getConversationMembers")[0].extended,"1");
});

test("clearwarn требует полный состав и снимает только местные варны отсутствующих", async () => {
  const f = fixture();
  await f.send("/warn "+mention+" спам");
  await f.send("/warn "+mention+" флуд",owner,{peer_id:room+1});
  await f.send("/warn [id20|Анна] ссылки");
  assert.equal((await f.state()).users[target].warns,2);
  f.members.pop();
  f.vk.partial = true;
  await f.confirm("/clearwarn");
  assert.equal((await f.state()).users[target].warns,2);
  f.vk.partial = false;
  await f.confirm("/clearwarn");
  const {users} = await f.state();
  assert.equal(users[target].warns,1);
  assert.equal(users[reader].warns,1);
  assert.equal(users[target].roomWarns[room+1],1);
});

test("список бесед доступен владельцу в личке и не пересылает тексты, теги и закрытые чаты", async () => {
  const f = fixture();
  await f.dm("/чаты",reader);
  await f.send("/чаты",owner);
  assert.equal(f.api("messages.getConversations").length,0);
  const message = await f.dm("/чаты");
  assert.equal(f.api("messages.getConversations")[0]?.filter,"all");
  assert.match(message,/Вечерний чат/);
  assert.match(message,/2000000042/);
  assert.match(message,/2000000043/);
  assert.doesNotMatch(message,/PRIVATE_|@all|\[id42\||Бывшая беседа|Исключены|200000004[45]/i);
  assert.doesNotMatch(JSON.stringify(await f.state()),/PRIVATE_/);
});

test("управление блокировками закрыто для обычных участников, в беседе и против владельцев", async () => {
  const f = fixture();
  for (const command of ["/блокчат "+room,"/блок "+mention]) {
    for (const response of [await f.dm(command,reader),await f.send(command,owner)]) {
      assert.doesNotMatch(response ?? "",/подтвердить \d{6}/u);
    }
  }
  for (const id of [owner,11]) {
    assert.doesNotMatch(await f.dm("/блок [id"+id+"|Владелец]") ?? "",/подтвердить \d{6}/u);
  }
  assert.equal(f.sentTo(target).length,0);
});

test("блокировка беседы требует личного подтверждения инициатора и ровно одного уведомления", async () => {
  const f = fixture();
  await f.send("баланс",reader);
  const coins = async () => (await f.state()).users[reader].coins;
  const initial = await coins();
  const cmd = await f.dmChallenge("/блокчат "+room);
  await f.dm(cmd,11);
  await f.dm(cmd,reader);
  await f.send(cmd,owner);
  const notices = () => f.sentTo(room).filter(p=>/заблокирован/i.test(p.message));
  assert.equal(notices().length,0);
  const data = f.event(cmd,owner,{peer_id:owner});
  const count = f.sentTo(owner).length;
  await f.post(data);
  assert.equal(f.sentTo(owner).length,count+1);
  await f.post(data);
  await f.dm(cmd);
  assert.equal(notices().length,1);
  const sent = f.sentTo(room).length;
  await f.send("/перевести "+mention+" 5",reader);
  await f.send("/меню",target);
  await f.send("/баланс",owner);
  assert.equal(await coins(),initial);
  assert.equal(f.sentTo(room).length,sent);
  await f.send("/перевести "+mention+" 5",reader,{peer_id:room+1});
  assert.equal(await coins(),initial-5);
  await f.dm(await f.dmChallenge("/разблокчат "+room));
  await f.send("/перевести "+mention+" 5",reader);
  assert.equal(await coins(),initial-10);
});

test("личная блокировка действует в личке и разных беседах только на выбранного участника", async () => {
  const f = fixture();
  await f.send("баланс",target);
  const coins = async id => (await f.state()).users[id].coins;
  const initial = await coins(target);
  const cmd = await f.dmChallenge("/блок "+mention);
  assert.equal(f.sentTo(target).length,0);
  await f.dm(cmd);
  await f.dm(cmd);
  assert.equal(f.sentTo(target).length,1);
  assert.match(f.sentTo(target)[0].message,/заблокирован/i);
  const payment = "/перевести [id20|Анна] 5";
  await f.dm(payment,target);
  await f.send(payment,target);
  await f.send(payment,target,{peer_id:room+1});
  assert.equal(await coins(target),initial);
  await f.send("баланс",reader);
  const before = await coins(reader);
  await f.send("/перевести [id10|Глава] 5",reader);
  assert.equal(await coins(reader),before-5);
  await f.dm(await f.dmChallenge("/разблок "+mention));
  await f.dm(payment,target);
  assert.equal(await coins(target),initial-5);
});
