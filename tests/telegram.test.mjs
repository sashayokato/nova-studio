import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createTelegram } from "../netlify/functions/telegram.mjs";
import { createStore } from "./store.mjs";

const origin = "https://novastudion.netlify.app";
const endpoint = origin + "/.netlify/functions/telegram";
const botId = 123456789, bot = "nova_fixture_bot";
const token = botId + ":" + "test-".repeat(7);
const hookSecret = "fixture-secret-only-for-local-tests";
const alice = {id: 5_000_000_001, first_name: "Анна", last_name: "Белова", is_bot: false};
const bob = {id: 5_000_000_002, first_name: "Лев", is_bot: false};
const group = {type: "supergroup", id: -1000000031415};
const headers = {"content-type": "application/json"};

// Generate independent, ephemeral examples of Telegram's Mini App data.
// The same decoded strings must verify after URL encoding, in any key order.
function signed(user, age = 0) {
  const fields = new URLSearchParams({
    user: JSON.stringify(user),
    auth_date: String(Math.floor(Date.now()/1000) - age),
    query_id: "fixture+query=" + randomUUID()
  });
  const canonical = [...fields].map(([key,value])=>key+"="+value).sort().join("\n");
  const key = createHmac("sha256","WebAppData").update(token).digest();
  fields.set("hash",createHmac("sha256",key).update(canonical).digest("hex"));
  return fields.toString();
}

function fixture(overrides = {}, seed = {}) {
  const vars = {
    TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: hookSecret,
    URL: origin, CONTEXT: "production", ...overrides
  };
  const store = createStore(seed), messages = [], unexpected = [], callbacks = [], admins = new Set(), failures = [];
  const fetch = async (url,options={})=>{
    const root = "https://api.telegram.org/bot"+token+"/";
    const method = String(url).startsWith(root) ? String(url).slice(root.length) : "";
    if(method==="getMe") return Response.json({ok:true,result:{id:botId,is_bot:true,first_name:"NOVA",username:bot}});
    if(method==="answerCallbackQuery") {
      callbacks.push(JSON.parse(options.body));
      return Response.json({ok:true,result:true});
    }
    if(method==="getChatMember") {
      const {user_id}=JSON.parse(options.body);
      return Response.json({ok:true,result:{user:{id:user_id,is_bot:false},
        status:admins.has(user_id)?"administrator":"member"}});
    }
    if(method==="sendMessage" && options.method==="POST") {
      const body=JSON.parse(options.body);
      messages.push(body);
      if(failures.length) return Response.json({ok:false,error_code:failures.shift()},{status:503});
      return Response.json({ok:true,result:{message_id:messages.length,chat:{id:body.chat_id}}});
    }
    unexpected.push(method);
    return Response.json({ok:false,error_code:400}, {status:400});
  };
  const handle = createTelegram({store,env:key=>vars[key]??"",fetch});
  const post = (body,extra={})=>handle(new Request(endpoint,{
    method:"POST", headers:{...headers,...extra}, body:JSON.stringify(body)
  }));
  const app = (user,action="profile",params={},source=origin)=>post({
    action,initData:signed(user),requestId:randomUUID(),...params
  },{origin:source});
  const view = async (user,action,params)=>{
    const response=await app(user,action,params);
    assert.equal(response.status,200);
    const data=await response.json();
    assertPublic(data);
    return data;
  };
  const webhook = (data,secret=hookSecret)=>post(data,secret?{"X-Telegram-Bot-Api-Secret-Token":secret}:{});
  return {handle,webhook,app,view,store,messages,unexpected,callbacks,admins,failures};
}

function update(id,text,chat={id:alice.id,type:"private"}) {
  return {update_id:id,message:{message_id:id,from:alice,chat,text,date:Math.floor(Date.now()/1000)}};
}
function assertPublic(data) {
  const raw=JSON.stringify(data);
  assert.ok(!raw.includes(token) && !raw.includes(hookSecret));
  assert.doesNotMatch(raw,/fixture\+query|fixture%2Bquery|VK_PRIVATE|auth_date=|initData|receipts/i);
}

