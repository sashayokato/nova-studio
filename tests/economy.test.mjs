import test from "node:test";
import assert from "node:assert/strict";
import { member } from "../netlify/lib/bot-state.mjs";
import { handleEconomy } from "../netlify/lib/bot-economy.mjs";

const start = Date.UTC(2026,0,1), hour = 3_600_000, day = 24 * hour;
const chat = 2_000_000_001, max = Number.MAX_SAFE_INTEGER;
function fixture() {
  const state = { users:{}, audit:[] }, cfg = { owners:new Set([10]) };
  const [a,b,c] = [10,20,30].map(id => member(state,id,start));
  let now = start;
  const run = (raw, user=a, request=null, peer=chat) => handleEconomy({
    state, cfg, now, m:{ from_id:user.id, peer_id:peer }, raw, request
  });
  return { state, a,b,c, run, advance:ms => { now += ms; } };
}

test("банк и благотворительность принимают целые суммы и не путают снятие с модерацией", () => {
  const {run,a,b} = fixture();
  for (const raw of ["снять роль @ник", "снять варн", "снять предупреждение", "снять бан", "ежедневно", "топливо"]) {
    assert.equal(run(raw), null);
  }
  for (const arg of ["−10","0","100.5","2e1","1руб","3ккк","101","9007199254740993"]) run("положить " + arg);
  assert.equal(a.coins,100);
  assert.equal(run("положить 70").menu,"money");
  run("снять 71");
  assert.deepEqual([a.bank,a.coins],[70,30]);
  run("снять 40");
  run("благо 25");
  run("благо 30",b);
  run("благо 46");
  assert.deepEqual([a.bank,a.coins,a.donated],[30,45,25]);
  assert.match(run("топблаго").message,/1\. ID 20 — 30/);
  assert.match(run("банк").message,/На счёте — 30/);
  a.bank = max;
  run("положить 1");
  assert.deepEqual([a.bank,a.coins],[max,45]);
  a.coins = max;
  run("снять 1");
  assert.deepEqual([a.bank,a.coins],[max,max]);
});

test("подарок одноразовый, тарифы виртуальные, вклад VIP закрывается и после истечения срока", () => {
  const {run,a,advance} = fixture();
  assert.match(run("магазин").message,/без вывода/);
  run("промо"); run("промо");
  assert.equal(a.coins,1_000_100);
  run("открытьдепозит 1000");
  assert.equal(a.deposit,undefined);
  run("buyvip 13");
  run("buyvip");
  assert.equal(a.coins,900_100);
  assert.equal(a.vipUntil,start + 30 * day);
  run("открытьдепозит 100к"); run("открытьдепозит 50");
  assert.equal(a.coins,800_100);
  advance(40 * day);
  run("закрытьдепозит"); run("закрытьдепозит");
  assert.equal(a.coins,930_100);
  assert.equal(a.deposit,undefined);
});

test("досрочная отмена VIP с подтверждением останавливает проценты и не сжигает вклад", () => {
  const {run,a,advance} = fixture();
  run("промо"); run("buyvip 2"); run("открытьдепозит 1k");
  advance(2 * day - 1);
  assert.match(run("снятьвип").message,/снятьвип да/);
  assert.equal(a.vipUntil,start + 60 * day);
  run("снятьвип да");
  advance(30 * day);
  run("закрытьдепозит");
  assert.equal(a.coins,800_110);
  a.coins = max;
  a.vipUntil = start + 80 * day;
  run("открытьдепозит " + max);
  assert.equal(a.deposit,undefined);
  run("открытьдепозит 1000");
  a.coins = max;
  run("закрытьдепозит");
  assert.equal(a.coins,max);
  assert.equal(a.deposit.principal,1000);
});

test("бизнес расходует продукты за полные часы и не позволяет дважды получить выручку", () => {
  const {run,a,advance} = fixture();
  a.coins = 400_000_000;
  run("купитьбиз 2");
  assert.deepEqual([a.coins,a.businesses],[100_000_000,2]);
  advance(8 * hour);
  run("ппрод 49"); run("ппрод 5");
  assert.equal(a.bizStock,5);
  advance(hour - 1);
  run("снятьбиз");
  assert.equal(a.coins,99_995_000);
  advance(1);
  assert.equal(run("бизнес").menu,"business");
  assert.deepEqual([a.bizCash,a.bizTax,a.bizStock],[10_000,1000,3]);
  run("снятьбиз");
  assert.equal(a.coins,99_995_000);
  advance(2 * day);
  run("налог"); run("налог");
  assert.deepEqual([a.bizCash,a.bizTax,a.bizStock],[22_500,0,0]);
  run("снятьбиз"); run("снятьбиз");
  assert.equal(a.coins,100_017_500);
  run("ппрод"); run("ппрод");
  assert.equal(a.bizStock,48);
  run("продатьбиз 3"); run("продатьбиз 2");
  assert.deepEqual([a.coins,a.businesses],[299_969_500,0]);
  advance(day);
  run("бизнес");
  assert.equal(a.bizStock,48);
  a.coins = max;
  a.businesses = 1;
  run("продатьбиз");
  assert.deepEqual([a.coins,a.businesses],[max,1]);
});

