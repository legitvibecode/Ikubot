const $ = selector => document.querySelector(selector);

const menus = {
  1: [
    ['dashboard', '⌂', 'Dashboard'],
    ['logs', '▤', 'Логи сервера'],
    ['roles', '♙', 'Управление ролями'],
    ['autoroles', '✧', 'Auto Roles'],
    ['moderation', '⚖', 'Модерация'],
    ['warnings', '!', 'Предупреждения'],
    ['settings', '⚙', 'Настройки']
  ],
  2: [
    ['automod', '◇', 'Автомодерация'],
    ['antispam', '⌁', 'Антиспам'],
    ['welcome', '♡', 'Welcome Cards'],
    ['levels', '★', 'Level System'],
    ['autoreply', '↗', 'Автоответы'],
    ['stats', '▥', 'Статистика'],
    ['channels', '▦', 'Каналы'],
    ['commands', '⌘', 'Команды бота'],
    ['backup', '▣', 'Хранилище']
  ]
};

let menu = 1;
let page = 'dashboard';
let overview = null;
let currentSettings = {};
let toastTimer = null;
let renderSequence = 0;

const titles = Object.fromEntries([...menus[1], ...menus[2]].map(item => [item[0], item[2]]));

async function api(url, options = {}) {
  const response = await fetch('/api' + url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}
const post = (url, data) => api(url, { method: 'POST', body: JSON.stringify(data) });
const putSettings = patch => api(`/settings/${guildId()}`, { method: 'PUT', body: JSON.stringify(patch) });
function guildId() { return $('#guild-select')?.value || ''; }

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}
function toast(message, error = false) {
  const element = $('#toast');
  if (!element) return;
  clearTimeout(toastTimer);
  element.textContent = message;
  element.className = 'toast show' + (error ? ' error' : '');
  toastTimer = setTimeout(() => { element.className = 'toast'; }, 3500);
}
function button(label, id, cls = 'soft-button') {
  return `<button type="button" class="${cls}" id="${esc(id)}">${esc(label)}</button>`;
}
function field(label, id, placeholder = '', type = 'text', value = '') {
  return `<label>${esc(label)}<input id="${esc(id)}" type="${esc(type)}" placeholder="${esc(placeholder)}" value="${esc(value)}"></label>`;
}
function selectField(label, id, options, selected = '') {
  return `<label>${esc(label)}<select id="${esc(id)}">${options.map(option => `<option value="${esc(option.value)}" ${String(option.value) === String(selected) ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select></label>`;
}
function panel(title, description, body) {
  return `<section class="panel"><div class="panel-header"><div><h2>${esc(title)}</h2><p>${esc(description)}</p></div></div>${body}</section>`;
}
function shell(title, description, body) {
  if ($('#page-name')) $('#page-name').textContent = title;
  if ($('#page-content')) $('#page-content').innerHTML = `<section class="page"><div class="page-heading"><span class="eyebrow">IKUBOT RECODE · CONTROL CENTER</span><h1>${esc(title)} <span class="heading-heart">♡</span></h1><p>${esc(description)}</p></div>${body}</section>`;
}
function nav() {
  const root = $('#navigation');
  if (!root) return;
  root.innerHTML = menus[menu].map(([id, icon, name]) =>
    `<button type="button" class="nav-item ${page === id ? 'active' : ''}" data-page="${id}"><span>${icon}</span>${esc(name)}</button>`
  ).join('');
  if ($('#menu-label')) $('#menu-label').textContent = menu === 1 ? 'MAIN SPACE' : 'BOT TOOLS';
  document.querySelectorAll('.switch').forEach(item => item.classList.toggle('active', Number(item.dataset.menu) === menu));
}
async function loadOverview() { overview = await api(`/guild/${guildId()}/overview`); return overview; }
async function loadSettings() { currentSettings = await api(`/settings/${guildId()}`); return currentSettings; }
function logRow(log) {
  const date = log.timestamp ? new Date(log.timestamp).toLocaleString('ru-RU') : '';
  return `<article class="log-entry"><div class="log-heading"><strong>${esc(log.title || log.type || 'Событие')}</strong><small>${esc(date)}</small></div><p>${esc(log.description || '')}</p><span class="log-server">${esc(log.guild || 'Сервер')} · ${esc(log.user || 'Система')}</span></article>`;
}
function roleOptions(roles) { return roles.map(role => ({ value: role.id, label: role.name })); }
function channelOptions(channels, includeEmpty = false) {
  const result = channels.map(channel => ({ value: channel.id, label: `#${channel.name}` }));
  if (includeEmpty) result.unshift({ value: '', label: 'Не выбран' });
  return result;
}

/* Cursor: single implementation, created by this file only. */
function initCursor() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !window.matchMedia('(pointer: fine)').matches) return;
  const cursor = $('.uwu-cursor'), canvas = $('.cursor-trail');
  const ctx = canvas?.getContext('2d', { alpha: true });
  if (!cursor || !canvas || !ctx) return;
  document.documentElement.classList.add('custom-cursor');

  let tx=-100, ty=-100, x=-100, y=-100, inside=false, running=false, lastMove=0;
  let w=0, h=0, dpr=1, lastBounds=null;
  const points=[];
  function resize() {
    dpr=1; w=innerWidth; h=innerHeight;
    canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr);
    canvas.style.width=`${w}px`; canvas.style.height=`${h}px`;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    lastBounds=null;
  }
  function getTrailBounds() {
    if (!points.length) return null;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for (const point of points) {
      minX=Math.min(minX,point.x); minY=Math.min(minY,point.y);
      maxX=Math.max(maxX,point.x); maxY=Math.max(maxY,point.y);
    }
    const pad=14;
    const left=Math.max(0,minX-pad), top=Math.max(0,minY-pad);
    return {x:left,y:top,width:Math.min(w-left,maxX-minX+pad*2),height:Math.min(h-top,maxY-minY+pad*2)};
  }
  function frame(now) {
    const dt=Math.min(32,Math.max(1,now-(frame.last||now-16))); frame.last=now;
    const k=1-Math.exp(-dt/48);
    x+=(tx-x)*k; y+=(ty-y)*k;
    cursor.style.transform=`translate3d(${x}px,${y}px,0) translate(-50%,-50%)`;
    cursor.classList.toggle('visible',inside);
    if(inside) {
      const point=points[points.length-1];
      if(!point||Math.hypot(x-point.x,y-point.y)>1.5) {
        points.push({x,y,t:now});
        if(points.length>12) points.shift();
      }
    }
    while(points.length&&now-points[0].t>360) points.shift();

    // Clear only the old trail's bounding rectangle instead of the full-screen canvas.
    if(lastBounds) ctx.clearRect(lastBounds.x,lastBounds.y,lastBounds.width,lastBounds.height);
    for(let i=1;i<points.length;i++) {
      const point=points[i], previous=points[i-1], fade=Math.max(0,1-(now-point.t)/340);
      ctx.beginPath(); ctx.moveTo(previous.x,previous.y);
      ctx.quadraticCurveTo((previous.x+point.x)/2,(previous.y+point.y)/2,point.x,point.y);
      ctx.strokeStyle=`rgba(239,177,204,${fade*(i/points.length)*.14})`;
      ctx.lineWidth=.55+(i/points.length)*.5; ctx.lineCap='round'; ctx.stroke();
    }
    lastBounds=getTrailBounds();
    const settled=Math.abs(tx-x)<.12&&Math.abs(ty-y)<.12;
    if(inside&&(!settled||now-lastMove<360||points.length>1)) requestAnimationFrame(frame);
    else {
      running=false;
      if(!inside) {
        points.length=0;
        if(lastBounds) ctx.clearRect(lastBounds.x,lastBounds.y,lastBounds.width,lastBounds.height);
        lastBounds=null;
      }
    }
  }
  function start(){if(!running){running=true;requestAnimationFrame(frame);}}
  addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;tx=e.clientX;ty=e.clientY;inside=true;lastMove=performance.now();start();},{passive:true});
  addEventListener('pointerleave',()=>{inside=false;start();});
  addEventListener('blur',()=>{inside=false;start();});
  addEventListener('pointerdown',()=>cursor.classList.add('is-clicking'));
  addEventListener('pointerup',()=>cursor.classList.remove('is-clicking'));
  addEventListener('resize',resize,{passive:true});
  resize();
}
function closeMobileNav() { document.body.classList.remove('sidebar-open'); }
function toggleMobileNav() { document.body.classList.toggle('sidebar-open'); }

