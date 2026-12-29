import test from "node:test";
import assert from "node:assert/strict";
import { createCallback } from "../netlify/functions/vk-callback.mjs";
import { createStore } from "./store.mjs";
import { handle, keyboard } from "../netlify/lib/bot-commands.mjs";

test("Все команды справки распознаются через слеш и без него",()=>{
  const commands=`info хелпрежим stats getid приз баланс дуэль дуэльбиз семья война передать топ положить снять благо топблаго buyvip промо открытьдепозит закрытьдепозит правила рулетка рулеткабиз купитьбиз продатьбиз бизнес ппрод снятьбиз топбиз проверка аукцион ставка налог магазин start подписка снятьвип bug
kick mute unmute warn unwarn getban ban getwarn warnhistory staff setnick removenick nlist nonick getnick alt getacc warnlist clear mutelist mutelogs mclear getbynick aban delete логбан пинг
unban addmoder removerole zov onlinelist banlist inactivelist nickhistory логадм invlogs ssetnick
quiet addsenmoder rnickall sremovenick skick логкик
unpin gsrnick gssnick gsrole gsrrole
addzsa server settings clearwarn title srroleall srnickall`.split(/\s+/);
  for(const name of commands) for(const prefix of ["/",""]){
    const state={users:{},audit:[],games:{}};
    const result=handle(state,{peer_id:2000000042,from_id:10,text:prefix+name},{group:123,owners:new Set([10])},Date.now());
    assert.ok(result?.effect || result?.message,name);
    assert.doesNotMatch(result?.message??"",/Команда не найдена/,name);
  }
});

test("Каждая кнопка открывает доступный экран, меню укладывается в лимиты VK",()=>{
  for(const menu of "main room profile chat moderation team reports family money business games guesses guide logs".split(" ")){
    const board=JSON.parse(keyboard(menu,true));
    assert.ok(board.buttons.length<=6 && board.buttons.flat().length<=10,menu);
    for (const {action} of board.buttons.flat()){
      assert.ok(action.label.length<=40 && action.payload.length<255);
      const state={users:{},audit:[],games:{}}, m={peer_id:2000000042,from_id:10,payload:action.payload};
      const r=handle(state,m,{group:123,owners:new Set([10])},Date.now());
      assert.ok(r?.message && !r.effect,action.label);
      assert.ok(r.message.length<4096);
      if(menu!=="games" && menu!=="guesses") assert.equal(state.users[10].coins,JSON.parse(action.payload).cmd==="ежедневно"?200:100);
    }
  }
});

const owner = 10, alice = 20, bob = 30, chat = 2_000_000_042;
const settings = {
  VK_GROUP_ID: "123",
  VK_GROUP_TOKEN: "test-only",
  VK_CALLBACK_SECRET: "test-secret",
  VK_CONFIRMATION_CODE: "abc123",
  NOVA_OWNER_IDS: "10, 11"
};
const envelope = { group_id: 123, secret: settings.VK_CALLBACK_SECRET, v: "5.199" };

function fixture(overrides = {}) {
  const values = { ...settings, ...overrides };
  const store = createStore();
  const calls = [], responses = [];
  let seq = 0;
  const handler = createCallback({
    store,
    env: key => values[key] || "",
    fetch: async (url, { method, body }) => {
      assert.match(String(url), /^https:\/\/api\.vk\.(com|ru)\/method\/messages\.send$/);
      assert.equal(method, "POST");
      assert.ok(body instanceof URLSearchParams);
      assert.equal(body.get("access_token"), settings.VK_GROUP_TOKEN);
      const send = Object.fromEntries(body);
      assert.ok(Number.isInteger(Number(send.random_id)) && Number(send.random_id) !== 0);
      assert.ok(send.message?.length);
      // VK expects an omitted keyboard or a JSON object, never the string "null".
      if (body.has("keyboard")) assert.ok(Array.isArray(JSON.parse(send.keyboard)?.buttons));
      calls.push(send);
      const next = responses.shift();
      if (typeof next === "function") return next();
      return next ?? Response.json({ response: calls.length });
    }
  });
  function event(text, from = alice, fields = {}) {
    const id = ++seq;
    return {
      ...envelope, type: "message_new", event_id: "vk" + id,
      object: {
        client_info: { keyboard: true, inline_keyboard: true, button_actions: ["text"] },
        message: { id, conversation_message_id: id, peer_id: from, from_id: from, text, out: 0, ...fields }
      }
    };
  }
  async function post(data) {
    return handler(new Request("https://example.test/.netlify/functions/vk-callback", {
      method: "POST", headers: { "content-type": "application/json" },
      body: typeof data === "string" ? data : JSON.stringify(data)
    }));
  }
  async function accept(data) {
    const r = await post(data);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), "ok");
  }
  async function send(text, from = alice, fields = {}) {
    const count = calls.length;
    await accept(event(text, from, fields));
    assert.equal(calls.length, count + 1, "Ожидается один ответ на «" + text + "»");
    assert.equal(calls.at(-1).peer_id, String(fields.peer_id ?? from));
    return calls.at(-1).message;
  }
  async function balance(id = alice) {
    const text = await send("баланс", id);
    const match = text.match(/(\d+)\s*NOVA Coins/i);
    assert.ok(match, text);
    return Number(match[1]);
  }
  return { handler, event, post, accept, send, balance, calls, responses, store };
}

