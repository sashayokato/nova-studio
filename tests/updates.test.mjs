import test from "node:test";
import assert from "node:assert/strict";
import { announce, newsText } from "../netlify/lib/bot-updates.mjs";
import { createHash } from "node:crypto";
import manifest from "../.netlify/nova-release.mjs";
import handler from "../netlify/functions/nova-updates.mjs";
import { createStore } from "./store.mjs";

const parts = { commands: "1".repeat(64), callback: "2".repeat(64),
  state: "3".repeat(64), updates: "4".repeat(64) };
const privateText = /mock-private|internal-commit|private-title/;

function fixture() {
  const store = createStore(), calls = [], posts = [];
  const config = { VK_GROUP_ID: "123", VK_GROUP_TOKEN: "mock-private-group",
    VK_CALLBACK_SECRET: "mock-private-secret", VK_CONFIRMATION_CODE: "mock-private-code" };
  const group = { id: 123, screen_name: "novabots" };
  const site = { id: "s", name: "novastudion" };
  const start = Date.now() - 5000;
  const api = { wall: () => Response.json({ response: { post_id: 731 } }) };
  async function fetch(url, { method, body }) {
    calls.push({ url: String(url), method, body });
    if (String(url).endsWith("/groups.getById")) return Response.json({ response: { groups: [group] } });
    if (!String(url).endsWith("/wall.post")) throw new Error("Unexpected API method");
    posts.push(Object.fromEntries(body));
    return api.wall();
  }
  function run(n = 1, changes = {}, overrides = {}) {
    const commit = String(n).repeat(40);
    const manifest = { commit, parts: { ...parts, ...changes }, notes: [] };
    const deploy = { id: "d" + n, siteId: "s", state: "ready", context: "production",
      branch: "main", commitRef: commit, publishedAt: new Date(start + n * 1000).toISOString(),
      commitMessage: "internal-commit", title: "private-title", ...overrides };
    return announce({ site, deploy }, { manifest, store, env: key => config[key] || "", fetch });
  }
  return { run, group, calls, posts, site, api, config, store };
}

test("release posts in Russian as NOVA BOT on the intended community wall only", async () => {
  const { run, calls, posts, config, store } = fixture();
  const result = await run();
  assert.equal(result.status, "posted");
  assert.equal(posts.length, 1);
  assert.match(calls[0].url, /\/groups\.getById$/);
  for (const { url, method, body } of calls) {
    assert.match(url, /^https:\/\/api\.vk\.(com|ru)\/method\/(groups\.getById|wall\.post)$/);
    assert.equal(method, "POST");
    assert.ok(body instanceof URLSearchParams);
  }
  const [post] = posts;
  assert.equal(post.access_token, config.VK_GROUP_TOKEN);
  assert.equal(post.owner_id, "-123");
  assert.equal(post.from_group, "1");
  assert.match(post.message, /NOVA BOT/);
  assert.match(post.message, /[а-яё]/iu);
  const { blobs } = await store.list();
  const saved = await Promise.all(blobs.map(b => store.get(b.key)));
  assert.doesNotMatch(JSON.stringify([result, post.message, saved, blobs]), privateText);
});

test("preview, wrong branch/site, unpublished and mismatched versions never call VK", async () => {
  const { run, calls, site } = fixture();
  for (const override of [{ context: "deploy-preview" }, { branch: "feature" },
    { publishedAt: null }, { siteId: "other" }, { commitRef: "a".repeat(40) }]) {
    await run(1, {}, override);
  }
  site.name = "not-nova";
  await run();
  assert.equal(calls.length, 0);
});

test("disabled or unconfigured announcements never call VK", async () => {
  for (const override of [{ NOVA_AUTOPOST: "off" }, { VK_GROUP_ID: "" }, { VK_GROUP_TOKEN: "" }]) {
    const { config, run, calls } = fixture();
    Object.assign(config, override);
    await run();
    assert.equal(calls.length, 0);
  }
});

test("parallel deliveries, retries and site-only changes do not repost the same bot", async () => {
  const { run, posts } = fixture();
  await Promise.all([run(), run(), run()]);
  await run(2);
  assert.equal(posts.length, 1);
  assert.equal((await run(3, { commands: "c".repeat(64) })).status, "posted");
  assert.equal(posts.length, 2);
  assert.doesNotMatch(posts[1].message, privateText);
});

test("a mismatched community ID prevents sending to the wall", async () => {
  const { run, group, posts } = fixture();
  group.id = 456;
  assert.notEqual((await run()).status, "posted");
  assert.equal(posts.length, 0);
});

test("a dedicated wall token is used when configured and VK errors stay private", async () => {
  const { run, config, api, posts } = fixture();
  config.VK_WALL_TOKEN = "mock-private-wall";
  api.wall = () => Response.json({ error: { error_code: 15, error_msg: config.VK_WALL_TOKEN } });
  const result = await run();
  assert.equal(posts[0].access_token, config.VK_WALL_TOKEN);
  assert.notEqual(result.status, "posted");
  assert.doesNotMatch(JSON.stringify(result), privateText);
});

test("a successful HTTP response without a post ID is not a confirmed post", async () => {
  const { run, api, posts } = fixture();
  api.wall = () => Response.json({ response: {} });
  assert.notEqual((await run()).status, "posted");
  assert.equal(posts.length, 1);
});

test("a lost response cannot cause a second post on a later deploy", async () => {
  const { run, api, posts } = fixture();
  api.wall = () => { throw new DOMException("Timed out", "TimeoutError"); };
  assert.notEqual((await run()).status, "posted");
  await run(2);
  assert.equal(posts.length, 1);
});

test("build connects the deploy event to the reviewed announcement and detects changed games", () => {
  assert.equal(typeof handler.deploySucceeded, "function");
  assert.equal(Object.keys(manifest.parts).length >= 9, true);
  const first = newsText(manifest);
  for (const note of manifest.notes) assert.ok(first.includes(note));
  const previous = {parts:manifest.parts, notesHash:createHash("sha256").update(JSON.stringify(manifest.notes)).digest("hex")};
  const next = newsText({...manifest, parts:{...manifest.parts, games:"f".repeat(64),commands:"a".repeat(64)}},previous);
  assert.match(next, /Игры/);
  assert.equal(next.split("▸").length, 2);
});

test("a later deploy retries explicit VK rejections but never announces an old build", async () => {
  const {run, posts, api} = fixture();
  api.wall = () => Response.json({error:{error_code:7}});
  assert.equal((await run()).status,"rejected");
  await run();
  assert.equal(posts.length,1);
  api.wall = () => Response.json({response:{post_id:222}});
  assert.equal((await run(3)).postId,222);
  assert.equal(posts[0].guid,posts[1].guid);
  await run(2,{state:"b".repeat(64)});
  assert.equal(posts.length,2);
});
