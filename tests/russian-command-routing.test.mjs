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
  assert.equal(normalizeBotCommand("/роли"), "/роли");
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
    assert.ok(botCommandAliases(key).every(name => /[\\u0400-\\u04FF]/u.test(name)), "non-Russian alias for " + key);
  }
});

test("Telegram and VK reject typed English commands but retain Russian activation", async () => {
  const telegram = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/telegram.js", import.meta.url), "utf8");
  const vk = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/vk.js", import.meta.url), "utf8");
  assert.match(telegram, /const englishCommand=\/\^?\//);
  assert.match(telegram, /Используй русские команды/);
  assert.doesNotMatch(telegram, /commands_en|languageKeyboard/);
  assert.match(vk, /const englishCommand=\/\^?\//);
  assert.match(vk, /Используй русские команды/);
  assert.match(vk, /String\(message\?\.text\|\|""\)\.trim\(\)/);
  assert.doesNotMatch(vk, /languageKeyboard/);
});
