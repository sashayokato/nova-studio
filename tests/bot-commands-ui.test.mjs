import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../standalone-dashboard/functions/api/webhooks/", import.meta.url);

test("Telegram replies are command-only and do not attach keyboards", async () => {
  const source = await readFile(new URL("telegram.js", root), "utf8");
  assert.match(source, /async function reply\(token,chatId,message\)/);
  assert.doesNotMatch(source, /reply_markup\s*:/);
  assert.doesNotMatch(source, /inline_keyboard/);
});

test("VK replies are command-only and do not attach keyboards", async () => {
  const source = await readFile(new URL("vk.js", root), "utf8");
  assert.match(source, /async function reply\(token,peerId,message\)/);
  assert.doesNotMatch(source, /params\.keyboard/);
  assert.doesNotMatch(source, /import\s*\{[^}]*keyboard/);
});

test("NOVA profile and wallet show formatted balance, bank and total", async () => {
  const source = await readFile(new URL("chat-features.js", root), "utf8");
  assert.match(source, /const money=n=>Number\(n\|\|0\)\.toLocaleString\("ru-RU"\)/);
  assert.match(source, /NOVA · КОШЕЛЁК/);
  assert.match(source, /NOVA · ПРОФИЛЬ/);
  assert.match(source, /Пожертвовано/);
  assert.match(source, /Итого:/);
});

test("NOVA moderation reports use real line breaks and readable sections", async () => {
  const source = await readFile(new URL("moderation.js", root), "utf8");
  assert.doesNotMatch(source, /СТАТИСТИКА NOVA\\\\n/);
  assert.doesNotMatch(source, /СПИСОК КИКОВ NOVA\\\\n/);
  assert.match(source, /ИСТОРИЯ КИКОВ/);
});

test("NOVA help shows command access across twelve ranks", async () => {
  const aliases = await readFile(new URL("command-aliases.js", root), "utf8");
  const features = await readFile(new URL("chat-features.js", root), "utf8");
  assert.match(aliases, /rankNames=\[.*Основатель NOVA/s);
  assert.match(aliases, /export function botRankHelp/);
  assert.match(features, /botRankHelp\(userRank\)/);
});