async function renderDashboard() {
  const data = await api('/status');
  if ($('#sidebar-status')) $('#sidebar-status').textContent = 'System online';
  shell('Dashboard', 'Обзор активности и состояния Discord-сервера', `
    <div class="stats">
      <div class="stat-card"><span>Участники на серверах</span><h2 id="dashboard-member-count">${Number(data.memberCount || 0).toLocaleString('ru-RU')}</h2></div>
      <div class="stat-card"><span>Состояние бота</span><h2 class="pink">ONLINE</h2></div>
      <div class="stat-card"><span>События в журнале</span><h2 id="dashboard-log-count">${Number(data.logsCount || 0).toLocaleString('ru-RU')}</h2></div>
    </div>
    ${panel('Последние события', 'Свежая активность на подключённых серверах', `<div class="log-list" id="dashboard-recent-logs">${(data.recentLogs || []).map(logRow).join('') || '<p class="hint">Пока событий нет.</p>'}</div>`)}
  `);
}
async function refreshDashboardStats() {
  if (page !== 'dashboard' || document.hidden) return;
  try {
    const data = await api('/status');
    const members = $('#dashboard-member-count');
    const logs = $('#dashboard-log-count');
    const recent = $('#dashboard-recent-logs');
    if (members) members.textContent = Number(data.memberCount || 0).toLocaleString('ru-RU');
    if (logs) logs.textContent = Number(data.logsCount || 0).toLocaleString('ru-RU');
    if (recent) recent.innerHTML = (data.recentLogs || []).map(logRow).join('') || '<p class="hint">Пока событий нет.</p>';
    if ($('#sidebar-status')) $('#sidebar-status').textContent = 'System online';
  } catch (error) {
    if ($('#sidebar-status')) $('#sidebar-status').textContent = 'Проблема соединения';
  }
}

