import { randomInt } from "node:crypto";
import { audit, isId, member } from "./bot-state.mjs";

// All assets are game counters. This module runs inside the existing receipt transaction.
const HOUR = 3_600_000, DAY = 24 * HOUR, KK = 1_000_000;
const BUY = 150 * KK, SELL = 100 * KK, SPIN = 250 * KK, VIP = 100_000;
const STOCK = 1_000, GROSS = 5_000, MAX_BIZ = 1_000_000;
const MAX = Number.MAX_SAFE_INTEGER;
const reply = (message, menu = "money") => ({ message, menu });
const business = message => reply(message, "business");
const games = message => reply(message, "games");
const insufficient = "Недостаточно NOVA Coins в кошельке.";
const limit = "Достигнут лимит. Операция не выполнена.";
const valid = n => Number.isSafeInteger(n) && n >= 0;
const fits = (balance, amount) => valid(balance) && valid(amount) && balance <= MAX - amount;
const tag = id => `[id${id}|id${id}]`;
const utc = ms => new Date(ms).toISOString().slice(0,16).replace("T", " ") + " UTC";

function amount(input) {
  const match = /^([1-9]\d{0,15})([кk]{0,2})$/u.exec(String(input ?? "").trim());
  if (!match) return 0;
  const value = Number(match[1]) * 1000 ** match[2].length;
  return valid(value) ? value : 0;
}

function interest(deposit, now) {
  const days = Math.max(0, Math.min(30, Math.floor((Math.min(now, deposit.until) - deposit.start) / DAY)));
  return Number(BigInt(deposit.principal) * BigInt(days) / 100n);
}

// Production advances on demand, in whole hours, and never needs a timer per player.
function produce(user, now) {
  const count = user.businesses ?? 0, stock = user.bizStock ?? 0;
  if (!count || !stock) return;
  const hours = Math.floor((now - user.bizSince) / HOUR);
  if (!(hours > 0)) return;
  const units = Math.min(stock, count * hours, Math.floor((MAX - (user.bizCash ?? 0)) / GROSS));
  if (!units) return;
  user.bizCash = (user.bizCash ?? 0) + units * GROSS;
  user.bizTax = (user.bizTax ?? 0) + units * (GROSS / 10);
  user.bizStock -= units;
  user.bizSince += hours * HOUR;
}

function changeBusinesses(user, delta, now) {
  produce(user, now);
  user.businesses = (user.businesses ?? 0) + delta;
  // An acquired business cannot earn retroactively. Unused supplies stay with their owner.
  user.bizSince = now;
}

function fitsBusinesses(state, user, extra) {
  const reserved = state.bizAuction?.bidder === user.id ? 1 : 0;
  return (user.businesses ?? 0) + extra + reserved <= MAX_BIZ;
}

function settleAuction(state, now) {
  const lot = state.bizAuction;
  if (!lot || now < lot.ends) return;
  const winner = state.users[lot.bidder];
  // A bid reserves both the price and one business slot until the lot closes.
  changeBusinesses(winner, 1, lot.ends);
  state.lastBizAuction = { winner: winner.id, price: lot.price };
  delete state.bizAuction;
  audit(state, "auction_won", winner.id, winner.id, { amount: lot.price }, now);
}

function auction(state, user, cmd, arg, now) {
  const lot = state.bizAuction;
  const min = lot ? lot.price + KK : SELL;
  const rules = "Один бизнес на весь сервер. Первая ставка от 100кк открывает торги на час. Шаг от 1кк. Если тебя перебьют, монеты вернутся.";
  if (cmd === "аукцион") {
    const last = state.lastBizAuction;
    return business(["🔨 АУКЦИОН", rules,
      lot ? `Лидер ${tag(lot.bidder)} · ${lot.price} монет. Финиш ${utc(lot.ends)}.` : "Ставок пока нет.",
      valid(min) ? "Следующая ставка от " + min + ". Команда «ставка " + min + "»." : "Предельная ставка уже сделана.",
      last && `Прошлый лот выиграл ${tag(last.winner)} за ${last.price}.`
    ].filter(Boolean).join("\n"));
  }
  const price = amount(arg);
  if (!valid(min)) return business(limit);
  if (price < min) return business(rules + "\nМинимум сейчас — " + min + ".");
  const same = lot?.bidder === user.id;
  const cost = same ? price - lot.price : price;
  if (cost > user.coins) return business(insufficient);
  if (!same && !fitsBusinesses(state, user, 1)) return business(limit);
  if (lot && !same) {
    const prev = state.users[lot.bidder];
    if (!fits(prev.coins, lot.price)) return business("Не удалось вернуть предыдущую ставку. Ставки не изменились.");
    prev.coins += lot.price;
  }
  user.coins -= cost;
  state.bizAuction = { bidder: user.id, price, ends: lot?.ends ?? now + HOUR };
  return business(`🔨 Ставка ${price} принята. Финиш ${utc(state.bizAuction.ends)}. Итог смотри в «аукцион».`);
}

