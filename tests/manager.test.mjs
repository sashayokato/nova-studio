import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createManager } from "../netlify/functions/bot-manager.mjs";
import { createStore } from "./store.mjs";

const origin = "https://novastudion.netlify.app";
const owner = 10, room = 2_000_000_042;
const values = {
  VK_GROUP_ID:"123", NOVA_OWNER_IDS:String(owner), VK_CALLBACK_SECRET:"fixture-callback",
  VK_GROUP_TOKEN:"fixture-group-token"
};
function fixture() {
  const store=createStore(), calls=[];
  const env=key=>values[key]??"";
  const fetch=async(url,{body,method}={})=>{
    const name=String(url).split("/").pop(), params=Object.fromEntries(body??[]);
    calls.push({name,params,method});
    if(name==="messages.getConversations") return Response.json({response:{items:[
      {conversation:{peer:{type:"chat",id:room},chat_settings:{state:"in",title:"NOVA тест"}}}
    ],count:1}});
    if(name==="messages.send") return Response.json({response:1});
    throw Error("Unexpected VK call: "+name);
  };
  const current=req=>req.headers.get("cookie")==="nova-test=valid"?{username:"Nova",mustChangePassword:false}:null;
  const logout=()=>Response.json({ok:true},{headers:{"Set-Cookie":"nova-test=; Max-Age=0"}});
  const manager=createManager({store,env,fetch,bootstrap:async()=>{},current,logout});
  async function post(data,cookie="nova-test=valid",source=origin) {
    const headers={"Content-Type":"application/json","Origin":source};
    if(cookie) headers.Cookie=cookie;
    return manager(new Request(origin+"/.netlify/functions/bot-manager",{method:"POST",headers,body:JSON.stringify(data)}));
  }
  return {post,calls,store};
}

test("кабинет требует сессию владельца и проверяет Origin",async()=>{
  const f=fixture();
  assert.equal((await f.post({action:"dashboard"},"")).status,401);
  assert.equal((await f.post({action:"dashboard","x":1},"nova-test=valid",origin+".example.test")).status,403);
  const response=await f.post({action:"dashboard"});
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.owner,owner);
  assert.equal(data.group,123);
  assert.ok(data.stats);
  assert.ok(Array.isArray(data.users));
  assert.doesNotMatch(JSON.stringify(data),/fixture-group-token|fixture-callback/);
});

test("список бесед возвращает только известные чаты, не раскрывая переписку",async()=>{
  const f=fixture();
  const response=await f.post({action:"chats",page:1});
  assert.equal(response.status,200);
  const data=await response.json();
  assert.deepEqual(data.chats.map(x=>[x.id,x.title]),[[room,"NOVA тест"]]);
  assert.equal(data.more,false);
  assert.doesNotMatch(JSON.stringify(data),/fixture-group-token|fixture-callback/);
});

test("выход отзывает cookie через owner-auth adapter",async()=>{
  const f=fixture();
  const response=await f.post({action:"logout"});
  assert.equal(response.status,200);
  assert.equal((await response.json()).ok,true);
  assert.match(response.headers.get("set-cookie"),/Max-Age=0/);
});

test("неизвестное действие отклоняется, сессия не затрагивается",async()=>{
  const f=fixture();
  const response=await f.post({action:"unknown"});
  assert.equal(response.status,400);
  assert.ok((await response.json()).error);
  assert.equal(f.calls.length,0);
});