async function renderLogs() {
  const data = await api(`/logs?guildId=${encodeURIComponent(guildId())}`);
  shell('Логи сервера', 'История событий выбранного Discord-сервера', panel('Журнал событий', `${data.count || 0} записей`, `
    <div class="toolbar">${button('Обновить ↻', 'reload')}${button('Очистить логи', 'clear-logs', 'soft-button danger')}</div>
    <div class="log-list">${(data.logs || []).map(logRow).join('') || '<p class="hint">Журнал пуст.</p>'}</div>
  `));
}
async function renderRoles() {
  await loadOverview();
  const roles = overview.roles || [];
  shell(titles.roles, 'Создание ролей и управление участниками', panel('Управление ролями', 'Настрой роли и назначай их участникам', `
    <div class="form-grid">${field('Название новой роли', 'role-name', 'Например: VIP')}<label>Цвет роли<input id="role-color" type="color" value="#e5a0bc"></label></div>
    ${button('＋ Создать роль', 'create-role')}
    <hr><h3>Выдать или снять роль</h3>
    <div class="form-grid">${selectField('Роль', 'role-select', roleOptions(roles))}${field('ID участника', 'role-user', 'Discord ID')}</div>
    <div class="actions">${button('Выдать роль', 'assign-role')}${button('Снять роль', 'remove-role', 'soft-button danger')}</div>
    <hr><h3>Роли сервера · ${roles.length}</h3>
    <div class="role-list">${roles.map(role => `<div class="role-row"><span><i style="background:${esc(role.color)}"></i>${esc(role.name)}</span><small>${role.managed ? 'Интеграция' : `Позиция ${role.position}`}</small></div>`).join('') || '<p class="hint">Ролей нет.</p>'}</div>
  `));
}
async function renderAutoRoles() {
  await Promise.all([loadOverview(), loadSettings()]);
  shell(titles.autoroles, 'Автоматическая выдача роли новым участникам', panel('Auto Roles', 'Роль будет назначаться при входе нового участника', `
    <label class="check"><input type="checkbox" id="auto-role-enabled" ${currentSettings.autoRoleEnabled ? 'checked' : ''}>Включить автоматическую выдачу</label>
    ${selectField('Роль новичка', 'auto-role', roleOptions(overview.roles || []), currentSettings.autoRoleId || '')}
    <p class="hint">Роль должна находиться ниже высшей роли бота. Боту требуется Manage Roles.</p>
    ${button('Сохранить настройки', 'save-auto')}
  `));
}
function renderModeration() {
  shell(titles.moderation, 'Тайм-аут, исключение и бан участников', panel('Действия модерации', 'Перед подтверждением проверь ID участника и причину', `
    ${field('ID участника', 'mod-user', 'Discord ID')}${field('Причина', 'mod-reason', 'Причина действия')}${field('Длительность тайм-аута, минут', 'mod-minutes', '10', 'number', '10')}
    <div class="actions">${button('Тайм-аут', 'timeout')}${button('Снять тайм-аут', 'untimeout')}${button('Исключить', 'kick', 'soft-button danger')}${button('Забанить', 'ban', 'soft-button danger')}</div>
    <p class="hint">Действия зависят от прав и иерархии ролей Discord.</p>
  `));
}
function renderWarnings() {
  shell(titles.warnings, 'История предупреждений и контроль активных записей', panel('Предупреждения', 'Выдача, снятие и просмотр истории участника', `
    <h3>Выдать предупреждение</h3>${field('ID участника', 'warn-user', 'Discord ID')}${field('Причина', 'warn-reason', 'Причина предупреждения')}${button('Выдать предупреждение', 'warn')}
    <hr><h3>История предупреждений</h3>${field('ID участника', 'warn-lookup', 'Discord ID')}${button('Показать историю', 'show-warnings')}
    <div id="warning-history" class="log-list" style="margin-top:14px"></div>
  `));
}
async function loadWarningHistory(userId) {
  const data = await api(`/warnings/${guildId()}/${encodeURIComponent(userId)}`);
  const warnings = data.warnings || [], history = $('#warning-history');
  if (!history) return;
  const activeCount = warnings.filter(w => w.active !== false).length;
  history.innerHTML = `<div class="stats">
    <div class="stat-card"><span>Всего записей</span><h2>${warnings.length}</h2></div>
    <div class="stat-card"><span>Активных</span><h2>${activeCount}</h2></div>
    <div class="stat-card"><span>Снятых</span><h2>${warnings.length-activeCount}</h2></div>
  </div>${warnings.length ? [...warnings].reverse().map(warning => {
    const active = warning.active !== false;
    return `<article class="log-entry"><div class="log-heading"><strong>${active ? '⚠ Активное предупреждение' : '✓ Снятое предупреждение'}</strong><small>${warning.at ? new Date(warning.at).toLocaleString('ru-RU') : ''}</small></div>
      <p><b>Причина:</b> ${esc(warning.reason)}</p><p><b>Выдал:</b> ${esc(warning.by || 'Неизвестно')}</p>
      ${active ? `<button type="button" class="soft-button remove-warning" data-warning-id="${esc(warning.id || '')}" data-user-id="${esc(userId)}">Снять предупреждение</button>` : `<p><b>Снял:</b> ${esc(warning.removedBy || 'Неизвестно')}</p><p><b>Причина снятия:</b> ${esc(warning.removalReason || 'Не указана')}</p><small>${warning.removedAt ? new Date(warning.removedAt).toLocaleString('ru-RU') : ''}</small>`}
    </article>`;
  }).join('') : '<p class="hint">Предупреждений пока нет.</p>'}`;
}
async function renderProtection() {
  await loadSettings();
  shell(titles[page], 'Smart Moderation · защита сервера в реальном времени', `
    ${panel('Быстрый антифлуд', 'Сообщения считаются в скользящем окне ровно 2 секунды', `
      <label class="check"><input type="checkbox" id="anti-spam" ${currentSettings.antiSpam ? 'checked' : ''}>Включить антиспам</label>
      ${field('Порог сообщений за 2 секунды', 'spam-limit', '5', 'number', currentSettings.spamLimit || 5)}
      <p class="hint">При достижении порога бот выдаёт тайм-аут на 60 секунд, если у него есть нужные права.</p>
    `)}
    ${panel('Фильтры Smart Moderation', 'Дополнительная защита от повторов и массовых упоминаний', `
      <label class="check"><input type="checkbox" id="block-invites" ${currentSettings.blockInvites ? 'checked' : ''}>Удалять Discord-приглашения</label>
      <label class="check"><input type="checkbox" id="duplicate-filter" ${currentSettings.duplicateFilter ? 'checked' : ''}>Фильтр одинаковых сообщений</label>
      ${field('Повторов до срабатывания', 'duplicate-limit', '3', 'number', currentSettings.duplicateLimit || 3)}
      <hr>
      <label class="check"><input type="checkbox" id="mention-filter" ${currentSettings.mentionFilter ? 'checked' : ''}>Фильтр массовых упоминаний</label>
      ${field('Максимум упоминаний', 'mention-limit', '5', 'number', currentSettings.mentionLimit || 5)}
      <label class="check"><input type="checkbox" id="block-mass-mentions" ${currentSettings.blockMassMentions ? 'checked' : ''}>Блокировать @everyone и @here</label>
      <p class="hint">Фильтры повторов и упоминаний выключены по умолчанию. Включай только те правила, которые нужны серверу.</p>
      ${button('Сохранить настройки', 'save-protection')}
    `)}
  `);
}
function welcomePreviewMarkup() {
  const title = ($('#welcome-title')?.value || 'Добро пожаловать, {user}!').replaceAll('{user}', '@Новый участник').replaceAll('{username}', 'NewMember').replaceAll('{server}', $('#server-name')?.textContent || 'Твой сервер').replaceAll('{memberCount}', '128');
  const message = ($('#welcome-message')?.value || 'Рады видеть тебя на сервере **{server}**!').replaceAll('{user}', '@Новый участник').replaceAll('{username}', 'NewMember').replaceAll('{server}', $('#server-name')?.textContent || 'Твой сервер').replaceAll('{memberCount}', '128');
  const color = /^#[0-9a-f]{6}$/i.test($('#welcome-color')?.value || '') ? $('#welcome-color').value : '#e9a9c5';
  const image = ($('#welcome-image')?.value || '').trim();
  const safeImage = /^https:\/\//i.test(image) ? `<img class="welcome-preview-image" src="${esc(image)}" alt="">` : '';
  return `<div class="welcome-preview-card" style="--welcome-accent:${esc(color)}"><div class="welcome-preview-avatar">♡</div><div class="welcome-preview-copy"><strong>${esc(title)}</strong><p>${esc(message).replaceAll('**', '')}</p><small>${esc($('#welcome-footer')?.value || 'IkuBot • Welcome')}</small></div>${safeImage}</div>`;
}
function updateWelcomePreview() {
  const preview = $('#welcome-preview');
  if (preview) preview.innerHTML = welcomePreviewMarkup();
}
async function renderWelcome() {
  await Promise.all([loadOverview(), loadSettings()]);
  shell(titles.welcome, 'Welcome Cards · настраиваемые карточки новых участников', panel('Оформление приветствия', 'Бот отправит Discord Embed с аватаром участника', `
    <label class="check"><input type="checkbox" id="welcome-enabled" ${currentSettings.welcomeEnabled ? 'checked' : ''}>Включить Welcome Cards</label>
    ${selectField('Канал приветствий', 'welcome-channel', channelOptions(overview.channels || [], true), currentSettings.welcomeChannel || '')}
    <div class="form-grid">${field('Заголовок', 'welcome-title', 'Добро пожаловать, {user}!', 'text', currentSettings.welcomeTitle || 'Добро пожаловать, {user}!')}<label>Цвет карточки<input id="welcome-color" type="color" value="${esc(currentSettings.welcomeColor || '#e9a9c5')}"></label></div>
    <label>Текст карточки<textarea id="welcome-message" rows="4">${esc(currentSettings.welcomeMessage || 'Рады видеть тебя на сервере **{server}**!\\nТы наш {memberCount}-й участник.')}</textarea></label>
    ${field('HTTPS-ссылка на большое изображение (необязательно)', 'welcome-image', 'https://...', 'url', currentSettings.welcomeImageUrl || '')}
    ${field('Подпись', 'welcome-footer', 'IkuBot • Welcome', 'text', currentSettings.welcomeFooter || 'IkuBot • Welcome')}
    <div class="welcome-preview-wrap"><div class="preview-caption">ПРЕДПРОСМОТР</div><div id="welcome-preview">${welcomePreviewMarkup()}</div></div>
    <p class="hint">Переменные: {user}, {username}, {server}, {memberCount}. Для аватара участника бот использует его Discord-профиль.</p>
    ${button('Сохранить Welcome Card', 'save-welcome')}
  `));
  updateWelcomePreview();
}
async function renderLevels() {
  await Promise.all([loadOverview(), loadSettings()]);
  const data = await api(`/levels/${guildId()}`);
  const rewards = Array.isArray(currentSettings.levelRewards) ? currentSettings.levelRewards : [];
  const leaderboard = data.leaderboard || [];
  const rows = leaderboard.map((item, index) => `
    <div class="leaderboard-row">
      <span class="leaderboard-place">${index + 1}</span>
      ${item.avatar ? `<img class="leaderboard-avatar" src="${esc(item.avatar)}" alt="">` : '<span class="leaderboard-avatar fallback">♡</span>'}
      <div class="leaderboard-user"><strong>${esc(item.displayName || item.userId)}</strong><small>Уровень ${Number(item.level) || 0}</small></div>
      <b class="leaderboard-xp">${Number(item.totalXp || 0).toLocaleString('ru-RU')} XP</b>
    </div>`).join('');
  const rewardRows = rewards.map((item, index) => {
    const role = (overview.roles || []).find(entry => entry.id === item.roleId);
    return `<div class="role-row"><span>Уровень <b>${Number(item.level)}</b> → <b>${esc(role?.name || item.roleId)}</b></span>${button('Удалить', `delete-level-reward-${index}`, 'soft-button danger')}</div>`;
  }).join('');
  shell(titles.levels, 'Level System · опыт, уровни, награды и таблица лидеров', `
    <div class="stats">
      <div class="stat-card"><span>Система</span><h2 class="${data.enabled ? 'pink' : ''}">${data.enabled ? 'ONLINE' : 'OFF'}</h2></div>
      <div class="stat-card"><span>Участники с XP</span><h2>${Number(data.participants || 0).toLocaleString('ru-RU')}</h2></div>
      <div class="stat-card"><span>Лидеров в списке</span><h2>${leaderboard.length}</h2></div>
    </div>
    ${panel('Настройки опыта', 'Опыт выдаётся за сообщения с учётом кулдауна', `
      <label class="check"><input type="checkbox" id="level-enabled" ${currentSettings.levelEnabled ? 'checked' : ''}>Включить Level System</label>
      <div class="form-grid">${field('Минимум XP', 'xp-min', '15', 'number', currentSettings.xpMin ?? 15)}${field('Максимум XP', 'xp-max', '25', 'number', currentSettings.xpMax ?? 25)}${field('Кулдаун, секунд', 'xp-cooldown', '60', 'number', currentSettings.xpCooldownSeconds ?? 60)}</div>
      ${selectField('Канал уведомлений о повышении', 'level-up-channel', channelOptions(overview.channels || [], true), currentSettings.levelUpChannel || '')}
      <label>Сообщение при повышении уровня<textarea id="level-up-message" rows="3">${esc(currentSettings.levelUpMessage || 'Поздравляем, {user}! Ты достиг {level} уровня! ✨')}</textarea></label>
      <p class="hint">Переменные: {user}, {username}, {server}, {memberCount}, {level}, {xp}. XP сохраняется в data/store.json.</p>
      ${button('Сохранить настройки уровней', 'save-levels')}
    `)}
    ${panel('Награды за уровни', 'Бот автоматически выдаст роль при достижении указанного уровня', `
      <div class="form-grid">${field('Уровень', 'reward-level', 'Например: 5', 'number', '5')}${selectField('Роль', 'reward-role', [{value:'',label:'Выбери роль'}, ...roleOptions((overview.roles || []).filter(role => !role.managed))])}</div>
      ${button('＋ Добавить награду', 'add-level-reward')}
      <div class="role-list">${rewardRows || '<p class="hint">Награды ещё не настроены.</p>'}</div>
    `)}
    ${panel('Таблица лидеров', 'Топ-20 участников по суммарному опыту', `<div class="leaderboard">${rows || '<p class="hint">Таблица пока пуста. Включи систему и отправь сообщения на сервере.</p>'}</div>`)}
  `);
}
async function renderAutoReply() {
  await loadSettings();
  const rules = currentSettings.autoReplies || [];
  shell(titles.autoreply, 'Автоматические ответы на точные фразы', panel('Правила автоответов', 'Срабатывает при точном совпадении текста сообщения', `
    <div class="form-grid">${field('Триггер', 'reply-trigger', 'например: привет')}${field('Ответ', 'reply-text', 'Текст ответа')}</div>
    ${button('＋ Добавить правило', 'add-reply')}<hr><h3>Правила · ${rules.length}/30</h3>
    <div class="role-list">${rules.map(rule => `<div class="role-row"><span><b>${esc(rule.trigger)}</b> → ${esc(rule.response)}</span>${button('Удалить', `delete-reply-${esc(rule.id)}`, 'soft-button danger')}</div>`).join('') || '<p class="hint">Правил пока нет.</p>'}</div>
  `));
}
async function renderChannels() {
  await loadOverview();
  shell(titles.channels, 'Инструменты управления текстовыми каналами', panel('Медленный режим', 'Настрой задержку между сообщениями', `
    ${selectField('Текстовый канал', 'channel-select', channelOptions(overview.channels || []))}
    ${field('Задержка, секунд (0–21600)', 'slow-seconds', '10', 'number', '10')}
    ${button('Применить медленный режим', 'slowmode')}
    <hr><h3>Очистка сообщений</h3>${field('Количество сообщений (1–100)', 'clear-amount', '10', 'number', '10')}${button('Удалить последние сообщения', 'clear-messages', 'soft-button danger')}
  `));
}
async function renderStats() {
  await loadOverview();
  const roles = overview.roles || [], channels = overview.channels || [];
  shell(titles.stats, 'Сводка по выбранному Discord-серверу', panel('Статистика сервера', `Сервер: ${overview.guild.name}`, `
    <div class="stats"><div class="stat-card"><span>Участники</span><h2>${overview.guild.memberCount}</h2></div><div class="stat-card"><span>Роли</span><h2>${roles.length}</h2></div><div class="stat-card"><span>Текстовые каналы</span><h2>${channels.length}</h2></div></div>
  `));
}
function renderCommands() {
  const commands = ['/help — справка', '/server — информация о сервере', '/logs — последние события сервера', '/warn user reason — выдать предупреждение', '/unwarn user reason — снять предупреждение', '/timeout user minutes reason — тайм-аут', '/rank user — посмотреть уровень', '/leaderboard — таблица лидеров'];
  shell(titles.commands, 'Доступные slash-команды IkuBot', panel('Slash-команды', 'Вызываются в чате Discord через /', `<div class="role-list">${commands.map(item => `<div class="role-row">${esc(item)}</div>`).join('')}</div>`));
}
function renderBackup() {
  shell(titles.backup, 'Локальное хранилище IkuBot', panel('data/store.json', 'Файл данных создаётся автоматически', `
    <p>В хранилище сохраняются события, предупреждения и настройки серверов.</p>
    <p class="hint">Не публикуй этот файл: в нём могут находиться тексты сообщений и данные сервера.</p>
  `));
}
function renderSettings() {
  shell(titles.settings, 'Информация о панели управления', panel('IkuBot Recode', 'Control Center · Pink Glass Edition', `
    <div class="role-list"><div class="role-row"><span>Версия интерфейса</span><b>2.0 Stable</b></div><div class="role-row"><span>Дизайн-система</span><b>Liquid Glass</b></div><div class="role-row"><span>Режим доступа</span><b>Localhost</b></div></div>
    <hr><h3>Поздравляем с релизом!</h3><p>Обновлённый интерфейс IkuBot. Все функции бота и существующие API сохранены.</p>
  `));
}