test("GET не раскрывает состояние, отсутствие токена не меняет профили", async () => {
  const f = fixture({ VK_GROUP_TOKEN: "" });
  const get = await f.handler(new Request("https://example.test/.netlify/functions/vk-callback"));
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("allow"), "POST");
  assert.equal((await f.post(f.event("ежедневно"))).status, 503);
  assert.equal(f.calls.length, 0);
  assert.equal((await f.store.list()).blobs.length, 0);
});

test("confirmation возвращает только код и проверяет группу и secret", async () => {
  const f = fixture();
  const confirmation = { ...envelope, type: "confirmation" };
  const r = await f.post(confirmation);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /^text\/plain/);
  assert.equal(await r.text(), settings.VK_CONFIRMATION_CODE);
  for (const data of [confirmation, f.event("меню")]) {
    for (const change of [{ group_id: 456 }, { secret: "wrong" }, { secret: undefined }]) {
      const wrong = await f.post({ ...data, ...change });
      assert.equal(wrong.status, 403);
      assert.doesNotMatch(await wrong.text(), /abc123|test-secret|test-only/);
    }
  }
  assert.equal((await f.post("{")).status, 400);
  assert.equal(f.calls.length, 0);
  assert.equal((await f.store.list()).blobs.length, 0);
});

test("журнал confirmation различает пропущенный и неверный секрет, не раскрывая данные", async () => {
  const entries = [];
  const handler = createCallback({ env: key => settings[key], trace: entry => entries.push(entry) });
  for (const secret of [undefined, "wrong", settings.VK_CALLBACK_SECRET]) {
    const body = JSON.stringify({ ...envelope, type: "confirmation", secret, event_id: "private-event" });
    await handler(new Request("https://example.test/", { method: "POST", body }));
  }
  // Проверяем весь JSON журнала, чтобы исключить утечку ID, токена, секрета и кода ответа.
  assert.deepEqual(JSON.parse(JSON.stringify(entries)), [
    { method: "POST", stage: "secret_missing", status: 403 },
    { method: "POST", stage: "secret_mismatch", status: 403 },
    { method: "POST", stage: "confirmation", status: 200 }
  ]);
});

test("неполная конфигурация не даёт подтвердить сервер", async () => {
  for (const name of ["VK_GROUP_ID", "VK_CALLBACK_SECRET", "VK_CONFIRMATION_CODE"]) {
    const f = fixture({ [name]: "" });
    const r = await f.post({ ...envelope, type: "confirmation" });
    assert.ok(!r.ok, name);
    assert.notEqual(await r.text(), settings.VK_CONFIRMATION_CODE);
  }
});

test("игнорируются исходящие сообщения, сообщения сообществ и служебные события", async () => {
  const f = fixture();
  await f.accept(f.event("меню", alice, { out: 1 }));
  await f.accept(f.event("меню", -123, { peer_id: chat }));
  await f.accept(f.event("меню", alice, { peer_id: chat, action: { type: "chat_kick_user" } }));
  await f.accept({ ...envelope, type: "message_reply" });
  await f.accept(f.event("Привет всем!", alice, { peer_id: chat }));
  assert.equal(f.calls.length, 0);
});

