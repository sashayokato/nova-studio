(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const tabs = [...document.querySelectorAll('button[data-view]')];
  const keys = ['VK_GROUP_TOKEN', 'VK_GROUP_ID', 'VK_CALLBACK_SECRET', 'VK_CONFIRMATION_CODE', 'NOVA_OWNER_IDS'];
  const numbers = new Intl.NumberFormat('ru-RU');
  const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'medium' });
  const num = n => Number.isSafeInteger(n) && n >= 0 ? numbers.format(n) : '—';
  const date = value => value && Number.isFinite(Date.parse(value)) ? dates.format(new Date(value)) : '—';
  const make = (tag, value, css) => {
    const node = document.createElement(tag);
    if (value != null) node.textContent = String(value);
    if (css) node.className = css;
    return node;
  };
  const row = (key, value, css) => {
    const item = make('div');
    item.append(make('dt', key), make('dd', value, css));
    return item;
  };
  const say = (id, message = '', error = false) => {
    $(id).textContent = message;
    $(id).classList.toggle('error', error);
  };

  let token = '', view = 'bot', currentProfile = null, active = null, pendingWarn = null;
  // Remove the previous panel's cached key. New sessions live in this closure only.
  try { sessionStorage.removeItem('novaAdminToken'); } catch { /* Storage disabled */ }

  async function api(query = '', body) {
    const response = await fetch('/.netlify/functions/admin' + query, {
      method: body ? 'POST' : 'GET',
      cache: 'no-store', redirect: 'error', signal: active.signal,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    if (response.status === 401) {
      logout();
      say('loginError', 'Нет доступа. Проверьте ключ администратора.', true);
      throw new Error('Вход не выполнен.');
    }
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(result?.error || 'Сервис недоступен. Повторите попытку позже.');
      error.code = response.status;
      throw error;
    }
    if (!result || typeof result !== 'object') throw new Error('Сервер вернул некорректный ответ.');
    return result;
  }

  function busy(value) {
    $('dashboard').inert = value;
    $('loginBtn').disabled = value;
    $('token').disabled = value;
    $('dashboard').setAttribute('aria-busy', String(value));
  }

  // Serialise actions, including refresh. Logout stays available while a request is pending.
  async function run(work, feedback = 'status') {
    if (active) return;
    const controller = active = new AbortController();
    busy(true);
    say(feedback, 'Загрузка…');
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const message = await work();
      if (active === controller) say(feedback, message || '');
    } catch (error) {
      if (active !== controller) return;
      if (feedback === 'loginError') token = '';
      const message = controller.signal.aborted ? 'Сервер не ответил вовремя. Обновите данные.'
        : error instanceof TypeError ? 'Ошибка сети. Проверьте соединение и обновите данные.'
        : error.message;
      say(feedback, message, true);
    } finally {
      clearTimeout(timer);
      if (active === controller) {
        active = null;
        busy(false);
      }
    }
  }

  function clearProfile() {
    currentProfile = null;
    $('profile').hidden = true;
    $('moderation').reset();
    $('details').replaceChildren();
    for (const id of ['member', 'roleHint', 'coinsHint', 'profileStatus']) say(id);
  }

  function clearStatus() {
    $('env').replaceChildren();
    $('activity').replaceChildren();
    say('activityNote');
    for (const id of ['users', 'messages', 'warns']) say(id, '—');
  }

  function logout() {
    active?.abort();
    active = null;
    token = '';
    pendingWarn = null;
    busy(false);
    $('gate').hidden = false;
    $('dashboard').hidden = $('logout').hidden = true;
    $('login').reset();
    $('lookup').reset();
    clearProfile();
    clearStatus();
    $('orderList').replaceChildren();
    $('reviewList').replaceChildren();
    say('status');
    say('loginError');
  }

  function renderStatus(data) {
    if (!data.env) throw new Error('Для диагностики нужна обновлённая функция admin.');
    for (const id of ['users', 'messages', 'warns']) say(id, num(data[id]));
    $('env').replaceChildren(...keys.map(key => {
      const value = data.env[key];
      return value === true ? row(key, 'Задано', 'good') :
        value === false ? row(key, 'Нет', 'warn') : row(key, '—');
    }));
    $('activity').replaceChildren(
      data.storage === true ? row('Netlify Blobs', 'Доступно', 'good') :
        data.storage === false ? row('Netlify Blobs', 'Недоступно', 'warn') : row('Netlify Blobs', '—'),
      row('Последняя команда', date(data.lastCommandAt)),
      row('Последняя отправка', date(data.lastSentAt)),
      row('Последняя ошибка', date(data.lastErrorAt)),
      row('Код ошибки', data.lastErrorCode ?? '—', data.lastErrorCode != null ? 'warn' : '')
    );
    say('activityNote', 'Указано местное время браузера. Прочерк означает, что данных нет.');
  }

  function renderProfile(profile) {
    if (!profile || String(profile.id) !== $('vkId').value.trim()) throw new Error('Проверьте ID и повторите поиск.');
    currentProfile = profile;
    const { id, role, level, xp, coins, warns, messages, joinedAt, lastDaily, canWarn } = profile;
    say('member', 'VK ID ' + id + ' · ' + (role || 'Без роли'));
    $('details').replaceChildren(
      row('Уровень', num(level)), row('Опыт', num(xp) + ' XP'), row('NOVA Coins', num(coins)),
      row('Сообщения', num(messages)), row('Предупреждения', num(warns)),
      row('Первая активность', date(joinedAt)), row('Последняя награда', lastDaily || '—')
    );
    $('moderation').hidden = canWarn !== true;
    $('protected').hidden = canWarn === true;
    $('unwarn').disabled = !(warns > 0);
    say('roleHint', 'роль ' + id + ' название роли');
    say('coinsHint', 'монеты ' + id + ' сумма');
    $('profile').hidden = false;
  }

  async function getProfile() {
    const id = $('vkId').value.trim();
    if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id))) {
      throw new Error('Введите положительный числовой ID VK.');
    }
    const { profile } = await api('?bot=profile&id=' + encodeURIComponent(id));
    renderProfile(profile);
  }

  function moderate(remove) {
    if (!currentProfile?.canWarn || (remove && currentProfile.warns < 1)) return;
    const id = currentProfile.id;
    const reason = remove ? '' : $('reason').value.trim();
    if (!remove && (!reason || reason.length > 250)) {
      say('profileStatus', 'Укажите причину от 1 до 250 символов.', true);
      return;
    }
    const question = remove ? 'Снять одно предупреждение у VK ID ' + id + '?' :
      'Выдать предупреждение VK ID ' + id + '?\nПричина — ' + reason;
    if (!confirm(question)) return;
    run(async () => {
      const action = remove ? 'bot-unwarn' : 'bot-warn';
      // A retry after a lost response must reuse the operation identifier.
      if (pendingWarn?.id !== id || pendingWarn.action !== action || pendingWarn.reason !== reason) {
        pendingWarn = { id, reason, action, requestId: crypto.randomUUID() };
      }
      const { profile } = await api('', pendingWarn);
      renderProfile(profile);
      pendingWarn = null;
      $('moderation').reset();
      try {
        renderStatus(await api('?bot=status'));
      } catch {
        clearStatus();
        say('status', 'Не удалось обновить сводку. Нажмите «Обновить».', true);
      }
      return remove ? 'Предупреждение снято.' : 'Предупреждение выдано.';
    }, 'profileStatus');
  }

  function renderRecords(items, orders) {
    const target = orders ? $('orderList') : $('reviewList');
    target.replaceChildren();
    if (!items.length) {
      target.append(make('p', orders ? 'Заявок пока нет.' : 'Отзывов пока нет.'));
      return;
    }
    const statuses = new Map([
      ['new', 'Новая'], ['done', 'Выполнена'], ['pending', 'На проверке'],
      ['approved', 'Опубликован'], ['hidden', 'Скрыт']
    ]);
    const actions = orders
      ? [['order-done', 'Выполнено'], ['order-new', 'Вернуть в новые'], ['delete-order', 'Удалить']]
      : [['approve', 'Опубликовать'], ['hide', 'Скрыть'], ['delete-review', 'Удалить']];
    for (const record of items) {
      const article = make('article', null, 'panel');
      const head = make('div', null, 'itemHead');
      const stars = Number.isInteger(record.rating) && record.rating >= 1 && record.rating <= 5
        ? '★'.repeat(record.rating) : '';
      head.append(
        make('h3', record.name + ' · ' + (orders ? record.service : stars)),
        make('span', (statuses.get(record.status) || record.status) + ' · ' + (record.date || date(record.createdAt)))
      );
      article.append(head, make('pre', orders ? record.details + '\nБюджет — ' + (record.budget || 'не указан') : record.text),
        make('code', 'ID ' + record.id));
      const buttons = make('div', null, 'actions');
      actions.forEach(([action, label], index) => {
        const button = make('button', label, ['primary', 'secondary', 'danger'][index]);
        button.onclick = () => {
          if (!confirm(label + ' — ' + record.name + ' (' + record.id + ')?')) return;
          run(async () => {
            await api('', { action, id: record.id });
            await refresh();
          });
        };
        buttons.append(button);
      });
      article.append(buttons);
      target.append(article);
    }
  }

  function select(next) {
    view = next;
    tabs.forEach(tab => {
      const selected = tab.dataset.view === next;
      tab.setAttribute('aria-pressed', String(selected));
      $(tab.dataset.view).hidden = !selected;
    });
  }

  async function refresh() {
    if (view === 'bot') {
      const withProfile = !!currentProfile;
      clearProfile();
      clearStatus();
      renderStatus(await api('?bot=status'));
      if (withProfile) await getProfile();
    } else {
      const orders = view === 'orders';
      const target = orders ? 'orderList' : 'reviewList';
      $(target).replaceChildren();
      const data = await api();
      if (!Array.isArray(data[view])) throw new Error('Список не загружен.');
      renderRecords(data[view], orders);
    }
  }

  $('login').onsubmit = event => {
    event.preventDefault();
    token = $('token').value.trim();
    $('token').value = '';
    if (!token) return say('loginError', 'Введите ключ.', true);
    run(async () => {
      const data = await api('?bot=status');
      select('bot');
      if (data.env) renderStatus(data);
      else if (Array.isArray(data.orders) && Array.isArray(data.reviews)) {
        select('orders');
        renderRecords(data.orders, true);
        say('status', 'Для диагностики бота обновите функцию admin.', true);
      } else throw new Error('Проверьте адрес функции admin.');
      $('gate').hidden = true;
      $('logout').hidden = $('dashboard').hidden = false;
    }, 'loginError');
  };

  $('lookup').onsubmit = event => {
    event.preventDefault();
    clearProfile();
    run(getProfile, 'profileStatus');
  };
  $('vkId').oninput = clearProfile;
  $('moderation').onsubmit = event => { event.preventDefault(); moderate(false); };
  $('unwarn').onclick = () => moderate(true);
  $('logout').onclick = logout;
  window.addEventListener('pagehide', logout);
  $('refresh').onclick = () => run(refresh);
  tabs.forEach(tab => {
    tab.onclick = () => {
      select(tab.dataset.view);
      run(refresh);
    };
  });

  $('copyUrl').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('callbackUrl').textContent);
      $('copyUrl').textContent = 'Скопировано';
    } catch {
      $('copyUrl').textContent = 'Выделите адрес вручную';
    }
    setTimeout(() => { $('copyUrl').textContent = 'Скопировать'; }, 2600);
  };
})();