test("Telegram — статус без токена не раскрывает секретов и не разрешает авторизацию", async()=>{
  const f=fixture({TELEGRAM_BOT_TOKEN:""});
  const status=await f.handle(new Request(endpoint));
  assert.equal(status.status,200);
  const info=await status.json();
  assert.equal(info.configured,false);
  assert.equal(info.username,null);
  assertPublic(info);
  assert.equal((await f.app(alice)).ok,false);
  assert.equal(f.messages.length,0);
  assert.deepEqual(f.unexpected,[]);
});

test("Telegram — публичный статус отдаёт только имя бота и признак подключения",async()=>{
  const f=fixture({TELEGRAM_WEBHOOK_SECRET:""});
  const status=await f.handle(new Request(endpoint));
  assert.equal(status.status,200);
  const info=await status.json();
  assertPublic(info);
  assert.deepEqual(info,{configured:true,username:bot});
  const unsigned=await f.webhook(update(1,"/daily"),"");
  assert.ok(!unsigned.ok);
  assert.equal(f.messages.length,0);
});

test("Telegram — Mini App принимает только актуальные подписанные данные с сайта NOVA",async()=>{
  const f=fixture();
  const wrong=new URLSearchParams(signed(alice));
  wrong.set("user",JSON.stringify(bob));
  for(const initData of ["",wrong.toString(),signed(alice,7200),signed(alice,-7200),"user=abc&hash=bad",
    signed(alice)+"&user="+encodeURIComponent(JSON.stringify(bob))]) {
    const result=await f.app(alice,"daily",{initData});
    assert.ok(result.status>=400 && result.status<500);
    const body=await result.json();
    assert.ok(body.error);
    assertPublic(body);
  }
  assert.equal((await f.app(alice,"daily",{},origin+".example.test")).ok,false);
  const {profile,top}=await f.view(alice,"profile",{id:bob.id,user:bob});
  assert.equal(profile.id,alice.id);
  assert.match(profile.name,/Анна/);
  assert.equal(profile.coins,100);
  assert.equal(profile.dailyAvailable,true);
  assert.ok(Array.isArray(top));
  assert.equal(f.messages.length,0);
});

test("Telegram — совпадающие ID VK и Telegram не связывают баланс, роли или историю",async()=>{
  const state={version:2,users:{[alice.id]:{id:alice.id,role:"Владелец",coins:987654321,name:"VK_PRIVATE"}}};
  const key="nova/v2/123/state";
  const f=fixture({VK_GROUP_ID:"123",NOVA_OWNER_IDS:String(alice.id)},{[key]:state});
  const data=await f.view(alice,"daily");
  assert.equal(data.profile.coins,200);
  assert.deepEqual(await f.store.get(key),state);
  assert.doesNotMatch(JSON.stringify(data),/Владелец|987654321/);
});

test("Telegram — webhook проверяет секрет, не отвечает на обычный разговор и чужие команды",async()=>{
  const f=fixture();
  for (const secret of ["","invalid-secret"]) {
    const denied=await f.webhook(update(1,"/daily"),secret);
    assert.ok(denied.status===401 || denied.status===403);
  }
  assert.ok((await f.webhook(update(2,"Всем привет",group))).ok);
  assert.ok((await f.webhook(update(3,"/balance@other_fixture_bot",group))).ok);
  assert.equal(f.messages.length,0);
  assert.equal((await f.view(alice)).profile.coins,100);
});

