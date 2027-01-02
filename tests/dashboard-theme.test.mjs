import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const css = await readFile(new URL("../standalone-dashboard/public/style.css", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../standalone-dashboard/public/dashboard.js", import.meta.url), "utf8");

test("NOVA theme is fixed to the canonical dark palette", () => {
  assert.match(dashboard, /root\.dataset\.theme=["']dark["']/);
  assert.match(dashboard, /localStorage\.setItem\(["']nova-theme["']\s*,\s*["']dark["']\)/);
  assert.doesNotMatch(dashboard, /apply\(read\(\)/);
  assert.doesNotMatch(dashboard, /root\.dataset\.theme\s*===\s*["']dark["']\s*\?/);
});

test("dark theme covers dashboard cards, navigation, controls and shared module surfaces", () => {
  const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
  assert.ok(dark.includes('body.nova-botpanel-dashboard .console>aside'));
  for (const selector of [".command-deck", ".metric", ".security-card", ".service", ".compact article", ".nova-visual-tools", "input:not([type=checkbox])", "select", "textarea"]) {
    assert.ok(dark.includes(selector), "dark theme missing " + selector);
  }
  assert.ok(dark.includes(".nova-module-console>.main>.welcome"));
  assert.ok(dark.includes(".module-panorama"));
  assert.ok(dark.includes(".module-activity"));
  assert.ok(dark.includes(".module-event-history"));
  assert.ok(dark.includes(".module-event-dialog"));
});

test("dark theme declares a dark color scheme and themed surface tokens", () => {
  const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
  assert.match(dark, /color-scheme\s*:\s*dark/);
  assert.match(dark, /--card\s*:/);
  assert.match(dark, /--surface\s*:/);
  assert.match(dark, /--line\s*:/);
});

test("light theme selectors use the same data-theme attribute as the UI", () => {
  assert.ok(css.includes(':root[data-theme="light"]'));
  assert.ok(!css.includes("data-nova-mode"), "legacy theme selector must not return");
});

test("dark theme keeps buttons dark when pressed or focused", () => {
  const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
  assert.ok(dark.includes("button:active"));
  assert.ok(dark.includes("button:focus-visible"));
  assert.ok(dark.includes(".nova-module-console button:active"));
  assert.ok(dark.includes("background-color:#202830!important"));
  assert.ok(dark.includes("background-image:none!important"));
  assert.ok(dark.includes("-webkit-tap-highlight-color:transparent"));
});

test("all shared NOVA dashboard modules load the theme stylesheet and theme preference", async () => {
  const pages = ["admins", "audit", "dashboard", "server", "settings", "telegram", "tickets", "users", "vk"];
  for (const page of pages) {
    const html = await readFile(new URL("../standalone-dashboard/public/" + page + ".html", import.meta.url), "utf8");
    assert.match(html, /\/style\.css/, page + " must load shared theme styles");
    assert.match(html, /nova-theme/, page + " must initialize the saved theme");
  }
});

test("dark button interaction rules cover pointer and keyboard states without native tap flash", () => {
  const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
  for (const state of ["button:active", "button:focus", "button:focus-visible", ".nova-module-console button:active"]) {
    assert.ok(dark.includes(state), "missing dark interaction state " + state);
  }
  assert.match(dark, /background-color:\s*#202830!important/);
  assert.match(dark, /background-image:\s*none!important/);
  assert.match(dark, /-webkit-tap-highlight-color:\s*transparent/);
});

test("dark analytics panels and nested event-feed cards use dark surfaces", () => {
  const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
  for (const selector of [".activity-chart-card", ".activity-feed-card", ".activity-type-chip", ".activity-feed-row", ".activity-window"]) {
    assert.ok(dark.includes(selector), "dark theme missing nested analytics selector " + selector);
  }
  assert.ok(!css.includes('html[data-nova-theme="ice"] .nova-botpanel-dashboard'), "obsolete dashboard-specific theme must not return");
  assert.ok(!css.includes('html[data-nova-theme="amber"] .nova-botpanel-dashboard'), "obsolete dashboard-specific theme must not return");
});

test("dark event archive rows, pager and detail metadata remain readable", () => {
  const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
  for (const selector of [".history-count", ".module-history-row", ".module-history-pager", ".module-event-dialog dt", ".module-event-dialog dd"]) {
    assert.ok(dark.includes(selector), "dark theme missing event archive selector " + selector);
  }
});

test("dark theme covers compact history rows and timestamps", () => {
  const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
  for (const selector of [".type-row", ".feed-row", ".type-row b", ".feed-type", ".chart-axis", ".feed-row time", ".feed-platform"]) {
    assert.ok(dark.includes(selector), "dark theme missing compact history selector " + selector);
  }
});

test("mobile dashboard keeps navigation and event history layouts usable", () => {
  assert.ok(css.includes("@media(max-width:760px)"));
  assert.ok(css.includes(".nova-botpanel-dashboard .audit-filters{grid-template-columns:repeat(2,minmax(0,1fr))}"));
  assert.ok(css.includes("@media(max-width:520px)"));
  assert.ok(css.includes(".nova-botpanel-dashboard .audit-filters{grid-template-columns:1fr}"));
  assert.ok(css.includes(".feed-row{grid-template-columns:58px 1fr}"));
  assert.ok(css.includes(".module-event-history{padding:15px"));
  assert.ok(css.includes(".module-history-pager{justify-content:space-between}"));
});


test("mobile navigation exposes a clear keyboard focus target", () => {
  assert.ok(css.includes(".console nav{overscroll-behavior-x:contain;scroll-padding-inline:12px}"));
  assert.ok(css.includes(".console nav a{scroll-snap-align:start}"));
  assert.ok(css.includes(".console nav a:focus-visible"));
  assert.ok(css.includes("outline:2px solid var(--acc,#8ddbd3)"));
  assert.ok(css.includes(":root[data-theme=\"dark\"] .console nav a:focus-visible"));
  assert.ok(css.includes("background:#202830"));
});


test("wide administration and user tables stay inside mobile scroll containers", async () => {
  assert.match(css, /\.table-wrap\{[^}]*overflow-x:auto/);
  for (const page of ["admins", "users"]) {
    const html = await readFile(new URL("../standalone-dashboard/public/" + page + ".html", import.meta.url), "utf8");
    const tableAt = html.indexOf('<table class="data-table">');
    assert.ok(tableAt >= 0, page + " should contain its data table");
    const wrapperStart = html.lastIndexOf('<div class="table-wrap">', tableAt);
    assert.ok(wrapperStart >= 0, page + " table must have a horizontal scroll wrapper");
    assert.ok(tableAt - wrapperStart < 160, page + " table wrapper should be close to the table");
  }
});


test("native user and event dialogs keep browser controls in dark mode", () => {
  const dark = css.slice(css.indexOf("/* Native dialog controls must follow NOVA"));
  for (const selector of [".warning-history-dialog", ".module-event-dialog"]) {
    assert.ok(dark.includes(selector), "dark dialog styling missing " + selector);
  }
  assert.match(dark, /color-scheme:dark/);
  assert.match(dark, /overscroll-behavior:contain/);
  assert.match(dark, /background-color:#0d151b/);
  assert.match(dark, /border-color:#34444d/);
  assert.ok(dark.includes("max-height:calc(100dvh - 32px)"));
  assert.ok(dark.includes("background:#111b22"));
  assert.ok(dark.includes("@media(max-width:520px)"));
});


test("dark native controls, file pickers, placeholders and scrollbars stay on palette", () => {
  const dark = css.slice(css.indexOf("/* Final dark control pass"));
  for (const selector of ["input,select,textarea", "select option", "input[type=file]", "::file-selector-button", ":focus-visible", ":disabled", "::-webkit-scrollbar-thumb"]) {
    assert.ok(dark.includes(selector), "dark control styling missing " + selector);
  }
  assert.match(dark, /color-scheme:dark/);
  assert.match(dark, /background:#111b22/);
  assert.match(dark, /background:#34444d/);
  assert.match(dark, /accent-color:#8ddbd3/);
});


test("Telegram Mini App stays on the canonical BotPanel dark theme", async () => {
  const html = await readFile(new URL("../standalone-dashboard/public/tma.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../standalone-dashboard/public/tma.js", import.meta.url), "utf8");
  const tmaCss = await readFile(new URL("../standalone-dashboard/public/tma.css", import.meta.url), "utf8");
  assert.match(html, /document\.documentElement\.dataset\.theme=["']dark["']/);
  assert.match(js, /document\.documentElement\.dataset\.theme=["']dark["']/);
  assert.doesNotMatch(js, /localStorage\.getItem\(["']nova-theme["']\)/);
  assert.doesNotMatch(js, /addEventListener\(["']storage["']/);
  assert.ok(tmaCss.includes(':root[data-theme="dark"]') || tmaCss.includes('data-theme="dark"'));
  assert.doesNotMatch(html, /id=["']nova-mode["']/);
});

test("FunPay section stays on the shared dark NOVA theme", async () => {
  const html = await readFile(new URL("../standalone-dashboard/public/funpay.html", import.meta.url), "utf8");
  const fpCss = await readFile(new URL("../standalone-dashboard/public/funpay.css", import.meta.url), "utf8");
  assert.match(html, /\/style\.css/);
  assert.match(html, /\/funpay\.css/);
  assert.match(html, /dataset\.theme=["']dark["']/);
  assert.ok(fpCss.includes(".funpay-page"));
  for (const selector of [".fp-panel", ".fp-hero", ".fp-btn", ".fp-chat", ".fp-terminal pre"]) {
    assert.ok(fpCss.includes(selector), "FunPay dark theme missing " + selector);
  }
});

test("retired faction and game-server modules are absent from NOVA navigation", async () => {
  const pages = ["dashboard","admins","audit","settings","users","tickets","vk","telegram","server"];
  for (const page of pages) {
    const html = await readFile(new URL(`../standalone-dashboard/public/${page}.html`, import.meta.url), "utf8");
    assert.doesNotMatch(html, /href=["']\/factions\.html|href=["']\/game\.html/i, `${page} still links to a retired module`);
  }
  const game = await readFile(new URL("../standalone-dashboard/public/game.html", import.meta.url), "utf8");
  const factions = await readFile(new URL("../standalone-dashboard/public/factions.html", import.meta.url), "utf8");
  assert.match(game, /location\.replace\("\/dashboard\.html"\)/);
  assert.match(factions, /location\.replace\("\/dashboard\.html"\)/);
  const telegram = await readFile(new URL("../standalone-dashboard/public/telegram.html", import.meta.url), "utf8");
  assert.doesNotMatch(telegram, /\/фракции|\/заявка/i);
});

test("VK and Telegram bot panels expose clear quick navigation and grouped settings", async () => {
  for (const page of ["vk","telegram"]) {
    const html = await readFile(new URL(`../standalone-dashboard/public/${page}.html`, import.meta.url), "utf8");
    assert.match(html, /class="bot-settings-nav"/);
    assert.match(html, /href="#bot-connection"/);
    assert.match(html, /href="#chat-protection"/);
    assert.match(html, /href="#response-limits"/);
    assert.match(html, /id="bot-connection"/);
    assert.match(html, /id="chat-protection"/);
    assert.match(html, /id="response-limits"/);
  }
  assert.match(css, /Bot workspace: compact jump navigation/);
  assert.match(css, /@media\(max-width:680px\)/);
});


test("retired game and faction wording is absent from active support and user interfaces", async () => {
  const users = await readFile(new URL("../standalone-dashboard/public/users.html", import.meta.url), "utf8");
  const tickets = await readFile(new URL("../standalone-dashboard/public/tickets.html", import.meta.url), "utf8");
  for (const [page, html] of [["users", users], ["tickets", tickets]]) {
    assert.doesNotMatch(html, /фракц|игров(?:ой|ого|ые|ых) сервер|игровой ник|игроков|игрока/i, page + " still contains retired game context");
  }
});


test("dashboard bot cards show current state, not a fabricated uptime", () => {
  assert.match(dashboard, /textContent=ok\?"Активен":configured\?"Приостановлен":"Не подключён"/);
  assert.match(dashboard, /состояние изменено "\+age\+" назад/);
  assert.match(dashboard, /String\(row\?\.updated_at\|\|""\)/);
  assert.doesNotMatch(dashboard, /duration\(Date\.now\(\)-Date\.parse\(row\.updated_at/);
});


test("NOVA dashboard uses the canonical BotPanel dark palette and responsive shell", () => {
  for (const token of ["--bg:#09090b", "--card:#141416", "--surface:#19191c", "--line:#29292e", "--text:#f5f5f6", "--muted:#a3a3ab"]) {
    assert.ok(css.includes(token), "missing BotPanel design token " + token);
  }
  for (const selector of [".console>aside", ".console nav a", ".console>.main>header", ".console .metric", ".console .service"]) {
    assert.ok(css.includes(selector), "shared visual treatment missing " + selector);
  }
  assert.match(css, /Layout geometry ported from the original BotPanel shell/);
  assert.match(css, /grid-template-columns:clamp\(218px,17vw,260px\)/);
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});

test("dashboard header provides direct Telegram and VK platform navigation", async () => {
  const html = await readFile(new URL("../standalone-dashboard/public/dashboard.html", import.meta.url), "utf8");
  assert.match(html, /class="platform-switch"[^>]*aria-label="Перейти к платформе"/);
  assert.match(html, /class="platform-link telegram" href="\/telegram\.html"/);
  assert.match(html, /class="platform-link vk" href="\/vk\.html"/);
    assert.ok(!html.includes('href="/funpay.html"'), "dashboard must not expose a FunPay bot");
  assert.match(css, /\.console \.platform-switch/);
  assert.match(css, /\.platform-link\.telegram:hover/);
  assert.match(css, /\.platform-link\.vk:hover/);
});


test("NOVA login screen shares the dark glass design and accessible focus states", async () => {
  const html = await readFile(new URL("../standalone-dashboard/public/index.html", import.meta.url), "utf8");
  assert.match(html, /class="auth-shell"/);
  assert.match(css, /body:has\(\.auth-shell\)/);
  assert.match(css, /\.auth-shell \.panel/);
  assert.match(css, /\.auth-shell input:focus-visible/);
  assert.match(css, /\.auth-shell \.primary:focus-visible/);
});

test("Telegram, VK, settings and FunPay share the same header platform switch", async () => {
  for (const page of ["telegram", "vk", "settings"]) {
    const html = await readFile(new URL("../standalone-dashboard/public/" + page + ".html", import.meta.url), "utf8");
    assert.match(html, /class="platform-switch" aria-label="Переключение платформ"/, page + " header is missing platform switch");
    assert.match(html, /class="platform-link telegram" href="\/telegram\.html"/, page + " missing Telegram shortcut");
    assert.match(html, /class="platform-link vk" href="\/vk\.html"/, page + " missing VK shortcut");
  }
  const telegram = await readFile(new URL("../standalone-dashboard/public/telegram.html", import.meta.url), "utf8");
  const vk = await readFile(new URL("../standalone-dashboard/public/vk.html", import.meta.url), "utf8");
  assert.match(telegram, /platform-link telegram[^>]*aria-current="page"/);
  assert.match(vk, /platform-link vk[^>]*aria-current="page"/);
  assert.match(css, /\.platform-link\[aria-current="page"\]/);
});


test("active sidebar navigation uses each platform accent without changing the shared theme", () => {
  const design = css.slice(css.indexOf("NOVA unified control-center design system"));
  assert.match(design, /nav a\[href="\/telegram\.html"\]\.selected/);
  assert.match(design, /nav a\[href="\/vk\.html"\]\.selected/);

  assert.match(design, /--nova-telegram:#38bdf8/);
  assert.match(design, /--nova-vk:#818cf8/);
  assert.match(design, /--nova-funpay:#22c55e/);
});


test("every NOVA module uses the same complete sidebar and active-page state", async () => {
  const pages = ["dashboard", "telegram", "vk", "users", "tickets", "server", "admins", "audit", "settings"];
  for (const page of pages) {
    const html = await readFile(new URL("../standalone-dashboard/public/" + page + ".html", import.meta.url), "utf8");
    for (const href of ["/dashboard.html", "/vk.html", "/telegram.html", "/users.html", "/tickets.html", "/server.html", "/admins.html", "/audit.html", "/settings.html"]) {
      assert.ok(html.includes('href="' + href + '"'), page + " sidebar is missing " + href);
    }
    assert.match(html, /class="nova-sidebar-toggle" id="nova-sidebar-toggle"/, page + " has a different sidebar toggle");
    assert.match(html, /class="selected" aria-current="page"/, page + " does not mark its active section");
    assert.match(html, /class="side-bottom"/, page + " is missing the shared sidebar footer");
    assert.match(html, /id="logout"/, page + " is missing the shared logout control");
  }
});
 
test("all NOVA sections share the same three-platform header switch", async () => {
  for (const page of ["dashboard", "telegram", "vk", "users", "tickets", "server", "admins", "audit", "settings"]) {
    const html = await readFile(new URL("../standalone-dashboard/public/" + page + ".html", import.meta.url), "utf8");
    assert.match(html, /class="platform-switch"/, page + " missing platform switch");
    for (const [platform, href] of [["telegram", "telegram"], ["vk", "vk"]]) {
      assert.match(html, new RegExp('class="platform-link ' + platform + '" href="/' + href + '\\.html"'), page + " missing " + platform);
    }
  }

  assert.match(css, /platform-link\.telegram\[aria-current="page"\]/);
  assert.match(css, /platform-link\.vk\[aria-current="page"\]/);
});
 
test("owner password recovery is token-gated, rate-limited and revokes all sessions", async () => {
  const html = await readFile(new URL("../standalone-dashboard/public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../standalone-dashboard/public/app.js", import.meta.url), "utf8");
  const auth = await readFile(new URL("../standalone-dashboard/functions/api/auth.js", import.meta.url), "utf8");
  assert.match(html, /id="show-recovery"/);
  assert.match(html, /id="recovery"/);
  assert.match(app, /reset-password/);
  assert.match(auth, /env\.NOVA_OWNER_RESET_TOKEN/);
  assert.match(auth, /Too many attempts|Слишком много попыток/);
  assert.match(auth, /DELETE FROM sessions/);
  assert.match(auth, /must_change=0/);
  assert.match(auth, /body\.newPassword\.length<12/);
  assert.match(auth, /diff!==0/);
  assert.match(auth, /owner_recovery_used/);
  assert.match(auth, /INSERT OR IGNORE INTO owner_recovery_used/);
  assert.match(auth, /уже использован/);
});

test("every NOVA section uses the same icon-led BotPanel navigation", async()=>{
  const pages=["dashboard","telegram","vk","users","tickets","server","admins","audit","settings"];
  const css=await readFile(new URL("../standalone-dashboard/public/style.css",import.meta.url),"utf8");
  for(const page of pages){
    const html=await readFile(new URL("../standalone-dashboard/public/"+page+".html",import.meta.url),"utf8");
    assert.match(html,/<nav aria-label="Основная навигация">/,page+" missing shared sidebar");
    for(const href of ["/dashboard.html","/vk.html","/telegram.html","/users.html","/tickets.html","/server.html","/admins.html","/audit.html","/settings.html"])
      assert.ok(html.includes('href="'+href+'"'),page+" missing "+href);
  }
  for(const href of ["/dashboard.html","/vk.html","/telegram.html","/users.html","/tickets.html","/server.html","/admins.html","/audit.html","/settings.html"])
    assert.ok(css.includes('a[href="'+href+'"]::before'),"missing sidebar icon for "+href);
});


test("dashboard includes BotPanel-style motion and respects reduced-motion preferences", async()=>{
  const css=await readFile(new URL("../standalone-dashboard/public/style.css",import.meta.url),"utf8");
  const html=await readFile(new URL("../standalone-dashboard/public/dashboard.html",import.meta.url),"utf8");
  assert.match(css,/@keyframes nova-panel-appear/);
  assert.match(css,/@keyframes nova-panel-spin/);
  assert.match(css,/@keyframes nova-panel-pulse/);
  assert.match(css,/\.nova-botpanel-dashboard \.metric:hover/);
  assert.match(css,/\.nova-botpanel-dashboard \.widget-dot\.active/);
  assert.match(css,/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(html,/id="nova-scene-motion"/);
  assert.match(html,/id="nova-scene-expand"/);
  assert.match(html,/id="refresh-monitor"/);
});


test("monitoring panorama supports keyboard navigation and animation toggle",async()=>{
  const html=await readFile(new URL("../standalone-dashboard/public/dashboard.html",import.meta.url),"utf8");
  const js=await readFile(new URL("../standalone-dashboard/public/dashboard.js",import.meta.url),"utf8");
  assert.match(html,/id="nova-monitor-scene" tabindex="0"/);
  assert.match(html,/Стрелки влево и вправо переключают показатели/);
  assert.match(js,/e\.key==="ArrowLeft"/);
  assert.match(js,/e\.key==="ArrowRight"/);
  assert.match(js,/e\.key===" ".*nova-scene-motion/);
});


test("shared BotPanel-inspired entrance and navigation motion is enabled across NOVA sections",async()=>{
  const css=await readFile(new URL("../standalone-dashboard/public/style.css",import.meta.url),"utf8");
  const js=await readFile(new URL("../standalone-dashboard/public/dashboard.js",import.meta.url),"utf8");
  assert.match(css,/@keyframes nova-view-enter/);
  assert.match(css,/@keyframes nova-nav-enter/);
  assert.match(css,/\.console\.nova-ui-ready>\.main/);
  assert.match(css,/\.console>aside nav>a:hover/);
  assert.match(css,/\.console \.main dialog\[open\]/);
  assert.match(css,/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(js,/classList\.add\("nova-ui-ready"\)/);
  for(const page of ["dashboard","telegram","vk","users","tickets","server","admins","audit","settings"]){
    const html=await readFile(new URL("../standalone-dashboard/public/"+page+".html",import.meta.url),"utf8");
    assert.match(html,/<script[^>]+src="\/dashboard\.js"/,page+" must load shared motion controller");
    assert.match(html,/class="[^"]*\bconsole\b[^"]*"/,page+" must use shared shell");
  }
});

test("dashboard metrics reads guard settings before calculating protection indicators", () => {
  const guardDeclaration = dashboard.indexOf("const guards=d.guardSettings||[],activeBots=");
  const guardUse = dashboard.indexOf("guardActiveCount=guards.filter");
  assert.ok(guardDeclaration >= 0 && guardUse > guardDeclaration);
  assert.equal((dashboard.match(/const guards=d\.guardSettings\|\|\[\]/g) || []).length, 1);
});

test("audit journal exports the currently filtered page as CSV", async () => {
  const html = await readFile(new URL("../standalone-dashboard/public/audit.html", import.meta.url), "utf8");
  const auditJs = await readFile(new URL("../standalone-dashboard/public/audit.js", import.meta.url), "utf8");
  assert.match(html, /id="audit-export"/);
  assert.match(auditJs, /async function exportAudit\(\)/);
  assert.match(dashboard, /nova-audit-page-/);
  assert.match(dashboard, /currentAuditItems=items/);
});


test("audit journal supports date range filtering in the UI, API and CSV export", async () => {
  const html = await readFile(new URL("../standalone-dashboard/public/audit.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../standalone-dashboard/public/audit.js", import.meta.url), "utf8");
  const api = await readFile(new URL("../standalone-dashboard/functions/api/integrations.js", import.meta.url), "utf8");
  assert.match(html, /id="audit-from"/);
  assert.match(html, /id="audit-to"/);
  assert.match(js, /auditFrom:\$\("#audit-from"\)\.value/);
  assert.match(js, /auditTo:\$\("#audit-to"\)\.value/);
  assert.match(api, /date\(created_at\)>=date\(\?\)/);
  assert.match(api, /date\(created_at\)<=date\(\?\)/);
  assert.match(js, /query\.set\("auditExport","1"\)/);
});


test("audit date range rejects impossible dates and reversed ranges before querying D1", async () => {
  const api = await readFile(new URL("../standalone-dashboard/functions/api/integrations.js", import.meta.url), "utf8");
  assert.match(api, /validAuditDate=value=>\/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\/\.test\(value\)/);
  assert.match(api, /Укажи корректные даты фильтра/);
  assert.match(api, /Начальная дата не может быть позже конечной/);
  assert.match(api, /auditFrom&&auditTo&&auditFrom>auditTo/);
});


test("audit date controls prevent reversed ranges before requests and exports", async () => {
  const js = await readFile(new URL("../standalone-dashboard/public/audit.js", import.meta.url), "utf8");
  assert.match(js, /function syncDateBounds\(\)/);
  assert.match(js, /to\.min=from\.value/);
  assert.match(js, /from\.max=to\.value/);
  assert.match(js, /function validDateRange\(\)/);
  assert.match(js, /Начальная дата позже конечной/);
  assert.match(js, /async function load\(\)\{if\(state\.busy\|\|!validDateRange\(\)\)return;/);
  assert.match(js, /async function exportAudit\(\)\{if\(!validDateRange\(\)\)return;/);
});


test("audit CSV neutralizes spreadsheet formula injection in exported fields", async () => {
  const js = await readFile(new URL("../standalone-dashboard/public/audit.js", import.meta.url), "utf8");
  assert.match(js, /function csvCell\(value\)/);
  assert.match(js, /\[=\+@-\]/);
  assert.match(js, /text="'"\+text/);
  assert.match(js, /replace\(\/"\/g,'""'\)/);
});


test("dashboard audit CSV neutralizes spreadsheet formula injection", () => {
  assert.match(dashboard, /const quote=value=>\{let text=String\(value\?\?\"\"\);/);
  assert.match(dashboard, /\[=\+@-\]/);
  assert.match(dashboard, /text=\"'\"\+text/);
  assert.match(dashboard, /replace\(\/\"\/g,'\"\"'\)/);
});

test("overview keeps useful clock widgets and moves server controls off the home page", async () => {
  const home = await readFile(new URL("../standalone-dashboard/public/dashboard.html", import.meta.url), "utf8");
  const server = await readFile(new URL("../standalone-dashboard/public/server.html", import.meta.url), "utf8");
  const script = await readFile(new URL("../standalone-dashboard/public/dashboard.js", import.meta.url), "utf8");
  assert.match(home, /id="nova-local-clock"/);
  assert.match(home, /id="nova-local-date"/);
  assert.match(home, /href="\/server\.html"/);
  assert.doesNotMatch(home, /id="managed-protection-form"/);
  assert.doesNotMatch(home, /id="member-moderation-form"/);
  assert.match(server, /id="managed-protection-form"/);
  assert.match(server, /id="member-moderation-form"/);
  assert.match(script, /Intl\.DateTimeFormat/);
});


test("Cloudflare VK bot keeps command guides without sending reply keyboards", async () => {
  const menu = await readFile(new URL("../standalone-dashboard/functions/lib/bot-menu.js", import.meta.url), "utf8");
  const webhook = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/vk.js", import.meta.url), "utf8");
  for (const name of ["main:", "room:", "profile:", "chat:", "moderation:", "team:", "reports:", "family:", "money:", "bank:", "sanctions:", "roles:", "business:", "games:", "guesses:", "guide:", "logs:"]) assert.match(menu, new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(menu, /type:"callback"/);
  assert.doesNotMatch(webhook, /params\.keyboard/);
  assert.match(webhook, /guide\(raw/);
});

test("Telegram webhook uses Russian-only command help and keeps callback compatibility", async () => {
  const webhook = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/telegram.js", import.meta.url), "utf8");
  assert.match(webhook, /processChatCommand/);
  assert.match(webhook, /inline_keyboard/);
  assert.doesNotMatch(webhook, /commands_en|languageKeyboard/);
  assert.match(webhook, /РУССКИЕ КОМАНДЫ/);
  assert.match(webhook, /commands.html/);
  assert.match(webhook, /callback_query/);
  assert.match(webhook, /startGuessRound/);
  assert.match(webhook, /guessNumber/);
});


test("NOVA owner DM panel supports cross-platform broadcast and owner conversation bans", async () => {
  const webhook = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/vk.js", import.meta.url), "utf8");
  const protection = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/chat-protection.js", import.meta.url), "utf8");
  assert.match(webhook, /actor!==ownerId/);
  assert.match(webhook, /panel:"broadcast"/);
  assert.match(webhook, /panel:"chatban"/);
  assert.match(webhook, /админрассылка/);
  assert.match(webhook, /админбанбеседы/);
  assert.match(webhook, /админразбанбеседы/);
  assert.match(webhook, /https:\/\/vk\.ru\/orgaps/);
  assert.match(webhook, /https:\/\/t\.me\/vlodt/);
  assert.match(protection, /owner_blocked/);
});

test("VK menu action steps persist target selection and explicit confirmation", async () => {
  const vk = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/vk.js", import.meta.url), "utf8");
  assert.match(vk, /CREATE TABLE IF NOT EXISTS nova_vk_menu_steps/);
  assert.match(vk, /async function advanceVkMenu/);
  assert.match(vk, /stage:"confirm"/);
  assert.match(vk, /согласен\\s\+/);
  assert.match(vk, /processModeration\(env,"vk"/);
  assert.match(vk, /"мастер положить":"deposit"/);
});

test("NOVA wallet supports bank deposits and withdrawals without negative balances", async () => {
  const features = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/chat-features.js", import.meta.url), "utf8");
  assert.match(features, /bank INTEGER NOT NULL DEFAULT 0/);
  assert.match(features, /balance=balance-\?,bank=bank\+\? WHERE platform=\? AND user_id=\? AND balance>=\?/);
  assert.match(features, /balance=balance\+\?,bank=bank-\? WHERE platform=\? AND user_id=\? AND bank>=\?/);
});


test("shared command aliases cover user and staff command names", async () => {
  const aliases = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/command-aliases.js", import.meta.url), "utf8");
  const chat = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/chat-features.js", import.meta.url), "utf8");
  const moderation = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/moderation.js", import.meta.url), "utf8");
  const telegram = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/telegram.js", import.meta.url), "utf8");
  const vk = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/vk.js", import.meta.url), "utf8");
  for (const command of ["getid","stats","thanks","topthanks","buyvip","warnhistory","getban","warnlist","addsenmoder","addadmin","addsenadmin","addzsa","clearwarn","gssnick","srroleall"]) assert.match(aliases, new RegExp(command));
  assert.match(chat, /normalizeBotCommand\(input\)/);
  assert.match(moderation, /normalizeBotCommand\(message\?\.text\)/);
  assert.match(telegram, /normalizeBotCommand\(telegramActionCommand\(menuText\)\|\|incoming\.text\)/);
  assert.match(vk, /normalizeBotCommand\(message\?\.text\)/);
  assert.match(telegram, /botAlternativeHelp/);
  assert.match(vk, /botAlternativeHelp/);
});


test("moderation commands include warning, ban, mute and staff lists", async () => {
  const moderation = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/moderation.js", import.meta.url), "utf8");
  for (const command of ["warnhistory","getwarn","warnlist","getban","banlist","mutelist","staff","getnick","nlist","nonick","getbynick","getacc","setnick","removenick","delete"]) assert.match(moderation, new RegExp(command));
  assert.match(moderation, /nova_chat_sanctions/);
  assert.match(moderation, /getChatAdministrators/);
  assert.match(moderation, /messages\.delete/);
  assert.match(moderation, /нужна роль NOVA/);
});


test("economy commands include charity, VIP, promo and selectable help styles", async () => {
  const features = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/chat-features.js", import.meta.url), "utf8");
  assert.match(features, /nova_charity_donations/);
  assert.match(features, /nova_promo_codes/);
  assert.match(features, /vip_until/);
  assert.match(features, /nova_help_preferences/);
  assert.match(features, /c==="topthanks"/);
  assert.match(features, /c==="buyvip"/);
  assert.match(features, /c==="helpstyle"/);
});


test("chat staff roles and configuration commands are role-gated", async () => {
  const moderation = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/moderation.js", import.meta.url), "utf8");
  assert.match(moderation, /CREATE TABLE IF NOT EXISTS nova_chat_roles/);
  for (const command of ["addmoder","removerole","addsenmoder","addadmin","addsenadmin","addzsa","settings","serverinfo","filter"]) assert.match(moderation, new RegExp('"'+command+'"'));
  assert.match(moderation, /actorRank<=desired\.rank/);
  assert.match(moderation, /Нельзя изменить роль участника с равным или более высоким уровнем/);
});


test("alternate moderation commands reset warnings and expose scoped audit logs", async () => {
  const moderation = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/moderation.js", import.meta.url), "utf8");
  const aliases = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/command-aliases.js", import.meta.url), "utf8");
  assert.match(moderation, /command==="clearwarn"/);
  assert.match(moderation, /DELETE FROM nova_warnings WHERE platform=\? AND chat_id=\? AND user_id=\?/);
  for (const command of ["logadmin","logkick","logban","mutelogs","invlogs"]) assert.match(moderation, new RegExp(command));
  assert.match(aliases, /бан/);
  assert.doesNotMatch(aliases, /aban/);
  assert.match(aliases, /clearwarn/);
});

test("moderation activity and nickname history commands use recorded chat data", async () => {
  const moderation = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/moderation.js", import.meta.url), "utf8");
  assert.match(moderation, /command==="onlinelist"\|\|command==="inactivelist"/);
  assert.match(moderation, /last_seen>=datetime\('now','-15 minutes'\)/);
  assert.match(moderation, /last_seen<datetime\('now','-30 days'\)/);
  assert.match(moderation, /CREATE TABLE IF NOT EXISTS nova_nick_history/);
  assert.match(moderation, /command==="nickhistory"/);
});

test("quiet mode is gated and enforced by both bot webhooks", async () => {
  const moderation = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/moderation.js", import.meta.url), "utf8");
  const protection = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/chat-protection.js", import.meta.url), "utf8");
  assert.match(moderation, /command==="quiet"/);
  assert.match(moderation, /novaRank<5/);
  assert.match(protection, /quiet_enabled/);
  assert.match(protection, /if\(!exempt\)/);
});

test("NOVA families persist membership, invitations, ranks and leader-only management", async () => {
  const features = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/chat-features.js", import.meta.url), "utf8");
  assert.match(features, /CREATE TABLE IF NOT EXISTS nova_families/);
  assert.match(features, /CREATE TABLE IF NOT EXISTS nova_family_members/);
  assert.match(features, /CREATE TABLE IF NOT EXISTS nova_family_invites/);
  assert.match(features, /c==="семья"/);
  for (const command of ["создать","пригласить","принять","отказаться","выйти","топ","ранг","выгнать","удалить"]) assert.ok(features.includes('sub==="'+command+'"'));
  assert.match(features, /expires_at>\?/);
  assert.match(features, /id!==String\(own\.leader_id\)/);
});

test("moderation resolves @usernames for Telegram cache and VK screen names", async () => {
  const moderation = await readFile(new URL("../standalone-dashboard/functions/api/webhooks/moderation.js", import.meta.url), "utf8");
  assert.match(moderation, /resolveModerationTarget/);
  assert.match(moderation, /lower\(username\)=lower\(\?\)/);
  assert.match(moderation, /apiVk\(token,"users\.get",\{screen_name:username\}\)/);
  assert.match(moderation, /parts\[0\].*resolveModerationTarget/s);
  assert.match(moderation, /\[a-zA-Z0-9_\.\]\{3,64\}/);
  assert.match(moderation, /LEFT JOIN nova_users u ON u\.platform=w\.platform AND u\.user_id=w\.user_id/);
  assert.match(moderation, /LEFT JOIN nova_users u ON u\.platform=s\.platform AND u\.user_id=s\.user_id/);
  assert.match(moderation, /x\.username\?"@"\+x\.username/);
  assert.match(moderation, /numericLink=username\.match\(\/\^id/);
});
