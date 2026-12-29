import test from "node:test";
import assert from "node:assert/strict";
import { getNick, getNickIds, handleTeam, setNick } from "../netlify/lib/bot-team.mjs";

const chat = 2_000_000_012, other = chat + 1;
const owner = 1, admin = 2, mod = 3, user = 4;
const req = (action, target, value = "") => ({ action, target, value });
function fixture() {
  const cfg = { owners: new Set([owner]) };
  const state = { users: {}, chats: { [chat]: {
    counts: { 1: 1, 2: 1, 3: 1, 4: 2 },
    roles: { [admin]: "Администратор", [mod]: "Модератор" }
  } } };
  function run(from_id, input, peer_id = chat) {
    const text = typeof input === "string" ? input : input.action;
    return handleTeam({ state, m: { from_id, peer_id }, raw: text.toLowerCase().replace(/ё/g,"е"), text,
      request: typeof input === "string" ? null : input, cfg, now: 123 });
  }
  return { state, run, msg: (...args) => run(...args).message };
}

test("team commands stay inside their chat and never take over unrelated commands", () => {
  const { state, run, msg } = fixture();
  assert.equal(run(user, "баланс"), null);
  assert.equal(run(user, req("grant", 7, "30")), null);
  assert.match(msg(owner, "организация Север", 42), /только в беседе/);
  assert.match(msg(mod, "организация Север"), /Администратор/);
  assert.equal(state.teams, undefined);
  assert.equal(run(user, "управление составом").menu, "team");
  assert.equal(run(user, "как отчитаться").menu, "reports");
  assert.match(msg(admin, "организация Север"), /Север/);
  assert.doesNotMatch(msg(user, "организация", other), /Север/);
  assert.match(msg(admin, req("enlist", user), other), /Администратор/);
  assert.match(msg(owner, req("enlist", owner, "Капитан")), /Капитан/);
  assert.match(msg(admin, req("dismiss", owner)), /ниже/);
  assert.match(msg(admin, req("enlist", admin)), /ниже/);
  assert.match(msg(owner, "карточка"), /Капитан/);
  assert.match(msg(owner, "мой ранг", other), /нет в составе/);
  state.chats[chat].suspended = { [admin]: true };
  assert.match(msg(admin, req("enlist", user)), /Администратор/);
});

test("game ranks are bounded and confer no rights", () => {
  const { state, msg } = fixture();
  msg(admin, req("enlist", user, "Вега"));
  assert.match(msg(admin, req("demote", user)), /не изменён/);
  assert.match(msg(admin, req("promote", user)), /ранг 2/);
  assert.match(msg(admin, req("rank", user, "10")), /ранг 10/);
  assert.match(msg(admin, req("promote", user)), /не изменён/);
  for (const n of ["-1", "3.7", "11", "1e1"]) assert.match(msg(admin, req("rank", user, n)), /не изменён/);
  assert.match(msg(user, "состав"), /Ранг 10 · Вега/);
  assert.match(msg(user, req("enlist", 5)), /Администратор/);
  assert.match(msg(user, req("nick", 5, "Антон")), /Модератор/);
  assert.equal(state.users[user], undefined);
  msg(admin, req("dismiss", user));
  assert.equal(getNick(state, chat, user), "Вега");
  assert.match(msg(user, "карточка"), /нет в составе/);
});