test("Telegram — /start app открывает приложение только в личке, группы получают обычные ответы",async()=>{
  const f=fixture();
  const first=update(10,"/start app");
  assert.ok((await f.webhook(first)).ok);
  assert.ok((await f.webhook(first)).ok);
  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].chat_id,alice.id);
  const markup=f.messages[0].reply_markup;
  const buttons=(markup.inline_keyboard??markup.keyboard).flat();
  assert.ok(buttons.some(b=>b.web_app?.url===origin+"/telegram.html"));
  assert.ok((await f.webhook(update(11,"/balance",group))).ok);
  assert.equal(f.messages.length,2);
  assert.equal(f.messages[1].chat_id,group.id);
  assert.doesNotMatch(JSON.stringify(f.messages[1]),/"web_app"/);
  assert.match(f.messages[1].text,/100/);
  assertPublic(f.messages);
  assert.deepEqual(f.unexpected,[]);
});

test("Telegram — общая ежедневная награда в чате и Mini App, повторы update_id безопасны",async()=>{
  const f=fixture();
  const claim=update(23,"/daily");
  await Promise.all([f.webhook(claim),f.webhook(claim)]);
  assert.equal(f.messages.length,1);
  const {profile}=await f.view(alice);
  assert.equal(profile.coins,200);
  assert.equal(profile.dailyAvailable,false);
  await f.app(alice,"daily");
  assert.equal((await f.view(alice)).profile.coins,200);
  await f.webhook(update(24,"/balance"));
  assert.equal(f.messages.length,2);
  assert.match(f.messages[1].text,/200/);
});

test("Telegram — кнопка в группе засчитывает приз нажавшему, а не автору меню",async()=>{
  const f=fixture();
  const post=update(30,"/start@"+bot,group);
  await f.webhook(post);
  const menu=f.messages.at(-1).reply_markup.inline_keyboard.flat();
  const button=menu.find(b=>b.callback_data==="nova:daily");
  assert.ok(button);
  assert.ok(menu.some(b=>b.callback_data==="nova:rules"));
  assert.ok(menu.some(b=>b.callback_data==="nova:warnings"));
  const callback_query={id:"test-31",from:bob,data:button.callback_data,
    message:{...post.message,from:{id:botId,is_bot:true,first_name:"NOVA"}}};
  await f.webhook({update_id:31,callback_query});
  assert.equal(f.callbacks[0].callback_query_id,callback_query.id);
  assert.equal(f.messages.length,2);
  assert.equal((await f.view(bob)).profile.coins,200);
  assert.equal((await f.view(alice)).profile.coins,100);
  await f.webhook({update_id:32,callback_query:{...callback_query,data:"nova:warn"}});
  assert.equal(f.messages.length,2);
  await f.webhook({update_id:33,callback_query:{...callback_query,id:"test-33",data:"nova:rules"}});
  assert.match(f.messages.at(-1).text,/Уважай участников/);
  await f.webhook({update_id:34,callback_query:{...callback_query,id:"test-34",data:"nova:warnings"}});
  assert.match(f.messages.at(-1).text,/предупреждений в этой группе — 0/);
});

test("Telegram — выдать варн может только администратор и только в своей группе",async()=>{
  const f=fixture();
  async function reply(id,text,chat=group) {
    const data=update(id,text,chat);
    data.message.reply_to_message={message_id:id-1,chat,from:bob};
    assert.ok((await f.webhook(data)).ok);
    return f.messages.at(-1).text;
  }
  assert.match(await reply(40,"/warn"),/администратор/i);
  f.admins.add(alice.id);
  assert.match(await reply(41,"/getwarn"),/\b0\b/);
  assert.match(await reply(42,"/warn"),/\b1\b/);
  assert.match(await reply(43,"/getwarn",{...group,id:group.id-1}),/\b0\b/);
  assert.match(await reply(44,"/unwarn"),/\b0\b/);
  assert.deepEqual(f.unexpected,[]);
});

test("Telegram — после ошибки API повторяется отправка ответа, а не начисление XP",async()=>{
  const f=fixture();
  const msg=update(50,"/daily");
  f.failures.push(503);
  assert.equal((await f.webhook(msg)).status,503);
  assert.ok((await f.webhook(msg)).ok);
  assert.equal(f.messages.length,2);
  assert.deepEqual(f.messages[0],f.messages[1]);
  const {profile}=await f.view(alice);
  assert.equal(profile.coins,200);
  assert.equal(profile.messages,1);
  assert.equal(profile.xp,1);
});