test("личные сообщения, команды и упоминание сообщества в беседе", async () => {
  const f = fixture();
  assert.match(await f.send("МЕНЮ"), /NOVA/i);
  assert.match(await f.send("помощь"), /перевод/i);
  for (const cmd of ["стата", "статистика"]) assert.match(await f.send(cmd), /сообщени/i);
  const profile = await f.send("профиль");
  assert.match(profile, /пользователь/i);
  assert.match(profile, /уровень\D*1\b/i);
  assert.match(profile, /\b5\s*XP/i);
  assert.match(await f.send("топ"), /\b20\b/);
  await f.send("[club123|NOVA], меню", alice, { peer_id: chat, id: 0 });
  assert.match(f.calls.at(-1).message, /NOVA/i);
  const count = f.calls.length;
  await f.accept(f.event("[club456|Другой], меню", alice, { peer_id: chat, id: 0 }));
  assert.equal(f.calls.length, count);
});

test("текстовые кнопки главного и игрового меню запускают команды через message_new", async () => {
  const f = fixture();
  for (const [cmd, expected] of [
    ["меню", ["стата", "профиль", "игры", "баланс", "топ", "ежедневно", "помощь"]],
    ["игры", ["кубик", "число", "меню"]],
    ["число", ["угадай 1", "угадай 2", "угадай 3", "угадай 4", "угадай 5", "меню"]]
  ]) {
    await f.send(cmd);
    const keyboard = JSON.parse(f.calls.at(-1).keyboard);
    const commands = [];
    for (const { action } of keyboard.buttons.flat()) {
      assert.equal(action.type, "text");
      assert.ok(action.label.trim());
      commands.push(JSON.parse(action.payload).cmd);
      // The label alone cannot satisfy this call. The payload must be decoded.
      await f.send("Кнопка", alice, { payload: action.payload });
    }
    for (const name of expected) assert.ok(commands.includes(name), name);
  }
});

test("в беседе клавиатура встроена в сообщение, а неподдерживаемые кнопки пропускаются", async () => {
  const f = fixture();
  await f.send("@novabots меню", alice, { peer_id: chat });
  const menu = JSON.parse(f.calls.at(-1).keyboard);
  assert.equal(menu.inline, true);
  assert.ok(!("one_time" in menu));
  const data = f.event("профиль");
  data.object.client_info = { keyboard: false, inline_keyboard: false };
  await f.accept(data);
  assert.ok(!("keyboard" in f.calls.at(-1)));
  assert.match(f.calls.at(-1).message, /профиль/i);
});

test("VK 911 и 912 вызывают одну повторную отправку без клавиатуры", async () => {
  for (const error_code of [911, 912]) {
    const f = fixture();
    f.responses.push(Response.json({ error: { error_code } }));
    await f.accept(f.event("меню"));
    assert.equal(f.calls.length, 2);
    const { keyboard, ...original } = f.calls[0];
    assert.ok(keyboard);
    assert.deepEqual(f.calls[1], original);
  }
});

test("VK 917 не провоцирует бесконечные попытки отправки в недоступную беседу", async () => {
  const f = fixture();
  f.responses.push(Response.json({ error: { error_code: 917 } }));
  const data = f.event("меню", alice, { peer_id: chat });
  await f.accept(data);
  await f.accept(data);
  assert.equal(f.calls.length, 1);
});

test("ежедневная награда доступна один раз, переводы сохраняют сумму балансов", async () => {
  const f = fixture();
  assert.equal(await f.balance(), 100);
  await f.send("ежедневно");
  await f.send("ежедневно");
  assert.equal(await f.balance(), 200);
  assert.equal(await f.balance(bob), 100);
  await f.send("перевод 30 55");
  assert.equal(await f.balance(), 145);
  assert.equal(await f.balance(bob), 155);
  for (const args of ["20 1", "30 146", "30 -5", "30 0", "30 1.5", "30 1,5",
    "30 1e1", "30 9007199254740992", "-30 1", "30.1 1", "0 1"]) {
    await f.send("перевод " + args);
  }
  assert.equal(await f.balance(), 145);
  assert.equal(await f.balance(bob), 155);
});

test("параллельные переводы не списывают больше имеющихся монет", async () => {
  const f = fixture();
  await f.balance();
  await f.balance(bob);
  await f.balance(40);
  await Promise.all([f.accept(f.event("перевод 30 80")), f.accept(f.event("перевод 40 80"))]);
  assert.equal(await f.balance(), 20);
  assert.deepEqual([await f.balance(bob), await f.balance(40)].sort(), [100, 180]);
});

