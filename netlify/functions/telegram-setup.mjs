import release from "../../.netlify/nova-release.mjs";
import {settings,telegramApi,appUrl,endpoint} from "./telegram.mjs";
import {readEnv} from "../lib/bot-state.mjs";

const commands=[
  ["start","Меню и мини-приложение"],["profile","Мой профиль и ID"],["balance","Баланс NOVA Coins"],
  ["daily","Получить ежедневный бонус"],["top","Рейтинг игроков"],["games","Игры NOVA"],
  ["dice","Бросить кубик"],["guess","Угадать число от 1 до 5"],["pay","Как перевести монеты"],
  ["rules","Правила"],["getwarn","Предупреждения в группе"],["help","Все команды"]
].map(([command,description])=>({command,description}));

// Only a matching, signed Netlify production deployment can configure Telegram.
// An existing webhook owned by a different project is left untouched.
export async function connectTelegram(event,{manifest=release,env=readEnv,fetch=globalThis.fetch}={}){
  const {site,deploy:d}=event??{};
  if(site?.name!=="novastudion" || !site.id || d?.siteId!==site.id ||
     d.context!=="production" || d.branch!=="main" || d.state!=="ready" ||
     !d.id || !/^[a-f0-9]{40}$/i.test(d.commitRef) || d.commitRef!==manifest.commit ||
     (manifest.deployId&&manifest.deployId!==d.id) || env("TELEGRAM_CONNECT")==="off") return "skipped";
  const cfg=settings(env);
  if(!cfg) return "missing_config";
  const call=(method,fields)=>telegramApi(fetch,cfg,method,fields);
  const {result:bot}=await call("getMe");
  if(!bot?.is_bot||bot.id!==cfg.id) return "check_token";
  const {result:prior}=await call("getWebhookInfo");
  if(typeof prior?.url!=="string") return "check_connection";
  if(prior.url && prior.url!==endpoint) return "other_webhook";
  const registered=await call("setWebhook",{
    url:endpoint,secret_token:cfg.secret,allowed_updates:["message","callback_query"],
    drop_pending_updates:false,max_connections:4
  });
  if(!registered.result) return "registration_failed";
  const [menu,list,check]=await Promise.all([
    call("setChatMenuButton",{menu_button:{type:"web_app",text:"Открыть NOVA",web_app:{url:appUrl}}}),
    call("setMyCommands",{commands}),call("getWebhookInfo")
  ]);
  if(check.result?.url!==endpoint) return "webhook_unverified";
  return menu.result&&list.result?"ready":"check_menu";
}

export default {
  async deploySucceeded(event){
    try {console.info("NOVA_TELEGRAM",await connectTelegram(event));}
    catch {console.error("NOVA_TELEGRAM setup_unavailable");}
  }
};