function ranking(state, now, charity) {
  const entries = Object.values(state.users).map(user => {
    if (charity) return { id: user.id, total: BigInt(user.donated ?? 0) };
    const u = { ...user };
    produce(u, now);
    const held = state.bizAuction?.bidder === u.id ? state.bizAuction.price : 0;
    const total = BigInt(u.coins) + BigInt(u.bank ?? 0) + BigInt(u.deposit?.principal ?? 0)
      + BigInt(u.deposit ? interest(u.deposit, now) : 0) + BigInt(held)
      + BigInt((u.businesses ?? 0) * SELL) + BigInt((u.bizCash ?? 0) - (u.bizTax ?? 0));
    return { id: u.id, total };
  }).filter(row => !charity || row.total > 0n)
    .sort((a,b) => a.total === b.total ? a.id - b.id : a.total > b.total ? -1 : 1)
    .slice(0,10).map((u,i) => `${i+1}. ID ${u.id} — ${u.total}`);
  const heading = charity ? "💜 ТОП БЛАГОТВОРИТЕЛЕЙ" : "🏆 ТОП ПО КАПИТАЛУ\nКошелёк, банк, вклад, ставка, бизнесы по цене продажи и чистая выручка.";
  return reply(heading + "\n\n" + (entries.join("\n") || "Пожертвований пока нет."));
}

const accept = new Set(["дуэль принять","дуэльбиз принять"]);
const cancel = new Set(["отмена дуэли","дуэль отмена","дуэльбиз отмена","дуэль отказаться","дуэльбиз отказаться"]);
function duel(state, user, peer, raw, request, now) {
  if (peer <= 2_000_000_000) return games("Дуэль доступна в общей беседе. Выбери соперника через @ или ответь на его сообщение.");
  const pending = state.duels ??= {};
  for (const [key, challenge] of Object.entries(pending)) if (now >= challenge.ends) delete pending[key];
  const offer = pending[peer];
  if (accept.has(raw) || cancel.has(raw)) {
    if (!offer) return games("Нет активной дуэли в этой беседе. Срок приглашения — две минуты.");
    if (cancel.has(raw)) {
      if (![offer.from, offer.to].includes(user.id)) return games("Отменить вызов могут только участники дуэли.");
      delete pending[peer];
      return games("Дуэль отменена. Списаний нет.");
    }
    if (user.id !== offer.to) return games("Принять вызов может только приглашённый участник.");
    if (raw.startsWith("дуэльбиз") && !offer.biz) return games("Это дуэль на монеты. Для согласия напиши «дуэль принять».");
    if (raw==="дуэль принять" && offer.biz) return games("На кону бизнес. Для согласия напиши «дуэльбиз принять».");
    delete pending[peer];
    const challenger = state.users[offer.from], stake = offer.stake;
    const field = offer.biz ? "businesses" : "coins";
    if (!challenger || [challenger,user].some(u => (u[field] ?? 0) < stake)) {
      return games("Дуэль отменена. У одного из участников уже не хватает ставки.");
    }
    if ([challenger,user].some(u => offer.biz ? !fitsBusinesses(state,u,stake) : !fits(u.coins,stake))) {
      return games(limit);
    }
    const [winner, loser] = randomInt(2) ? [user,challenger] : [challenger,user];
    if (offer.biz) {
      changeBusinesses(winner, stake, now);
      changeBusinesses(loser, -stake, now);
    } else {
      winner.coins += stake;
      loser.coins -= stake;
    }
    audit(state, offer.biz ? "duel_business" : "duel", loser.id, winner.id, { stake }, now);
    return games(`⚔ Победил ${tag(winner.id)}. Выигрыш — ${stake} ${offer.biz ? "биз." : "NOVA Coins"}.`);
  }
  if (offer) return games("Уже есть вызов в этой беседе. Дождись ответа или окончания двух минут.");
  const biz = request?.action === "bizduel" || raw.startsWith("дуэльбиз");
  const target = Number(request?.target);
  const stake = biz && !request?.value ? 1 : amount(request?.value);
  if (!isId(target) || !stake || request?.error) {
    return games(request?.error || "В беседе укажи участника через @ или ответь ему. Примеры — «дуэль @Иван 50», «дуэльбиз @Иван 1».");
  }
  if (target === user.id) return games("Нельзя вызвать себя на дуэль.");
  if ((biz ? user.businesses ?? 0 : user.coins) < stake) return games("Не хватает ставки для вызова.");
  if (Object.keys(pending).length >= 250) return games("Слишком много одновременных дуэлей. Повтори через две минуты.");
  pending[peer] = { from:user.id, to:target, stake, biz, ends:now + 120_000 };
  return games(`⚔ ${tag(target)}, ${tag(user.id)} вызывает тебя на дуэль. Ставка каждого — ${stake} ${biz ? "биз." : "NOVA Coins"}. Шанс 50%.\n` +
    `За две минуты напиши «${biz ? "дуэльбиз" : "дуэль"} принять» или «отмена дуэли». До согласия списаний нет.`);
}