async function render() {
  const sequence = ++renderSequence;
  nav();
  if (!['dashboard', 'settings'].includes(page) && !guildId()) {
    shell(titles[page] || 'IkuBot', 'Выбери сервер, чтобы продолжить', panel('Сервер не выбран', 'Для этой страницы нужен активный Discord-сервер.', '<p class="hint">Выбери сервер в правом верхнем углу.</p>'));
    return;
  }
  $('#page-content').innerHTML = '<div class="loading-state"><span class="loader"></span><p>Загружаем раздел...</p></div>';
  try {
    switch (page) {
      case 'dashboard': await renderDashboard(); break;
      case 'logs': await renderLogs(); break;
      case 'roles': await renderRoles(); break;
      case 'autoroles': await renderAutoRoles(); break;
      case 'moderation': renderModeration(); break;
      case 'warnings': renderWarnings(); break;
      case 'antispam': case 'automod': await renderProtection(); break;
      case 'welcome': await renderWelcome(); break;
      case 'levels': await renderLevels(); break;
      case 'autoreply': await renderAutoReply(); break;
      case 'channels': await renderChannels(); break;
      case 'stats': await renderStats(); break;
      case 'commands': renderCommands(); break;
      case 'backup': renderBackup(); break;
      default: renderSettings();
    }
    if (sequence !== renderSequence) return;
  } catch (error) {
    if (sequence !== renderSequence) return;
    shell(titles[page] || 'Ошибка', 'Не удалось загрузить данные', panel('Ошибка загрузки', esc(error.message), button('Повторить', 'retry')));
    toast(error.message, true);
  }
}