test("дуэль требует согласие в том же чате, проверяет остаток повторно и проводится один раз", () => {
  const {run,a,b,c,advance} = fixture();
  const invite = () => run("дуэль @иван 50",a,{action:"duel",target:b.id,value:"50"});
  invite();
  run("дуэль принять",a);
  run("дуэль принять",c);
  run("отмена дуэли",c);
  run("дуэль принять",b,null,chat+1);
  assert.deepEqual([a.coins,b.coins],[100,100]);
  run("дуэль принять",b);
  run("дуэль принять",b);
  assert.deepEqual([a.coins,b.coins].sort((x,y)=>x-y),[50,150]);
  a.coins = b.coins = 100;
  invite(); run("положить 75"); run("дуэль принять",b);
  assert.deepEqual([a.coins,b.coins],[25,100]);
  run("снять 75");
  invite(); run("отмена дуэли",b); run("дуэль принять",b);
  invite(); advance(120_000); run("дуэль принять",b);
  assert.deepEqual([a.coins,b.coins],[100,100]);
  assert.match(run("дуэль 100",a,{action:"duel",target:b.id,value:"100"},a.id).message,/беседе/);
});

test("дуэль бизнесов не переносит запасы и не ускоряет производство победителя", () => {
  const {run,a,b,advance} = fixture();
  for (const u of [a,b]) {
    u.coins = 500_000_000;
    run("купитьбиз 2",u); run("ппрод 3",u);
  }
  advance(hour);
  run("дуэльбиз @иван",a,{action:"bizduel",target:b.id,value:""});
  run("дуэльбиз принять",b);
  assert.deepEqual([a.businesses,b.businesses].sort(),[1,3]);
  for (const u of [a,b]) assert.deepEqual([u.bizStock,u.bizCash,u.bizTax],[1,10_000,1000]);
});

test("рулетка соблюдает ставку, а рулетка бизнесов соблюдает список владельца", () => {
  const {run,a,b} = fixture();
  run("рулетка 101"); run("рулетка 50 другое");
  assert.equal(a.coins,100);
  assert.equal(run("рулетка 10 черное").menu,"games");
  assert.ok([90,110].includes(a.coins));
  b.coins = 600_000_000;
  run("доступбиз 20 да",b); run("рулеткабиз",b);
  assert.equal(b.coins,600_000_000);
  run("доступбиз @игрок да",a,{action:"bizaccess",target:20,value:"да"});
  run("рулеткабиз",b);
  assert.equal(b.coins,350_000_000);
  assert.ok([1,2,3].includes(b.businesses));
  run("доступбиз 20 нет"); run("рулеткабиз",b);
  assert.equal(b.coins,350_000_000);
  assert.match(run("игровые команды").message,/18 шансов из 37/);
});

test("аукцион резервирует цену, возвращает перебитую ставку и выдаёт лот один раз", () => {
  const {run,a,b,state,advance} = fixture();
  a.coins = b.coins = 200_000_000;
  run("ставка 99кк");
  assert.equal(state.bizAuction,undefined);
  run("ставка 100кк"); run("ставка 101kk");
  assert.equal(a.coins,99_000_000);
  advance(hour - 1);
  run("ставка 101кк",b);
  assert.equal(b.coins,200_000_000);
  run("ставка 110кк",b);
  assert.deepEqual([a.coins,b.coins],[200_000_000,90_000_000]);
  assert.match(run("топ").message,/ID 20 — 200000000/);
  advance(1);
  run("аукцион"); run("аукцион");
  assert.equal(state.bizAuction,undefined);
  assert.equal(b.businesses,1);
  assert.equal(b.coins,90_000_000);
  assert.match(run("топ").message,/ID 20 — 190000000/);
});

test("рейтинг капитала сортирует большие суммы точно и не сохраняет BigInt в состоянии", () => {
  const {run,a,b,state} = fixture();
  a.coins = b.coins = max;
  a.bank = 1; b.bank = 2;
  assert.match(run("топ").message,/1\. ID 20 — 9007199254740993/);
  assert.doesNotThrow(() => JSON.stringify(state));
});
