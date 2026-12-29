import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createCallback } from "../netlify/functions/vk-callback.mjs";
import { createManager } from "../netlify/functions/bot-manager.mjs";
import { createStore } from "./store.mjs";

const origin = "https://novastudion.netlify.app";
const owner = 10, room = 2_000_000_042;
const command = (command,peer=0) => ({action:"command",peer,command,requestId:randomUUID()});
const dashboard = {action:"dashboard"};
const secretText = /fixture-private|#login=|PRIVATE_CONTENT/;

function fixture() {
  const values = {
    VK_GROUP_ID:"123", NOVA_OWNER_IDS:String(owner), URL:origin, SITE_NAME:"novastudion",
    VK_GROUP_TOKEN:"fixture-private-group", VK_CALLBACK_SECRET:"fixture-private-callback",
    VK_CONFIRMATION_CODE:"fixture-private-confirm", ADMIN_TOKEN:"fixture-private-administrator"
  };
  const db = createStore(), writes = [], calls = [];
  const store = { ...db, async setJSON(key,data,options) {
    if (key === "nova/v2/123/state") writes.push(JSON.stringify(data));
    return db.setJSON(key,data,options);
  }};
  let seq = 0;
  const env = key => values[key] || "";
  const fetch = async (url,{body,method}) => {
    const name = String(url).split("/").pop(), params = Object.fromEntries(body);
    calls.push({name,params,method,url:String(url)});
    if (name === "messages.send") return Response.json({response:calls.length});
    if (name !== "messages.getConversations") throw Error("Unexpected VK call");
    const items = [["in",room],["left",room+1]].map(([state,id]) => ({
      conversation:{peer:{type:"chat",id,local_id:id-2e9},chat_settings:{state,title:"Вечерний чат"}},
      last_message:{text:"PRIVATE_CONTENT"}
    }));
    return Response.json({response:{items,count:items.length}});
  };
  const callback = createCallback({store,env,fetch});
  const manager = createManager({store,env,fetch});
  const sent = () => calls.filter(c=>c.name==="messages.send").map(c=>c.params);
  async function vk(text,from=owner,peer=from) {
    const n = ++seq, start = sent().length;
    const data = {type:"message_new",event_id:"manager-login-"+n,group_id:123,secret:values.VK_CALLBACK_SECRET,
      object:{message:{from_id:from,peer_id:peer,id:n,conversation_message_id:n,text,out:0,date:Math.floor(Date.now()/1000)}}};
    const response = await callback(new Request(origin+"/.netlify/functions/vk-callback",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
    }));
    assert.equal(response.status,200);
    assert.equal(await response.text(),"ok");
    return sent().slice(start);
  }
  async function issue() {
    const messages = await vk("/вход");
    assert.equal(messages.length,1);
    assert.equal(messages[0].peer_id,String(owner));
    const code = messages[0].message.match(/#login=([A-Za-z0-9_-]+)/)?.[1];
    assert.ok(code,"В личном ответе должна быть одноразовая ссылка");
    assert.ok(!writes.some(s=>s.includes(code) || s.includes("#login=")),"Ссылка попала в сохранённое состояние бота");
    return code;
  }
  async function post(data,cookie="",source=origin) {
    const headers = {"Content-Type":"application/json"};
    if (cookie) headers.Cookie = cookie;
    if (source) headers.Origin = source;
    return manager(new Request(origin+"/.netlify/functions/bot-manager",{
      method:"POST",headers,body:JSON.stringify(data)
    }));
  }
  async function session(code) {
    code ??= await issue();
    const r = await post({action:"login",code});
    assert.equal(r.status,200);
    const data = await r.json();
    assert.equal(data.ok,true);
    assert.ok(!JSON.stringify(data).includes(code));
    const header = r.headers.get("set-cookie");
    assert.match(header,/;\s*HttpOnly\b/i);
    assert.match(header,/;\s*Secure\b/i);
    assert.match(header,/;\s*SameSite=(Strict|Lax)\b/i);
    return header.split(";")[0];
  }
  return {vk,issue,session,post,sent,calls,writes};
}