document.addEventListener('click', async event => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const switchButton = target.closest('[data-menu]');
  if (switchButton) {
    menu = Number(switchButton.dataset.menu);
    page = menus[menu][0][0];
    closeMobileNav(); await render(); return;
  }
  const navButton = target.closest('[data-page]');
  if (navButton) {
    page = navButton.dataset.page;
    closeMobileNav(); await render(); return;
  }
  if (target.closest('#menu-toggle')) { toggleMobileNav(); return; }
  if (target.closest('#sidebar-close') || target.closest('#mobile-scrim')) { closeMobileNav(); return; }

  const warningButton = target.closest('.remove-warning');
  if (warningButton) {
    try {
      const userId = warningButton.dataset.userId, warningId = warningButton.dataset.warningId;
      const reason = prompt('Причина снятия предупреждения:');
      if (reason === null) return;
      if (!confirm('Снять это предупреждение?')) return;
      await post('/warnings/remove', { guildId: guildId(), userId, warningId, reason: reason.trim() || 'Снято через Dashboard' });
      toast('Предупреждение снято'); await loadWarningHistory(userId);
    } catch (error) { toast(error.message, true); }
    return;
  }

  const action = target.closest('button');
  const id = action?.id;
  if (!id) return;
  action.disabled = true;
  try {
    if (id === 'retry' || id === 'reload') { await render(); return; }
    if (id === 'clear-logs') {
      if (!guildId()) throw new Error('Сначала выбери сервер.');
      if (!confirm('Удалить все логи выбранного сервера? Это действие нельзя отменить.')) return;
      const result = await api(`/logs/${encodeURIComponent(guildId())}`, { method: 'DELETE' });
      toast(result.message || `Удалено логов: ${result.deleted ?? 0}`); await renderLogs(); return;
    }
    if (id === 'create-role') {
      const name = $('#role-name').value.trim();
      if (!name) throw new Error('Введи название роли.');
      await post('/roles/create', { guildId: guildId(), name, color: $('#role-color').value });
      toast('Роль создана'); await render(); return;
    }
    if (id === 'assign-role' || id === 'remove-role') {
      await post('/roles/assign', { guildId: guildId(), roleId: $('#role-select').value, userId: $('#role-user').value.trim(), remove: id === 'remove-role' });
      toast(id === 'assign-role' ? 'Роль выдана' : 'Роль снята'); return;
    }
    if (['timeout', 'untimeout', 'kick', 'ban'].includes(id)) {
      if (!$('#mod-user').value.trim()) throw new Error('Введи ID участника.');
      if (!confirm(`Подтвердить действие: ${id}?`)) return;
      await post('/moderation/' + id, { guildId: guildId(), userId: $('#mod-user').value.trim(), reason: $('#mod-reason').value.trim(), minutes: $('#mod-minutes').value });
      toast('Действие выполнено'); return;
    }
    if (id === 'warn') {
      const userId = $('#warn-user').value.trim(), reason = $('#warn-reason').value.trim();
      if (!userId || !reason) throw new Error('Заполни ID участника и причину.');
      const result = await post('/warnings', { guildId: guildId(), userId, reason });
      toast(`Предупреждение выдано. Активных: ${result.count}`);
      $('#warn-lookup').value = userId; await loadWarningHistory(userId); return;
    }
    if (id === 'show-warnings') {
      const userId = $('#warn-lookup').value.trim();
      if (!userId) throw new Error('Введи Discord ID участника.');
      await loadWarningHistory(userId); return;
    }
    if (id === 'save-protection') {
      await putSettings({
        antiSpam: $('#anti-spam').checked,
        blockInvites: $('#block-invites').checked,
        spamLimit: $('#spam-limit').value,
        duplicateFilter: $('#duplicate-filter').checked,
        duplicateLimit: $('#duplicate-limit').value,
        mentionFilter: $('#mention-filter').checked,
        mentionLimit: $('#mention-limit').value,
        blockMassMentions: $('#block-mass-mentions').checked
      });
      toast('Настройки защиты сохранены'); return;
    }
    if (id === 'save-auto') {
      await putSettings({ autoRoleEnabled: $('#auto-role-enabled').checked, autoRoleId: $('#auto-role').value });
      toast('Auto Roles настроен'); return;
    }
    if (id === 'save-welcome') {
      await putSettings({
        welcomeEnabled: $('#welcome-enabled').checked,
        welcomeChannel: $('#welcome-channel').value,
        welcomeTitle: $('#welcome-title').value,
        welcomeMessage: $('#welcome-message').value,
        welcomeColor: $('#welcome-color').value,
        welcomeImageUrl: $('#welcome-image').value.trim(),
        welcomeFooter: $('#welcome-footer').value
      });
      toast('Welcome Card сохранена'); return;
    }
    if (id === 'save-levels') {
      const min = Number($('#xp-min').value), max = Number($('#xp-max').value);
      if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) throw new Error('Проверь диапазон XP: максимум не может быть меньше минимума.');
      await putSettings({
        levelEnabled: $('#level-enabled').checked,
        xpMin: min,
        xpMax: max,
        xpCooldownSeconds: $('#xp-cooldown').value,
        levelUpChannel: $('#level-up-channel').value,
        levelUpMessage: $('#level-up-message').value
      });
      toast('Настройки уровней сохранены'); await renderLevels(); return;
    }
    if (id === 'add-level-reward') {
      const level = Number($('#reward-level').value), roleId = $('#reward-role').value;
      if (!Number.isInteger(level) || level < 1 || level > 500 || !roleId) throw new Error('Выбери роль и корректный уровень (1–500).');
      const settings = await api(`/settings/${guildId()}`);
      const rewards = Array.isArray(settings.levelRewards) ? settings.levelRewards : [];
      if (rewards.some(item => Number(item.level) === level && item.roleId === roleId)) throw new Error('Такая награда уже добавлена.');
      rewards.push({ level, roleId });
      await putSettings({ levelRewards: rewards });
      toast('Награда добавлена'); await renderLevels(); return;
    }
    if (id.startsWith('delete-level-reward-')) {
      const index = Number(id.slice('delete-level-reward-'.length));
      const settings = await api(`/settings/${guildId()}`);
      const rewards = Array.isArray(settings.levelRewards) ? settings.levelRewards : [];
      if (!Number.isInteger(index) || index < 0 || index >= rewards.length) throw new Error('Награда не найдена.');
      rewards.splice(index, 1);
      await putSettings({ levelRewards: rewards });
      toast('Награда удалена'); await renderLevels(); return;
    }
    if (id === 'add-reply') {
      const trigger = $('#reply-trigger').value.trim(), response = $('#reply-text').value.trim();
      if (!trigger || !response) throw new Error('Заполни триггер и ответ.');
      const settings = await api(`/settings/${guildId()}`);
      const rules = settings.autoReplies || [];
      if (rules.length >= 30) throw new Error('Можно добавить не более 30 правил.');
      rules.push({ id: `${Date.now()}`, trigger, response, enabled: true });
      await putSettings({ autoReplies: rules }); toast('Автоответ добавлен'); await render(); return;
    }
    if (id.startsWith('delete-reply-')) {
      const ruleId = id.slice('delete-reply-'.length), settings = await api(`/settings/${guildId()}`);
      await putSettings({ autoReplies: (settings.autoReplies || []).filter(rule => rule.id !== ruleId) });
      toast('Автоответ удалён'); await render(); return;
    }
    if (id === 'slowmode') {
      await post('/channels/slowmode', { guildId: guildId(), channelId: $('#channel-select').value, seconds: $('#slow-seconds').value });
      toast('Медленный режим обновлён'); return;
    }
    if (id === 'clear-messages') {
      if (!confirm('Удалить выбранное количество последних сообщений?')) return;
      const data = await post('/channels/clear', { guildId: guildId(), channelId: $('#channel-select').value, amount: $('#clear-amount').value });
      toast(`Удалено: ${data.deleted}`); return;
    }
  } catch (error) {
    toast(error.message, true);
  } finally {
    if (action?.isConnected) action.disabled = false;
  }
});

