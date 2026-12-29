import { sessionOwner } from "../lib/bot-auth.mjs";
import { asRole, audit, config, getBotStore, isId, readEnv, readState, receiptExpiry, roles,
  sameSecret, stats, transact } from "../lib/bot-state.mjs";

const json = (data, status=200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store" }
});
const fail = (error, status = 400) => json({error},status);
const unavailable = () => fail("Не удалось получить данные. Проверьте Netlify Blobs и повторите запрос.",503);

async function status(provided, cfg) {
  const view = {
    env: { VK_GROUP_TOKEN: !!cfg.token, VK_GROUP_ID: !!cfg.group, VK_CALLBACK_SECRET: !!cfg.secret,
      VK_CONFIRMATION_CODE: !!cfg.code, NOVA_OWNER_IDS: cfg.owners.size > 0 },
    storage: false, users: null, messages: null, warns: null,
    lastCommandAt: null, lastSentAt: null, lastErrorAt: null, lastErrorCode: null
  };
  try {
    const store = provided ?? await getBotStore();
    if (cfg.group) {
      const state = await readState(store, cfg.group);
      Object.assign(view, stats(state));
      for (const key of ["lastCommandAt", "lastSentAt", "lastErrorAt", "lastErrorCode"]) {
        view[key] = state.activity[key] ?? null;
      }
    } else {
      await store.get("nova/v2/health");
    }
    view.storage = true;
  } catch { /* Keep order and review moderation independent from bot diagnostics. */ }
  return json(view);
}

function profile(user, cfg) {
  const { id, xp, coins, messages, warns, lastDaily, joinedAt } = user;
  const role = asRole(user, cfg.owners);
  return { id, xp, coins, messages, warns, lastDaily, joinedAt, role, level: Math.floor(xp/100)+1,
    canWarn: cfg.owners.size > 0 && roles.indexOf(role) < 2 };
}
const missing = () => fail("Профиль не найден. Участник должен сначала написать боту.", 404);
async function moderate(store, cfg, body) {
  if (!cfg.group || !cfg.owners.size) return fail("Проверьте VK_GROUP_ID и NOVA_OWNER_IDS.", 503);
  if (!isId(body.id) || typeof body.requestId !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.requestId)) {
    return fail("Неверный ID участника или запроса.");
  }
  const id = Number(body.id), add = body.action === "bot-warn";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (add && (!reason || reason.length > 250)) return fail("Укажите причину от 1 до 250 символов.");
  const key = "admin:" + body.requestId.toLowerCase();
  const result = await transact(store, cfg.group, (state, now) => {
    const user = state.users[id];
    if (!user) return {skip:true, error:missing()};
    if (!profile(user, cfg).canWarn) return {skip:true, error:fail("Профиль защищён.",403)};
    const prior = state.receipts[key];
    if (prior) {
      if (prior.action !== body.action || prior.id !== id) return {skip:true, error:fail("ID запроса уже использован.",409)};
      return {skip:true, profile:profile(user,cfg)};
    }
    if (!add && !user.warns) return {skip:true, error:fail("Нет предупреждений для снятия.",409)};
    user.warns += add ? 1 : -1;
    audit(state, add ? "warn" : "unwarn", "web-admin", id, add ? {reason} : {}, now);
    state.receipts[key] = { until:receiptExpiry(now), action:body.action, id };
    return {profile:profile(user,cfg)};
  });
  return result.error ?? json({profile:result.profile});
}

async function dashboard(store) {
  const rows = async prefix => {
    const {blobs} = await store.list({prefix});
    const data = await Promise.all(blobs.map(b => store.get(b.key, {type:"json"})));
    return data.filter(Boolean).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  };
  const [reviews, orders] = await Promise.all([rows("reviews/"),rows("orders/")]);
  return json({reviews, orders});
}

async function manage(store, {id, action}) {
  if (typeof id !== "string" || !/^[a-f0-9-]+$/i.test(id)) return fail("Неверный ID");
  if (action === "delete-review" || action === "delete-order") {
    await store.delete(`${action==="delete-review" ? "reviews" : "orders"}/${id}`);
    return json({ok:true});
  }
  const review = action === "approve" || action === "hide";
  if (!review && action !== "order-done" && action !== "order-new") return fail("Неизвестное действие");
  const key = `${review ? "reviews" : "orders"}/${id}`;
  const entry = await store.getWithMetadata(key,{type:"json"});
  if (!entry) return fail(review ? "Отзыв не найден" : "Заявка не найдена",404);
  entry.data.status = {approve:"approved",hide:"hidden","order-done":"done","order-new":"new"}[action];
  const write = await store.setJSON(key,entry.data,{onlyIfMatch:entry.etag});
  return write.modified ? json({ok:true}) : fail("Запись изменилась. Обновите список.",409);
}

export function createAdmin({store, env = readEnv} = {}) {
  return async req => {
    const token = (env("ADMIN_TOKEN") || "").trim();
    if (!token || !sameSecret(req.headers.get("authorization"), "Bearer " + token)) {
      return fail("Нет доступа. Проверьте ADMIN_TOKEN в Netlify.", 401);
    }
    const query = new URL(req.url).searchParams;
    try {
      if (req.method === "GET") {
        const bot = query.get("bot");
        if (bot === "status") return await status(store,config(env));
        if (bot === "profile") {
          const id = query.get("id"), cfg = config(env);
          if (!isId(id)) return fail("Укажите числовой VK ID.");
          if (!cfg.group) return fail("Проверьте VK_GROUP_ID.",503);
          const db=store??await getBotStore();
          if(!await sessionOwner(db,cfg,req)) return fail("Сначала войдите через VK на странице /manager.html.",403);
          const user = (await readState(db,cfg.group)).users[id];
          return user ? json({profile:profile(user,cfg)}) : missing();
        }
        if (bot !== null) return fail("Неизвестный раздел.");
        return await dashboard(store ?? await getBotStore());
      }
      if (req.method !== "POST") return fail("Method not allowed",405);
      let body;
      try { body = await req.json(); } catch { return fail("Некорректный запрос"); }
      if (!body || typeof body.action !== "string") return fail("Не указано действие.");
      const storage = store ?? await getBotStore();
      if (body.action === "bot-warn" || body.action === "bot-unwarn") {
        const cfg=config(env);
        if(!cfg.group || !cfg.owners.size) return fail("Проверьте настройки владельца.",503);
        if(!await sessionOwner(storage,cfg,req)) return fail("Сначала войдите через VK на странице /manager.html.",403);
        return await moderate(storage,cfg,body);
      }
      return await manage(storage,body);
    } catch { return unavailable(); }
  };
}
export default createAdmin();
