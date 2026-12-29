import { createHash } from "node:crypto";
import { config, getBotStore, isId, readEnv, receiptExpiry, sameSecret, transact } from "../lib/bot-state.mjs";
import { handle, keyboard } from "../lib/bot-commands.mjs";
import { execute, settle } from "../lib/bot-moderation.mjs";
import { issueLogin } from "../lib/bot-auth.mjs";

const plain = (text, status = 200) => new Response(text, {
  status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store",
    ...(status === 405 ? { Allow: "POST" } : {}) }
});
const ok = () => plain("ok");
const unavailable = () => plain("temporarily unavailable", 503);

function messageKey(event, message) {
  let key;
  if ((typeof event.event_id === "string" && event.event_id.trim()) || isId(event.event_id)) {
    key = "event:" + event.event_id;
  } else if (isId(message.conversation_message_id)) {
    key = "conversation:" + message.conversation_message_id;
  } else if (isId(message.id)) {
    key = "message:" + message.id;
  } else return null;
  const digest = createHash("sha256").update(`${event.group_id}:${message.peer_id}:${key}`).digest();
  return { id: digest.subarray(0,16).toString("hex"), randomId: (digest.readUInt32BE(0) & 0x7fffffff) || 1 };
}

async function send(fetch, cfg, job) {
  const params = new URLSearchParams({
    peer_id: String(job.peer), random_id: String(job.randomId), message: job.message,
    access_token: cfg.token, v: "5.199"
  });
  if (job.menu) params.set("keyboard", keyboard(job.menu, job.inline));
  if (job.login) params.set("dont_parse_links","1");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const http = await fetch("https://api.vk.com/method/messages.send", {
        method: "POST", body: params, redirect: "error", signal: AbortSignal.timeout(2500),
        headers: { "Content-Type": "application/x-www-form-urlencoded" }
      });
      if (!http.ok) return { error: "HTTP_" + http.status, retry: true };
      const data = await http.json();
      if (!data?.error && data?.response != null) return { sent: true, fallback: attempt > 0 };
      const code = Number(data?.error?.error_code);
      if ([911,912].includes(code) && params.has("keyboard")) {
        params.delete("keyboard");
        continue;
      }
      if (!Number.isInteger(code)) return { error: "VK_RESPONSE", retry: true };
      // Permanent permission problems require an administrator, not another send.
      return { error: "VK_" + code, retry: ![5,7,15,100,901,902,911,912,917].includes(code) };
    } catch { return { error: "VK_NETWORK", retry: true }; }
  }
  return { error: "VK_KEYBOARD", retry: false };
}

async function dispatch(store, fetch, cfg, event, m, key, finish) {
  const result = await transact(store, cfg.group, (state, now) => {
    const prior = state.receipts[key.id];
    if (prior) {
      if (!prior.job) return { skip: true };
      if (prior.lease > now) return { skip: true, busy: true };
      // An interrupted moderation call may already have reached VK. Never replay
      // an external mutation when all we have is an expired claim.
      if (prior.job.effect) return { skip: true };
      prior.lease = now + 8000;
      return { job: prior.job };
    }
    const answer = handle(state, {...m,dashboard:false}, cfg, now);
    const receipt = state.receipts[key.id] = { until: receiptExpiry(now) };
    if (!answer) return {};
    state.activity.lastCommandAt = new Date(now).toISOString();
    const client = event.object?.client_info;
    const chat = Number(m.peer_id) >= 2_000_000_000;
    const inline = (chat || client?.keyboard === false) && client?.inline_keyboard !== false;
    const supportsText = !Array.isArray(client?.button_actions) || client.button_actions.includes("text");
    const hasKeyboard = inline || (!chat && client?.keyboard !== false);
    receipt.job = {
      peer: Number(m.peer_id), randomId: key.randomId, message: answer.message,
      menu: supportsText && hasKeyboard ? answer.menu : null, inline,
      ...(answer.login ? {login:true} : {}),
      ...(answer.effect ? {effect:answer.effect} : {})
    };
    receipt.lease = now + (answer.effect ? 60000 : 8000);
    return { job: receipt.job };
  });
  if (result.busy) return finish("busy", unavailable());
  if (!result.job) return finish(result.skip ? "duplicate" : "ignored", ok());

  if(result.job.effect) {
    const effect = result.job.effect;
    const outcome = await execute(effect,cfg,fetch);
    result.job = await transact(store,cfg.group,(state,now)=>{
      const receipt=state.receipts[key.id];
      if(!receipt?.job?.effect) return null;
      const answer=settle(state,cfg,effect,outcome,now);
      if(!answer) {
        delete receipt.job;
        delete receipt.lease;
        return null;
      }
      delete receipt.job.effect;
      receipt.job.message=answer.message;
      if(receipt.job.menu) receipt.job.menu=answer.menu;
      receipt.lease=now+8000;
      return receipt.job;
    });
    if(!result.job) return finish("moderated",ok());
  }
  let outbound=result.job;
  if(outbound.login) {
    if(outbound.peer!==Number(m.from_id) || outbound.peer>=2e9 || !cfg.owners.has(outbound.peer)) return finish("login_denied",ok());
    const login=await issueLogin(store,cfg,outbound.peer);
    if(!login?.code) return finish("login_unavailable",unavailable());
    // Build the message outside the receipt transaction. A raw login code must
    // never be written to profiles, retries, audit, logs or website parameters.
    outbound={...outbound,message:"🔐 NOVA · Кабинет владельца\n\nhttps://novastudion.netlify.app/manager.html#login="+login.code+
      "\n\nЕсли ссылка не открылась, вставь на сайте одноразовый код\n"+login.code+
      "\n\nСрок действия — 5 минут. Не пересылай код и ссылку. Если ты не запрашивал вход, не открывай их."};
  }
  const delivery = await send(fetch, cfg, outbound);
  await transact(store, cfg.group, (state, now) => {
    const receipt = state.receipts[key.id];
    if (!receipt?.job) return { skip: true };
    if (delivery.sent) {
      state.activity.lastSentAt = new Date(now).toISOString();
    } else {
      state.activity.lastErrorAt = new Date(now).toISOString();
      state.activity.lastErrorCode = delivery.error;
    }
    delete receipt.lease;
    if (!delivery.retry || outbound.login) delete receipt.job;
  });
  const buttons = delivery.fallback ? "fallback" : !result.job.menu ? "none" : result.job.inline ? "inline" : "persistent";
  const stage = delivery.sent ? "answered" : delivery.retry ? "queued" : "failed";
  return finish(stage, delivery.retry ? unavailable() : ok(), buttons, delivery.error);
}

