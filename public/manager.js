(() => {
  "use strict";
  // A VK sign-in link may contain a single-use credential. Consume it before loading the UI.
  let credential = new URLSearchParams(location.hash.slice(1)).get("login");
  if (location.hash) history.replaceState(null, "", location.pathname);

  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const count = n => Number(n ?? 0).toLocaleString("ru-RU");
  const stamp = time => time ? new Date(time).toLocaleString("ru-RU", { dateStyle:"short", timeStyle:"short" }) : "";
  const small = () => matchMedia("(max-width:850px)").matches;
  const tabs = () => document.querySelectorAll("#tabs button");
  const report = (id, value = "", error = false) => {
    $(id).textContent = value;
    $(id).classList.toggle("error", error);
  };
  const limit = 10;
  let db, chosen, remote, page, tab, busy = false, life = 0;
  let categories = [], action, guest = false;
  const activeVK = () => tab === "chats" && remote != null;
  const member = () => ["users", "blocks"].includes(tab) && chosen?.id < 2e9 ? chosen.id : null;
  const blocked = id => db.blocks.some(b => b.id === id);
  const chat = () => tab === "chats" && chosen;
  const names = new Map();
  let loadingNames = false, lookupRound = 0;
  const identified = id => {
    const ref = id > 2e9 ? String(id) : "id"+id;
    return names.has(id) ? names.get(id)+" · "+ref : ref;
  };
  const vkReferences = text => text.replace(/\[id(\d+)\|id\1\]/gu,(_,id) => identified(Number(id)));
  const normalize = value => String(value ?? "").toLowerCase().replace(/ё/g,"е").replace(/\s+/g," ").trim();
  const reason = "Причина (необязательно)";
  const types = {
    user:["ID пользователя VK", "123456789", 10],
    chat:["ID беседы", "2000000042", 10],
    amount:["Сумма в NOVA Coins", "50", 15],
    rank:["Ранг от 1 до 10", "3", 2],
    minutes:["Длительность в минутах", "10", 5],
    number:["Номер обращения", "1", 10],
    role:["Роль в NOVA"],
    reason:[reason, "Например, спам", 150],
    nick:["Ник в беседе", "Иван", 32],
    organization:["Название организации", "Север", 50],
    greeting:["Приветствие", "Привет, {имя}! Прочитай правила беседы.", 500],
    rules:["Текст правил", "Правила для участников беседы", 1500],
    custom:["Команда", "/помощь", 1700]
  };
  const roles = ["Помощник", "Модератор", "Старший модератор", "Администратор",
    "Старший администратор", "Главный администратор", "Зам. спец. администратора",
    "Специальный администратор", "Заместитель", "Создатель"];
  const vkRights = "Боту нужны права администратора беседы VK.";
  const manual = ["Своя команда", "", ["custom"], "write",
    "Ответ появится здесь. Команды модерации могут изменить беседу в VK."];
  const globalActions = [
    ["Профиль", [
      ["Посмотреть профиль", "профиль", ["user"]],
      ["Посмотреть роль", "роль", ["user"]],
      ["Назначить роль", "назначить", ["user","role"], "write", "Роль действует во всех беседах NOVA."],
      ["Снять роль", "снять роль", ["user"], "write"]
    ]],
    ["Монеты", [
      ["Начислить монеты", "выдать монеты", ["user","amount"], "write", "Сумма прибавится к балансу."],
      ["Установить баланс", "установить баланс", ["user","amount"], "write", "Новый баланс заменит текущий."]
    ]]
  ];
  const personalAccess = [
    ["Заблокировать пользователя", "блок", ["user"], "server", "Отключить команды NOVA во всех беседах и личных сообщениях."],
    ["Разблокировать пользователя", "разблок", ["user"], "server"]
  ];
  const chatAccess = [
    ["Заблокировать беседу", "блокчат", ["chat"], "server", "Отключить команды NOVA для всех участников этой беседы."],
    ["Разблокировать беседу", "разблокчат", ["chat"], "server"]
  ];
  const chatActions = [
    ["Беседа", [
      ["Настройки", "settings"],
      ["Администрация", "staff"],
      ["Активность", "актив"],
      ["Посмотреть правила", "правила"],
      ["Изменить правила", "правила", ["rules"], "write"],
      ["Удалить правила", "удалить правила", [], "write"],
      ["Посмотреть приветствие", "приветствие"],
      ["Изменить приветствие", "приветствие", ["greeting"], "write", "Вместо {имя} бот подставит имя участника."],
      ["Удалить приветствие", "удалить приветствие", [], "write"],
      ["Упомянуть всех", "zov", [], "server", "Бот отправит сообщение с упоминанием участников в VK."]
    ]],
    ["Модерация", [
      ["Список предупреждений", "warnlist"],
      ["Проверить предупреждения", "getwarn", ["user"]],
      ["Предупредить", "warn", ["user","reason"], "write"],
      ["Снять предупреждение", "unwarn", ["user"], "write"],
      ["Список мутов", "mutelist"],
      ["Выдать мут", "mute", ["user","minutes","reason"], "server", "До 7 дней. Бот попытается удалять новые сообщения. " + vkRights],
      ["Снять мут", "unmute", ["user"], "server"],
      ["Исключить из беседы", "kick", ["user","reason"], "server", vkRights],
      ["Список банов", "banlist"],
      ["Забанить в беседе", "ban", ["user","reason"], "server", "Бот исключит участника и проверит повторный вход. " + vkRights],
      ["Снять бан", "unban", ["user"], "server", "Для возвращения в беседу нужно новое приглашение."]
    ]],
    ["Роли и ники", [
      ["Посмотреть администрацию", "staff"],
      ["Назначить модератором", "addmoder", ["user"], "write"],
      ["Назначить старшим модератором", "addsenmoder", ["user"], "write"],
      ["Снять роль в беседе", "removerole", ["user"], "write"],
      ["Посмотреть ник", "getnick", ["user"]],
      ["Установить ник", "setnick", ["user","nick"], "write"],
      ["Снять ник", "removenick", ["user"], "write"],
      ["История ников", "nickhistory", ["user"]]
    ]],
    ["Организация", [
      ["Состав", "состав"],
      ["Задать название", "организация", ["organization"], "write"],
      ["Принять в состав", "принять", ["user"], "write"],
      ["Уволить", "уволить", ["user"], "write"],
      ["Задать ранг", "ранг", ["user","rank"], "write", "Игровой ранг не даёт прав в VK или NOVA."],
      ["Повысить", "повысить", ["user"], "write"],
      ["Понизить", "понизить", ["user"], "write"]
    ]],
    ["Отчёты и жалобы", [
      ["Список отчётов", "отчёты"],
      ["Посмотреть отчёт", "показать отчёт", ["number"]],
      ["Принять отчёт", "принять отчёт", ["number"], "write"],
      ["Отклонить отчёт", "отклонить отчёт", ["number"], "write"],
      ["Список жалоб", "жалобы"],
      ["Посмотреть жалобу", "показать жалобу", ["number"]],
      ["Закрыть жалобу", "закрыть жалобу", ["number"], "write"],
      ["Отклонить жалобу", "отклонить жалобу", ["number"], "write"]
    ]]
  ];

  async function api(action, params = {}) {
    const generation = life;
    let response, body;
    try {
      response = await fetch("/.netlify/functions/bot-manager", {
        method:"POST", headers:{"Content-Type":"application/json"}, credentials:"same-origin",
        cache:"no-store", redirect:"error", referrerPolicy:"no-referrer",
        body:JSON.stringify({action,...params}), signal:AbortSignal.timeout(30000)
      });
      body = await response.json();
    } catch {
      throw new Error("Сервер не ответил. Проверьте соединение и обновите данные перед повтором.");
    }
    if (generation !== life) throw new Error("Сеанс завершён.");
    if (!response.ok || body.error) {
      const error = new Error(body.error || "Запрос отклонён. Обновите страницу.");
      error.unauthorized = response.status === 401;
      throw error;
    }
    return body;
  }

  function signedOut(message = "", error = false) {
    life++;
    lookupRound++;
    names.clear();
    loadingNames = false;
    credential = db = chosen = remote = action = null;
    categories = [];
    tab = "chats";
    page = 1;
    $("confirmation").close();
    $("code").value = $("search").value = "";
    for (const id of ["owner","stats","records","target","scope","details","list-hint","page","fields",
      "category","operation","action-hint","result","confirm-body","status"]) $(id).replaceChildren();
    $("dashboard").hidden = $("account").hidden = true;
    $("login").hidden = $("community").hidden = false;
    report("login-status", message, error);
  }

  async function transaction(fn, status = "status") {
    if (busy) return;
    busy = true;
    const generation = life;
    for (const id of ["enter","run","refresh","logout","next","prev","vk","local"]) $(id).disabled = true;
    $("dashboard").inert = true;
    try {
      await fn();
    } catch (error) {
      if (life !== generation) return;
      if (error.unauthorized) signedOut("Сеанс завершён. Запросите новый код через /вход.", true);
      else report(status, error.message, true);
    } finally {
      $("dashboard").inert = false;
      for (const id of ["enter","run","refresh","logout","next","prev","vk","local"]) $(id).disabled = false;
      busy = false;
      if (db) pagination();
    }
  }

  async function login(code) {
    guest = false;
    $("code").value = "";
    if (code != null && !/^[A-Za-z0-9_-]{43}$/.test(code)) {
      report("login-status", "Нужен код из 43 символов. Скопируйте его целиком из сообщения VK.", true);
      return;
    }
    report("login-status", code == null ? "Проверяем сеанс…" : "Проверяем код…");
    try {
      if (code != null) await api("login", {code});
      code = null;
      const data = await api("dashboard");
      signedOut();
      db = data;
      $("owner").textContent = "VK · " + db.owner;
      $("login").hidden = $("community").hidden = true;
      $("dashboard").hidden = $("account").hidden = false;
      renderStats();
      changeTab("chats");
      loadNames();
    } catch (error) {
      if (!error.unauthorized) throw error;
      signedOut(code == null ? "" : "Код неверный или уже истёк. Запросите новый через /вход.", code != null);
    }
  }

  // Resolve names after the dashboard is usable. A late response must not
  // revive a closed session or reset a form that the owner is filling out.
  async function loadNames() {
    const round = ++lookupRound;
    const ids = new Set([db.owner]);
    for (const list of [remote?.chats ?? [], db.known, db.users, db.blocks, db.issues, db.audit]) {
      for (const item of list) {
        for (const id of [item.id,item.by,item.target,item.peer]) {
          if (Number.isSafeInteger(id) && id > 0 && id !== 2e9 && id <= 2.1e9) ids.add(id);
        }
      }
    }
    const pending = [...ids];
    loadingNames = true;
    renderList();
    for (let i=0; i<pending.length; i+=100) {
      const batch = pending.slice(i,i+100);
      let result;
      try {
        result = await api("names",{ids:batch});
      } catch (error) {
        if (round !== lookupRound) return;
        if (error.unauthorized) return signedOut("Сеанс завершён. Запросите новый код через /вход.",true);
        break;
      }
      if (round !== lookupRound) return;
      for (const id of batch) {
        const label = result.names?.[id];
        if (typeof label === "string" && label) names.set(id,label);
      }
      $("owner").textContent = "VK · "+identified(db.owner);
      if (chosen) updateTarget();
      if (i+100<pending.length) {
        renderList();
        await new Promise(resolve => setTimeout(resolve,450));
        if (round !== lookupRound) return;
      }
    }
    loadingNames = false;
    renderList();
  }

  function renderStats() {
    const s = db.stats;
    $("stats").replaceChildren(...[
      ["Пользователи",s.users], ["Сообщения",s.messages],
      ["Предупреждения",s.warns], ["Блокировки",db.blocks.length]
    ].map(([label,n]) => {
      const box = el("div");
      box.append(el("dt",label),el("dd",count(n)));
      return box;
    }));
  }

  function changeTab(name) {
    tab = name;
    chosen = remote = null;
    page = 1;
    $("search").value = "";
    report("status");
    for (const button of tabs()) {
      if (button.dataset.tab === tab) button.setAttribute("aria-current","page");
      else button.removeAttribute("aria-current");
    }
    $("search").placeholder = {
      chats:"Название или ID беседы", users:"Имя, фамилия, ID или роль",
      blocks:"Имя, название беседы или ID", issues:"Номер, автор или текст", audit:"Имя, беседа, ID или действие"
    }[tab];
    renderList();
    renderControls();
  }

  function rows() {
    const list = tab === "chats" ? (remote?.chats ?? db.known) : db[tab];
    const query = normalize($("search").value);
    return query ? list.filter(item => [...Object.values(item), ...describe(item)].some(value =>
      normalize(value).includes(query))) : list;
  }

  function pagination() {
    const max = activeVK() ? null : Math.max(1,Math.ceil(rows().length / limit));
    $("pages").hidden = max === 1 || (activeVK() && page === 1 && !remote.more);
    $("page").textContent = max ? page + " из " + max : "Страница VK · " + page;
    $("next").disabled = busy || (max ? page >= max : !remote.more);
    $("prev").disabled = busy || page <= 1;
  }

  function describe(row) {
    switch (tab) {
      case "chats": return [names.get(row.id) || row.title || "Беседа", [row.id, count(row.messages)+" сообщ.",row.server].filter(Boolean).join(" · ")];
      case "users": return [names.get(row.id) || "id"+row.id,
        [names.has(row.id) && "id"+row.id,row.role,count(row.coins)+" NOVA Coins",count(row.warns)+" пред.",count(row.messages)+" сообщ."].filter(Boolean).join(" · ")];
      case "blocks": return [names.get(row.id) || row.title || "ID "+row.id, row.id+" · "+stamp(row.at)+" · Владелец "+identified(row.by)];
      case "issues": return ["№"+row.num+" · "+identified(row.id)+" · "+stamp(row.at),row.body];
      case "audit": return [row.type+" · "+stamp(row.at),
        [row.by && "Автор "+identified(row.by),row.target && "Цель "+identified(row.target),row.peer && "Диалог "+identified(row.peer)].filter(Boolean).join(" · ")];
    }
  }

  function renderList() {
    $("source").hidden = tab !== "chats";
    $("local").setAttribute("aria-pressed",String(!activeVK()));
    $("vk").setAttribute("aria-pressed",String(activeVK()));
    const found = rows();
    const hint = {
      chats: activeVK() ? "Поиск по текущей странице VK." : "Все известные беседы, включая те, из которых бот вышел.",
      users:"Профили NOVA. Для нового пользователя можно ввести ID вручную.",
      blocks:"Блокировки действуют только в NOVA BOT.",
      issues:"Последние обращения пользователей из /bug.",
      audit:"Последние действия в NOVA BOT."
    }[tab];
    $("list-hint").textContent = hint+" Найдено — "+found.length+"."+(loadingNames ? " Загружаем имена и названия из VK…" : "");
    if (!activeVK()) page = Math.min(page,Math.max(1,Math.ceil(found.length/limit)));
    const visible = activeVK() ? found : found.slice((page-1)*limit,page*limit);
    const selectable = !["issues","audit"].includes(tab);
    $("records").replaceChildren(...visible.map(item => {
      const [title,sub] = describe(item);
      const row = el(selectable ? "button" : "article",null,"row");
      row.append(el("strong",title),el("small",sub));
      if (selectable) {
        row.type = "button";
        row.setAttribute("aria-pressed",String(item.id === chosen?.id));
        if (tab !== "blocks" && (item.blocked || blocked(item.id))) row.firstChild.append(el("span"," · Блокировка","bad"));
        row.append($("next").firstElementChild.cloneNode(true));
        row.addEventListener("click",() => {
          if (busy) return;
          chosen = item;
          renderList();
          renderControls();
          if (small()) {
            $("controls").scrollIntoView({block:"start"});
            $("target").focus({preventScroll:true});
          }
        });
      }
      return row;
    }));
    if (!visible.length) $("records").append(el("p",loadingNames && $("search").value ? "Идёт поиск…" : $("search").value ? "По вашему запросу ничего не найдено." :
      tab === "chats" && !activeVK() ? "В базе пока нет бесед. Откройте список «В VK»." : "Пока нет записей.","empty"));
    pagination();
  }

  async function source(vk,p = 1) {
    report("status",vk ? "Загружаем беседы VK…" : "");
    const result = vk ? await api("chats",{page:p}) : null;
    page = p;
    remote = result;
    chosen = null;
    $("search").value = "";
    report("status");
    renderList();
    renderControls();
    if (vk) loadNames();
    $("records").scrollTop = 0;
  }

  function setOptions(id,list) {
    $(id).replaceChildren(...list.map(([name],index) => new Option(name,String(index))));
    $(id+"-wrap").hidden = list.length < 2;
  }
  function updateTarget() {
    const [title,sub] = describe(chosen);
    $("target").textContent = title;
    $("details").textContent = sub;
  }
  function renderControls() {
    report("result");
    const logs = ["audit","issues"].includes(tab);
    $("controls").hidden = logs;
    $("dashboard").classList.toggle("logs",logs);
    if (logs) return;

    const id = chosen?.id;
    const restricted = id && (chosen.blocked || blocked(id));
    const atChat = tab === "chats";
    const access = ["Доступ к боту", []];
    $("scope").textContent = atChat ? "Управление беседой" : "Владелец NOVA";
    if (chosen) updateTarget();
    else {
      $("target").textContent = atChat ? "Выберите беседу" :
        tab === "blocks" ? "Доступ к боту" : "Управление профилем";
      $("details").textContent = atChat ? "Откройте беседу в списке, чтобы изменить правила, права или состав." :
        tab === "blocks" ? "Выберите запись или укажите ID вручную. Бот попробует отправить уведомление о блокировке." :
        "Выберите пользователя или укажите его числовой ID VK.";
    }
    $("actions").hidden = atChat && !chosen;
    if ($("actions").hidden) return;
    if (atChat) {
      access[1] = [chatAccess[restricted ? 1 : 0]];
      categories = restricted ? [access] : [...chatActions,access];
    } else if (tab === "blocks") {
      access[1] = chosen ? [(member() ? personalAccess : chatAccess)[1]] : [...personalAccess,...chatAccess];
      categories = [access];
    } else {
      access[1] = chosen ? [personalAccess[restricted ? 1 : 0]] : personalAccess;
      categories = [...globalActions,access];
    }
    if (!restricted && tab !== "blocks") categories.push(["Команда",[manual]]);
    setOptions("category",categories);
    setOperation();
  }

  function setOperation() {
    const list = categories[$("category").selectedIndex][1];
    setOptions("operation",list);
    setFields();
  }

  function setFields() {
    action = categories[$("category").selectedIndex][1][$("operation").selectedIndex];
    const fields = action[2] ?? [];
    $("fields").replaceChildren(...fields.map(type => {
      const [title,placeholder,max] = types[type];
      const label = el("label",title);
      const input = el(type === "role" ? "select" : ["greeting","rules","custom"].includes(type) ? "textarea" : "input");
      input.id = "param-"+type;
      input.autocomplete = "off";
      input.required = type !== "reason";
      if (type === "role") input.append(...roles.map(r => new Option(r,r.toLowerCase())));
      else {
        input.placeholder = placeholder;
        input.maxLength = max;
        if (["user","chat","amount","minutes","number","rank"].includes(type)) {
          input.inputMode = "numeric";
          input.pattern = type === "amount" && action[1] === "установить баланс" ? "(0|[1-9][0-9]*)" : "[1-9][0-9]*";
          input.title = "Введите целое число";
        }
        if (chosen && (type === "user" && member() || type === "chat" && chosen.id > 2e9)) {
          input.value = chosen.id;
          input.readOnly = true;
        }
      }
      label.append(input);
      return label;
    }));
    $("action-hint").textContent = action[4] ?? "";
    report("result");
  }

  function compose() {
    const [,base,fields = []] = action;
    const args = fields.map(type => {
      const value = $("param-"+type).value.trim();
      if (!value && type !== "reason") throw new Error("Заполните поле «"+types[type][0]+"».");
      if (type === "user" && +value >= 2e9) throw new Error("Нужен ID пользователя VK.");
      if (type === "chat" && (+value <= 2e9 || +value > 2.1e9)) throw new Error("Скопируйте полный ID из списка бесед.");
      if (type === "rank" && +value > 10) throw new Error("Ранг от 1 до 10.");
      if (type === "minutes" && +value > 10080) throw new Error("Максимум 10 080 минут.");
      return value + (type === "minutes" ? "м" : "");
    });
    const text = [base,...args].filter(Boolean).join(" ").replace(/^[!/]+/,"").trim();
    if (!text || /^(вход|подтвердить)(?:\s|$)/iu.test(text) || /#login=/i.test(text))
      throw new Error("Используйте обычную команду бота без данных для входа.");
    const peer = chat() && !chatAccess.includes(action) ? chosen.id : 0;
    return {peer,command:"/"+text};
  }

  function ask(message) {
    return new Promise(resolve => {
      const dialog = $("confirmation");
      $("confirm-body").textContent = message;
      dialog.returnValue = "";
      dialog.addEventListener("close",() => {
        $("confirm-body").replaceChildren();
        resolve(dialog.returnValue === "yes");
      },{once:true});
      dialog.showModal();
    });
  }

  async function refresh(withRemote) {
    const newDB = await api("dashboard");
    if (db.owner !== newDB.owner) {
      signedOut("Сменился аккаунт. Обновите страницу для проверки сеанса.",true);
      return;
    }
    db = newDB;
    if (activeVK()) {
      if (withRemote) remote = await api("chats",{page});
      else remote.chats = remote.chats.map(row => db.known.find(chat => chat.id === row.id) ?? row);
    }
    if (chosen) {
      const list = tab === "chats" ? (remote?.chats ?? db.known) : db[tab];
      chosen = list.find(item => item.id === chosen.id) ?? null;
    }
    renderStats();
    renderList();
    renderControls();
    if (withRemote) loadNames();
  }

  async function execute() {
    const {peer,command} = compose();
    const target = Number($("param-user")?.value || $("param-chat")?.value);
    const scope = peer ? (names.get(peer) || chosen.title)+" · "+peer : "Кабинет владельца";
    const dest = scope+(names.has(target) ? "\n"+identified(target) : "");
    if (action[3] === "write" && !await ask(dest+"\n\n"+command)) {
      report("result","Действие отменено.");
      return;
    }
    const send = text => api("command",{peer,command:text,requestId:crypto.randomUUID()});
    report("status");
    report("result","Выполняем команду…");
    let result = await send(command);
    if (result.confirm) {
      if (!/^\/подтвердить \d{6}$/.test(result.confirm)) throw new Error("Не удалось проверить запрос подтверждения.");
      const message = result.message.replace(/Подтверди за 90 секунд — \/подтвердить \d{6}\..*$/u,
        "Подтвердите действие в течение 90 секунд.");
      const accepted = await ask(dest+"\n\n"+vkReferences(message));
      if (!db) return;
      result = await send(accepted ? result.confirm : "/отмена");
    }
    try { await refresh(false); }
    catch (error) {
      if (error.unauthorized) throw error;
      report("status","Команда обработана. Список не обновился. Нажмите «Обновить».",true);
    }
    if (!db) return;
    report("result",vkReferences(result.message));
    $("result").scrollTop = 0;
    $("result").scrollIntoView({block:"nearest"});
  }

  function drawStars() {
    const sky = $("stars");
    for (let i=0;i<320;i++) {
      const dot = document.createElementNS(sky.namespaceURI,"circle");
      const angle = i*2.39996, distance = 177+(i*47.37)%158;
      dot.setAttribute("cx",Math.cos(angle)*distance);
      dot.setAttribute("cy",Math.sin(angle)*distance);
      dot.setAttribute("r",.36+.13*(i%7));
      dot.setAttribute("opacity",(.89-(distance-177)/212)*(.4+.12*(i%5)));
      sky.append(dot);
    }
  }

  function start() {
    drawStars();
    $("login-form").addEventListener("submit",event => {
      event.preventDefault();
      transaction(() => login($("code").value.trim()),"login-status");
    });
    $("copy-command").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText("/вход");
        $("copy-icon").setAttribute("href","#tick");
        report("login-status","Команда скопирована.");
        setTimeout(() => {
          $("copy-icon").setAttribute("href","#copy");
          if ($("login-status").textContent === "Команда скопирована.") report("login-status");
        },2200);
      } catch {
        report("login-status","Скопируйте команду вручную — /вход.");
      }
    });
    $("logout").onclick = () => transaction(async () => {
      try { await api("logout"); }
      catch (error) {
        if (!error.unauthorized) {
          report("status","Выход не подтверждён сервером. Проверьте соединение и нажмите «Выйти» снова.",true);
          return;
        }
      }
      guest = true;
      signedOut("Вы вышли из панели.");
    });
    $("refresh").onclick = () => transaction(async () => {
      report("status","Обновляем данные…");
      await refresh(true);
      report("status");
    });
    for (const button of tabs()) button.onclick = () => changeTab(button.dataset.tab);
    $("search").oninput = () => {
      if (!activeVK()) page = 1;
      renderList();
      $("records").scrollTop = 0;
    };
    $("local").onclick = () => transaction(() => source(false));
    $("vk").onclick = () => transaction(() => source(true));
    for (const [id,delta] of [["prev",-1],["next",1]]) $(id).onclick = () => {
      if (activeVK()) transaction(() => source(true,page+delta));
      else {
        page += delta;
        renderList();
        $("records").scrollTop = 0;
        $("records").scrollIntoView({block:"start"});
      }
    };
    $("category").onchange = setOperation;
    $("operation").onchange = setFields;
    $("actions").addEventListener("submit",event => {
      event.preventDefault();
      transaction(execute,"result");
    });
    $("cancel").onclick = () => $("confirmation").close("no");
    $("confirm").onclick = () => $("confirmation").close("yes");
    addEventListener("pagehide",() => signedOut());
    addEventListener("pageshow",event => {
      if (event.persisted && !guest) transaction(() => login(null),"login-status");
    });
    transaction(() => login(credential),"login-status");
    credential = null;
  }
  document.addEventListener("DOMContentLoaded",start,{once:true});
})();