test("Telegram — только зарегистрированный получатель, один перевод при повторной отправке",async()=>{
  const f=fixture();
  await f.view(alice);
  const send=(target,amount)=>f.app(alice,"transfer",{target,amount});
  await send(bob.id,15);
  assert.equal((await f.view(alice)).profile.coins,100);
  assert.equal((await f.view(bob)).profile.coins,100);
  for(const n of [0,-5,2.4,101,Number.MAX_SAFE_INTEGER+1]) await send(bob.id,n);
  await send(alice.id,20);
  assert.equal((await f.view(alice)).profile.coins,100);
  assert.equal((await f.view(bob)).profile.coins,100);
  const request={requestId:randomUUID(),target:bob.id,amount:20,initData:signed(alice)};
  const results=await Promise.all([f.app(alice,"transfer",request),f.app(alice,"transfer",request)]);
  assert.ok(results.some(r=>r.ok));
  await f.app(alice,"transfer",request);
  assert.equal((await f.view(alice)).profile.coins,80);
  const {profile,top}=await f.view(bob,"top");
  assert.equal(profile.coins,120);
  assert.equal(top[0].coins,120);
  assert.match(top[0].name,/Лев/);
});

test("Telegram — игры возвращают допустимые результаты, неверный выбор не меняет баланс",async()=>{
  const f=fixture();
  const {roll}=await f.view(alice,"dice");
  assert.ok(Number.isInteger(roll) && roll>=1 && roll<=6);
  const {secret,profile}=await f.view(bob,"guess",{guess:3});
  assert.ok(Number.isInteger(secret) && secret>=1 && secret<=5);
  for(const guess of [0,6,2.5]) await f.app(bob,"guess",{guess});
  assert.equal((await f.view(bob)).profile.coins,profile.coins);
});


test("Telegram — постоянный владелец имеет доступ к модерации в любой группе независимо от ранга", async()=>{
  const f=fixture();
  const owner={id:5853805443,first_name:"NOVA",is_bot:false};
  const otherAdmin={...group,id:group.id-20};
  f.admins.add(bob.id);
  const data=update(60,"/warn",otherAdmin);
  data.message.from=owner;
  data.message.reply_to_message={message_id:59,chat:otherAdmin,from:bob};
  assert.ok((await f.webhook(data)).ok);
  assert.match(f.messages.at(-1).text,/предупреждений.*1/);
  assert.deepEqual(f.unexpected,[]);
});

test("Telegram — новые команды ID, ID чата и ping доступны без прав администратора", async()=> {
  const f=fixture();
  const owner={id:5853805443,first_name:"NOVA",is_bot:false};
  const chat={...group,id:group.id-30};
  const id=update(62,"/chatid",chat);
  id.message.from=owner;
  assert.ok((await f.webhook(id)).ok);
  assert.match(f.messages.at(-1).text,new RegExp(String(chat.id)));
  const ping=update(63,"/ping",chat);
  ping.message.from=owner;
  assert.ok((await f.webhook(ping)).ok);
  assert.match(f.messages.at(-1).text,/NOVA на связи/);
  const myid=update(64,"/myid",chat);
  myid.message.from=owner;
  assert.ok((await f.webhook(myid)).ok);
  assert.match(f.messages.at(-1).text,/5853805443/);
  assert.deepEqual(f.unexpected,[]);
});
 
test("Telegram — другие администраторы не могут выдать предупреждение владельцу NOVA", async()=>{
  const f=fixture();
  f.admins.add(alice.id);
  const data=update(61,"/warn",group);
  data.message.reply_to_message={message_id:60,chat:group,from:{id:5853805443,first_name:"NOVA",is_bot:false}};
  assert.ok((await f.webhook(data)).ok);
  assert.match(f.messages.at(-1).text,/Владелец NOVA защищён/);
  assert.deepEqual(f.unexpected,[]);
});