test("роль, монеты и предупреждения учитывают регистр и полномочия", async () => {
  const f = fixture();
  await f.send("профиль", bob);
  await f.send("монеты 30 1");
  await f.send("роль 20 Модератор");
  await f.send("варн 30 спам");
  assert.equal(await f.balance(bob), 100);
  assert.match(await f.send("профиль", bob), /предупреждени[яй]\D*0\b/i);
  await f.send("роль 20 ГлАвНыЙ Администратор", owner);
  assert.match(await f.send("профиль"), /главный администратор/i);
  await f.send("роль 20 модератор", owner);
  assert.match(await f.send("профиль"), /модератор/i);
  await f.send("варн 30 спам");
  assert.match(await f.send("профиль", bob), /предупреждени[яй]\D*1\b/i);
  await f.send("снятьварн 30");
  assert.match(await f.send("профиль", bob), /предупреждени[яй]\D*0\b/i);
  await f.send("монеты 30 750", owner);
  await f.send("монеты 30 -1", owner);
  await f.send("монеты 30 0.1", owner);
  await f.send("монеты 30 1");
  assert.equal(await f.balance(bob), 750);
  await f.send("монеты 30 0", 11);
  assert.equal(await f.balance(bob), 0);
});

test("кубик начисляет награду, число допускает одну попытку в том же диалоге", async () => {
  const f = fixture();
  await f.send("игры");
  await f.send("кубик");
  const afterRoll = await f.balance();
  assert.ok([105, 130].includes(afterRoll));
  await f.send("число");
  await f.send("угадай 3", alice, { peer_id: chat });
  await f.send("угадай 8");
  const result = await f.send("угадай 3");
  assert.match(result, /верно|не угадал|загадал|правильно/i);
  const finalBalance = afterRoll + (result.includes("+50") ? 50 : 0);
  await f.send("угадай 3");
  assert.equal(await f.balance(), finalBalance);
});

test("повторная доставка VK не повторяет перевод, XP и ответ", async () => {
  const f = fixture();
  await f.balance(bob);
  const data = f.event("перевод 30 15");
  await f.accept(data);
  const count = f.calls.length;
  await f.accept(data);
  assert.equal(f.calls.length, count);
  assert.match(await f.send("профиль"), /\b2\s*XP/i);
  assert.equal(await f.balance(), 85);
  assert.equal(await f.balance(bob), 115);
});

test("дубль во время отправки не запускает второе списание или второй messages.send", async () => {
  const f = fixture();
  await f.balance(bob);
  const data = f.event("перевод 30 10");
  let duplicate;
  f.responses.push(async () => {
    duplicate = await f.post(data);
    return Response.json({ response: 2 });
  });
  await f.accept(data);
  assert.equal(duplicate.status, 503);
  await f.accept(data);
  assert.equal(f.calls.length, 2);
  assert.equal(await f.balance(), 90);
  assert.equal(await f.balance(bob), 110);
});

test("сообщения с одинаковым conversation_message_id в разных беседах различаются", async () => {
  const f = fixture();
  for (const peer_id of [chat, chat + 1]) {
    const data = f.event("профиль", alice, { peer_id, id: 0, conversation_message_id: 78 });
    delete data.event_id;
    await f.accept(data);
    await f.accept(data);
  }
  assert.deepEqual(f.calls.map(x => Number(x.peer_id)), [chat, chat + 1]);
  assert.match(await f.send("профиль"), /\b3\s*XP/i);
});

test("на сотом сообщении участник переходит на второй уровень", async () => {
  const f = fixture();
  for (let i = 0; i < 99; ++i) await f.send("баланс");
  const profile = await f.send("профиль");
  assert.match(profile, /\b100\s*XP/i);
  assert.match(profile, /уровень\D*2\b/i);
});

test("временная ошибка VK допускает повтор ответа без нового списания", async () => {
  const f = fixture();
  await f.balance(bob);
  const data = f.event("перевод 30 15");
  f.responses.push(new Response("unavailable", { status: 503 }));
  const r = await f.post(data);
  assert.ok(r.status >= 500);
  const failed = f.calls.at(-1);
  await f.accept(data);
  assert.equal(f.calls.at(-1).random_id, failed.random_id);
  assert.equal(f.calls.at(-1).message, failed.message);
  assert.equal(await f.balance(), 85);
  assert.equal(await f.balance(bob), 115);
});

