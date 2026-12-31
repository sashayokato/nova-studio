import test from "node:test";
import assert from "node:assert/strict";
import { handleAccess, linked } from "../netlify/lib/bot-access.mjs";
import { chatRole, config, member, roles } from "../netlify/lib/bot-state.mjs";
import { getNick, setNick } from "../netlify/lib/bot-team.mjs";

const first = 2_000_000_011, second = first + 1, outside = first + 2;
const owner = 10, senior = 20, junior = 30, other = 40;
const req = (action,target,value="") => ({ action,target,value,who:"id" + target });
function fixture() {
  const cfg = { owners:new Set([owner]) };
  const state = { users:{}, audit:[], chats:{ [first]:{}, [second]:{}, [outside]:{} } };
  for (const id of [owner,senior,junior,other]) member(state,id,1000);
  const role = (id,peer=first) => chatRole(state,peer,id,cfg);
  function run(from_id, input, peer_id=first) {
    const request = typeof input === "string" ? null : input;
    return handleAccess({ state,cfg,now:1000,m:{from_id,peer_id},raw:request?.action ?? input,request });
  }
  const connect = () => {
    run(owner,"server север");
    run(owner,"server север",second);
    run(owner,"server юг",outside);
  };
  return { cfg,state,role,run,connect };
}

test("местная роль не снижает общую и не даёт прав за пределами беседы", () => {
  const {cfg,state,run,role} = fixture();
  assert.equal(run(owner,"меню"),null);
  assert.match(run(owner,req("addmoder",junior),owner).message,/бесед/);
  state.users[senior].role = "Администратор";
  assert.equal(run(senior,req("addsenmoder",junior)).menu,"moderation");
  assert.equal(role(junior),"Старший модератор");
  assert.equal(role(junior,second),"Пользователь");
  assert.equal(state.users[junior].role,"Пользователь");
  run(junior,req("addmoder",other),second);
  assert.equal(role(other,second),"Пользователь");
  state.users[junior].role = "Главный администратор";
  assert.equal(role(junior),"Главный администратор");
  run(senior,req("removerole",junior));
  assert.equal(state.chats[first].roles[junior],"Старший модератор");
  run(owner,req("removerole",junior));
  assert.equal(state.chats[first].roles[junior],undefined);
  assert.equal(role(junior),"Главный администратор");
  cfg.owners.clear();
  run(senior,req("addmoder",other));
  assert.equal(role(other),"Пользователь");
});

test("aban временно ограничивает права только здесь, защищает старших и сохраняет исходную роль", () => {
  const {state,run,role} = fixture();
  state.users[senior].role = "Главный администратор";
  state.users[junior].role = "Старший модератор";
  state.users[other].role = "Администратор";
  run(junior,req("aban",other));
  run(senior,req("aban",owner));
  assert.equal(role(other),"Администратор");
  assert.equal(role(owner),"Владелец");
  run(senior,req("aban",junior));
  assert.equal(role(junior),"Пользователь");
  assert.equal(role(junior,second),"Старший модератор");
  run(junior,req("aban",junior,"снять"));
  assert.equal(role(junior),"Пользователь");
  run(senior,req("aban",junior,"снять"));
  assert.equal(role(junior),"Старший модератор");
  run(owner,req("addzsa",other));
  run(owner,req("aban",other));
  assert.equal(role(other),"Зам. спец. администратора");
  assert.equal(state.audit.filter(x=>x.type==="aban").length,2);
});

test("server требует полномочий в каждой подключаемой беседе, ограничивает размер и сохраняет роли при отвязке", () => {
  const {state,run} = fixture();
  assert.match(run(junior,"server").message,/не привязана/);
  run(owner,"server север",second);
  state.chats[first].roles = { [senior]:"Специальный администратор" };
  run(senior,"server север");
  assert.deepEqual(linked(state,first),[]);
  run(owner,"server @все");
  assert.equal(state.chats[first].server,undefined);
  run(owner,"server север");
  for (let i=2;i<=10;i++) {
    state.chats[first+i] = {};
    run(owner,"server север",first+i);
  }
  assert.equal(linked(state,first).length,10);
  assert.equal(state.chats[first+10].server,undefined);
  run(owner,"server отвязать");
  assert.deepEqual(linked(state,first),[]);
  assert.equal(state.chats[first].roles[senior],"Специальный администратор");
  assert.equal(linked(state,second).length,9);
});

