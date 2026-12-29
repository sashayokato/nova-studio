import test from "node:test";
import assert from "node:assert/strict";
import {connectTelegram} from "../netlify/functions/telegram-setup.mjs";
import {appUrl,endpoint,settings} from "../netlify/functions/telegram.mjs";

const manifest={commit:"a".repeat(40),deployId:"example"};
const site={name:"novastudion",id:"project"};
const deploy={id:manifest.deployId,siteId:site.id,context:"production",branch:"main",state:"ready",commitRef:manifest.commit};
function fixture(url="",valid=true){
  const token="123456:"+"local-test-value-".repeat(2);
  const env=k=>k==="TELEGRAM_BOT_TOKEN"&&valid?token:"";
  const calls=[];
  const fetch=async (target,params)=>{
    const method=target.split("/").pop(), body=JSON.parse(params.body);
    calls.push({method,body});
    if(method==="getMe") return Response.json({ok:true,result:{is_bot:true,id:123456}});
    if(method==="getWebhookInfo") return Response.json({ok:true,result:{url}});
    if(method==="setWebhook") url=body.url;
    return Response.json({ok:true,result:true});
  };
  return {calls,env,run:(override={})=>connectTelegram({site,deploy:{...deploy,...override}},{env,manifest,fetch})};
}
test("Telegram — тестовая сборка и другой проект не меняют настройки", async()=>{
  const f=fixture();
  for(const d of [{context:"deploy-preview"},{siteId:"another"},{commitRef:"b".repeat(40)},{branch:"dev"},{state:"building"}])
    assert.equal(await f.run(d),"skipped");
  assert.equal(f.calls.length,0);
  assert.equal(await fixture("",false).run(),"missing_config");
  const existing=fixture("https://example.test/other");
  assert.equal(await existing.run(),"other_webhook");
  assert.deepEqual(existing.calls.map(x=>x.method),["getMe","getWebhookInfo"]);
});
test("Telegram — деплой настраивает секрет, меню и обработку на рабочем домене",async()=>{
  const f=fixture();
  assert.equal(await f.run(),"ready");
  const req=name=>f.calls.find(x=>x.method===name).body;
  const hook=req("setWebhook");
  assert.equal(hook.url,endpoint);
  assert.equal(hook.secret_token,settings(f.env).secret);
  assert.equal(hook.drop_pending_updates,false);
  assert.deepEqual(hook.allowed_updates,["message","callback_query"]);
  assert.equal(req("setChatMenuButton").menu_button.web_app.url,appUrl);
  assert.ok(req("setMyCommands").commands.some(c=>c.command==="start"));
  assert.equal(f.calls.filter(x=>x.method==="getWebhookInfo").length,2);
});
