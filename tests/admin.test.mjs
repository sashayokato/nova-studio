import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createAdmin } from "../netlify/functions/admin.mjs";
import { createCallback } from "../netlify/functions/vk-callback.mjs";
import { createStore } from "./store.mjs";
import { issueLogin, exchangeLogin } from "../netlify/lib/bot-auth.mjs";
import { config } from "../netlify/lib/bot-state.mjs";

const settings = {
  VK_GROUP_ID:"123", VK_GROUP_TOKEN:"unit-only-vk", VK_CONFIRMATION_CODE:"unit-only-code",
  VK_CALLBACK_SECRET:"unit-only-secret", NOVA_OWNER_IDS:"42", ADMIN_TOKEN:"unit-only-admin"
};
const legacy = {id:25,role:"Владелец",xp:199,coins:817,messages:199,warns:0,joinedAt:"2026-01-01"};
function setup(seed={}, overrides={}) {
  const values = {...settings,...overrides};
  const env = k => values[k];
  const store = createStore({"nova/users/25":legacy,...seed});
  const admin = createAdmin({store,env});
  const messages = [];
  const cb = createCallback({store,env,fetch:async (_,p) => {
    messages.push(p.body.get("message"));
    return Response.json({response:1});
  }});
  let cookie="";
  const signIn=async()=>{
    const cfg=config(env);
    const {code}=await issueLogin(store,cfg,42);
    cookie=(await exchangeLogin(store,cfg,code)).cookie.split(";")[0];
  };
  const call = (query="", body, token=settings.ADMIN_TOKEN) => admin(new Request("https://example.test/admin"+query,{
    headers:{authorization:"Bearer "+token,cookie}, method: body ? "POST":"GET", body:body ? JSON.stringify(body):undefined
  }));
  const bot = (text,id=25) => cb(new Request("https://example.test/callback",{
    method:"POST",body:JSON.stringify({type:"message_new",group_id:123,event_id:randomUUID(),
      secret:settings.VK_CALLBACK_SECRET,object:{message:{peer_id:id,from_id:id,text}}})
  }));
  return {store,call,bot,messages,values,signIn};
}
const warn = (id=25) => ({action:"bot-warn",id,requestId:randomUUID(),reason:"спам"});