test("gsrole изменяет связанные беседы целиком, не повышает до своего уровня и не меняет общие роли", () => {
  const {state,run,role,connect} = fixture();
  connect();
  const assign = req("gsrole",junior,"Модератор");
  state.chats[first].roles = { [senior]:"Старший администратор" };
  run(senior,assign);
  assert.equal(role(junior),"Пользователь");
  state.chats[second].roles = { [senior]:"Старший администратор", [junior]:"Старший администратор" };
  run(senior,assign);
  assert.equal(role(junior),"Пользователь");
  delete state.chats[second].roles[junior];
  run(senior,req("gsrole",junior,"Старший администратор"));
  run(owner,req("gsrole",junior,"Владелец"));
  assert.equal(role(junior),"Пользователь");
  run(senior,assign);
  for (const peer of [first,second]) assert.equal(role(junior,peer),"Модератор");
  assert.equal(role(junior,outside),"Пользователь");
  assert.equal(state.users[junior].role,"Пользователь");
  run(senior,req("gsrrole",junior));
  for (const peer of [first,second]) assert.equal(role(junior,peer),"Пользователь");
});

test("gssnick проверяет конфликт во второй беседе до любых изменений профиля и истории", () => {
  const {state,run,connect} = fixture();
  connect();
  setNick(state,second,other,"Шторм",owner,1000);
  const before = structuredClone(state.teams);
  run(owner,req("gssnick",junior,"шторм"));
  assert.deepEqual(state.teams,before);
  run(owner,req("gssnick",junior,"@all"));
  assert.deepEqual(state.teams,before);
  run(owner,req("gssnick",junior,"Нова"));
  for (const peer of [first,second]) assert.equal(getNick(state,peer,junior),"Нова");
  assert.equal(getNick(state,outside,junior),"");
  run(owner,req("gsrnick",junior));
  for (const peer of [first,second]) assert.equal(getNick(state,peer,junior),"");
  assert.equal(getNick(state,second,other),"Шторм");
});

test("srroleall требует «да» от уполномоченного и сохраняет равные, старшие, общие и чужие роли", () => {
  const {state,run,role,connect} = fixture();
  connect();
  state.users[junior].role = "Помощник";
  state.users[other].role = "Создатель";
  for (const room of Object.values(state.chats)) {
    room.roles = { [senior]:"Специальный администратор", [junior]:"Модератор",
      [other]:"Модератор", [owner]:"Помощник", 50:"Специальный администратор" };
  }
  const before = structuredClone(state.chats);
  assert.match(run(senior,"srroleall").message,/srroleall да/);
  run(senior,"srroleall нет");
  run(junior,"srroleall да");
  assert.deepEqual(state.chats,before);
  run(senior,"srroleall да");
  for (const peer of [first,second]) {
    delete before[peer].roles[junior];
    assert.equal(role(junior,peer),"Помощник");
  }
  assert.deepEqual(state.chats,before);
  assert.deepEqual(state.audit.filter(x=>x.type==="srroleall").map(x=>x.details.peer),[first,second]);
});


test("configured NOVA VK owner ID always resolves to owner in every chat", () => {
  const cfg = { owners: new Set([owner, 1109325000]) };
  const state = { users: { [1109325000]: { id: 1109325000, role: "Пользователь" } }, chats: {
    [first]: { roles: { [1109325000]: "Пользователь" }, suspended: { [1109325000]: true } },
    [second]: { roles: { [1109325000]: "Помощник" } }, [outside]: {}
  } };
  for (const peer of [first, second, outside]) assert.equal(chatRole(state, peer, 1109325000, cfg), "Владелец");
});


test("permanent NOVA VK owner keeps full chat access with no configured owner list or local suspension", () => {
  const cfg = config(key => key === "VK_GROUP_ID" ? "123" : "");
  assert.equal(cfg.owners.size, 0);
  const id = 1109325000;
  const state = { users: { [id]: { id, role: "Пользователь" } }, audit: [], chats: {
    [first]: { roles: { [id]: "Пользователь" }, suspended: { [id]: true } },
    [second]: {}, [outside]: {}
  } };
  assert.equal(cfg.owners.has(id), true);
  assert.equal(chatRole(state, first, id, cfg), roles.at(-1));
  const result = handleAccess({ state, cfg, now: 1000, m: { from_id: id, peer_id: first }, raw: "server север" });
  assert.match(result.message, /сервер/i);
  assert.equal(state.chats[first].server, "север");
});
