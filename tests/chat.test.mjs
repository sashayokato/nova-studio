import test from "node:test";
import assert from "node:assert/strict";
import { greet, handleChat, recordChat } from "../netlify/lib/bot-chat.mjs";

const peer = 2_000_000_011, other = peer + 1, now = Date.UTC(2026,0,1);
const cfg = { owners:new Set([10]) };
const msg = (from_id = 10, peer_id = peer) => ({from_id, peer_id, text:"Не сохранять текст"});
function fixture() {
  const state = {users:{20:{id:20, role:"Администратор"},30:{id:30,role:"Модератор",warns:2}},
    chats:{[peer]:{roles:{}}},audit:[]};
  function send(text, from = 10, where = peer, request = null) {
    const raw = text.toLowerCase().replace(/ё/g,"е");
    const result = handleChat({state, m:msg(from,where), text, raw, request, cfg, now});
    assert.equal(result.menu,"chat");
    return result.message;
  }
  return {state,send};
}

test("правила и приветствия сохраняют регистр, действуют локально и защищены ролями", () => {
  const {state,send} = fixture();
  send("Правила Уважай Ёжика!",20);
  send("удалить правила",30);
  send("правила Подмена",30);
  assert.match(send("правила",30),/Уважай Ёжика!/);
  assert.doesNotMatch(send("правила",30,other),/Ёжика/);
  assert.match(send("правила",30,30),/NOVA/);
  assert.match(send("settings"),/приветствие/);
  assert.match(send("пинг"),/понг/i);
  send("приветствие С возвращением, {имя}!");
  for (const bad of ["@all", "*online", "[id11|все]", "https://example.test", "vk.ru/name", "а".repeat(501)]) {
    send("приветствие " + bad);
    assert.match(send("приветствие"),/С возвращением/);
  }
  send("удалить правила",20);
  assert.doesNotMatch(send("правила"),/Ёжика/);
  assert.equal(handleChat({state,m:msg(),raw:"другая команда",cfg,now}),null);
});

test("вступления учитываются и без приветствия, служебные события не дают активность", () => {
  const {state,send} = fixture();
  const invite = {...msg(),date:now/1000,action:{type:"chat_invite_user",member_id:42}};
  assert.equal(greet(state,invite,cfg),null);
  assert.match(send("invlogs"),/id42/);
  send("приветствие Привет, {имя}!");
  assert.match(greet(state,invite,cfg).message,/Привет, \[id42\|/);
  assert.equal(greet(state,{...invite,peer_id:other},cfg),null);
  for (const action of [{type:"chat_kick_user",member_id:42},{type:"chat_invite_user",member_id:-123}]) {
    assert.equal(greet(state,{...invite,action},cfg),null);
  }
  send("удалить приветствие");
  for (let id=50; id<75; id++) {
    assert.equal(greet(state,{...msg(id),action:{type:"chat_invite_user_by_link"}},cfg),null);
  }
  recordChat(state,invite,now);
  assert.equal(state.chats[peer].messages,0);
  assert.equal(state.chats[peer].invites.length,20);
  assert.doesNotMatch(send("invlogs"),/id42/);
});

test("активность, команда и предупреждения учитывают только писавших в этой беседе", () => {
  const {state,send} = fixture();
  recordChat(state,msg(20,other),now);
  recordChat(state,msg(20,20),now);
  for (let id=30; id<42; id++) recordChat(state,msg(id),now+id*60000);
  recordChat(state,msg(41),now+50*60000);
  assert.match(send("беседа"),/Сообщений — 13/);
  assert.equal(send("актив").match(/\[id\d+/g).length,10);
  assert.match(send("актив"),/1\. \[id41\|id41\] — 2/);
  assert.match(send("inactivelist"),/00:30 UTC/);
  assert.match(send("staff"),/Модератор/);
  assert.doesNotMatch(send("админы"),/id20/);
  assert.match(send("warnlist"),/id30.*2/);
  assert.doesNotMatch(send("warnlist",10,other),/id30/);
  assert.doesNotMatch(JSON.stringify(state.chats),/Не сохранять/);
});

test("история отбирает участника и беседу, журналы разделяют типы событий", () => {
  const {state,send} = fixture();
  for (const [type,command] of [["chatRole","логадм"],["ban","логбан"],["kick","логкик"],["unmute","mutelogs"]]) {
    state.audit.push({type,by:10,target:30,at:now,details:{peer}});
    assert.match(send(command),/id30/);
    assert.doesNotMatch(send(command,10,other),/id30/);
  }
  for (const [target,where,reason] of [[30,peer,"Локально"],[30,other,"Скрыто"],[31,peer,"Чужое"],[30,peer,"@all"]]) {
    state.audit.push({type:"warn",by:10,target,at:now,details:{peer:where,reason}});
  }
  const history = send("история 30",10,peer,{action:"history",target:30});
  assert.match(history,/Локально/);
  assert.doesNotMatch(history,/Скрыто|Чужое|@all/);
  assert.match(send("варны 30",10,other,{action:"warnings",target:30}),/во всех чатах NOVA — 2/);
});