export function createCallback({ store, env = readEnv, fetch = globalThis.fetch, trace } = {}) {
  return async req => {
    // Trace only fixed labels, never request fields, response bodies or exception details.
    let scope;
    const finish = (stage, response, buttons, error) => {
      const code = error && (/^(?:VK_(?:[0-9]{1,5}|NETWORK|RESPONSE|KEYBOARD)|HTTP_[1-5][0-9]{2})$/.test(error) ? error : "OTHER");
      try { trace?.({ method: req.method === "POST" ? "POST" : "other", stage, status: response.status, scope, buttons, code }); }
      catch { /* Logging must not alter VK acknowledgements. */ }
      return response;
    };
    if (req.method !== "POST") return finish("method", plain("method not allowed", 405));
    let event;
    try { event = await req.json(); } catch { return finish("bad_json", plain("bad request", 400)); }
    if (!event || typeof event.type !== "string") return finish("bad_event", plain("bad request", 400));
    const cfg = config(env);
    if (!cfg.group) return finish("group_not_configured", unavailable());
    if (!cfg.secret) return finish("secret_not_configured", unavailable());
    if (!isId(event.group_id) || Number(event.group_id) !== cfg.group) return finish("group_mismatch", plain("forbidden", 403));
    if (!sameSecret(event.secret, cfg.secret)) {
      return finish(event.secret ? "secret_mismatch" : "secret_missing", plain("forbidden", 403));
    }
    if (event.type === "confirmation") return cfg.code ? finish("confirmation", plain(cfg.code)) : finish("code_not_configured", unavailable());
    if (event.type !== "message_new") return finish("unsupported_event", ok());
    const m = event.object?.message || event.object;
    if (!m || !isId(m.from_id) || !isId(m.peer_id)) return finish("invalid_sender", ok());
    scope = Number(m.peer_id) >= 2_000_000_000 ? "chat" : "dm";
    if (Number(m.out) === 1 || (m.action && (scope!=="chat" || !["chat_invite_user","chat_invite_user_by_link","chat_invite_user_by_call","chat_invite_user_by_message_request"].includes(m.action.type)))) return finish("outgoing_or_action", ok());
    if (!cfg.token) return finish("token_not_configured", unavailable());
    const key = messageKey(event, m);
    if (!key) return finish("missing_id", plain("missing message id", 400));
    try {
      return await dispatch(store ?? await getBotStore(), fetch, cfg, event, m, key, finish);
    } catch {
      return finish("state_unavailable", unavailable());
    }
  };
}
export default createCallback({ trace: entry => console.info("NOVA_CALLBACK", JSON.stringify(entry)) });
