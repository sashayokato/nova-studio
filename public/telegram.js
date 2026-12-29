(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const format = n => Number(n).toLocaleString("ru-RU");
  const endpoint = "/.netlify/functions/telegram";
  const telegram = window.Telegram?.WebApp;
  const initData = telegram?.initData || "";
  const inTelegram = !!initData || /[?#&]tgWebApp(?:Data|Platform|Version)=/.test(location.href)
    || Boolean(telegram?.platform && telegram.platform !== "unknown");
  const preview = !inTelegram;
  const buttons = Array.from(document.querySelectorAll("button"));
  const digits = Array.from($("numbers").querySelectorAll("button"));
  const transfer = $("sheet");
  let busy = false, profile, draft, received = false;
  try { telegram?.ready(); telegram?.expand(); } catch { /* standard browser */ }

  function notice(message, error = false) {
    const node = profile ? $("status") : $("startup");
    node.textContent = message;
    node.classList.toggle("error",error);
    if (error && profile) node.scrollIntoView({block:"nearest"});
  }
  function lock(value) {
    busy = value;
    for (const button of buttons) button.disabled = value;
    if (!value && profile) $("daily").disabled = !profile.dailyAvailable;
    $("workspace").setAttribute("aria-busy",String(value));
  }
  function face(value) {
    const pips = ["","4","08","048","0268","02468","023568"][value];
    if (!pips) return;
    const dots = Array.from({length:9},(_,n)=>{
      const dot = document.createElement("i");
      dot.classList.toggle("blank",!pips.includes(String(n)));
      return dot;
    });
    $("die").replaceChildren(...dots);
  }
  function render(data) {
    const p = data.profile;
    if (!p || !Number.isSafeInteger(p.id) || !Array.isArray(data.top)) throw new Error("Нет данных профиля.");
    profile = p;
    $("startup").hidden = true;
    $("workspace").hidden = false;
    $("name").textContent = p.name || "Участник NOVA";
    $("avatar").textContent = Array.from($("name").textContent)[0].toUpperCase();
    $("identifier").textContent = "ID " + p.id;
    $("coins").textContent = format(p.coins);
    $("level").textContent = "Уровень " + format(p.level);
    $("xp").textContent = format(p.xp) + " XP";
    $("messages").textContent = "Сообщений " + format(p.messages);
    $("claim").textContent = p.dailyAvailable ? "Забрать +100" : "Бонус получен";
    $("top").replaceChildren(...data.top.slice(0,10).map((person,index)=>{
      const item = document.createElement("li");
      const n = document.createElement("span"), who = document.createElement("bdi"), coins = document.createElement("strong");
      n.textContent = String(index+1).padStart(2,"0");
      who.textContent = person.name || "Участник NOVA";
      coins.textContent = format(person.coins);
      item.append(n,who,coins);
      return item;
    }));
    if (!data.top.length) $("top").textContent = "Рейтинг пока пуст.";
  }

  // The sandbox is in memory only. Never substitute demo balances for a failed Telegram session.
  function makeDemo() {
    const me = {id:123456,name:"Демо-игрок",coins:1240,xp:247,level:3,messages:229,dailyAvailable:true};
    const players = [me,{id:101,name:"Мира",coins:1860},{id:102,name:"Марк",coins:1130},
      {id:103,name:"Лиза",coins:895},{id:104,name:"Алексей",coins:725}];
    let rewardDate = "";
    return (action,options) => {
      const today = new Date().toISOString().slice(0,10);
      let message = "", roll, secret;
      if (action==="daily" && rewardDate!==today) {
        rewardDate = today;
        me.coins += 100;
        message = "Ежедневный бонус получен. +100 NOVA Coins.";
      }
      if (action==="dice") {
        roll = 1+Math.floor(Math.random()*6);
        const reward = roll===6 ? 30 : 5;
        me.coins += reward;
        message = "Выпало "+roll+". +"+reward+" NOVA Coins.";
      }
      if (action==="guess") {
        secret = 1+Math.floor(Math.random()*5);
        if (secret===options.guess) me.coins += 50;
        message = (secret===options.guess ? "Угадал! +50 NOVA Coins." : "Попробуй ещё раз.")+" Ответ — "+secret+".";
      }
      if (action==="transfer") {
        const recipient = players.find(p=>p.id===options.target);
        if (!recipient || recipient===me) return {error:"В демо доступны получатели с ID от 101 до 104."};
        if (options.amount>me.coins) return {error:"Недостаточно монет."};
        me.coins -= options.amount;
        recipient.coins += options.amount;
        message = "Перевод в демо выполнен. Получатель — "+recipient.name+".";
      }
      me.dailyAvailable = rewardDate!==today;
      return {profile:{...me},top:[...players].sort((a,b)=>b.coins-a.coins),message,roll,secret};
    };
  }
  const simulate = preview ? makeDemo() : null;
  async function discoverBot() {
    try {
      const res = await fetch(endpoint,{cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(6000)});
      if (!res.ok) return;
      const {username,configured} = await res.json();
      if (!configured || typeof username!=="string" || !/^[a-zA-Z0-9_]{5,32}$/.test(username)) return;
      $("open").href = "https://t.me/"+username+"?start=app";
      $("open").hidden = false;
    } catch { /* public demo remains available offline */ }
  }
  async function run(action,options={}) {
    if (busy) return;
    lock(true);
    notice("Обновляем данные…");
    try {
      let data;
      if (preview) data = simulate(action,options);
      else {
        if (!initData) {
          notice("Не удалось подтвердить вход. Закрой приложение и открой его через меню бота в Telegram.",true);
          return;
        }
        const response = await fetch(endpoint,{
          method:"POST",headers:{"Content-Type":"application/json"},credentials:"omit",
          cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(15000),
          body:JSON.stringify({action,initData,requestId:crypto.randomUUID(),...options})
        });
        data = await response.json();
        if (!response.ok && !data.error) throw new Error("Сервер отклонил запрос.");
      }
      if (data.error) {
        notice(data.error,true);
        return;
      }
      render(data);
      const message = String(data.message || "");
      if (action==="dice") {
        face(data.roll);
        $("dice-result").textContent = message || "Выпало "+data.roll+".";
      } else if (action==="guess") {
        $("guess-result").textContent = message || "Ответ — "+data.secret+".";
        digits.forEach((b,index)=>{
          b.classList.toggle("picked",index+1===options.guess);
          b.classList.toggle("answer",index+1===data.secret);
        });
      } else if (action==="transfer") received = true;
      notice(action==="dice" || action==="guess" || action==="profile" ? "" : message);
      if (received) {
        $("status").scrollIntoView({block:"nearest"});
        received = false;
      }
    } catch {
      notice(profile ? "Сервер не подтвердил результат. Обнови профиль и проверь баланс перед повтором." :
        "Не удалось загрузить профиль. Открой приложение заново из Telegram.",true);
    } finally { lock(false); }
  }
  function changeGame(dice) {
    $("dice-game").hidden = !dice;
    $("guess-game").hidden = dice;
    $("dice-mode").setAttribute("aria-pressed",String(dice));
    $("guess-mode").setAttribute("aria-pressed",String(!dice));
  }
  $("reload").onclick = ()=>run("profile");
  $("daily").onclick = ()=>run("daily");
  $("dice-mode").onclick = ()=>changeGame(true);
  $("guess-mode").onclick = ()=>changeGame(false);
  $("dice").onclick = ()=>run("dice");
  digits.forEach((button,index)=>{button.onclick = ()=>run("guess",{guess:index+1});});
  $("copy-id").onclick = async()=>{
    try {
      await navigator.clipboard.writeText(String(profile.id));
      notice("ID скопирован.");
    } catch { notice("Твой Telegram ID — "+profile.id); }
  };
  $("send").onclick = ()=>{
    if (busy || !profile) return;
    draft = null;
    $("form").reset();
    $("review").hidden = true;
    $("fields").hidden = false;
    $("validation").textContent = "";
    $("submit").textContent = "Далее";
    $("hint").textContent = preview ? "Демо. Укажи ID от 101 до 104. Например, 101 — Мира." :
      "Получатель должен хотя бы раз запустить NOVA BOT в Telegram.";
    transfer.showModal();
  };
  $("cancel").onclick = ()=>transfer.close();
  $("form").onsubmit = event=>{
    event.preventDefault();
    if (busy || !transfer.open || !profile) return;
    if (draft) {
      const values = draft;
      draft = null;
      transfer.close();
      run("transfer",values);
      return;
    }
    const target = Number($("target").value), amount = Number($("amount").value);
    const invalid = message=>{ $("validation").textContent = message; };
    if (!Number.isSafeInteger(target) || target<1) return invalid("Проверь ID получателя.");
    if (target===profile.id) return invalid("Выбери другого участника.");
    if (preview && (target<101 || target>104)) return invalid("Укажи ID от 101 до 104.");
    if (!Number.isSafeInteger(amount) || amount<1 || amount>profile.coins) return invalid("Доступно "+format(profile.coins)+" NOVA Coins.");
    draft = {target,amount};
    invalid("");
    $("fields").hidden = true;
    $("review").hidden = false;
    $("review").textContent = (preview ? "Тестовый перевод" : "Проверь данные")+
      "\nПолучатель · ID "+target+"\nСумма · "+format(amount)+" NOVA Coins\nОстанется · "+format(profile.coins-amount);
    $("submit").textContent = "Подтвердить";
    $("cancel").focus();
  };
  if (preview) {
    $("preview").hidden = false;
    $("mode").classList.add("demo");
    $("mode").textContent = "Демо";
    discoverBot();
  }
  face(5);
  run("profile");
})();