document.addEventListener('input', event => {
  const target = event.target;
  if (target instanceof Element && target.closest('#page-content') && ['welcome-title', 'welcome-message', 'welcome-color', 'welcome-image', 'welcome-footer'].includes(target.id)) {
    updateWelcomePreview();
  }
});

$('#guild-select')?.addEventListener('change', async () => {
  const selector = $('#guild-select');
  if ($('#server-name')) $('#server-name').textContent = selector.options[selector.selectedIndex]?.text || 'Сервер';
  await render();
});

async function init() {
  initCursor();
  try {
    const status = await api('/status'), selector = $('#guild-select');
    if (!selector) throw new Error('В HTML не найден #guild-select.');
    selector.innerHTML = (status.guilds || []).map(guild => `<option value="${esc(guild.id)}">${esc(guild.name)}</option>`).join('');
    if ($('#server-name')) $('#server-name').textContent = status.guilds?.[0]?.name || 'Нет сервера';
    if (!status.guilds?.length) throw new Error('Бот пока не состоит ни на одном сервере.');
    await render();
  } catch (error) {
    $('#page-content').innerHTML = `<section class="panel error-state"><div><h2>Бот не подключён</h2><p>${esc(error.message)}</p>${button('Повторить', 'retry')}</div></section>`;
    toast(error.message, true);
  }
}
init();
setInterval(() => { void refreshDashboardStats(); }, 60000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && page === 'dashboard') void refreshDashboardStats();
});