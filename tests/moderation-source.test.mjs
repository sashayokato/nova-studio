import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/moderation.js", import.meta.url), "utf8");

test("moderation — sanction lists resolve both participant and moderator identities", () => {
  assert.match(source, /LEFT JOIN nova_users u ON u\.platform=s\.platform AND u\.user_id=s\.user_id LEFT JOIN nova_users mod ON mod\.platform=s\.platform AND mod\.user_id=s\.moderator_id/);
  assert.match(source, /moderator_username/);
  assert.match(source, /moderator_name/);
  assert.match(source, /moderator_name\|\|"Участник"/);
  assert.doesNotMatch(source, /\[ID \"\+x\.moderator_id\+\"\]/);
});

test("moderation — sanction lists are scoped to platform, chat, kind and active expiry", () => {
  assert.match(source, /WHERE s\.platform=\? AND s\.chat_id=\? AND s\.kind=\? AND s\.active=1 AND \(s\.expires_at IS NULL OR s\.expires_at>CURRENT_TIMESTAMP\)/);
});

test("moderation — audit journals distinguish manual and automatic sanctions", () => {
  assert.match(source, /command===\"logban\"\?\"moderation\.auto_ban\"/);
  assert.match(source, /command===\"mutelogs\"\?\"moderation\.auto_mute\"/);
  assert.match(source, /a\.chat_id=\?/);
});

test("moderation — username target lookup is platform-scoped and case-insensitive", () => {
  assert.match(source, /WHERE platform=\? AND lower\(username\)=lower\(\?\) LIMIT 1/);
  assert.match(source, /if\(platform===\"vk\"\).*?users\.get/s);
});

test("moderation — getban does not report expired local bans as active", () => {
  assert.ok(source.includes("kind='ban' AND active=1 AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)"));
});


test("moderation — Russian aliases expose ban, mute, warning and combined lists", () => {
  assert.match(source, /банлист:"banlist"/);
  assert.match(source, /мутлист:"mutelist"/);
  assert.match(source, /предлист:"warnlist"/);
  assert.match(source, /списки:"lists"/);
  assert.match(source, /СВОДКА МОДЕРАЦИИ/);
  assert.match(source, /ПРЕДУПРЕЖДЕНИЯ ЗА 30 ДНЕЙ/);
});

test("moderation — getmute checks active and unexpired local mutes", () => {
  assert.match(source, /getmute:"getmute"/);
  assert.ok(source.includes("kind='mute' AND active=1 AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)"));
  assert.match(source, /Активный мут/);
});


test("moderation — per-user audit history is scoped to current chat and target", () => {
  assert.match(source, /историямодерации:"userlogs"/);
  assert.match(source, /a\.target_id=\?/);
  assert.match(source, /Укажи @username или ответь на сообщение: \/историямодерации @username/);
});


test("moderation — Stellar Manager aliases are available to NOVA bot commands", async () => {
  const aliases = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/command-aliases.js", import.meta.url), "utf8");
  assert.match(source, /статс:"chatstats"/);
  assert.match(aliases, /админы/);
  assert.match(aliases, /снятьварн/);
  assert.match(source, /киклист:"kicklist"/);
  assert.match(aliases, /история/);
});


test("moderation — custom role catalog supports creation, listing and assignment", () => {
  assert.match(source, /nova_role_catalog/);
  assert.match(source, /command==="newrole"/);
  assert.match(source, /command==="grantrole"/);
  assert.match(source, /command==="roles"/);
  assert.match(source, /Нельзя выдать роль своего или более высокого уровня/);
});

test("moderation — /зов mentions available participants on Telegram and all VK conversation members", () => {
  assert.match(source, /if\(command===\"zov\"\)/);
  assert.match(source, /nova_chat_members/);
  assert.match(source, /messages\.getConversationMembers/);
  assert.match(source, /Вы были вызваны администратором беседы/);
  assert.match(source, /Вызваны участники/);
});

test("moderation — chat statistics use platform APIs and disclose local NOVA counters", () => {
  assert.match(source, /if\(command===\"chatstats\"\)/);
  assert.match(source, /getChatMemberCount/);
  assert.match(source, /messages\.getConversationMembers/);
  assert.match(source, /Счётчики относятся к данным NOVA/);
});

test("moderation — kick list is scoped to platform and current chat", () => {
  assert.match(source, /if\(command===\"kicklist\"\)/);
  assert.match(source, /a\.action='moderation\.kick'/);
  assert.match(source, /a\.chat_id=\?/);
});


test("moderation — bot owner and conversation owner receive privileged ranks", () => {
  assert.match(source, /const botOwner=platform===\"telegram\"\?String\(actorId\)===\"5853805443\"/);
  assert.match(source, /novaRank=botOwner\?12:0/);
  assert.match(source, /if\(isChatOwner\)novaRank=Math\.max\(novaRank,11\)/);
  assert.match(source, /const actorRank=botOwner\?12:isChatOwner\?11/);
});


test("moderation — visible participant labels include clickable Telegram and VK profile URLs", () => {
  assert.match(source, /https:\/\/t\.me\//);
  assert.match(source, /tg:\/\/user\?id=/);
  assert.match(source, /https:\/\/vk\.com\//);
  assert.match(source, /https:\/\/vk\.com\/id/);
});