const commands = new Set(["банк","положить","снять","благо","топблаго","топ","buyvip","снятьвип","промо",
  "открытьдепозит","закрытьдепозит","рулетка","рулеткабиз","купитьбиз","продатьбиз","бизнес","ппрод",
  "снятьбиз","аукцион","ставка","налог","магазин","дуэль","дуэльбиз","доступбиз","топбиз"]);

export function handleEconomy({state,m,raw,request,cfg,now}) {
  const [cmd, ...args] = raw.split(" ");
  const arg = args.join(" ");
  if (raw === "игровые команды") return games("🎮 Игровые команды\nКубик · число · угадай 3\nРулетка 100 красное — 18 шансов из 37, выигрыш равен ставке.\nДуэль @Иван 50 · дуэльбиз @Иван 1\nДуэль принять · отмена дуэли\nРулеткабиз — 250кк, по списку. Все ставки только в игре.");
  const duelRequest = ["duel","bizduel"].includes(request?.action);
  if (cmd === "снять" && (/^(?:роль|предупреждение|варн|мут|бан)(?: |$)/u.test(arg) || request?.action)) return null;
  if (!commands.has(cmd) && !cancel.has(raw) && !duelRequest && request?.action !== "bizaccess") return null;
  const id = Number(m.from_id), user = state.users[id];
  state.audit ??= [];
  settleAuction(state, now);
  if (duelRequest || cmd === "дуэль" || cmd === "дуэльбиз" || cancel.has(raw)) {
    return duel(state, user, Number(m.peer_id), raw, request, now);
  }
  if (cmd === "доступбиз" || request?.action === "bizaccess") {
    if (!cfg.owners.has(id)) return business("⛔ Доступ к рулетке бизнесов выдаёт владелец бота.");
    const target = request?.target ?? args[0], flag = request?.value ?? args[1];
    if (request?.error || !isId(target) || !["да","нет"].includes(flag) || (!request && args.length !== 2)) {
      return business("Пример — «доступбиз 123 да» или «доступбиз 123 нет».");
    }
    if (cfg.owners.has(Number(target))) return business("У владельца уже есть постоянный доступ.");
    member(state, Number(target), now).bizAccess = flag === "да";
    audit(state, "business_roulette_access", id, Number(target), { enabled: flag === "да" }, now);
    return business(`${tag(target)} · доступ к рулетке бизнесов — ${flag}.`);
  }
  if (cmd === "топ" || cmd === "топблаго") return ranking(state, now, cmd === "топблаго");
  if (cmd === "топбиз") {
    const top=Object.values(state.users).filter(u=>u.businesses>0)
      .sort((a,b)=>b.businesses-a.businesses || a.id-b.id).slice(0,10)
      .map((u,i)=>(i+1)+". "+tag(u.id)+" — "+u.businesses);
    return business("🏆 Топ по числу бизнесов\n"+(top.join("\n")||"Пока нет владельцев бизнеса."));
  }
  if (cmd === "аукцион" || cmd === "ставка") return auction(state,user,cmd,arg,now);
  const n = amount(arg);
  if (cmd === "магазин") return reply("🛍 МАГАЗИН NOVA\n1к = 1000, 1кк = 1 000 000. Монеты игровые, без вывода в деньги.\n" +
    "VIP — 100к за 30 дней. «buyvip 1» открывает доступ к вкладу под 1% в день.\n" +
    "Бизнес — 150кк, продажа за 100кк. «Купитьбиз 1» · «продатьбиз 1».\n" +
    "Рулеткабиз — 250кк за 1–3 бизнеса с равными шансами, по списку.\n«Промо» — разовый подарок 1кк.");
  if (cmd === "банк") return reply([
    `🏦 БАНК NOVA\nКошелёк — ${user.coins}\nНа счёте — ${user.bank ?? 0}\nНа благо — ${user.donated ?? 0}`,
    user.vipUntil > now ? "VIP до " + utc(user.vipUntil) : "VIP не активен. Условия в «магазин».",
    user.deposit ? `Вклад — ${user.deposit.principal}. Начислено ${interest(user.deposit,now)}. Забрать — «закрытьдепозит».`
      : "Вклад VIP — 1% за полные сутки до конца VIP, максимум 30 дней.",
    "Положить 100 · снять 100 · благо 50 · открытьдепозит 1к"
  ].join("\n"));
  if (["положить","снять","благо"].includes(cmd)) {
    const from = cmd === "снять" ? "bank" : "coins";
    const to = cmd === "благо" ? "donated" : cmd === "снять" ? "coins" : "bank";
    if (!n) return reply(`Нужна целая сумма. Пример — «${cmd} 100».`);
    if (n > (user[from] ?? 0)) return reply(from === "bank" ? "Недостаточно монет на счёте." : insufficient);
    if (!fits(user[to] ?? 0,n)) return reply(limit);
    user[from] -= n;
    user[to] = (user[to] ?? 0) + n;
    if (cmd === "благо") return reply(`💜 В игровую благотворительность отправлено ${n}. Всего от тебя — ${user.donated}. Рейтинг — «топблаго».`);
    return reply(`🏦 Кошелёк — ${user.coins}. На счёте — ${user.bank}.`);
  }
  if (cmd === "промо") {
    if (user.promoUsed) return reply("Ты уже получил разовый подарок.");
    if (!fits(user.coins, KK)) return reply(limit);
    user.promoUsed = true;
    user.coins += KK;
    return reply("🎁 Промо · +1 000 000 NOVA Coins. Кошелёк — " + user.coins + ".");
  }
  if (cmd === "buyvip") {
    const months = arg ? n : 1;
    if (months < 1 || months > 12) return reply("«buyvip 1» — VIP на 30 дней за 100к. Укажи от 1 до 12 месяцев.");
    if (user.coins < VIP * months) return reply(insufficient + " VIP стоит 100к за 30 дней.");
    const until = Math.max(now, user.vipUntil ?? 0) + months * 30 * DAY;
    if (until > now + 360 * DAY) return reply("Можно оплатить VIP максимум на 360 дней вперёд.");
    user.coins -= VIP * months;
    user.vipUntil = until;
    return reply(`💎 VIP до ${utc(until)}. Списано ${VIP * months} игровых монет. «Открытьдепозит 1к» — открыть вклад.`);
  }
  if (cmd === "снятьвип") {
    if (!(user.vipUntil > now)) return reply("Нет активного VIP.");
    if (arg !== "да") return reply("Отмена остановит проценты без возврата платы. Подтверди командой «снятьвип да».");
    user.vipUntil = now;
    if (user.deposit) user.deposit.until = Math.min(user.deposit.until, now);
    return reply("VIP отключён. Забрать открытый вклад можно через «закрытьдепозит».");
  }
  if (cmd === "открытьдепозит") {
    if (!(user.vipUntil > now)) return reply("Нужен VIP. Тарифы — «магазин».");
    if (user.deposit) return reply("Сначала закрой текущий вклад — «закрытьдепозит».");
    if (!n) return reply("«Открытьдепозит 1000» — 1% за полные сутки до конца VIP, максимум 30 дней.");
    if (n > user.coins) return reply(insufficient);
    const deposit = { principal:n, start:now, until:Math.min(now + 30 * DAY, user.vipUntil) };
    if (!fits(n,interest(deposit,deposit.until))) return reply(limit);
    user.coins -= n;
    user.deposit = deposit;
    return reply(`🏦 Вклад ${n} монет. 1% от суммы за полные сутки до ${utc(deposit.until)}, без капитализации. Забрать — «закрытьдепозит».`);
  }
  if (cmd === "закрытьдепозит") {
    if (!user.deposit) return reply("Нет открытого вклада.");
    const profit = interest(user.deposit,now), total = user.deposit.principal + profit;
    if (!fits(user.coins,total)) return reply(limit);
    user.coins += total;
    delete user.deposit;
    return reply(`🏦 Вклад закрыт. В кошелёк поступило ${total}, включая проценты ${profit}.`);
  }
  if (cmd === "рулетка") {
    const stake = amount(args[0]), color = args[1] ?? "красное";
    if (!stake || args.length > 2 || !["красное","черное"].includes(color)) return games("«Рулетка 100 красное» или «рулетка 100 черное». Без цвета ставка на красное. Шанс 18 из 37, ноль проигрывает.");
    if (stake > user.coins) return games(insufficient);
    if (!fits(user.coins,stake)) return games(limit);
    const spin = randomInt(37), result = spin === 0 ? "ноль" : spin <= 18 ? "красное" : "черное";
    const won = color === result;
    user.coins += won ? stake : -stake;
    return games(`🎯 Выпало ${result}. ${won ? "+" : "−"}${stake} NOVA Coins. Кошелёк — ${user.coins}.`);
  }
  if (cmd === "рулеткабиз") {
    if (!cfg.owners.has(id) && !user.bizAccess) return business("⛔ Рулетка бизнесов доступна только участникам из списка владельца.");
    if (arg) return business("«Рулеткабиз» — 250кк за 1, 2 или 3 бизнеса с равными шансами.");
    if (user.coins < SPIN) return business(insufficient + " Нужно 250кк.");
    if (!fitsBusinesses(state,user,3)) return business(limit);
    const count = randomInt(1,4);
    user.coins -= SPIN;
    changeBusinesses(user,count,now);
    return business(`🎯 Получено бизнесов — ${count}. Списано 250кк. Всего бизнесов — ${user.businesses}.`);
  }
  produce(user, now);
  const count = user.businesses ?? 0, stock = user.bizStock ?? 0;
  const cash = user.bizCash ?? 0, tax = user.bizTax ?? 0;
  if (cmd === "бизнес") return business(`🏢 БИЗНЕС NOVA\nТочек — ${count} · продуктов — ${stock}\nВыручка — ${cash} · налог — ${tax}\n` +
    "За полный час каждая точка продаёт один продукт за 5000. Себестоимость 1000. Налог 10% от выручки.\n" +
    "«Ппрод» — пополнить запас на сутки или «ппрод 5» — купить 5 единиц. «Налог» — уплатить из выручки. «Снятьбиз» — забрать остаток.\n" +
    "Купитьбиз 1 — 150кк · продатьбиз 1 — 100кк. При изменении числа точек новый час начинается заново.");
  if (cmd === "купитьбиз" || cmd === "продатьбиз") {
    const buy = cmd === "купитьбиз", qty = arg ? n : 1;
    if (!qty || qty > MAX_BIZ) return business("Укажи целое число бизнесов от 1 до 1 000 000.");
    const total = qty * (buy ? BUY : SELL);
    if (buy && user.coins < total) return business(insufficient + " Бизнес стоит 150кк.");
    if (!buy && qty > count) return business("Нет такого количества бизнесов.");
    if (buy ? !fitsBusinesses(state,user,qty) : !fits(user.coins,total)) return business(limit);
    user.coins += buy ? -total : total;
    changeBusinesses(user,buy ? qty : -qty,now);
    return business(`🏢 ${buy ? "Куплено" : "Продано"} — ${qty} за ${total}. Бизнесов — ${user.businesses}. Кошелёк — ${user.coins}.`);
  }
  if (cmd === "ппрод") {
    if (!count) return business("Сначала купи бизнес — «купитьбиз 1».");
    const space = Math.max(0, count * 24 - stock), qty = arg ? n : space;
    if (!space) return business("Запас продуктов полон.");
    if (!qty || qty > space) return business("Можно купить от 1 до " + space + " единиц по 1000 монет.");
    if (qty * STOCK > user.coins) return business(insufficient + " Пример частичной закупки — «ппрод 1» за 1000.");
    user.coins -= qty * STOCK;
    if (!stock) user.bizSince = now;
    user.bizStock = stock + qty;
    return business(`📦 Куплено продуктов — ${qty} за ${qty * STOCK}. В запасе — ${user.bizStock}.`);
  }
  if (cmd === "налог") {
    if (!tax) return business("Налог полностью оплачен.");
    user.bizCash -= tax;
    user.bizTax = 0;
    return business(`Налог ${tax} удержан из выручки. Можно снять ${user.bizCash} командой «снятьбиз».`);
  }
  if (cmd === "снятьбиз") {
    if (tax) return business(`Сначала заплати налог ${tax} из выручки командой «налог».`);
    if (!cash) return business("Выручки пока нет. Проверь продукты командой «бизнес».");
    if (!fits(user.coins,cash)) return business(limit);
    user.coins += cash;
    user.bizCash = 0;
    return business(`💰 В кошелёк поступило ${cash}. Баланс — ${user.coins}.`);
  }
  return null;
}
