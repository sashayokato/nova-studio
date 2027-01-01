(()=>{const $=s=>document.querySelector(s);const notice=$("#action-notice");function announce(message){if(notice){notice.textContent=message;notice.classList.add("notice-visible");}}document.querySelectorAll("[data-notice]").forEach(b=>b.addEventListener("click",()=>announce(b.dataset.notice)));
const duration=ms=>{let s=Math.max(0,Math.floor(ms/1000)),d=Math.floor(s/86400);s%=86400;const h=Math.floor(s/3600);s%=3600;const m=Math.floor(s/60);return d?d+" дн. "+h+" ч.":h?h+" ч. "+m+" мин.":m+" мин.";};
const date=v=>v?new Date(v.replace(" ","T")+"Z").toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"—";
function bot(p,row,event){const configured=!!row,ok=configured&&Number(row.enabled)===1;const count=Number(event?.recent||0);const el=id=>$("#"+p+"-"+id);const updated=Date.parse(String(row?.updated_at||"").replace(" ","T")+"Z"),age=Number.isFinite(updated)?duration(Math.max(0,Date.now()-updated)):"время неизвестно";if(el("uptime"))el("uptime").textContent=ok?"Активен":configured?"Приостановлен":"Не подключён";if(el("load"))el("load").textContent=ok?(count===0?"Нет активности":count<20?"Низкая нагрузка":count<100?"Умеренная нагрузка":"Высокая нагрузка")+" · "+count+" событий / 5 мин · состояние изменено "+age+" назад":configured?"Приём событий приостановлен · состояние изменено "+age+" назад":"Нет данных о нагрузке";if(el("last"))el("last").textContent="Последнее событие: "+date(event?.last_event);if(el("dot"))el("dot").classList.toggle("active",ok);if(el("load-bar"))el("load-bar").style.width=Math.min(100,count)+"%";return ok;}
function renderHistory(d){
const hourly=d.hourly||[],types=d.types||[],chart=$("#history-chart"),end=Math.floor(Date.now()/3600000)*3600000,start=end-23*3600000;
const bins=Array.from({length:24},()=>0);
for(const item of hourly){const stamp=Date.parse(item.bucket.replace(" ","T")+":00:00Z");const index=Math.floor((stamp-start)/3600000);if(index>=0&&index<24)bins[index]+=Number(item.total||0);}
const max=Math.max(1,...bins);
if(chart)chart.innerHTML=bins.map((count,i)=>'<div class="chart-column" title="Час '+(i+1)+': '+count+' событий"><i style="height:'+Math.max(3,count/max*100)+'%"></i></div>').join("");
$("#history-total").textContent=bins.reduce((a,b)=>a+b,0);
$("#history-errors").textContent=Number(d.errors||0);
$("#history-types").textContent=types.length;
const safe=s=>String(s).replace(/[&<>"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));
$("#event-types").innerHTML=types.length?types.map(t=>'<div class="type-row"><span>'+safe(t.event_type)+'</span><b>'+Number(t.total)+'</b></div>').join(""):'<span class="muted">Нет зарегистрированных событий</span>';
}
let auditPage=1,auditPages=1,currentAuditItems=[];function renderAudit(d){const feed=$("#audit-feed"),page=d.auditPage||{items:d.audit||[],page:1,total:(d.audit||[]).length,pageSize:25};if(!feed)return;const safe=s=>String(s??"").replace(/[&<>"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));const labels={"integration.connected":"Подключение","integration.disconnected":"Отключение","integration.paused":"Приостановка","integration.resumed":"Возобновление","moderation.warn":"Предупреждение","moderation.ban":"Блокировка","moderation.kick":"Удаление","moderation.mute":"Мут","moderation.unmute":"Снятие мута","moderation.unban":"Разбан","moderation.auto_mute":"Автоматический мут","moderation.auto_ban":"Автоматический бан"};const items=page.items||[];currentAuditItems=items;auditPage=Number(page.page||1);auditPages=Math.max(1,Math.ceil(Number(page.total||0)/Number(page.pageSize||25)));feed.innerHTML=items.length?items.map(e=>'<div class="audit-row"><span class="audit-mark"></span><div class="audit-main"><b>'+safe(labels[e.action]||e.action)+'</b><small>'+safe(String(e.platform).toUpperCase())+' · '+safe(e.details)+'</small></div><time>'+safe(date(e.created_at))+'</time></div>').join(""):'<span class="muted">По выбранным фильтрам записей нет</span>';const info=$("#audit-page-info"),prev=$("#audit-prev"),next=$("#audit-next");if(info)info.textContent="Страница "+auditPage+" из "+auditPages+" · записей: "+Number(page.total||0);if(prev)prev.disabled=auditPage<=1;if(next)next.disabled=auditPage>=auditPages;}
async function loadAuditPage(page=1){const params=new URLSearchParams({auditPage:String(page),auditPlatform:$("#audit-platform")?.value||"all",auditAction:$("#audit-action")?.value||"all",auditChat:$("#audit-chat")?.value.trim()||"",auditTarget:$("#audit-target")?.value.trim()||"",auditQuery:$("#audit-query")?.value.trim()||""});const feed=$("#audit-feed");if(feed)feed.innerHTML='<span class="muted">Загружаем журнал…</span>';try{const response=await fetch("/api/integrations?"+params.toString(),{credentials:"include",cache:"no-store"}),data=await response.json();if(!response.ok)throw Error(data.error||"Ошибка загрузки журнала");renderAudit(data);}catch(error){if(feed)feed.textContent="Не удалось загрузить журнал: "+error.message;}}
function exportAuditPage(){if(!currentAuditItems.length){announce("На текущей странице журнала нет записей для экспорта.");return;}const columns=["created_at","platform","action","details"];const quote=value=>{let text=String(value??"");if(/^[\s\u0000-\u001f]*[=+@-]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};const csv="\uFEFF"+[columns.join(","),...currentAuditItems.map(item=>columns.map(key=>quote(item[key])).join(","))].join("\r\n");const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="nova-audit-page-"+auditPage+".csv";document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);announce("Текущая страница журнала экспортирована в CSV.");}\nfunction bindAuditControls(){const apply=$("#audit-apply"),prev=$("#audit-prev"),next=$("#audit-next"),exportButton=$("#audit-export");if(exportButton)exportButton.addEventListener("click",exportAuditPage);if(apply)apply.addEventListener("click",()=>loadAuditPage(1));if(prev)prev.addEventListener("click",()=>loadAuditPage(Math.max(1,auditPage-1)));if(next)next.addEventListener("click",()=>loadAuditPage(Math.min(auditPages,auditPage+1)));for(const id of ["audit-query","audit-chat","audit-target"])$("#"+id)?.addEventListener("keydown",e=>{if(e.key==="Enter")loadAuditPage(1);});}
let eventFilter="all";function renderLatest(d){const feed=$("#latest-events"),items=d.latest||[];if(!feed)return;const filtered=items.filter(e=>eventFilter==="all"||(eventFilter==="errors"?String(e.event_type).startsWith("error:"):e.platform===eventFilter));const safe=s=>String(s).replace(/[&<>"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));feed.innerHTML=filtered.length?filtered.map(e=>'<div class="feed-row '+(String(e.event_type).startsWith("error:")?"feed-error":"")+'"><span class="feed-platform">'+safe(String(e.platform).toUpperCase())+'</span><span class="feed-type">'+safe(e.event_type)+'</span><time>'+safe(new Date(e.received_at.replace(" ","T")+"Z").toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}))+'</time></div>').join(""):'<span class="muted">'+(items.length?"По этому фильтру событий нет":"Событий пока нет")+'</span>';}
const knownIntegrations=new Map();let knownManagedChats=[];let knownGuardSettings=[];let selectedManagedChat="";let metricsBusy=false;
function renderManagedControls(groups,guards){const select=$("#managed-chat-select"),meta=$("#managed-chat-meta"),protection=$("#managed-protection-form"),cooldowns=$("#managed-cooldown-form");if(!select||!protection||!cooldowns)return;if(Array.isArray(guards))knownGuardSettings=guards;const previous=selectedManagedChat||select.value;select.replaceChildren();for(const g of groups){const option=document.createElement("option");option.value=g.platform+"|"+g.chat_id;option.textContent=(g.platform==="vk"?"VK · ":"Telegram · ")+(g.title||g.chat_id)+" ("+g.chat_id+")";select.append(option);}if(!groups.length){const option=document.createElement("option");option.value="";option.textContent="Нет зарегистрированных групп";select.append(option);select.disabled=true;protection.querySelectorAll("input,textarea,button").forEach(x=>x.disabled=true);cooldowns.querySelectorAll("input,button").forEach(x=>x.disabled=true);if(meta)meta.textContent="Группы появятся после регистрации бота в чате.";return;}select.disabled=false;protection.querySelectorAll("input,textarea,button").forEach(x=>x.disabled=false);cooldowns.querySelectorAll("input,button").forEach(x=>x.disabled=false);const chosen=groups.find(g=>g.platform+"|"+g.chat_id===previous)||groups[0];selectedManagedChat=chosen.platform+"|"+chosen.chat_id;select.value=selectedManagedChat;const guard=knownGuardSettings.find(x=>x.platform===chosen.platform&&String(x.chat_id)===String(chosen.chat_id))||{};for(const form of [protection,cooldowns]){form.elements.platform.value=chosen.platform;form.elements.chatId.value=chosen.chat_id;}protection.elements.linksEnabled.checked=Number(guard.links_enabled??1)===1;protection.elements.floodEnabled.checked=Number(guard.flood_enabled??1)===1;protection.elements.floodLimit.value=guard.flood_limit||6;protection.elements.bannedWords.value=String(guard.banned_words||"").replace(/\\n/g,"\n");cooldowns.elements.publicCooldown.value=guard.public_cooldown||30;cooldowns.elements.commandCooldown.value=guard.command_cooldown||5;if(meta)meta.textContent=(chosen.platform==="vk"?"VK":"Telegram")+" · ID "+chosen.chat_id+" · обновлено "+date(chosen.updated_at);}
function renderModerationGroups(groups){const select=$("#moderation-chat-select");if(!select)return;const previous=select.value;select.replaceChildren();for(const g of groups){const option=document.createElement("option");option.value=g.platform+"|"+g.chat_id;option.textContent=(g.platform==="vk"?"VK · ":"Telegram · ")+(g.title||g.chat_id)+" ("+g.chat_id+")";select.append(option);}if(!groups.length){const option=document.createElement("option");option.value="";option.textContent="Нет зарегистрированных групп";select.append(option);}select.value=groups.some(g=>g.platform+"|"+g.chat_id===previous)?previous:(groups[0]?groups[0].platform+"|"+groups[0].chat_id:"");updateModerationActions();}
function updateModerationActions(){const select=$("#moderation-chat-select"),action=$("#moderation-command"),duration=$("#moderation-duration-wrap");if(!select||!action)return;const platform=(select.value.split("|")[0]||"telegram");for(const option of action.options){option.hidden=platform==="vk"&&!["warn","warns","kick"].includes(option.value);}if(action.selectedOptions[0]?.hidden)action.value="warn";if(duration)duration.hidden=action.value!=="mute";}
function bindModeration(){const form=$("#member-moderation-form"),select=$("#moderation-chat-select"),action=$("#moderation-command"),feedback=$("#moderation-feedback");if(!form||!select||!action)return;const search=$("#moderation-member-search"),results=$("#moderation-member-results"),target=$("#moderation-target-id"),load=$("#moderation-load-members");let loadedMembers=[];async function loadAutoPolicy(){const policyForm=$("#auto-moderation-form"),policyFeedback=$("#auto-moderation-feedback");if(!policyForm)return;const [platform,chatId]=select.value.split("|");if(platform!=="telegram"||!chatId){policyForm.hidden=true;if(policyFeedback)policyFeedback.textContent="Выбери Telegram-группу.";return;}policyForm.hidden=false;if(policyFeedback)policyFeedback.textContent="Загружаем правила…";try{const response=await fetch("/api/integrations",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({platform,action:"get-auto-moderation",chatId})}),data=await response.json();if(!response.ok)throw Error(data.error||"Не удалось загрузить правила.");const x=data.policy||{};policyForm.elements.enabled.checked=Number(x.enabled)===1;policyForm.elements.muteAt.value=x.mute_at??3;policyForm.elements.muteMinutes.value=x.mute_minutes??30;policyForm.elements.banEnabled.checked=Number(x.ban_enabled)===1;policyForm.elements.banAt.value=x.ban_at??5;if(policyFeedback)policyFeedback.textContent=Number(x.enabled)===1?"Автомодерация включена для этой группы.":"Автомодерация выключена для этой группы.";}catch(error){if(policyFeedback)policyFeedback.textContent="Ошибка: "+error.message;}}select.addEventListener("change",()=>{updateModerationActions();loadedMembers=[];if(results)results.replaceChildren(new Option("Нажми «Загрузить участников»",""));if(target)target.value="";loadAutoPolicy();});const policyForm=$("#auto-moderation-form");if(policyForm){policyForm.addEventListener("submit",async e=>{e.preventDefault();const [platform,chatId]=select.value.split("|"),button=policyForm.querySelector('button[type="submit"]'),feedback=$("#auto-moderation-feedback"),old=button.textContent;if(platform!=="telegram"||!chatId){if(feedback)feedback.textContent="Выбери Telegram-группу.";return;}const payload={platform,action:"set-auto-moderation",chatId,enabled:policyForm.elements.enabled.checked,muteAt:Number(policyForm.elements.muteAt.value),muteMinutes:Number(policyForm.elements.muteMinutes.value),banEnabled:policyForm.elements.banEnabled.checked,banAt:Number(policyForm.elements.banAt.value)};if(payload.banEnabled&&!window.confirm("Включить автоматический бан? Пользователь будет заблокирован при достижении указанного порога предупреждений."))return;button.disabled=true;button.textContent="Сохраняем…";try{const response=await fetch("/api/integrations",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}),data=await response.json();if(!response.ok)throw Error(data.error||"Не удалось сохранить правила.");if(feedback)feedback.textContent="✓ Правила автомодерации сохранены.";}catch(error){if(feedback)feedback.textContent="Ошибка: "+error.message;}finally{button.disabled=false;button.textContent=old;}});}if(load)load.addEventListener("click",async()=>{const [platform,chatId]=select.value.split("|"),old=load.textContent;if(!platform||!chatId){if(feedback)feedback.textContent="Сначала выбери группу.";return;}load.disabled=true;load.textContent="Загружаем…";if(feedback)feedback.textContent="Получаем список участников через API платформы…";try{const response=await fetch("/api/integrations",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({platform,action:"list-members",chatId})}),data=await response.json();if(!response.ok)throw Error(data.error||"Не удалось загрузить участников.");loadedMembers=data.members||[];if(results){results.replaceChildren();results.append(new Option(loadedMembers.length?"Выбери участника":"Участники не найдены",""));for(const m of loadedMembers){const option=new Option(m.name+" · "+m.role+" · ID "+m.id,m.id);option.dataset.name=m.name;option.dataset.username=m.username||"";results.append(option);}}if(feedback)feedback.textContent=platform==="telegram"?"Найдено администраторов: "+loadedMembers.length+". Telegram не предоставляет боту полный список обычных участников.":"Загружено участников беседы: "+loadedMembers.length+".";if(search)search.value="";}catch(error){if(feedback)feedback.textContent="Ошибка загрузки: "+error.message;}finally{load.disabled=false;load.textContent=old;}});if(search&&results)search.addEventListener("input",()=>{const q=search.value.trim().toLowerCase();for(const option of results.options){if(!option.value)continue;option.hidden=!!q&&!((option.textContent+" "+option.value+" "+option.dataset.username).toLowerCase().includes(q));}});if(results)results.addEventListener("change",()=>{if(target)target.value=results.value;const member=loadedMembers.find(x=>x.id===results.value);if(member&&search)search.value=member.name;});const cardButton=$("#moderation-open-card"),card=$("#moderation-participant-card");if(cardButton)cardButton.addEventListener("click",async()=>{const [platform,chatId]=select.value.split("|"),targetId=(target?.value||"").trim();if(!platform||!chatId||!/^\\d{1,20}$/.test(targetId)){if(feedback)feedback.textContent="Выбери группу и укажи ID участника.";return;}const old=cardButton.textContent;cardButton.disabled=true;cardButton.textContent="Загружаем карточку…";if(card){card.hidden=false;$("#participant-card-feedback").textContent="Загружаем историю участника…";}try{const response=await fetch("/api/integrations",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({platform,action:"participant-card",chatId,targetId})}),data=await response.json();if(!response.ok)throw Error(data.error||"Не удалось загрузить карточку.");const member=loadedMembers.find(x=>x.id===targetId),identity=$("#participant-card-identity"),stats=$("#participant-card-stats"),warnings=$("#participant-card-warnings"),history=$("#participant-card-history"),status=$("#participant-card-feedback"),safe=s=>String(s??"").replace(/[&<>"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));if(identity)identity.textContent=(member?.name?member.name+" · ":"")+String(platform).toUpperCase()+" · группа "+chatId+" · ID "+targetId;const count=(key)=>Number((data.counts||[]).find(x=>x.action==="moderation."+key)?.total||0);const warnItems=data.warnings||[],historyItems=data.history||[];if(stats)stats.innerHTML='<div><b>'+warnItems.length+'</b><small>Активных предупреждений</small></div><div><b>'+(count("mute")+count("auto_mute"))+'</b><small>Мутов</small></div><div><b>'+(count("ban")+count("auto_ban"))+'</b><small>Блокировок</small></div><div><b>'+count("kick")+'</b><small>Удалений</small></div>';if(warnings)warnings.innerHTML=warnItems.length?warnItems.map(x=>'<div class="participant-history-item"><b>'+safe(x.reason)+'</b><small>Модератор '+safe(x.moderator_id)+' · '+safe(date(x.created_at))+'</small></div>').join(""):'<span class="muted">Предупреждений нет.</span>';const labels={"moderation.warn":"Предупреждение","moderation.ban":"Блокировка","moderation.kick":"Удаление","moderation.mute":"Мут","moderation.unmute":"Снятие мута","moderation.unban":"Разбан","moderation.auto_mute":"Автоматический мут","moderation.auto_ban":"Автоматическая блокировка","moderation.warnings_reset":"Сброс предупреждений"};if(history)history.innerHTML=historyItems.length?historyItems.map(x=>'<div class="participant-history-item"><b>'+safe(labels[x.action]||x.action)+'</b><small>'+safe(x.details)+' · '+safe(date(x.created_at))+'</small></div>').join(""):'<span class="muted">Действий модерации нет.</span>';if(status)status.textContent="Показаны последние "+warnItems.length+" предупреждений и "+historyItems.length+" действий."; }catch(error){const status=$("#participant-card-feedback");if(status)status.textContent="Ошибка: "+error.message;}finally{cardButton.disabled=false;cardButton.textContent=old;}});const resetWarnings=$("#participant-reset-warnings");if(resetWarnings)resetWarnings.addEventListener("click",async()=>{const [platform,chatId]=select.value.split("|"),targetId=(target?.value||"").trim();if(!platform||!chatId||!/^\\d{1,20}$/.test(targetId)){if(feedback)feedback.textContent="Выбери группу и укажи ID участника.";return;}if(!window.confirm("Сбросить все предупреждения этого участника в выбранной группе? Записи будут удалены, действие попадёт в аудит."))return;const old=resetWarnings.textContent;resetWarnings.disabled=true;resetWarnings.textContent="Сбрасываем…";const status=$("#participant-card-feedback");try{const response=await fetch("/api/integrations",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({platform,action:"reset-warnings",chatId,targetId})}),data=await response.json();if(!response.ok)throw Error(data.error||"Не удалось сбросить предупреждения.");if(status)status.textContent="Сброшено предупреждений: "+data.removed+".";if(cardButton)cardButton.click();}catch(error){if(status)status.textContent="Ошибка сброса: "+error.message;}finally{resetWarnings.disabled=false;resetWarnings.textContent=old;}});select.addEventListener("change",updateModerationActions);action.addEventListener("change",updateModerationActions);form.addEventListener("submit",async e=>{e.preventDefault();const [platform,chatId]=select.value.split("|"),targetId=form.elements.targetId.value.trim(),command=action.value,button=form.querySelector('button[type="submit"]'),old=button.textContent;if(!platform||!chatId||!/^\\d{1,20}$/.test(targetId)){if(feedback)feedback.textContent="Выбери группу и укажи корректный ID участника.";return;}if(platform==="vk"&&!["warn","warns","kick"].includes(command)){if(feedback)feedback.textContent="Это действие пока не поддерживается VK.";return;}button.disabled=true;button.textContent="Выполняем…";if(feedback)feedback.textContent="Проверяем права и отправляем запрос платформе…";try{const response=await fetch("/api/integrations",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({platform,action:"moderate-user",chatId,targetId,command,minutes:Number(form.elements.minutes.value||30),reason:form.elements.reason.value.trim()})}),data=await response.json();if(!response.ok)throw Error(data.error||"Действие не выполнено.");if(feedback)feedback.textContent="✓ "+data.result;form.elements.reason.value="";await metrics();}catch(error){if(feedback)feedback.textContent="Ошибка: "+error.message;}finally{button.disabled=false;button.textContent=old;}});updateModerationActions();loadAutoPolicy();}
function bindManagedControls(){const select=$("#managed-chat-select"),protection=$("#managed-protection-form"),cooldowns=$("#managed-cooldown-form"),feedback=$("#managed-chat-feedback");if(!select||!protection||!cooldowns)return;select.addEventListener("change",()=>{selectedManagedChat=select.value;renderManagedControls(knownManagedChats,knownGuardSettings);});async function save(form,payload,buttonText){const button=form.querySelector('button[type="submit"]'),old=button.textContent;button.disabled=true;button.textContent="Сохраняем…";if(feedback)feedback.textContent="Отправляем настройки на сервер NOVA…";try{const response=await fetch("/api/integrations",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}),data=await response.json();if(!response.ok)throw Error(data.error||"Не удалось сохранить настройки.");if(feedback)feedback.textContent="✓ "+buttonText+" сохранены для "+payload.chatId+".";await metrics();}catch(error){if(feedback)feedback.textContent="Ошибка: "+error.message;}finally{button.disabled=false;button.textContent=old;}}protection.addEventListener("submit",e=>{e.preventDefault();save(protection,{platform:protection.elements.platform.value,action:"set-protection",chatId:protection.elements.chatId.value,linksEnabled:protection.elements.linksEnabled.checked,floodEnabled:protection.elements.floodEnabled.checked,floodLimit:Number(protection.elements.floodLimit.value),bannedWords:protection.elements.bannedWords.value},"Настройки защиты");});cooldowns.addEventListener("submit",e=>{e.preventDefault();save(cooldowns,{platform:cooldowns.elements.platform.value,action:"set-cooldowns",chatId:cooldowns.elements.chatId.value,publicCooldown:Number(cooldowns.elements.publicCooldown.value),commandCooldown:Number(cooldowns.elements.commandCooldown.value)},"Паузы команд");});}
async function metrics(){if(metricsBusy)return;metricsBusy=true;const refresh=$("#refresh-monitor");if(refresh){refresh.disabled=true;refresh.classList.add("is-loading");}try{const r=await fetch("/api/integrations",{credentials:"include",cache:"no-store"});if(!r.ok)throw Error("HTTP "+r.status);const d=await r.json(),rows=d.integrations||[],events=d.events||[];window.NOVAUpdateScene?.(d);for(const item of rows)knownIntegrations.set(item.platform,item);const row=p=>rows.find(x=>x.platform===p)||knownIntegrations.get(p)||null,event=p=>events.find(x=>x.platform===p);const t=bot("telegram",row("telegram"),event("telegram")),v=bot("vk",row("vk"),event("vk"));$("#bots-online").textContent=(Number(t)+Number(v))+" / 2";$("#bots-online-detail").textContent="Активны: "+(Number(t)+Number(v))+" · подключены: "+rows.length;const recent=events.reduce((n,e)=>n+Number(e.recent||0),0),total=events.reduce((n,e)=>n+Number(e.total||0),0);$("#events-rate").textContent=recent;$("#events-total").textContent=total;const guards=d.guardSettings||[],activeBots=Number(t)+Number(v),guardActiveCount=guards.filter(g=>Number(g.links_enabled)===1||Number(g.flood_enabled)===1).length;const managedCount=(d.managedChats||knownManagedChats||[]).length;const setPanorama=(id,value,detail,ratio)=>{const el=$("#"+id);if(el)el.textContent=value;const tile=el?.closest(".panorama-view");if(tile)tile.style.setProperty("--panorama-progress",Math.max(0,Math.min(100,ratio))+"%");const note=$("#"+id.replace("-value","-detail"));if(note)note.textContent=detail;};setPanorama("panorama-bots-value",activeBots+" / 2",activeBots===2?"Обе платформы активны":activeBots===1?"Активна одна платформа":"Нет активных платформ",activeBots/2*100);setPanorama("panorama-events-value",String(recent),recent+" событий за последние 5 минут",Math.min(100,recent/100*100));setPanorama("panorama-shield-value",guardActiveCount+" / "+managedCount,managedCount?guardActiveCount+" чатов с активной защитой":"Нет зарегистрированных чатов",managedCount?guardActiveCount/managedCount*100:0);const panoramaUpdated=$("#panorama-updated");if(panoramaUpdated)panoramaUpdated.textContent="Синхронизировано "+new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit",second:"2-digit"});const guardCount=guards.length,guardActive=guards.filter(g=>Number(g.links_enabled)===1||Number(g.flood_enabled)===1).length;$("#protected-chats").textContent=guardCount;$("#protected-chats-detail").textContent=guardCount?guardActive+" с активной защитой · VK и Telegram":"Добавь ID чата в настройках защиты";renderHistory(d);renderLatest(d);const groupFeed=$("#managed-groups");if(Array.isArray(d.managedChats))knownManagedChats=d.managedChats;const groups=knownManagedChats;const groupCount=$("#managed-chat-count");if(groupCount)groupCount.textContent=String(groups.length);renderManagedControls(groups,d.guardSettings||[]);renderModerationGroups(groups);if(groupFeed){const safeGroup=s=>String(s??"").replace(/[&<>"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));groupFeed.innerHTML=groups.length?groups.map(g=>'<div class="managed-group-row"><span class="managed-group-platform">'+safeGroup(String(g.platform).toUpperCase())+'</span><div><b>'+safeGroup(g.title||"Группа без названия")+'</b><small>ID: '+safeGroup(g.chat_id)+' · '+safeGroup(g.chat_type||"чат")+'</small></div><time>'+safeGroup(date(g.updated_at))+'</time><a class="group-config-link" href="/'+(g.platform==="vk"?"vk":"telegram")+'.html#chat-protection">Настроить ↗</a></div>').join(""):'<span class="muted">Группы ещё не зарегистрированы. Добавь NOVA в Telegram-группу или напиши команду в VK-беседе от имени администратора.</span>';}$("#monitor-updated").textContent="Обновлено "+new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"});for(const p of ["vk","telegram"]){const r=row(p),card=$("#"+p);if(r&&card){const state=card.querySelector(".state"),foot=card.querySelector(".service-foot b");if(state){state.textContent=Number(r.enabled)===1?"Подключён":"Приостановлен";state.classList.toggle("pending",Number(r.enabled)!==1);state.classList.toggle("connected",Number(r.enabled)===1);}if(foot)foot.textContent=Number(r.enabled)===1?(r.display_name||"API подтверждён"):"Приём событий приостановлен";}document.querySelectorAll('[data-quick-toggle="'+p+'"]').forEach(quick=>{quick.hidden=!r;quick.textContent=r?(Number(r.enabled)===1?(p==="vk"?"Приостановить VK":"Приостановить Telegram"):(p==="vk"?"Возобновить VK":"Возобновить Telegram")):"Подключить бота";quick.dataset.enabled=String(!!r&&Number(r.enabled)===1);});const bridgeState=$("#bridge-"+p+"-state");if(bridgeState)bridgeState.textContent=r?(Number(r.enabled)===1?"АКТИВЕН":"ПРИОСТАНОВЛЕН"):"НЕ ПОДКЛЮЧЁН";}for(const [platform,active] of [["vk",v],["telegram",t]]){const configured=!!row(platform),status=$("#"+platform+"-status"),detail=$("#"+platform+"-detail"),platformEvents=event(platform);if(status){status.textContent=active?"Активен":configured?"Приостановлен":"Не подключён";status.classList.toggle("dim",!active);}if(detail){detail.textContent=configured?(active?"Приём webhook включён":"Бот подключён, обработка приостановлена"):"Интеграция не настроена";if(platformEvents)detail.textContent+=" · "+Number(platformEvents.total||0)+" событий";}}}catch(e){$("#monitor-updated").textContent="Статистика временно недоступна";}finally{metricsBusy=false;if(refresh){refresh.disabled=false;refresh.classList.remove("is-loading");}}}
async function init(){const state=$("#session-state"),panel=$("#panel-status"),detail=$("#panel-detail"),security=$("#security-state"),checked=$("#checked-at");try{const r=await fetch("/api/auth?action=me",{credentials:"include",cache:"no-store"});if(r.status===401){location.replace("/");return;}if(!r.ok)throw Error("Сервис авторизации вернул ошибку "+r.status);const x=await r.json();if(!x.user||x.user.mustChangePassword){location.replace("/");return;}const isOwner=x.user.role==="owner";state.textContent=isOwner?"OWNER SESSION ACTIVE":"ADMIN SESSION ACTIVE";const chip=document.querySelector(".owner-chip");if(chip)chip.innerHTML='<i></i> '+(isOwner?"Nova · Владелец":String(x.user.displayName||x.user.username)+" · "+({moderator:"Модератор",support:"Поддержка",analyst:"Аналитик"}[x.user.role]||"Администратор"));if(!isOwner){document.querySelectorAll('nav a[href="/admins.html"],nav a[href="/audit.html"],nav a[href="/settings.html"],nav a[href="/vk.html"],nav a[href="/telegram.html"],nav a[href="/dashboard.html"]').forEach(a=>a.hidden=true);}if(panel)panel.textContent=isOwner?"Работает":"Ограниченный доступ";if(detail)detail.textContent=isOwner?"Авторизация подтверждена":"Права доступа: "+(x.user.permissions||[]).join(", ");if(security){security.textContent="Активна";security.classList.add("good");}if(checked)checked.textContent="Обновлено "+new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"});if(isOwner&&panel){bindAuditControls();await metrics();await loadAuditPage(1);setInterval(metrics,30000);}}catch(e){state.textContent="Ошибка проверки сессии";panel.textContent="Недоступно";detail.textContent=e.message;security.textContent="Не проверена";}}
async function quickToggle(button){const platform=button.dataset.quickToggle,enabled=button.dataset.enabled!=="true",previous=button.textContent;button.disabled=true;button.setAttribute("aria-busy","true");button.textContent="Обновляем…";try{const r=await fetch("/api/integrations",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({platform,action:"set-enabled",enabled})});const d=await r.json();if(!r.ok)throw Error(d.error||"Не удалось изменить состояние бота.");const saved=knownIntegrations.get(platform);if(saved)knownIntegrations.set(platform,{...saved,enabled:d.enabled?1:0});document.querySelectorAll('[data-quick-toggle="'+platform+'"]').forEach(item=>{item.dataset.enabled=String(!!d.enabled);item.textContent=d.enabled?"Приостановить "+(platform==="vk"?"VK":"Telegram"):"Возобновить "+(platform==="vk"?"VK":"Telegram");});announce(d.enabled?"Бот "+platform.toUpperCase()+" возобновлён.":"Бот "+platform.toUpperCase()+" приостановлен.");await metrics();}catch(e){announce(e.message);button.textContent=previous;}finally{button.disabled=false;button.removeAttribute("aria-busy");}}
document.querySelectorAll("[data-quick-toggle]").forEach(button=>button.addEventListener("click",()=>quickToggle(button)));document.querySelectorAll("[data-event-filter]").forEach(button=>button.addEventListener("click",()=>{eventFilter=button.dataset.eventFilter;document.querySelectorAll("[data-event-filter]").forEach(item=>item.classList.toggle("active",item===button));metrics();}));
const refreshButton=$("#refresh-monitor");if(refreshButton)refreshButton.addEventListener("click",metrics);const logout=$("#logout");if(logout)logout.addEventListener("click",async()=>{logout.disabled=true;logout.textContent="Выход…";try{const r=await fetch("/api/auth?action=logout",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:"{}"});if(!r.ok)throw Error("Не удалось завершить сессию");location.replace("/");}catch(e){logout.disabled=false;logout.textContent="Повторить выход";announce(e.message);}});bindManagedControls();bindModeration();init();})();

/* BotPanel original theme behaviour: light / dark only */
(()=>{const root=document.documentElement,read=()=>{try{return localStorage.getItem("nova-theme")}catch{return null}},write=value=>{try{localStorage.setItem("nova-theme",value)}catch{}};
function apply(value,persist=false){const dark=value!=="light";root.dataset.theme=dark?"dark":"light";const themeColor=document.querySelector('meta[name="theme-color"]');if(themeColor)themeColor.setAttribute("content",dark?"#09090b":"#f5f7fb");document.querySelectorAll("#nova-mode").forEach(button=>{button.textContent=dark?"☼":"☾";button.title=dark?"Светлая тема":"Тёмная тема";button.setAttribute("aria-label",button.title);button.setAttribute("aria-pressed",String(dark));});if(persist)write(dark?"dark":"light");document.dispatchEvent(new Event("nova-theme-change"));}
apply(read()||"dark");
document.querySelectorAll("#nova-mode").forEach(button=>button.addEventListener("click",()=>apply(root.dataset.theme==="dark"?"light":"dark",true)));
window.addEventListener("storage",event=>{if(event.key==="nova-theme")apply(event.newValue||"dark");});
})();
 
/* Original BotPanel terrain renderer, reused for NOVA's shared background and live panorama. */
function createTerrain(canvas,wallpaper=false) {
  const sky=canvas.parentElement, ctx=canvas.getContext('2d',{alpha:false});
  if (!ctx) return {select(){},motion(){}};
  const land=document.createElement('canvas'), bg=land.getContext('2d');
  const {sin,cos,PI,exp,min,max}=Math, tau=2*PI, pad=20;
  let w=0,h=0,cx,cy,r,dpr,particles=[],links=[];
  let enabled=false,visible=false,raf=0,clock=0,last=0;
  let index=0,previous=0,direction=0,start=0;
  let mx=0,my=0,dx=0,dy=0,emblem=1,emblemTarget=1;

  function landscape() {
    let seed=9107;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    land.width=Math.ceil((w+pad*2)*dpr);
    land.height=Math.ceil(h*dpr);
    bg.setTransform(dpr,0,0,dpr,pad*dpr,0);
    const grad=bg.createLinearGradient(0,0,0,h);
    const palette=wallpaper ? [[0,'#07080b'],[.32,'#101116'],[.62,'#19191e'],[1,'#060709']]
      : [[0,'#0c0c0f'],[.46,'#27262b'],[.69,'#1c1c23'],[1,'#080809']];
    for(const [p,c] of palette) grad.addColorStop(p,c);
    bg.fillStyle=grad;
    bg.fillRect(-pad,0,w+2*pad,h);
    const glow=bg.createRadialGradient(cx,cy,0,cx,cy,wallpaper ? r*3.7 : max(r*2,h*.67));
    glow.addColorStop(0,wallpaper ? '#ffb44431' : '#ecc27932');glow.addColorStop(1,'#ecc27900');
    bg.fillStyle=glow;
    bg.fillRect(-pad,0,w+2*pad,h);
    for(let i=0;i<min(18000,w*h/(wallpaper?185:102));i++){
      const s=.25+random()**3*1.1;
      bg.fillStyle='rgba(244,239,223,'+(.08+random()**5*.42)+')';
      bg.fillRect(random()*(w+pad*2)-pad,random()*h,s,s);
    }
    particles=Array.from({length:Math.round(min(w*h/3700,wallpaper?310:180))},()=>[random()*w,random(),random()*tau,random()]);
    if(wallpaper){
      // Соединяем только соседние звёзды. Сеть не перестраивается при каждом кадре.
      const step=min(154,max(90,w*.105)), nodes=[];
      links=[];
      for(let y=-step;y<h+step;y+=step*.82) for(let x=-step;x<w+step;x+=step){
        const node=[x+random()*step,y+random()*step,random()*tau];
        for(let i=nodes.length-1;i>=0;i--){
          const other=nodes[i];
          if(node[1]-other[1]>step*2.7) break;
          if(Math.hypot(node[0]-other[0],node[1]-other[1])<step*1.14 && random()>.4) links.push([node,other,random()]);
        }
        nodes.push(node);
      }
      bg.save();
      bg.translate(0,h*.46);
      bg.scale(1,.57);
    }
    const cols=Math.round(min(128,max(52,w/11))), rows=17;
    const ridge=(x,center,width)=>exp(-(((x-center)/width)**2));
    const span=wallpaper ? w*.29 : min(w*.38,max(w*.217,r*2.35));
    const valley=wallpaper ? w*.54 : cx;
    let back=[];
    for(let j=0;j<=rows;j++){
      const z=j/rows, scale=.91+z*z*1.9;
      const front=[];
      for(let i=0;i<=cols;i++){
        const u=(i+.65*(random()-.5))/cols;
        const x=valley+((w+pad*4)*u-valley-2*pad)*scale;
        const a=(x-valley)/span;
        const peaks=.15+.29*ridge(a,-.88,.18)+.21*ridge(a,-1.34,.16)
           +.34*ridge(a,1.05,.16)+.20*ridge(a,.73,.11)+.16*ridge(a,1.54,.21);
        const slope=peaks*(1-exp(-a*a*3.4))*(.74+.44*random()+.10*sin(27*a));
        const elevation=slope*(.92*ridge(z,.31+.06*sin(6*a),.16)+.41*ridge(z,.03,.095));
        const y=h*(.605+.59*z**2.5-elevation+(random()-.5)*(.043+.035*z)+.011*sin(a*7+j*.8));
        front.push([x,y]);
      }
      if(j){
        const edge=min(1,j/6)*(1-.75*z**2);
        function facet(a,b,c) {
          const grey=8+Math.round(random()*13*edge+4*(1-z));
          bg.fillStyle='rgb('+grey+','+grey+','+(grey+2)+')';
          bg.strokeStyle='rgba(205,199,196,'+(.055+edge*(.11+random()*.23))+')';
          bg.lineWidth=wallpaper ? .72 : .55;
          bg.beginPath();bg.moveTo(...a);bg.lineTo(...b);bg.lineTo(...c);bg.closePath();
          bg.fill();bg.stroke();
        }
        for(let i=1;i<=cols;i++){
          const a=back[i-1],b=back[i],c=front[i],d=front[i-1];
          if(max(b[0],c[0]) < -pad || min(a[0],d[0]) > w+pad) continue;
          if(random()<.5){facet(a,b,c);facet(a,c,d);}
          else {facet(d,a,b);facet(d,b,c);}
          if(random()<.18){
            bg.fillStyle=random()>.26?'#e4e6f17a':'#efc485cf';
            bg.fillRect(d[0]-.7,d[1]-.7,1.4,1.4);
          }
        }
      }
      back=front;
    }
    const fade=bg.createLinearGradient(0,h*.65,0,h);
    fade.addColorStop(0,'#0b0b0c00');fade.addColorStop(1,'#0b0b0c');
    bg.fillStyle=fade;bg.fillRect(-pad,0,w+2*pad,h);
    if(wallpaper)bg.restore();
  }

  function model(kind,offset,alpha) {
    ctx.save();
    ctx.globalAlpha=alpha;
    ctx.translate(cx+dx*4+offset*w*.46,cy+dy*3);
    ctx.scale(1-Math.abs(offset)*.62,1-Math.abs(offset)*.25);
    const t=clock, side=r*1.17;
    if(wallpaper) {
      dial();
      alpha*=.78;
    } else {
      ctx.fillStyle='#0c0b0b59';ctx.fillRect(-side,-side,2*side,2*side);
      ctx.lineWidth=.8;ctx.strokeStyle='#e2d9c94d';ctx.strokeRect(-side,-side,2*side,2*side);
      ctx.beginPath();
      for(const x of [-1,1]) for(const y of [-1,1]){
        ctx.moveTo(x*(side-8),y*side);ctx.lineTo(x*side,y*side);ctx.lineTo(x*side,y*(side-8));
        ctx.moveTo(x*(side+8),y*4);ctx.lineTo(x*(side+8),y*2);
      }
      ctx.strokeStyle='#f6e1bab3';ctx.stroke();
      if(w>680){
        ctx.font='500 '+Math.round(min(23,max(14,r*.19)))+'px Consolas, monospace';
        ctx.textAlign='right';ctx.fillStyle='#f4ecdf';
        ctx.fillText('0'+(kind+1),-side-13,-side*.61);
        ctx.fillStyle='#dfbb74';ctx.fillRect(-side-25,-side*.61+6,11,1);
      }
    }
    const tilt=.23*sin(t*.55)+dy*.18,turn=.34*cos(t*.42)+dx*.28+offset*1.5;
    const size=r*(.976+.021*sin(t*1.8));
    function project(x,y,z) {
      const px=x*cos(turn)+z*sin(turn), pz=z*cos(turn)-x*sin(turn);
      const py=y*cos(tilt)-pz*sin(tilt),depth=pz*cos(tilt)+y*sin(tilt);
      const s=size/(1-depth*.24);
      return [px*s,py*s];
    }
    const glow=ctx.createRadialGradient(0,0,0,0,0,side*1.4);
    glow.addColorStop(0,'#f9a63403');glow.addColorStop(.31,'#ffb74c22');glow.addColorStop(1,'#ff9b3100');
    ctx.fillStyle=glow;ctx.fillRect(-side*1.4,-side*1.4,side*2.8,side*2.8);
    ctx.globalCompositeOperation='lighter';
    ctx.lineJoin='round';
    function trace(points,power,closed=true) {
      ctx.beginPath();ctx.moveTo(...points[0]);
      for(let n=1;n<points.length;n++)ctx.lineTo(...points[n]);
      if(closed) ctx.closePath();
      ctx.strokeStyle='#ffae48';
      ctx.lineWidth=max(.78,r*.008);
      ctx.globalAlpha=power*alpha;
      ctx.stroke();
      if(power>.52) {
        ctx.globalAlpha=.105*alpha;
        ctx.lineWidth=max(3,r*.041);ctx.stroke();
        ctx.globalAlpha=.042*alpha;
        ctx.lineWidth=max(8,r*.093);ctx.stroke();
      }
    }
    if(kind===0) {
      // Два венца из четырёх лучей с небольшим сдвигом по глубине.
      for(let k=0;k<2;k++) for(let i=-3;i<=3;i++){
        const points=[];
        for(let j=0;j<8;j++){
          const angle=j*PI/4+k*PI/4+i*.076+t*.105;
          const radius=j%2 ? .4+i*.017 : 1-.022*Math.abs(i);
          points.push(project(radius*cos(angle),radius*sin(angle),.06*i+.08*sin(2*angle+t)));
        }
        trace(points,i===0 ? .8 : .18);
      }
    } else if(kind===1) {
      // Орбиты вокруг общей наклонной оси.
      for(let k=0;k<3;k++) for(let i=-2;i<=2;i++){
        const q=k*tau/3+.34*t+i*.055, angle=-.64+.16*sin(.7*t);
        const points=[];
        for(let j=0;j<96;j++){
          const a=j*tau/96, x=.83*cos(a)*cos(q),y=sin(a)*.95;
          points.push(project(x*cos(angle)-y*sin(angle),x*sin(angle)+y*cos(angle),.83*cos(a)*sin(q)));
        }
        trace(points,i===0 ? .82 : .21);
      }
    } else {
      const top=project(0,-1,0),bottom=project(0,1,0),upper=[],lower=[];
      for(let i=0;i<6;i++) {
        const a=i*tau/6+t*.36;
        upper.push(project(.77*cos(a),-.25,.77*sin(a)));
        lower.push(project(.77*cos(a+.53),.25,.77*sin(a+.53)));
      }
      trace(upper,.43);trace(lower,.43);
      for(let i=0;i<6;i++){
        trace([top,upper[i],lower[i],bottom],i%2 ? .72 : .34,false);
        trace([upper[(i+1)%6],lower[i]],.47,false);
      }
    }
    ctx.restore();
  }

  function dial() {
    ctx.save();
    function arc(radius,from,to,color,width=1) {
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();
      ctx.arc(0,0,radius*r,from,to);ctx.stroke();
    }
    arc(1.34,0,tau,'#ffd99148');
    arc(1.84,0,tau,'#f1daac28');
    ctx.rotate(clock*.045);
    for(let i=0;i<120;i++){
      const tick=i%10===0, size=tick?.105:i%2===0?.054:.025;
      ctx.strokeStyle=tick?'#ffeccaad':'#f2cd8783';
      ctx.lineWidth=tick?1.5:.85;
      ctx.beginPath();ctx.moveTo(r*1.52,0);ctx.lineTo(r*(1.52+size),0);ctx.stroke();
      ctx.rotate(tau/120);
    }
    for(let i=0;i<4;i++){
      const a=i*PI/2-.16*clock;
      arc(1.45,a,a+1.24,'#edc87942',2);
      arc(1.45,a,a+(i%2?.72:.22),'#ffd595b0',3);
      arc(1.12,-a,-a+.78,'#ffc67785');
      const x=r*1.84*cos(a),y=r*1.84*sin(a);
      ctx.fillStyle='#ffdc9b';ctx.fillRect(x-1.6,y-1.6,3.2,3.2);
    }
    ctx.restore();
  }

  function constellation() {
    ctx.save();
    ctx.translate(dx*12,dy*9);
    ctx.lineWidth=.85;
    for(const [a,b,seed] of links){
      const x=a[0]+sin(a[2]+clock*.26)*10,y=a[1]+cos(a[2]+clock*.24)*9;
      const ex=b[0]+sin(b[2]+clock*.26)*10,ey=b[1]+cos(b[2]+clock*.24)*9;
      const pulse=.5+.5*sin(clock*.65+a[2]+b[2]);
      ctx.globalAlpha=.085+.25*pulse*seed;
      ctx.strokeStyle=seed>.6?'#ffc270':'#abb3cd';
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(ex,ey);ctx.stroke();
      ctx.fillStyle=seed>.6?'#ffd18d':'#dadff8';
      ctx.globalAlpha=.3+.65*pulse;
      ctx.fillRect(x-1,y-1,2,2);
      if(seed>.87){
        // Импульс плавно проходит по ребру от одной звезды к другой.
        const u=(seed*11+clock*.13)%1;
        const px=x+(ex-x)*u,py=y+(ey-y)*u;
        ctx.globalAlpha=sin(u*PI)*.88;
        ctx.shadowColor='#ffad39';ctx.shadowBlur=10;
        ctx.beginPath();ctx.arc(px,py,1.75,0,tau);ctx.fill();
        ctx.shadowBlur=0;
      }
    }
    ctx.restore();
  }

  // Перспективная сетка переднего плана. Высота каждой вершины зависит от
  // координат, времени и небольшого смещения камеры за указателем.
  function waves() {
    const cols=min(96,max(32,Math.ceil(w/17))),rows=16;
    const t=clock*.42, height=min(h*.17,w*.24);
    ctx.save();
    ctx.translate(dx*18,dy*8);
    let lastRow;
    for(let j=0;j<=rows;j++){
      const z=j/rows, row=[], light=sin(z*PI)**.65;
      const base=h*(.734+.42*z*z);
      ctx.beginPath();
      for(let i=0;i<=cols;i++){
        const u=(i+.12*sin(i*34+j*45)+.22*(j%2))/cols-.5;
        const x=w*.5+u*(w+108)*(1+z*.55);
        const a=x/w-.5;
        const fold=sin(a*11+t+z*2.7)*.41+cos(a*20-z*3.1-t*.5)*.23+sin(a*31+t*1.1+z*2)*.09;
        const peak=.29+fold+.033*cos(i*27+j*34+t*.6);
        const y=base-height*peak*(.48+.85*light);
        row.push([x,y]);
        if(i){ctx.moveTo(...row[i-1]);ctx.lineTo(x,y);}
      }
      ctx.strokeStyle='rgba(243,190,115,'+(.055+light*.46)+')';ctx.lineWidth=.85;ctx.stroke();
      if(lastRow){
        ctx.beginPath();
        for(let i=0;i<row.length;i++){
          ctx.moveTo(...lastRow[i]);ctx.lineTo(...row[i]);
          const other=i+(j%2?1:-1);
          if(lastRow[other])ctx.lineTo(...lastRow[other]);
        }
        ctx.lineWidth=.68;ctx.strokeStyle='rgba(201,197,186,'+(.04+light*.22)+')';ctx.stroke();
        for(let i=0;i<row.length;i++){
          const pulse=sin(i*1.7-j*3.6-clock*1.06);
          if(pulse<.68)continue;
          const [x,y]=row[i],size=1.5+1.1*light;
          ctx.fillStyle='rgba(255,209,127,'+((pulse-.68)*light*3)+')';
          ctx.fillRect(x-size/2,y-size/2,size,size);
        }
      }
      lastRow=row;
    }
    ctx.restore();
  }

  function paint() {
    if(!w || !h) return;
    ctx.drawImage(land,-pad+dx*9+sin(clock*.26)*5,0,land.width/dpr,land.height/dpr);
    if(wallpaper){constellation();waves();}
    for(const [x,y,phase,s] of particles){
      const py=((y+1-clock*(.003+.004*s)%1)%1)*h, px=x+dx*14+12*cos(phase+clock*.27);
      ctx.globalAlpha=.35+.26*sin(clock+phase);
      ctx.fillStyle=s>.82?'#ffe1a0':'#f6f3ef';
      ctx.fillRect(px,py,1+s,1+s);
      if(s>.932){ctx.fillRect(px-2,py+.5,6,.8);ctx.fillRect(px+.5,py-2,.8,6);}
    }
    ctx.globalAlpha=1;
    if(wallpaper){
      if(emblem>.01)model(index,0,emblem);
      return;
    }
    const p=min(1,(clock-start)/.72);
    if(direction && p<1){
      const ease=p*p*(3-2*p);
      model(previous,-direction*ease,1-ease);
      model(index,direction*(1-ease),ease);
    } else model(index,0,1);
  }
  function frame(now) {
    if(!last || now-last>=1000/30-1){
      if(last) clock+=min(.1,(now-last)/1000);
      last=now;dx+=(mx-dx)*.09;dy+=(my-dy)*.09;
      emblem+=(emblemTarget-emblem)*.12;
      paint();
    }
    raf=requestAnimationFrame(frame);
  }
  function sync() {
    const run=enabled && visible && !document.hidden;
    if(run && !raf) raf=requestAnimationFrame(frame);
    if(!run && raf){cancelAnimationFrame(raf);raf=last=0;}
  }
  new ResizeObserver(()=>{
    const width=canvas.clientWidth,height=canvas.clientHeight;
    const ratio=wallpaper ? min(devicePixelRatio,1.5,Math.sqrt(3000000/(width*height))) : min(devicePixelRatio,2);
    if(!width || !height || (w===width && h===height && dpr===ratio)) return;
    w=width;h=height;dpr=ratio;
    canvas.width=Math.ceil(w*dpr);canvas.height=Math.ceil(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    const narrow=w<=680, tall=narrow && h>380;
    if(wallpaper){
      cx=w*(narrow ? .77 : .84);cy=h*(narrow ? .4 : .37);
      r=min(w*.136,h*.113,172);
    }else{
      sky.classList.toggle('portrait',tall);
      cx=w*(narrow && !tall ? .736 : .5);cy=h*(tall ? .65 : .508);
      r=min(h*(tall ? .235 : .344),w*(tall ? .305 : narrow ? .17 : .143));
    }
    landscape();paint();
  }).observe(canvas);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();}).observe(canvas);
  if(wallpaper){
    // В зоне мониторинга главная фигура уже есть. При прокрутке её место
    // занимает фоновая модель, без дублирования двух ярких силуэтов.
    new IntersectionObserver(([entry])=>{
      emblemTarget=entry.intersectionRatio>.45 ? 0 : 1;
      if(!enabled || !last){emblem=emblemTarget;paint();}
    },{threshold:[0,.45,1]}).observe($('monitor-scene'));
  }
  document.addEventListener('visibilitychange',sync);
  sky.addEventListener('pointermove',e=>{
    if(!enabled || e.pointerType==='touch')return;
    const box=canvas.getBoundingClientRect();
    mx=(e.clientX-box.left)/w*2-1;my=(e.clientY-box.top)/h*2-1;
  });
  sky.addEventListener('pointerleave',()=>{mx=my=0;});
  return {
    motion(value){enabled=value;if(!value){direction=0;paint();}sync();},
    select(next,dir){previous=index;index=next;direction=dir;start=clock;paint();}
  };
}
(()=>{
 const reduced=matchMedia("(prefers-reduced-motion: reduce)");
 const background=document.getElementById("nova-panel-sky");
 if(background){const sceneBackground=createTerrain(background,true);sceneBackground.motion(!reduced.matches);reduced.addEventListener("change",()=>sceneBackground.motion(!reduced.matches));}
 const canvas=document.getElementById("nova-terrain");
 if(canvas){const artwork=createTerrain(canvas,false),button=document.getElementById("nova-scene-motion");let enabled=!reduced.matches;
  artwork.motion(enabled);
  const select=n=>artwork.select(((n%3)+3)%3,0);
  document.querySelectorAll("[data-nova-scene]").forEach((tab,i)=>tab.addEventListener("click",()=>select(i)));
  document.getElementById("nova-scene-prev")?.addEventListener("click",()=>select(0));
  document.getElementById("nova-scene-next")?.addEventListener("click",()=>select(1));
  button?.addEventListener("click",()=>{enabled=!enabled;artwork.motion(enabled);button.setAttribute("aria-pressed",String(enabled));button.textContent=enabled?"Ⅱ":"▶";});
  reduced.addEventListener("change",()=>{enabled=!reduced.matches;artwork.motion(enabled);if(button){button.setAttribute("aria-pressed",String(enabled));button.textContent=enabled?"Ⅱ":"▶";}});
 }
})();
/* BotPanel atmospheric canvas and compact sidebar control for NOVA */
(()=>{const canvas=document.getElementById("nova-panel-sky"),layout=document.querySelector(".console"),toggle=document.getElementById("nova-sidebar-toggle");if(toggle&&layout){toggle.addEventListener("click",()=>{const collapsed=layout.classList.toggle("nova-sidebar-collapsed");toggle.setAttribute("aria-pressed",String(collapsed));toggle.setAttribute("aria-label",collapsed?"Развернуть меню":"Свернуть меню");toggle.title=collapsed?"Развернуть меню":"Свернуть меню";toggle.textContent=collapsed?"›":"‹";try{localStorage.setItem("nova-sidebar-collapsed",collapsed?"1":"0")}catch{}});try{const collapsed=localStorage.getItem("nova-sidebar-collapsed")==="1";layout.classList.toggle("nova-sidebar-collapsed",collapsed);toggle.setAttribute("aria-pressed",String(collapsed));toggle.setAttribute("aria-label",collapsed?"Развернуть меню":"Свернуть меню");toggle.title=collapsed?"Развернуть меню":"Свернуть меню";toggle.textContent=collapsed?"›":"‹"}catch{}}
if(!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;let w=0,h=0,raf=0,paused=document.documentElement.classList.contains("nova-motion-paused");const reduced=matchMedia("(prefers-reduced-motion: reduce)");let points=[];function resize(){const d=Math.min(devicePixelRatio||1,1.5);w=innerWidth;h=innerHeight;canvas.width=Math.max(1,Math.round(w*d));canvas.height=Math.max(1,Math.round(h*d));ctx.setTransform(d,0,0,d,0,0);const count=Math.max(28,Math.min(90,Math.round(w*h/19000)));points=Array.from({length:count},(_,i)=>({x:(i*7919%997)/997*w,y:(i*3571%991)/991*h,r:.6+(i%4)*.35,phase:i*1.7,speed:.15+(i%5)*.035}));draw(0);}function draw(t){ctx.clearRect(0,0,w,h);const theme=document.documentElement.dataset.theme==="light"?"light":"dark",accent=theme==="light"?"#385def":"#a3a3ab";const grad=ctx.createRadialGradient(w*.68,h*.34,0,w*.68,h*.34,Math.max(w,h)*.72);grad.addColorStop(0,theme==="light"?"#dce5f2":"#8798a512");grad.addColorStop(1,"#ffffff00");ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);ctx.strokeStyle=accent;ctx.lineWidth=.65;ctx.globalAlpha=.13;const drift=paused?0:t*.000012;for(let i=0;i<points.length;i++){const a=points[i],x=a.x+Math.sin(a.phase+drift*90)*8,y=a.y+Math.cos(a.phase*.7+drift*60)*6;ctx.globalAlpha=.18+Math.sin(a.phase+t*.00025)*.07;ctx.fillStyle=accent;ctx.beginPath();ctx.arc(x,y,a.r,0,Math.PI*2);ctx.fill();if(i%4===0){const b=points[(i+7)%points.length],bx=b.x+Math.sin(b.phase+drift*90)*8,by=b.y+Math.cos(b.phase*.7+drift*60)*6,dist=Math.hypot(x-bx,y-by);if(dist<155){ctx.globalAlpha=(1-dist/155)*.07;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(bx,by);ctx.stroke();}}}ctx.globalAlpha=1;}function loop(t){draw(t);if(!paused&&!reduced.matches)raf=requestAnimationFrame(loop);}function setPaused(v){paused=v;cancelAnimationFrame(raf);if(paused||reduced.matches)draw(0);else raf=requestAnimationFrame(loop);}window.addEventListener("resize",resize,{passive:true});document.addEventListener("nova-theme-change",()=>draw(0));const motion=document.getElementById("nova-motion");if(motion){const observer=new MutationObserver(()=>setPaused(document.documentElement.classList.contains("nova-motion-paused")));observer.observe(document.documentElement,{attributes:true,attributeFilter:["class"]});}resize();setPaused(paused||reduced.matches);})();
/* Keyboard controls for the monitoring panorama, matching the source carousel behaviour. */
(()=>{const scene=document.getElementById("nova-monitor-scene");if(!scene)return;scene.addEventListener("keydown",e=>{if(e.altKey||e.ctrlKey||e.metaKey)return;if(e.key==="ArrowLeft"){e.preventDefault();document.getElementById("nova-scene-prev")?.click();}else if(e.key==="ArrowRight"){e.preventDefault();document.getElementById("nova-scene-next")?.click();}else if(e.key===" "||e.key==="Spacebar"){if(e.target===scene){e.preventDefault();document.getElementById("nova-scene-motion")?.click();}}});})(); 

/* Shared entrance state for every page using the NOVA shell. */
(()=>{const shell=document.querySelector(".console");if(!shell)return;const enter=()=>requestAnimationFrame(()=>shell.classList.add("nova-ui-ready"));if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",enter,{once:true});else enter();})();

/* Small owner dashboard widgets: device-local clock and date. */
(()=>{const clock=document.getElementById("nova-local-clock"),date=document.getElementById("nova-local-date"),zone=document.getElementById("nova-local-zone");if(!clock)return;const timeFmt=new Intl.DateTimeFormat(undefined,{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});const dateFmt=new Intl.DateTimeFormat("ru-RU",{weekday:"long",day:"numeric",month:"long",year:"numeric"});const zoneFmt=new Intl.DateTimeFormat(undefined,{timeZoneName:"short"});function tick(){const now=new Date();clock.textContent=timeFmt.format(now);date.textContent=dateFmt.format(now);if(zone)zone.textContent="Часовой пояс · "+(Intl.DateTimeFormat().resolvedOptions().timeZone||zoneFmt.format(now));}tick();setInterval(tick,1000);})();