test("ссылка /вход доступна только владельцу в личке и не сохраняется даже во временных квитанциях",async()=>{
  const f = fixture();
  await f.vk("/вход",20);
  await f.vk("/вход",owner,room);
  assert.ok(f.sent().every(m=>!m.message.includes("#login=")));
  const code = await f.issue();
  const cookie = await f.session(code);
  assert.ok(!(await f.post({action:"login",code})).ok);
  assert.ok(!(await f.post({action:"login",code:"x".repeat(code.length)})).ok);
  const response = await f.post(dashboard,cookie);
  assert.equal(response.status,200);
  const view = await response.json();
  assert.equal(Number(view.owner?.id ?? view.owner),owner);
  for (const key of ["stats","users","known","blocks","issues","audit"]) assert.ok(Object.hasOwn(view,key),key);
  assert.doesNotMatch(JSON.stringify(view),secretText);
  assert.ok(!JSON.stringify(view).includes(code) && !f.writes.some(s=>s.includes(code)));
});

test("просроченная ссылка не создаёт сессию",async t=>{
  const f = fixture(), code = await f.issue();
  const tomorrow = Date.now()+86_400_000;
  t.mock.method(Date,"now",()=>tomorrow);
  assert.ok(!(await f.post({action:"login",code})).ok);
});

test("панель требует сессию, блокирует чужой Origin и отзывает cookie после выхода",async()=>{
  const f = fixture();
  assert.equal((await f.post(dashboard)).status,401);
  const cookie = await f.session();
  const external = origin+".example.test";
  assert.equal((await f.post(command("/блок 30"),cookie,external)).status,403);
  assert.equal((await f.post(dashboard,cookie,external)).status,403);
  assert.ok((await f.post({action:"logout"},cookie)).ok);
  assert.equal((await f.post(dashboard,cookie)).status,401);
});

test("список бесед не раскрывает переписку, ответы на команды видны только в панели",async()=>{
  const f = fixture();
  await f.vk("меню",20,room);
  const cookie = await f.session(), before = f.sent().length;
  const response = await f.post({action:"chats",page:1},cookie);
  assert.equal(response.status,200);
  const view = await response.json();
  assert.deepEqual(view.chats.map(c=>[c.id,c.title]),[[room,"Вечерний чат"]]);
  assert.equal(view.more,false);
  assert.doesNotMatch(JSON.stringify(view),secretText);
  const ping = await f.post(command("/пинг",room),cookie);
  assert.equal(ping.status,200);
  assert.match((await ping.json()).message,/понг/i);
  assert.ok(!(await f.post(command("/пинг",20),cookie)).ok);
  assert.equal(f.sent().length,before);
});

test("панель отправляет одно уведомление после подтверждения даже при повторе запроса",async()=>{
  const f = fixture();
  const cookie = await f.session(), before = f.sent().length;
  const pending = await f.post(command("/блок 30"),cookie);
  assert.equal(pending.status,200);
  const {message,confirm} = await pending.json();
  assert.ok(message);
  assert.match(confirm,/^\/подтвердить \d{6}$/u);
  assert.equal(f.sent().length,before);
  const body = command(confirm);
  const ack = await f.post(body,cookie);
  assert.equal(ack.status,200);
  assert.ok((await ack.json()).message);
  await f.post(body,cookie);
  await f.post(command(confirm),cookie);
  const notices = f.sent().slice(before);
  assert.equal(notices.length,1);
  assert.equal(notices[0].peer_id,"30");
  assert.match(notices[0].message,/заблокирован/i);
  for(const {url,method} of f.calls) {
    assert.equal(method,"POST");
    assert.equal(url,"https://api.vk.com/method/messages.send");
  }
});

test("один requestId не может дважды начислить монеты",async()=>{
  const f = fixture();
  const cookie = await f.session();
  const request = command("/выдать монеты 30 25");
  const before = f.sent().length;
  assert.equal((await f.post(request,cookie)).status,200);
  await f.post(request,cookie);
  const state = JSON.parse(f.writes.at(-1));
  assert.equal(state.users[30].coins,125);
  assert.equal(f.sent().length,before);
});
