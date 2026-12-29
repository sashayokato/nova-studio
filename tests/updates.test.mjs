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

import { connect } from "../netlify/functions/nova-connect.mjs";

const callbackURL = "https://novastudion.netlify.app/.netlify/functions/vk-callback";
const activeServer = { id: 55, title: "NOVA", url: callbackURL, status: "ok" };
function connection(servers = []) {
  const { config, site, group, store } = fixture();
  const calls = [], commit = "a".repeat(40), custom = {};
  const deploy = { id: "d1", siteId: "s", state: "ready", context: "production",
    branch: "main", publishedAt: new Date().toISOString(), commitRef: commit };
  const settings = { api_version: "5.199", events: { message_new: 0, wall_post_new: 1 } };
  const confirmation = { code: config.VK_CONFIRMATION_CODE };
  async function fetch(url, { method, body }) {
    const name = String(url).split("/").pop();
    const { access_token, v, ...params } = Object.fromEntries(body);
    calls.push({ name, url, method, params, access_token, form: body instanceof URLSearchParams });
    const replies = {
      "groups.getById": { groups: [group] }, "groups.setSettings": 1,
      "groups.getCallbackServers": { count: servers.length, items: servers },
      "groups.getCallbackConfirmationCode": confirmation, "groups.addCallbackServer": { server_id: 55 },
      "groups.getCallbackSettings": settings, "groups.setCallbackSettings": 1
    };
    if (name === "groups.addCallbackServer") servers.push({ ...activeServer });
    if (name === "groups.setCallbackSettings") settings.events.message_new = Number(params.message_new);
    return Response.json(custom[name] ?? { response: replies[name] });
  }
  const paramsFor = name => calls.filter(c => c.name === "groups." + name).map(c => c.params);
  async function run() {
    const result = await connect({ site, deploy }, { manifest: { commit, parts, notes: [] },
      store, fetch, env: key => config[key] || "" });
    assert.doesNotMatch(JSON.stringify(result), privateText);
    for (const call of calls) {
      assert.match(call.url, /^https:\/\/api\.vk\.com\/method\/(groups\.(get\w+|setSettings|addCallbackServer|setCallbackSettings)|wall\.getById)$/);
      assert.ok(call.form && call.method === "POST");
      assert.equal(call.access_token, config.VK_GROUP_TOKEN);
    }
    return result;
  }
  return { calls, deploy, group, config, confirmation, paramsFor, run, store, custom };
}

test("connection skips previews, incomplete configuration and unrelated communities", async () => {
  const f = connection();
  f.deploy.context = "deploy-preview";
  await f.run();
  f.deploy.context = "production";
  f.config.VK_CALLBACK_SECRET = "";
  await f.run();
  assert.equal(f.calls.length, 0);
  f.config.VK_CALLBACK_SECRET = "mock-private-secret";
  f.group.id = 456;
  await f.run();
  assert.ok(f.calls.every(c => c.name.startsWith("groups.get")));
});

test("connection enables only bot settings, registers once and keeps existing subscriptions", async () => {
  const { run, paramsFor, config } = connection();
  await run();
  await run();
  assert.deepEqual(paramsFor("setSettings"), [
    { group_id: "123", messages: "1", bots_capabilities: "1", bots_add_to_chat: "1" }
  ]);
  assert.equal(paramsFor("addCallbackServer").length, 1);
  const [server] = paramsFor("addCallbackServer");
  assert.equal(server.url, callbackURL);
  assert.equal(server.group_id, "123");
  assert.equal(server.secret_key, config.VK_CALLBACK_SECRET);
  const [events] = paramsFor("setCallbackSettings");
  assert.equal(events.server_id, "55");
  assert.equal(events.message_new, "1");
  assert.equal(events.wall_post_new, "1");
});

test("connection reuses an active matching server without editing or duplicating it", async () => {
  const { run, paramsFor } = connection([{ ...activeServer }]);
  await run();
  assert.equal(paramsFor("addCallbackServer").length, 0);
  assert.equal(paramsFor("setCallbackSettings")[0].server_id, "55");
});

test("connection refuses to register on a code mismatch or pick among duplicate URLs", async () => {
  const mismatch = connection();
  mismatch.confirmation.code = "mock-private-other";
  const ambiguous = connection([{ ...activeServer }, { ...activeServer, id: 56 }]);
  for (const f of [mismatch, ambiguous]) {
    await f.run();
    assert.equal(f.paramsFor("addCallbackServer").length, 0);
    assert.equal(f.paramsFor("setCallbackSettings").length, 0);
  }
});

test("community access errors do not hide the direct link, expose secrets or create a second post", async () => {
  const f = connection();
  await f.store.setJSON("nova/releases/123/wall-v1", {history:{a:{status:"posted",postId:1}}});
  f.custom["groups.getTokenPermissions"] = {response:{permissions:[{name:"messages"}]}};
  for (const method of ["groups.setSettings","groups.getCallbackServers","wall.getById"]) {
    f.custom[method] = {error:{error_code:7,error_msg:"mock-private"}};
  }
  const result = await f.run();
  assert.equal(result.manage,false);
  assert.equal(result.messages,true);
  assert.equal(result.link,"https://vk.ru/wall-123_1");
  assert.equal(result.wall,"VK_7");
  assert.equal(result.chats,"VK_7");
  assert.equal(result.callback,"VK_7");
  assert.equal(f.paramsFor("addCallbackServer").length,0);
});

test("wall check matches the exact receipt and distinguishes a suggested post", async () => {
  const f = connection([activeServer]);
  await f.store.setJSON("nova/releases/123/wall-v1", {history:{a:{status:"posted",postId:81}}});
  f.custom["wall.getById"] = {response:{items:[
    {owner_id:-333,id:81,post_type:"post"}, {owner_id:-123,id:81,post_type:"suggest"}
  ]}};
  assert.equal((await f.run()).wall,"suggest");
  assert.deepEqual(f.calls.find(c=>c.name === "wall.getById").params,{posts:"-123_81"});
});
