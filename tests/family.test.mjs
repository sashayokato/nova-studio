import test from "node:test";
import assert from "node:assert/strict";
import { handleFamily } from "../netlify/lib/bot-family.mjs";

const minute = 60_000, day = 1440*minute;
function fixture() {
  const state = {};
  let now = Date.UTC(2026,0,1);
  const send = (id, text, request) => {
    const m = {from_id:id, peer_id:2_000_000_001, reply_message:{from_id:request?.target}};
    const result = handleFamily({state,m,raw:text.toLowerCase().replace(/ё/g,"е"),text,request,now});
    assert.equal(result.menu,"family");
    return result.message;
  };
  const invite = (leader,target) => send(leader,"семья пригласить",{action:"famInvite",target});
  const rank = (leader,target,value) => send(leader,"семья ранг "+value,{action:"famRank",target,value});
  const kick = (leader,target) => send(leader,"семья выгнать",{action:"famKick",target});
  return {state,send,invite,rank,kick,advance:ms=>{ now += ms; }};
}

test("названия семей уникальны даже при смене регистра, нет ссылок и массовых упоминаний", () => {
  const {send,state} = fixture();
  assert.equal(handleFamily({raw:"баланс"}),null);
  for (const name of ["@all","[id9|Иван]","vk.ru/page","x".repeat(31),"принять"]) {
    send(1,"семья создать "+name);
    assert.deepEqual(state.families.teams,{});
  }
  send(1,"семья создать Белый Лёд");
  send(2,"семья создать белый лед");
  assert.deepEqual(Object.keys(state.families.teams),["1"]);
  assert.match(send(2,"семья топ"),/Белый Лёд/);
  assert.match(send(2,"семья помощь"),/семья пригласить/);
});

test("приглашение живёт сутки, требует согласия и не подменяется другим главой", () => {
  const {send,invite,state,advance} = fixture();
  send(1,"семья создать Север");
  send(2,"семья создать Юг");
  invite(1,3);
  assert.doesNotMatch(send(1,"семья"),/id3/);
  advance(day);
  send(3,"семья принять");
  assert.doesNotMatch(send(1,"семья"),/id3/);
  invite(1,3);
  invite(2,3);
  assert.match(send(3,"семья"),/Север/);
  send(3,"семья принять");
  invite(2,3);
  send(3,"семья принять");
  send(3,"семья создать Новая");
  assert.equal(state.families.teams[1].members[3],1);
  assert.equal(state.families.teams[2].members[3],undefined);
  assert.equal(state.families.teams[3],undefined);
  send(3,"семья выйти");
  invite(2,3);
  send(3,"семья отказаться");
  send(3,"семья принять");
  assert.doesNotMatch(send(2,"семья"),/id3/);
});

test("только глава может назначать ранги, исключать или распускать семью", () => {
  const {send,invite,rank,kick,state} = fixture();
  send(1,"семья создать Север");
  invite(1,2);
  send(2,"семья принять");
  send(1,"семья ранги 3 Старший Боец");
  rank(1,2,"3");
  for (const invalid of ["5","0","1.5"]) rank(1,2,invalid);
  send(2,"семья ранги 3 Замена");
  send(1,"семья ранги 3 @all");
  assert.match(send(1,"семья ранги"),/Старший Боец/);
  assert.match(send(2,"семья"),/id2.*Старший Боец/);
  invite(2,3);
  send(3,"семья принять");
  kick(2,1);
  kick(1,1);
  send(1,"семья удалить");
  send(2,"семья удалить да");
  assert.deepEqual(state.families.teams[1].members,{1:5,2:3});
  kick(1,2);
  assert.doesNotMatch(send(1,"семья"),/id2/);
  invite(1,3);
  send(1,"семья удалить да");
  send(1,"семья создать Восток");
  send(3,"семья принять");
  assert.doesNotMatch(send(1,"семья"),/id3/);
});

test("война начинается только после согласия второго главы, рейтинг сохраняет сумму и сутки отдыха", () => {
  const {send,invite,advance,state} = fixture();
  send(1,"семья создать Север");
  send(2,"семья создать Юг");
  invite(2,3);
  send(3,"семья принять");
  const {teams,wars} = state.families;
  const scores = () => Object.values(teams).map(t=>t.rating).sort((a,b)=>a-b);
  send(1,"война Юг");
  send(1,"война принять");
  send(3,"война принять");
  assert.deepEqual(scores(),[100,100]);
  advance(15*minute);
  send(2,"война принять");
  assert.deepEqual(scores(),[100,100]);
  send(1,"война Юг");
  send(2,"война отклонить");
  assert.deepEqual(wars,{});
  advance(15*minute);
  send(1,"война Юг");
  assert.match(send(2,"война"),/Север/);
  send(2,"война принять");
  assert.deepEqual(scores(),[90,110]);
  assert.match(send(3,"семья топ"),/1\. .*110/);
  send(2,"война Север");
  assert.deepEqual(wars,{});
  advance(day);
  send(2,"война Север");
  assert.equal(wars[2].to,1);
  send(1,"семья удалить да");
  assert.deepEqual(wars,{});
});