test("нет доступа к профилям, диагностике и действиям без ADMIN_TOKEN", async () => {
  const f=setup();
  for(const path of ["","?bot=status","?bot=profile&id=25"]) {
    assert.equal((await f.call(path,undefined,"wrong")).status,401);
  }
  assert.equal((await f.call("",warn(),"")).status,401);
  assert.equal((await setup({},{ADMIN_TOKEN:""}).call()).status,401);
});
test("статус показывает только признаки настройки и фактическую активность", async () => {
  const f=setup();
  const r=await f.call("?bot=status");
  assert.equal(r.headers.get("cache-control"),"no-store");
  const s=await r.json();
  assert.equal(s.storage,true);
  assert.deepEqual(Object.values(s.env),[true,true,true,true,true]);
  assert.doesNotMatch(JSON.stringify(s),/unit-only/);
  assert.equal(s.users,1);
  assert.equal(s.lastSentAt,null);
  assert.equal((await f.bot("профиль")).status,200);
  const updated=await (await f.call("?bot=status")).json();
  assert.ok(Date.parse(updated.lastCommandAt) && Date.parse(updated.lastSentAt));
  assert.equal(updated.messages,200);
  f.store.getWithMetadata=async()=>{throw Error("internal unit-only");};
  const offline=await (await f.call("?bot=status")).json();
  assert.equal(offline.storage,false);
  assert.equal(offline.users,null);
  assert.doesNotMatch(JSON.stringify(offline),/unit-only/);
});
test("профиль переносится без потери монет и без наследования роли владельца",async()=>{
  const f=setup();
  await f.signIn();
  await f.bot("профиль");
  assert.match(f.messages[0],/817 NOVA Coins/);
  assert.match(f.messages[0],/Пользователь/);
  await f.bot("монеты 25 0");
  const {profile}=await (await f.call("?bot=profile&id=25")).json();
  assert.equal(profile.coins,817);
  assert.equal(profile.level,3);
  assert.equal(profile.messages,201);
  assert.equal(profile.joinedAt,legacy.joinedAt);
  assert.deepEqual(await f.store.get("nova/users/25"),legacy);
  assert.equal((await f.call("?bot=profile&id=-25")).status,400);
  assert.equal((await f.call("?bot=profile&id=777")).status,404);
});
test("смена сообщества не переносит прежние роли и баланс в новый паблик",async()=>{
  const f=setup();
  await f.signIn();
  await f.bot("профиль");
  f.values.VK_GROUP_ID="456";
  assert.equal((await f.call("?bot=profile&id=25")).status,403);
  await f.signIn();
  assert.equal((await f.call("?bot=profile&id=25")).status,404);
  assert.equal((await (await f.call("?bot=status")).json()).users,0);
});
test("сбой списка владельцев останавливает модерацию уже назначенными сотрудниками",async()=>{
  const f=setup();
  await f.bot("роль 25 модератор",42);
  f.values.NOVA_OWNER_IDS="";
  await f.bot("варн 42 спам");
  assert.match(f.messages.at(-1),/Недостаточно прав/);
  assert.equal((await f.call("?bot=profile&id=42")).status,403);
  assert.equal((await f.store.get("nova/v2/123/state")).users[42].warns,0);
});
test("панель и VK используют один профиль, повторное нажатие с тем же UUID безопасно",async()=>{
  const f=setup();
  assert.equal((await f.call("?bot=profile&id=25")).status,403);
  assert.equal((await f.call("",warn())).status,403);
  await f.signIn();
  const change=warn();
  await Promise.all([f.call("",change),f.call("",change)]);
  await f.bot("профиль");
  assert.match(f.messages[0],/Предупреждения: 1/);
  assert.equal((await f.call("",{...change,action:"bot-unwarn"})).status,409);
  assert.equal((await f.call("",{...warn(),reason:" "})).status,400);
  assert.equal((await f.call("",{...warn(),action:"bot-unwarn"})).status,200);
  assert.equal((await f.call("",{...warn(),action:"bot-unwarn"})).status,409);
  await f.bot("роль 25 модератор",42);
  for(const id of [25,42]) assert.equal((await f.call("",warn(id))).status,403);
  assert.equal((await f.call("",{...warn(),action:"coins_set"})).status,400);
});
test("без ID владельца отключена веб-модерация, при неполной настройке диагностика остаётся доступна",async()=>{
  const f=setup({},{NOVA_OWNER_IDS:"42, -1"});
  assert.equal((await f.call("",warn())).status,503);
  f.values.VK_GROUP_ID="";
  const result=await (await f.call("?bot=status")).json();
  assert.equal(result.env.VK_GROUP_ID,false);
  assert.equal(result.env.NOVA_OWNER_IDS,false);
  assert.equal(result.users,null);
});
test("заявки и отзывы по-прежнему читаются и модерируются независимо от бота",async()=>{
  const f=setup({"reviews/aa":{id:"aa",status:"pending"},"orders/bb":{id:"bb",status:"new"}},{VK_GROUP_ID:""});
  const change=async(action,id)=>assert.equal((await f.call("",{action,id})).status,200);
  await change("approve","aa"); await change("order-done","bb");
  let list=await (await f.call()).json();
  assert.equal(list.reviews[0].status,"approved"); assert.equal(list.orders[0].status,"done");
  await change("hide","aa"); await change("order-new","bb");
  list=await (await f.call()).json();
  assert.equal(list.reviews[0].status,"hidden"); assert.equal(list.orders[0].status,"new");
  await change("delete-review","aa"); await change("delete-order","bb");
  assert.deepEqual(await (await f.call()).json(),{reviews:[],orders:[]});
});
