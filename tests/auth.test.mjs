import test from "node:test";
import assert from "node:assert/strict";
import { issueLogin, exchangeLogin, sessionOwner, signOut } from "../netlify/lib/bot-auth.mjs";
import { createStore } from "./store.mjs";

const now = Date.UTC(2026,0,1), actor = 110, other = 120;
const fixture = () => ({ store:createStore(), cfg:{ group:500, owners:new Set([actor,other]) } });
const pair = login => login.cookie.split(";")[0];
const request = value => new Request("https://example.test/admin", { headers:{ cookie:value } });
const browser = login => request("other=1; " + pair(login) + "; pref=2");
async function login(store, cfg, id=actor) {
  const { code } = await issueLogin(store,cfg,id,now);
  return exchangeLogin(store,cfg,code,now);
}

test("код выдаётся только владельцу текущего сообщества и действует ровно пять минут", async () => {
  const {store,cfg} = fixture();
  for (const id of [0, -1, "0110", "110а", 42, Number.MAX_SAFE_INTEGER+1]) {
    assert.equal(await issueLogin(store,cfg,id,now),null);
  }
  assert.equal(await issueLogin(store,{...cfg,group:0},actor,now),null);
  assert.equal((await store.list()).blobs.length,0);
  const {code} = await issueLogin(store,cfg,actor,now);
  assert.match(code,/^[A-Za-z0-9_-]{43}$/);
  assert.equal(await exchangeLogin(store,cfg,code,now+300_000),null);
  const fresh = await issueLogin(store,cfg,actor,now+300_000);
  assert.equal((await exchangeLogin(store,cfg,fresh.code,now+599_999)).actor,actor);
});

test("повторная выдача отменяет только прежний код, некорректный ввод не расходует новый", async () => {
  const {store,cfg} = fixture();
  const active = await login(store,cfg);
  const old = await issueLogin(store,cfg,actor,now);
  const {code} = await issueLogin(store,cfg,actor,now);
  assert.notEqual(code,old.code);
  const forged = (code[0] === "A" ? "B" : "A") + code.slice(1);
  for (const bad of [old.code, forged, null, [code], {}, "", code + "=", code + " ", code.slice(1), code.repeat(100)]) {
    assert.equal(await exchangeLogin(store,cfg,bad,now),null);
  }
  assert.equal(await sessionOwner(store,cfg,browser(active),now),actor);
  const fresh = await exchangeLogin(store,cfg,code,now);
  assert.equal(await sessionOwner(store,cfg,browser(active),now),null);
  assert.equal(await sessionOwner(store,cfg,browser(fresh),now),actor);
  assert.equal((await store.list()).blobs.length,2);
});

test("однократный обмен выдерживает параллельные запросы и хранит только хеши", async () => {
  const {store,cfg} = fixture();
  const {code} = await issueLogin(store,cfg,actor,now);
  const rows = async () => Promise.all((await store.list()).blobs.map(async ({key}) => [key,await store.get(key)]));
  const before = await rows();
  assert.match(before[0][1].hash,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(before).includes(code));
  const results = await Promise.all(Array.from({length:10},()=>exchangeLogin(store,cfg,code,now)));
  assert.equal(results.filter(Boolean).length,1);
  const result = results.find(Boolean);
  assert.equal(result.actor,actor);
  assert.match(result.cookie,/^__Host-nova-session=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict$/);
  const token = pair(result).split("=")[1];
  assert.notEqual(token,code);
  const after = await rows();
  assert.equal(after.length,2);
  assert.ok(!JSON.stringify(after).includes(token));
  assert.ok(!JSON.stringify(after).includes(code));
  assert.equal(await exchangeLogin(store,cfg,code,now),null);
  assert.equal(await exchangeLogin(store,cfg,token,now),null);
  assert.equal(await sessionOwner(store,cfg,request("__Host-nova-session="+code),now),null);
});

test("владелец и сообщество проверяются заново при каждом входе и запросе", async () => {
  const {store,cfg} = fixture();
  const active = await login(store,cfg);
  const independent = await login(store,cfg,other);
  const {code} = await issueLogin(store,cfg,actor,now);
  const different = {...cfg,group:501};
  assert.equal(await exchangeLogin(store,different,code,now),null);
  assert.equal(await sessionOwner(store,different,browser(active),now),null);
  await signOut(store,different,browser(active),now);
  assert.equal(await sessionOwner(store,cfg,browser(active),now),actor);
  cfg.owners.delete(actor);
  assert.equal(await exchangeLogin(store,cfg,code,now),null);
  assert.equal(await sessionOwner(store,cfg,browser(active),now),null);
  assert.equal(await sessionOwner(store,cfg,browser(independent),now),other);
});

test("срок сеанса фиксирован, поддельные и дублирующиеся cookie не дают доступа", async () => {
  const {store,cfg} = fixture();
  const active = await login(store,cfg);
  const value = pair(active);
  for (const bad of ["", "prefix"+value, value+"x", value+"; "+value, value.replace("=", "=!")]) {
    assert.equal(await sessionOwner(store,cfg,request(bad),now),null);
  }
  assert.equal(await sessionOwner(store,cfg,browser(active),now + 3_599_999),actor);
  assert.equal(await sessionOwner(store,cfg,browser(active),now + 3_600_000),null);
});

test("выход аннулирует серверный сеанс и безопасно повторяется", async () => {
  const {store,cfg} = fixture();
  const active = await login(store,cfg);
  const logout = await signOut(store,cfg,browser(active),now);
  assert.match(logout,/^__Host-nova-session=; Path=\/; Max-Age=0; HttpOnly; Secure; SameSite=Strict$/);
  assert.equal(await sessionOwner(store,cfg,browser(active),now),null);
  assert.equal(await signOut(store,cfg,browser(active),now),logout);
});

test("старый запрос выхода не удаляет параллельно открытый сеанс", async () => {
  const {store,cfg} = fixture();
  const old = await login(store,cfg);
  let replacement;
  const concurrent = { ...store, async setJSON(...args) {
    replacement = await login(store,cfg);
    return store.setJSON(...args);
  }};
  await signOut(concurrent,cfg,browser(old),now);
  assert.equal(await sessionOwner(store,cfg,browser(old),now),null);
  assert.equal(await sessionOwner(store,cfg,browser(replacement),now),actor);
});

test("задержавшийся обмен не замещает более свежий вход", async () => {
  const {store,cfg} = fixture();
  const {code} = await issueLogin(store,cfg,actor,now);
  let replacement;
  const concurrent = { ...store, async setJSON(...args) {
    if (args[0].endsWith("/session")) replacement = await login(store,cfg);
    return store.setJSON(...args);
  }};
  assert.equal(await exchangeLogin(concurrent,cfg,code,now),null);
  assert.equal(await sessionOwner(store,cfg,browser(replacement),now),actor);
});
