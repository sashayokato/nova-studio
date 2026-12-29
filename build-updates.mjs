// Only hashes and reviewed, public notes enter the release manifest. Never copy
// environment variables, a git diff or commit messages into the wall post.
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8").replace(/\r\n?/g, "\n");
const hash = text => createHash("sha256").update(text).digest("hex");
const commands = read("netlify/lib/bot-commands.mjs");
const parts = {
  commands: hash([commands, ...["menu","access","moderation","family","chat","team","economy","registry"]
    .map(name => read("netlify/lib/bot-" + name + ".mjs"))].join("\n")),
  state: hash(read("netlify/lib/bot-state.mjs")),
  callback: hash(["netlify/functions/vk-callback.mjs","netlify/functions/bot-manager.mjs","netlify/lib/bot-auth.mjs"].map(read).join("\n")),
  updates: hash(read("netlify/functions/nova-updates.mjs") + "\n" + read("netlify/lib/bot-updates.mjs"))
};
// Extra detail for the command sections. The whole-file hash still catches
// changes if a future refactor removes a marker.
const sections = [
  ["profile", 'if (["стата"'],
  ["coins", 'if (["баланс"'], ["games", 'if (["игры"'],
  ["roles", 'if (action === "warn"']
].map(([key, start]) => [key, commands.indexOf(start)]).filter(([,i]) => i >= 0);
for (const [i,[key,start]] of sections.entries()) {
  parts[key] = hash(commands.slice(start, sections[i+1]?.[1] ?? commands.length));
}
parts.menu = hash(read("netlify/lib/bot-menu.mjs"));
const notes = JSON.parse(read("NOVA-NEWS.json"));
if (!Array.isArray(notes) || notes.length > 8 || notes.some(line =>
  typeof line !== "string" || !line.trim() || line.length > 220 ||
  /[\r\n\x00-\x1f]|vk[12]\.|[a-zA-Z0-9_-]{32,}|(?:TOKEN|SECRET|PASSWORD|CONFIRMATION_CODE)\s*[:=]/i.test(line))) {
  throw new Error("NOVA-NEWS.json must contain up to 8 short, public lines without credentials");
}
const manifest = { commit: process.env.COMMIT_REF || "", deployId: process.env.DEPLOY_ID || "", parts, notes };
const out = new URL("./.netlify/nova-release.mjs", import.meta.url);
mkdirSync(fileURLToPath(new URL(".", out)), {recursive:true});
writeFileSync(out, "export default " + JSON.stringify(manifest) + ";\n");
