import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeBotCommand, botRankHelp, botCommandAliases } from "../standalone-dashboard/functions/api/webhooks/command-aliases.js";

test("Russian command aliases normalize to the handlers that implement them", () => {
  assert.equal(normalizeBotCommand("/начать"), "/begin");
  assert.equal(normalizeBotCommand("/команды"), "/help");
  assert.equal(normalizeBotCommand("/бан @user причина"), "/ban @user причина");
  assert.equal(normalizeBotCommand("/роль @user"), "/role @user");
  assert.equal(normalizeBotCommand("/статс"), "/chatstats");
  assert.equal(normalizeBotCommand("/роли"), "/roles");
  assert.equal(normalizeBotCommand("/логи"), "/rolelogs");
});

test("Russian help does not advertise removed English or unimplemented commands", () => {
  const help = botRankHelp(12);
  for (const command of ["/start", "/help", "/ban", "/kick", "/mute", "/settings", "/sync", "/pin", "/title", "/server "]) {
    assert.equal(help.includes(command), false, "unexpected command in help: " + command);
  }
  assert.match(help, /Владелец беседы определяется платформой/);
  assert.match(help, /\/команды/);
});

test("public aliases expose Russian names only", () => {
  for (const key of ["kick", "ban", "mute", "help", "stats", "settings"]) {
    assert.ok(botCommandAliases(key).every(name => /[А-Яа-яЁё]/u.test(name)), "non-Russian alias for " + key);
  }
});

test("Telegram and VK reject typed English commands but retain Russian activation", async () => {
  const telegram = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/telegram.js", import.meta.url), "utf8");
  const vk = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/vk.js", import.meta.url), "utf8");
  assert.match(telegram, /const englishCommand=/);
  assert.match(telegram, /РУССКИЕ КОМАНДЫ/);
  assert.match(telegram, /commands.html/);
  assert.doesNotMatch(telegram, /commands_en|languageKeyboard/);
  assert.match(vk, /const englishCommand=/);
  assert.match(vk, /РУССКИЕ КОМАНДЫ/);
  assert.match(vk, /commands.html/);
  assert.match(vk, /String\(message\?\.text\|\|""\)\.trim\(\)/);
  assert.doesNotMatch(vk, /languageKeyboard/);
});

test("NOVA guide is published and linked from command help", async () => {
  const guide = await readFile(new URL("../standalone-dashboard/public/commands.html", import.meta.url), "utf8");
  const help = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/command-aliases.js", import.meta.url), "utf8");
  const telegram = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/telegram.js", import.meta.url), "utf8");
  assert.match(guide, /id="telegram"/);
  assert.match(guide, /id="vk"/);
  assert.match(guide, /id="owner"/);
  assert.match(help, /nova-dashboard-7i9\.pages\.dev\/commands\.html/);
  assert.match(telegram, /КОМАНДА НЕ НАЙДЕНА/);
  assert.match(telegram, /nova-dashboard-7i9\.pages\.dev\/commands\.html/);
});

test("coin transfers resolve Telegram and VK @usernames from chat membership", async () => {
  const source = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/chat-features.js", import.meta.url), "utf8");
  assert.match(source, /const resolveChatUserId=/);
  assert.match(source, /lower\(username\)=\?/);
  assert.match(source, /Формат: \/перевод @username сумма/);
  assert.match(source, /shop:"магазин"/);
  assert.match(source, /arg\?await resolveChatUserId/);
});

test("Russian promo command normalizes to the code redemption handler", async () => {
  assert.equal(normalizeBotCommand("/промо NOVA50"), "/promo NOVA50");
  const source = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/chat-features.js", import.meta.url), "utf8");
  assert.match(source, /CREATE TABLE IF NOT EXISTS nova_promo_codes/);
  assert.match(source, /Чтобы активировать промокод/);
});

test("promo codes support owner creation and user redemption for money, XP and VIP", async () => {
  const chat = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/chat-features.js", import.meta.url), "utf8");
  const vk = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/vk.js", import.meta.url), "utf8");
  assert.match(chat, /CREATE TABLE IF NOT EXISTS nova_promo_codes/);
  assert.match(chat, /CREATE TABLE IF NOT EXISTS nova_promo_claims/);
  assert.match(chat, /promo\\.reward_type==="money"/);
  assert.match(chat, /promo\\.reward_type==="xp"/);
  assert.match(chat, /promo\\.reward_type==="vip"/);
  assert.match(vk, /админпромо/);
  assert.match(vk, /ПРОМОКОД СОЗДАН/);
});