const mention = "[id30|Иван Иванов]";
const inChat = { peer_id: chat };

test("упоминание VK с пробелами работает для обеих форм назначения и снятия роли", async () => {
  const f = fixture();
  await f.send("[club123|NOVA], /назначить " + mention + " модератор", owner, inChat);
  assert.match(await f.send("профиль", bob), /роль:\s*модератор/i);
  await f.send("!назначить админом " + mention, owner, inChat);
  assert.match(await f.send("профиль", bob), /роль:\s*администратор/i);
  await f.send("@novabots снять роль " + mention, owner, inChat);
  assert.match(await f.send("профиль", bob), /роль:\s*пользователь/i);
});

test("перевод, выдача монет и предупреждение по метке не дублируются при повторе VK", async () => {
  const f = fixture();
  async function twice(text, from) {
    const data = f.event(text, from, inChat), count = f.calls.length;
    await f.accept(data);
    await f.accept(data);
    assert.equal(f.calls.length, count + 1, text);
  }
  await twice("перевести " + mention + " 25", alice);
  assert.equal(await f.balance(alice), 75);
  assert.equal(await f.balance(bob), 125);
  await f.send("установить баланс " + mention + " 200", owner, inChat);
  assert.equal(await f.balance(bob), 200);
  await twice("выдать монеты " + mention + " 50", owner);
  assert.equal(await f.balance(bob), 250);
  await f.send("роль 20 модератор", owner);
  await twice("предупредить " + mention + " спам", alice);
  assert.match(await f.send("профиль", bob), /предупреждени[яй]\D*1\b/i);
  await f.send("снять предупреждение " + mention, alice, inChat);
  assert.match(await f.send("профиль", bob), /предупреждени[яй]\D*0\b/i);
});

test("в ответе на сообщение в беседе получателем становится его автор", async () => {
  const f = fixture();
  const reply = { peer_id: chat, reply_message: { from_id: bob, text: "привет" } };
  await f.send("назначить модератор", owner, reply);
  assert.match(await f.send("профиль", bob), /роль:\s*модератор/i);
  await f.send("предупредить спам", owner, reply);
  assert.match(await f.send("профиль", bob), /предупреждени[яй]\D*1\b/i);
  await f.send("перевести 25", alice, reply);
  assert.equal(await f.balance(alice), 75);
  assert.equal(await f.balance(bob), 125);
  await f.send("снять роль", owner, reply);
  assert.match(await f.send("профиль", bob), /роль:\s*пользователь/i);
});

test("неоднозначный адресат, сообщество, ник без метки и перевод себе не меняют данные", async () => {
  const f = fixture();
  const other = { peer_id: chat, reply_message: { from_id: 40 } };
  for (const [command, fields] of [
    ["перевести " + mention + " 25", other],
    ["перевести " + mention + " [id40|Олег] 25", inChat],
    ["перевести [club30|Клуб] 25", inChat],
    ["перевести @nickname 25", inChat],
    ["перевести [id20|Алиса] 25", inChat]
  ]) await f.accept(f.event(command, alice, fields));
  await f.accept(f.event("предупредить " + mention + " [id40|Олег] спам", owner, inChat));
  await f.accept(f.event("назначить " + mention + " модератор", owner, other));
  for (const id of [alice, bob, 40]) {
    assert.equal(await f.balance(id), 100);
    const profile = await f.send("профиль", id);
    assert.match(profile, /роль:\s*пользователь/i);
    assert.match(profile, /предупреждени[яй]\D*0\b/i);
  }
  assert.deepEqual((await f.store.get("nova/v2/123/state")).audit, []);
});

test("упоминание не даёт прав на изменение роли владельца или чужого профиля", async () => {
  const f = fixture();
  await f.send("снять роль [id11|Второй владелец]", owner, inChat);
  assert.match(await f.send("профиль", 11), /роль:\s*владелец/i);
  for (const command of ["назначить админом " + mention, "выдать монеты " + mention + " 50",
    "установить баланс " + mention + " 200", "предупредить " + mention + " спам"]) {
    await f.send(command, alice, inChat);
  }
  const profile = await f.send("профиль", bob);
  assert.match(profile, /роль:\s*пользователь/i);
  assert.match(profile, /предупреждени[яй]\D*0\b/i);
  assert.equal(await f.balance(bob), 100);
  assert.deepEqual((await f.store.get("nova/v2/123/state")).audit, []);
});