test("nicknames work without membership, respect hierarchy and stay scoped", () => {
  const { state, msg } = fixture();
  assert.match(msg(mod, req("nick", admin, "Босс")), /ниже/);
  assert.match(msg(mod, req("nick", user, "Алёна Север")), /Алёна Север/);
  assert.match(msg(mod, req("nick", 6, "алена север")), /свободный/);
  assert.equal(getNick(state, other, user), "");
  assert.deepEqual(getNickIds(state, chat), [user]);
  assert.match(msg(user, "getacc Алена Север"), /id4/);
  assert.match(msg(user, "getbynick сев"), /id4/);
  assert.doesNotMatch(msg(user, "getacc Север"), /id4/);
  assert.match(msg(user, "nonick"), /id3/);
  assert.doesNotMatch(msg(user, "nonick"), /id4/);
  assert.match(msg(user, "мой ник"), /Алёна/);
  assert.match(msg(user, req("getnick", user)), /Алёна/);
  msg(mod, req("removenick", user));
  assert.match(msg(mod, req("nickhistory", user)), /Алёна Север → без ника/);
  assert.equal(getNick(state, chat, user), "");
  for (const n of ["[id1|Admin]", "@all", "＠online", "*все", "https://example.test", " ", "я".repeat(33)]) {
    assert.equal(setNick(state, chat, user, n, mod, 4), false);
  }
  assert.equal(setNick(state, 42, user, "Ник", owner, 4), false);
  for (const uid of [owner, user]) assert.equal(setNick(state, chat, uid, "Игрок " + uid, owner, 4), true);
  msg(mod, "rnickall да");
  msg(admin, "rnickall");
  assert.deepEqual(getNickIds(state, chat), [owner, user]);
  msg(admin, "rnickall да");
  assert.deepEqual(getNickIds(state, chat), [owner]);
});

test("reports and complaints have distinct statuses, protected access and one decision", () => {
  const { state, msg } = fixture();
  assert.match(msg(user, "отчёт Победа"), /только участники/);
  msg(admin, req("enlist", user));
  assert.match(msg(user, "отчёт Победа @all [id1|Маша]"), /№1/);
  assert.match(msg(user, req("complain", admin, "Спам")), /№2/);
  assert.match(msg(user, "отчет Задание"), /№3/);
  assert.doesNotMatch(msg(user, "мои отчёты"), /№2/);
  assert.doesNotMatch(msg(user, "мои жалобы"), /№1/);
  assert.doesNotMatch(msg(admin, "жалобы"), /№3/);
  assert.doesNotMatch(msg(mod, "отчёты"), /№1|Победа/);
  assert.doesNotMatch(msg(mod, "показать отчёт 1"), /Победа/);
  assert.doesNotMatch(msg(owner, "показать отчёт 1", other), /Победа/);
  assert.match(msg(admin, "показать отчёт 1"), /Победа/);
  assert.doesNotMatch(msg(admin, "показать отчёт 1"), /@|\[|\]/);
  assert.match(msg(admin, "показать жалобу 2"), /Спам/);
  assert.match(msg(mod, "принять отчёт 1"), /Администратор/);
  assert.match(msg(admin, "закрыть жалобу 2"), /другой администратор/);
  assert.match(msg(admin, "принять отчёт 1"), /принят/);
  assert.match(msg(admin, "отклонить отчёт 1"), /принят/);
  assert.match(msg(admin, "отклонить отчёт 3"), /отклонён/);
  assert.match(msg(owner, "закрыть жалобу 2"), /закрыта/);
  assert.equal(state.teams[chat].reports.length, 3);
});

test("queues, history and displays are bounded, numbers never repeat", () => {
  const { state, msg } = fixture();
  msg(admin, req("enlist", user));
  msg(user, "отчёт Не проверен");
  for (let n = 2; n <= 155; n++) {
    assert.match(msg(user, "отчёт Сделано"), new RegExp("№" + n + " "));
    msg(admin, "принять отчёт " + n);
    setNick(state, chat, user, "Ник " + n, owner, n);
  }
  assert.equal(state.teams[chat].reports.length, 100);
  assert.equal(state.teams[chat].history.length, 150);
  assert.match(msg(user, "показать отчёт 1"), /Не проверен/);
  assert.match(msg(user, "мои отчёты"), /мои отчёты 2/);
  assert.doesNotMatch(msg(user, "мои отчёты 2"), /№1 ·/);
  for (let n = 5; n < 36; n++) msg(owner, req("enlist", n, "Игрок " + n));
  assert.match(msg(user, "состав 2"), /состав 3/);
  for (const input of ["состав", "отчёты", "nlist", "getbynick игрок"]) assert.ok(msg(admin, input).length < 2000);
});
