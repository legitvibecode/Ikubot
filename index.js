require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const {
  Client, GatewayIntentBits, Partials, Events, PermissionFlagsBits,
  ChannelType, SlashCommandBuilder, REST, Routes, EmbedBuilder
} = require('discord.js');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  partials: [Partials.Message, Partials.Channel]
});

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
const MAX_LOGS = 1000;
fs.mkdirSync(DATA_DIR, { recursive: true });

function defaultSettings() {
  return {
    antiSpam: false,
    blockInvites: false,
    spamLimit: 5,
    duplicateFilter: false,
    duplicateLimit: 3,
    mentionFilter: false,
    mentionLimit: 5,
    blockMassMentions: false,
    welcomeChannel: '',
    welcomeEnabled: false,
    welcomeTitle: 'Добро пожаловать, {user}!',
    welcomeMessage: 'Рады видеть тебя на сервере **{server}**!\nТы наш {memberCount}-й участник.',
    welcomeColor: '#e9a9c5',
    welcomeImageUrl: '',
    welcomeFooter: 'IkuBot • Welcome',
    levelEnabled: false,
    xpMin: 15,
    xpMax: 25,
    xpCooldownSeconds: 60,
    levelUpChannel: '',
    levelUpMessage: 'Поздравляем, {user}! Ты достиг {level} уровня! ✨',
    levelRewards: [],
    autoRoleId: '',
    autoRoleEnabled: false,
    autoReplies: []
  };
}

function loadStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return {
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      warnings: parsed.warnings && typeof parsed.warnings === 'object' ? parsed.warnings : {},
      settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {},
      levels: parsed.levels && typeof parsed.levels === 'object' ? parsed.levels : {}
    };
  } catch {
    return { logs: [], warnings: {}, settings: {}, levels: {} };
  }
}

const store = loadStore();
const messageCache = new Map();
const spamMap = new Map();
const duplicateMap = new Map();
const xpCooldowns = new Map();
const SPAM_WINDOW_MS = 2000;
const MAX_CACHED_MESSAGES = 5000;

// Store writes are batched so message events never block the Discord event loop
// with repeated synchronous JSON serialization and disk writes.
let saveTimer = null;
let savePending = false;
let saveQueue = Promise.resolve();
const SAVE_DEBOUNCE_MS = 650;

function saveStore() {
  savePending = true;
  // Throttle rather than debounce: a busy chat must not postpone saving forever.
  if (!saveTimer) {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushStore().catch(error => {
        console.error('[STORE SAVE]', error.message);
      });
    }, SAVE_DEBOUNCE_MS);
  }
}

async function flushStore() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (!savePending) {
    await saveQueue;
    return;
  }

  savePending = false;
  const snapshot = JSON.stringify(store, null, 2);
  const temp = DATA_FILE + '.tmp';
  saveQueue = saveQueue.catch(() => {}).then(async () => {
    await fs.promises.writeFile(temp, snapshot, 'utf8');
    await fs.promises.rename(temp, DATA_FILE);
  });

  try {
    await saveQueue;
  } catch (error) {
    savePending = true;
    throw error;
  }

  // Mutations may have arrived while the previous snapshot was being written.
  if (savePending) await flushStore();
}

function getSettings(guildId) {
  return { ...defaultSettings(), ...(store.settings[guildId] || {}) };
}

function setSettings(guildId, patch) {
  store.settings[guildId] = { ...getSettings(guildId), ...patch };
  saveStore();
  return getSettings(guildId);
}

function addLog(type, title, description, guild, user = 'Система') {
  store.logs.unshift({
    id: `${Date.now()}-${Math.random()}`,
    type, title, description,
    guild: guild?.name || 'Сервер',
    guildId: guild?.id || '',
    user,
    timestamp: new Date().toISOString()
  });
  if (store.logs.length > MAX_LOGS) store.logs.length = MAX_LOGS;
  saveStore();
  if (type !== 'message') console.log(`[${type}] ${title}: ${description}`);
}

function cacheMessage(message) {
  if (!message.guild || message.author?.bot) return;
  messageCache.set(message.id, {
    content: String(message.content || '').slice(0, 1800),
    author: message.author?.tag || 'Неизвестно',
    channel: message.channel?.name || 'канал',
    guildId: message.guild.id
  });
  if (messageCache.size > MAX_CACHED_MESSAGES) {
    messageCache.delete(messageCache.keys().next().value);
  }
}

function getGuild(id) {
  const guild = client.guilds.cache.get(String(id || ''));
  if (!guild) throw Object.assign(new Error('Сервер не найден.'), { status: 404 });
  return guild;
}

function safeError(res, error) {
  console.error(error);
  res.status(error.status || 400).json({ error: error.message || 'Ошибка сервера' });
}

function requireReady(req, res, next) {
  if (!client.isReady()) return res.status(503).json({ error: 'Бот ещё подключается.' });
  next();
}


function getWarningKey(guildId, userId) { return `${guildId}:${userId}`; }
function getWarnings(guildId, userId) {
  const key = getWarningKey(guildId, userId);
  if (!Array.isArray(store.warnings[key])) store.warnings[key] = [];
  let changed = false;
  for (const item of store.warnings[key]) {
    if (!item || typeof item !== 'object') continue;
    if (!item.id) {
      item.id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      changed = true;
    }
    if (item.active !== true && item.active !== false) {
      item.active = true;
      changed = true;
    }
  }
  if (changed) saveStore();
  return store.warnings[key];
}
function countActiveWarnings(warnings) {
  return warnings.filter(warning => warning.active !== false).length;
}
function createWarning(reason, moderator) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    reason, by: moderator, at: new Date().toISOString(), active: true
  };
}
function getLevelKey(guildId, userId) { return `${guildId}:${userId}`; }
function getLevelProfile(guildId, userId) {
  const key = getLevelKey(guildId, userId);
  if (!store.levels || typeof store.levels !== 'object') store.levels = {};
  if (!store.levels[key] || typeof store.levels[key] !== 'object') {
    store.levels[key] = { xp: 0, level: 0, totalXp: 0, lastXpAt: 0 };
  }
  const profile = store.levels[key];
  profile.xp = Math.max(0, Number(profile.xp) || 0);
  profile.level = Math.max(0, Number(profile.level) || 0);
  profile.totalXp = Math.max(0, Number(profile.totalXp) || 0);
  profile.lastXpAt = Math.max(0, Number(profile.lastXpAt) || 0);
  return profile;
}
function xpForNextLevel(level) { return 100 + Math.max(0, Number(level) || 0) * 75; }
function getGuildLeaderboard(guildId, limit = 10) {
  return Object.entries(store.levels || {})
    .filter(([key, profile]) => key.startsWith(`${guildId}:`) && profile && typeof profile === 'object')
    .map(([key, profile]) => {
      const level = Math.max(0, Number(profile.level) || 0);
      return {
        userId: key.slice(String(guildId).length + 1), level,
        xp: Math.max(0, Number(profile.xp) || 0), xpToNext: xpForNextLevel(level),
        totalXp: Math.max(0, Number(profile.totalXp) || 0)
      };
    })
    .sort((a, b) => b.totalXp - a.totalXp || b.level - a.level)
    .slice(0, Math.max(1, Math.min(50000, Number(limit) || 10)));
}
function getGuildRank(guildId, userId, profile) {
  const prefix = `${guildId}:`;
  const targetKey = getLevelKey(guildId, userId);
  const targetXp = Math.max(0, Number(profile.totalXp) || 0);
  const targetLevel = Math.max(0, Number(profile.level) || 0);
  let targetSeen = false;
  let rank = 1;

  for (const [key, entry] of Object.entries(store.levels || {})) {
    if (!key.startsWith(prefix) || !entry || typeof entry !== 'object') continue;
    if (key === targetKey) {
      targetSeen = true;
      continue;
    }
    const xp = Math.max(0, Number(entry.totalXp) || 0);
    const level = Math.max(0, Number(entry.level) || 0);
    if (xp > targetXp || (xp === targetXp && level > targetLevel) ||
        (xp === targetXp && level === targetLevel && !targetSeen)) {
      rank++;
    }
  }
  return rank;
}

function replaceWelcomeTokens(value, member) {
  return String(value || '')
    .replaceAll('{user}', `<@${member.id}>`)
    .replaceAll('{username}', member.user.username)
    .replaceAll('{server}', member.guild.name)
    .replaceAll('{memberCount}', String(member.guild.memberCount));
}
function isSafeHttpsUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch { return ''; }
}
async function awardMessageXp(message, settings) {
  if (!settings.levelEnabled || !message.guild || !message.member) return;
  const key = getLevelKey(message.guild.id, message.author.id);
  const now = Date.now();
  const profile = getLevelProfile(message.guild.id, message.author.id);
  const cooldown = Math.max(10, Math.min(3600, Number(settings.xpCooldownSeconds) || 60)) * 1000;
  if (now - Math.max(xpCooldowns.get(key) || 0, profile.lastXpAt) < cooldown) return;
  xpCooldowns.set(key, now);
  if (xpCooldowns.size > 20000) xpCooldowns.delete(xpCooldowns.keys().next().value);

  const minXp = Math.max(1, Math.min(100, Number(settings.xpMin) || 15));
  const maxXp = Math.max(minXp, Math.min(100, Number(settings.xpMax) || 25));
  const gained = Math.floor(Math.random() * (maxXp - minXp + 1)) + minXp;
  const previousLevel = profile.level;
  profile.xp += gained;
  profile.totalXp += gained;
  while (profile.xp >= xpForNextLevel(profile.level)) {
    profile.xp -= xpForNextLevel(profile.level);
    profile.level += 1;
  }
  profile.lastXpAt = now;
  saveStore();
  if (profile.level <= previousLevel) return;

  const rewards = Array.isArray(settings.levelRewards) ? settings.levelRewards : [];
  const earned = rewards.filter(item => Number(item.level) > previousLevel && Number(item.level) <= profile.level);
  if (earned.length) {
    try {
      const botMember = await message.guild.members.fetchMe();
      for (const reward of earned) {
        const role = await message.guild.roles.fetch(String(reward.roleId || '')).catch(() => null);
        if (role && !role.managed && botMember.permissions.has(PermissionFlagsBits.ManageRoles) && role.position < botMember.roles.highest.position) {
          await message.member.roles.add(role, `IkuBot: достигнут уровень ${profile.level}`);
        }
      }
    } catch (error) { console.error('[LEVEL REWARD]', error.message); }
  }

  const channel = settings.levelUpChannel
    ? await message.guild.channels.fetch(settings.levelUpChannel).catch(() => null)
    : message.channel;
  if (channel?.isTextBased()) {
    const content = replaceWelcomeTokens(settings.levelUpMessage || 'Поздравляем, {user}! Уровень {level}!', message.member)
      .replaceAll('{level}', String(profile.level))
      .replaceAll('{xp}', String(profile.totalXp));
    await channel.send({ content: content.slice(0, 1900), allowedMentions: { users: [message.author.id] } })
      .catch(error => console.error('[LEVEL UP MESSAGE]', error.message));
  }
  addLog('level', 'Новый уровень', `${message.author.tag} достиг ${profile.level} уровня`, message.guild, message.author.tag);
}

async function publishWarningNotice(guild, title, userId, moderator, reason, count) {
  try {
    const channel = guild.channels.cache.find(ch => ch.type === ChannelType.GuildText && ch.name === '👮-модерация');
    if (!channel) return false;
    const botMember = await guild.members.fetchMe();
    if (!channel.permissionsFor(botMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) return false;
    await channel.send({
      content: `**${title}**\nУчастник: <@${userId}>\nМодератор: ${moderator}\nПричина: ${reason}\nАктивных предупреждений: ${count}`,
      allowedMentions: { parse: [] }
    });
    return true;
  } catch (error) { console.error('[WARN NOTICE]', error.message); return false; }
}

function makeCommands() {
  return [
    new SlashCommandBuilder().setName('help').setDescription('Показать команды IkuBot'),
    new SlashCommandBuilder().setName('server').setDescription('Информация о сервере'),
    new SlashCommandBuilder().setName('logs').setDescription('Показать последние события сервера'),
    new SlashCommandBuilder().setName('warn').setDescription('Выдать предупреждение участнику')
      .addUserOption(o => o.setName('user').setDescription('Участник сервера').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Причина').setRequired(true)),
    new SlashCommandBuilder().setName('unwarn').setDescription('Снять последнее активное предупреждение')
      .addUserOption(o => o.setName('user').setDescription('Участник сервера').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Причина снятия').setRequired(false)),
    new SlashCommandBuilder().setName('rank').setDescription('Показать уровень и опыт участника')
      .addUserOption(o => o.setName('user').setDescription('Участник сервера').setRequired(false)),
    new SlashCommandBuilder().setName('leaderboard').setDescription('Показать таблицу лидеров по уровням'),
    new SlashCommandBuilder().setName('timeout').setDescription('Выдать тайм-аут участнику')
      .addUserOption(o => o.setName('user').setDescription('Участник сервера').setRequired(true))
      .addIntegerOption(o => o.setName('minutes').setDescription('От 1 до 40320 минут').setMinValue(1).setMaxValue(40320).setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Причина').setRequired(false))
  ].map(command => command.toJSON());
}

async function registerGuildCommands() {
  if (!process.env.DISCORD_TOKEN || !client.user?.id) {
    console.warn('Slash-команды пока не зарегистрированы: нет токена или ID бота.');
    return;
  }
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  const commands = makeCommands();
  for (const guild of client.guilds.cache.values()) {
    try {
      await rest.put(Routes.applicationGuildCommands(client.user.id, guild.id), { body: commands });
      console.log(`Slash-команды зарегистрированы: ${guild.name}`);
    } catch (error) {
      console.error(`Не удалось зарегистрировать команды для ${guild.name}:`, error.message);
    }
  }
}

client.once(Events.ClientReady, async bot => {
  console.log(`IKUBOT ONLINE: ${bot.user.tag} | servers: ${bot.guilds.cache.size}`);
  await registerGuildCommands();
});

client.on(Events.GuildCreate, async guild => {
  if (client.isReady()) await registerGuildCommands();
});

client.on(Events.MessageCreate, async message => {
  if (!message.guild || message.author?.bot) return;
  cacheMessage(message);
  const settings = getSettings(message.guild.id);
  // Автомодерация применяется ко всем участникам, включая модераторов и администраторов.

  // Anti-spam: rolling two-second window. Delete the triggering message before applying timeout.
  if (settings.antiSpam) {
    const now = Date.now();
    const key = `${message.guild.id}:${message.author.id}`;
    const recent = (spamMap.get(key) || []).filter(time => now - time < SPAM_WINDOW_MS);
    recent.push(now);
    spamMap.set(key, recent);
    if (spamMap.size > 10000) spamMap.delete(spamMap.keys().next().value);
    if (recent.length >= Math.max(3, Math.min(10, Number(settings.spamLimit) || 5))) {
      try {
        await message.delete();
      } catch (error) {
        console.error('[AUTOMOD SPAM DELETE]', error.message);
      }
      try {
        if (message.member?.moderatable) {
          await message.member.timeout(60_000, 'Автоматическая защита от спама');
        }
      } catch (error) {
        console.error('[AUTOMOD SPAM TIMEOUT]', error.message);
      }
      addLog('automod', 'Антиспам', `${message.author.tag}: превышен лимит сообщений за 2 секунды`, message.guild, message.author.tag);
      spamMap.delete(key);
      return;
    }
  }

  if (settings.duplicateFilter && message.content.trim().length >= 4) {
    const normalized = message.content.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
    const duplicateKey = `${message.guild.id}:${message.author.id}:${normalized.slice(0, 180)}`;
    const recent = (duplicateMap.get(duplicateKey) || []).filter(time => Date.now() - time < 10_000);
    recent.push(Date.now());
    duplicateMap.set(duplicateKey, recent);
    if (duplicateMap.size > 10000) duplicateMap.delete(duplicateMap.keys().next().value);
    const limit = Math.max(2, Math.min(6, Number(settings.duplicateLimit) || 3));
    if (recent.length >= limit) {
      try {
        await message.delete();
      } catch (error) {
        console.error('[AUTOMOD DUPLICATE DELETE]', error.message);
      }
      try {
        if (message.member?.moderatable) {
          await message.member.timeout(30_000, 'Автоматическая защита от повторяющихся сообщений');
        }
      } catch (error) {
        console.error('[AUTOMOD DUPLICATE TIMEOUT]', error.message);
      }
      addLog('automod', 'Повторяющиеся сообщения', `${message.author.tag}: обнаружено ${recent.length} одинаковых сообщений за 10 секунд`, message.guild, message.author.tag);
      duplicateMap.delete(duplicateKey);
      return;
    }
  }

  // The @everyone/@here switch is independent from the numeric mention limit.
  const mentionCount = message.mentions.users.size + message.mentions.roles.size;
  const limit = Math.max(2, Math.min(20, Number(settings.mentionLimit) || 5));
  const massMention = Boolean(settings.blockMassMentions && message.mentions.everyone);
  const tooManyMentions = Boolean(settings.mentionFilter && mentionCount >= limit);
  if (massMention || tooManyMentions) {
    try {
      await message.delete();
    } catch (error) {
      console.error('[AUTOMOD MENTIONS DELETE]', error.message);
    }
    try {
      if (message.member?.moderatable) {
        await message.member.timeout(60_000, 'Автоматическая защита от массовых упоминаний');
      }
    } catch (error) {
      console.error('[AUTOMOD MENTIONS TIMEOUT]', error.message);
    }
    const reason = massMention ? '@everyone/@here' : `${mentionCount} упоминаний`;
    addLog('automod', 'Массовые упоминания', `${message.author.tag}: удалено сообщение (${reason})`, message.guild, message.author.tag);
    return;
  }

  if (settings.blockInvites && /(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)/i.test(message.content)) {
    try {
      await message.delete();
      addLog('automod', 'Ссылка-приглашение удалена', `${message.author.tag} в #${message.channel.name}`, message.guild, message.author.tag);
      return;
    } catch (error) {
      console.error('Invite filter:', error.message);
    }
  }

  await awardMessageXp(message, settings).catch(error => console.error('[LEVEL XP]', error.message));

  // Auto-replies use exact, case-insensitive phrase matching.
  if (Array.isArray(settings.autoReplies)) {
    const text = message.content.trim().toLocaleLowerCase();
    const rule = settings.autoReplies.find(item =>
      item.enabled !== false && item.trigger && text === String(item.trigger).trim().toLocaleLowerCase()
    );
    if (rule?.response) {
      try { await message.reply({ content: String(rule.response).slice(0, 1900), allowedMentions: { repliedUser: false } }); }
      catch (error) { console.error('Auto-reply:', error.message); }
    }
  }

  addLog('message', 'Новое сообщение', `${message.author.tag} в #${message.channel.name}: ${message.content || '[без текста / вложение]'}`, message.guild, message.author.tag);
});

client.on(Events.MessageDelete, message => {
  if (!message.guild) return;
  const cached = messageCache.get(message.id);
  if (message.author?.bot) return;
  const author = cached?.author || message.author?.tag || 'Неизвестно';
  const channel = cached?.channel || message.channel?.name || 'канал';
  const content = cached?.content || message.content || '[текст недоступен — не было в кэше]';
  addLog('delete', 'Сообщение удалено', `${author} в #${channel}: ${content}`, message.guild, author);
  messageCache.delete(message.id);
});

client.on(Events.MessageUpdate, (oldMessage, newMessage) => {
  if (!newMessage.guild || newMessage.author?.bot) return;
  const cached = messageCache.get(newMessage.id);
  const before = oldMessage.content || cached?.content || '[старый текст недоступен]';
  const after = newMessage.content || '[без текста]';
  cacheMessage(newMessage);
  if (before !== after) {
    addLog('edit', 'Сообщение изменено', `${newMessage.author?.tag || cached?.author || 'Участник'} в #${newMessage.channel?.name || cached?.channel || 'канал'}: "${before}" → "${after}"`, newMessage.guild, newMessage.author?.tag);
  }
});

client.on(Events.GuildMemberAdd, async member => {
  addLog('join', 'Новый участник', `${member.user.tag} присоединился`, member.guild, member.user.tag);
  const settings = getSettings(member.guild.id);

  if (settings.autoRoleEnabled && settings.autoRoleId) {
    try {
      const role = await member.guild.roles.fetch(settings.autoRoleId);
      const botMember = await member.guild.members.fetchMe();
      if (role && !role.managed && role.position < botMember.roles.highest.position && botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
        await member.roles.add(role, 'Автоматическая роль IkuBot');
        addLog('autorole', 'Автовыдача роли', `${role.name} выдана ${member.user.tag}`, member.guild, member.user.tag);
      }
    } catch (error) {
      console.error('Auto role:', error.message);
    }
  }

  if (settings.welcomeEnabled && settings.welcomeChannel) {
    try {
      const channel = await member.guild.channels.fetch(settings.welcomeChannel);
      const botMember = await member.guild.members.fetchMe();
      if (channel?.isTextBased() && channel.permissionsFor(botMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        const color = /^#[0-9a-f]{6}$/i.test(String(settings.welcomeColor || '')) ? settings.welcomeColor : '#e9a9c5';
        const embed = new EmbedBuilder()
          .setColor(color)
          .setTitle(replaceWelcomeTokens(settings.welcomeTitle || 'Добро пожаловать, {user}!', member).slice(0, 256))
          .setDescription(replaceWelcomeTokens(settings.welcomeMessage || 'Рады видеть тебя на сервере **{server}**!', member).slice(0, 4000))
          .setThumbnail(member.user.displayAvatarURL({ extension: 'png', size: 256 }))
          .setTimestamp();
        if (settings.welcomeFooter) embed.setFooter({ text: String(settings.welcomeFooter).slice(0, 2048) });
        const imageUrl = isSafeHttpsUrl(settings.welcomeImageUrl);
        if (imageUrl) embed.setImage(imageUrl);
        await channel.send({ embeds: [embed], allowedMentions: { users: [member.id] } });
        addLog('welcome', 'Приветствие отправлено', `${member.user.tag} в #${channel.name}`, member.guild, member.user.tag);
      }
    } catch (error) {
      console.error('Welcome:', error.message);
    }
  }
});

client.on(Events.GuildMemberRemove, member => {
  addLog('leave', 'Участник покинул сервер', `${member.user.tag} покинул сервер`, member.guild, member.user.tag);
});

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand() || !interaction.guild) return;
  const guild = interaction.guild;
  const name = interaction.commandName;

  try {
    if (name === 'help') {
      return interaction.reply({ ephemeral: true, content: '**Команды IkuBot**\n`/server` — информация о сервере\n`/logs` — последние события\n`/warn` — предупреждение\n`/unwarn` — снять предупреждение\n`/timeout` — тайм-аут\n`/rank` — уровень участника\n`/leaderboard` — таблица уровней' });
    }
    if (name === 'server') {
      return interaction.reply({ ephemeral: true, content: `**${guild.name}**\nУчастников: ${guild.memberCount}\nКаналов: ${guild.channels.cache.size}\nРолей: ${guild.roles.cache.size}` });
    }
    if (name === 'logs') {
      const entries = store.logs.filter(log => log.guildId === guild.id || (!log.guildId && log.guild === guild.name)).slice(0, 5);
      const content = entries.length
        ? entries.map(log => `• **${log.title}** — ${String(log.description).slice(0, 180)}`).join('\n')
        : 'Событий пока нет.';
      return interaction.reply({ ephemeral: true, content: content.slice(0, 1900) });
    }
    if (name === 'rank') {
      const user = interaction.options.getUser('user') || interaction.user;
      const profile = getLevelProfile(guild.id, user.id);
      return interaction.reply({ ephemeral: true, content: `**Уровень ${profile.level} — ${user.tag}**\nОпыт: ${profile.xp}/${xpForNextLevel(profile.level)}\nВсего опыта: ${profile.totalXp}` });
    }

    if (name === 'leaderboard') {
      const entries = getGuildLeaderboard(guild.id, 10);
      if (!entries.length) return interaction.reply({ ephemeral: true, content: 'Таблица уровней пока пуста.' });
      const lines = entries.map((entry, index) => {
        const member = guild.members.cache.get(entry.userId);
        return `**${index + 1}.** ${member?.displayName || `<@${entry.userId}>`} — уровень ${entry.level} · ${entry.totalXp} XP`;
      });
      return interaction.reply({ ephemeral: true, content: `**Топ участников по уровням**\n${lines.join('\n')}` });
    }

    if (name === 'unwarn') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
        return interaction.reply({ ephemeral: true, content: 'Нужно право «Модерировать участников».' });
      }
      const user = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason') || 'Причина не указана';
      const warnings = getWarnings(guild.id, user.id);
      const warning = [...warnings].reverse().find(item => item.active !== false);
      if (!warning) return interaction.reply({ ephemeral: true, content: `У ${user.tag} нет активных предупреждений.` });
      warning.active = false;
      warning.removedBy = interaction.user.tag;
      warning.removedAt = new Date().toISOString();
      warning.removalReason = reason.slice(0, 400);
      saveStore();
      const count = countActiveWarnings(warnings);
      addLog('warning', 'Предупреждение снято', `${user.tag}: ${reason}`, guild, interaction.user.tag);
      await publishWarningNotice(guild, 'Предупреждение снято', user.id, interaction.user.tag, reason, count);
      return interaction.reply({ ephemeral: true, content: `Последнее активное предупреждение ${user.tag} снято. Активных осталось: ${count}.` });
    }

    if (name === 'warn') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
        return interaction.reply({ ephemeral: true, content: 'Нужно право «Модерировать участников».' });
      }
      const user = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason', true).slice(0, 400);
      const warnings = getWarnings(guild.id, user.id);
      warnings.push(createWarning(reason, interaction.user.tag));
      saveStore();
      const count = countActiveWarnings(warnings);
      addLog('warning', 'Выдано предупреждение', `${user.tag}: ${reason}`, guild, interaction.user.tag);
      await publishWarningNotice(guild, 'Новое предупреждение', user.id, interaction.user.tag, reason, count);
      return interaction.reply({ ephemeral: true, content: `Предупреждение выдано ${user.tag}. Активных: ${count}.` });
    }

    if (name === 'timeout') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
        return interaction.reply({ ephemeral: true, content: 'Нужно право «Модерировать участников».' });
      }
      const user = interaction.options.getUser('user', true);
      const minutes = interaction.options.getInteger('minutes', true);
      const reason = interaction.options.getString('reason') || 'Без причины';
      const member = await guild.members.fetch(user.id);
      const botMember = await guild.members.fetchMe();
      if (!botMember.permissions.has(PermissionFlagsBits.ModerateMembers) || !member.moderatable) {
        return interaction.reply({ ephemeral: true, content: 'Бот не может выдать тайм-аут этому участнику. Проверь права и иерархию ролей.' });
      }
      await member.timeout(minutes * 60_000, reason);
      addLog('moderation', 'Тайм-аут', `${user.tag}: ${minutes} мин. — ${reason}`, guild, interaction.user.tag);
      return interaction.reply({ ephemeral: true, content: `Тайм-аут выдан ${user.tag} на ${minutes} мин.` });
    }
  } catch (error) {
    console.error('Slash command:', error);
    const message = { content: `Не удалось выполнить команду: ${error.message}`, ephemeral: true };
    if (interaction.replied || interaction.deferred) return interaction.followUp(message);
    return interaction.reply(message);
  }
});

client.on(Events.Error, error => console.error('[DISCORD ERROR]', error));

// Express dashboard: bind to localhost only; do not expose this unauthenticated panel publicly.
const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'dashboard')));
app.use('/api', requireReady);
app.get('/api/status', (req, res) => {
  const guilds = client.guilds.cache.map(guild => ({
    id: guild.id, name: guild.name, members: guild.memberCount,
    channels: guild.channels.cache.size
  }));
  res.json({
    online: true, bot: client.user.tag, avatar: client.user.displayAvatarURL(),
    guildCount: guilds.length,
    memberCount: guilds.reduce((sum, guild) => sum + guild.members, 0),
    channelCount: guilds.reduce((sum, guild) => sum + guild.channels, 0),
    logsCount: store.logs.length, recentLogs: store.logs.slice(0, 6), guilds
  });
});
app.get('/api/logs', (req, res) => {
  const guildId = String(req.query.guildId || '');
  const guild = guildId ? getGuild(guildId) : null;
  const logs = guild ? store.logs.filter(log => log.guildId === guild.id || (!log.guildId && log.guild === guild.name)) : store.logs;
  res.json({ count: logs.length, logs: logs.slice(0, 500) });
});
app.delete('/api/logs/:guildId', async (req, res) => {
  const previous = store.logs;
  try {
    const guild = getGuild(req.params.guildId);
    store.logs = previous.filter(log => !(log.guildId === guild.id || (!log.guildId && log.guild === guild.name)));
    const deleted = previous.length - store.logs.length;
    saveStore();
    await flushStore();
    res.json({ ok: true, deleted, message: `Удалено логов: ${deleted}` });
  } catch (error) {
    // Restore the removed entries without discarding logs that arrived during the write.
    if (store.logs !== previous) {
      const current = store.logs;
      const addedDuringClear = current.filter(log => !previous.includes(log));
      store.logs = [...addedDuringClear, ...previous].slice(0, MAX_LOGS);
      saveStore();
    }
    safeError(res, error);
  }
});

app.get('/api/guild/:id/overview', async (req, res) => {
  try {
    const guild = getGuild(req.params.id);
    res.json({
      guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
      roles: guild.roles.cache.filter(role => role.id !== guild.id).map(role => ({
        id: role.id, name: role.name, color: role.hexColor,
        position: role.position, managed: role.managed
      })).sort((a, b) => b.position - a.position),
      members: guild.members.cache.filter(member => !member.user.bot).first(100).map(member => ({
        id: member.id, tag: member.user.tag, displayName: member.displayName,
        roles: member.roles.cache.filter(role => role.id !== guild.id).map(role => ({ id: role.id, name: role.name }))
      })),
      channels: guild.channels.cache.filter(channel => channel.type === ChannelType.GuildText).map(channel => ({ id: channel.id, name: channel.name }))
    });
  } catch (error) { safeError(res, error); }
});

app.post('/api/roles/create', async (req, res) => {
  try {
    const guild = getGuild(req.body.guildId);
    const me = await guild.members.fetchMe();
    if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) throw new Error('Боту нужно право Manage Roles.');
    const role = await guild.roles.create({
      name: String(req.body.name || 'Новая роль').slice(0, 100),
      color: req.body.color || '#e5a0bc', reason: 'Создано через IkuBot Dashboard'
    });
    addLog('role', 'Роль создана', `Создана роль ${role.name}`, guild);
    res.json({ ok: true, role: { id: role.id, name: role.name, color: role.hexColor } });
  } catch (error) { safeError(res, error); }
});

app.post('/api/roles/assign', async (req, res) => {
  try {
    const guild = getGuild(req.body.guildId);
    const member = await guild.members.fetch(req.body.userId);
    const role = guild.roles.cache.get(req.body.roleId);
    if (!role || role.managed) throw new Error('Роль недоступна для изменения.');
    const me = await guild.members.fetchMe();
    if (!me.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= me.roles.highest.position) throw new Error('Недостаточно прав или роль выше роли бота.');
    const remove = Boolean(req.body.remove);
    await member.roles[remove ? 'remove' : 'add'](role, 'IkuBot Dashboard');
    addLog('role', remove ? 'Роль снята' : 'Роль выдана', `${role.name} ${remove ? 'снята с' : 'выдана'} ${member.user.tag}`, guild);
    res.json({ ok: true });
  } catch (error) { safeError(res, error); }
});

app.post('/api/moderation/:action', async (req, res) => {
  try {
    const guild = getGuild(req.body.guildId);
    const member = await guild.members.fetch(req.body.userId).catch(() => null);
    if (!member) throw new Error('Участник не найден.');
    const me = await guild.members.fetchMe();
    const action = req.params.action;
    const reason = String(req.body.reason || 'Действие через IkuBot').slice(0, 400);
    if (action === 'timeout') {
      if (!me.permissions.has(PermissionFlagsBits.ModerateMembers) || !member.moderatable) throw new Error('Нет прав на тайм-аут этого участника.');
      const minutes = Math.max(1, Math.min(40320, Number(req.body.minutes) || 10));
      await member.timeout(minutes * 60_000, reason);
    } else if (action === 'untimeout') {
      if (!me.permissions.has(PermissionFlagsBits.ModerateMembers) || !member.moderatable) throw new Error('Нет прав на снятие тайм-аута.');
      await member.timeout(null, reason);
    } else if (action === 'kick') {
      if (!me.permissions.has(PermissionFlagsBits.KickMembers) || !member.kickable) throw new Error('Нет прав на исключение этого участника.');
      await member.kick(reason);
    } else if (action === 'ban') {
      if (!me.permissions.has(PermissionFlagsBits.BanMembers) || !member.bannable) throw new Error('Нет прав на бан этого участника.');
      await member.ban({ reason });
    } else throw new Error('Неизвестное действие.');
    addLog('moderation', `Модерация: ${action}`, `${member.user.tag} — ${reason}`, guild);
    res.json({ ok: true });
  } catch (error) { safeError(res, error); }
});

app.post('/api/warnings', async (req, res) => {
  try {
    const guild = getGuild(req.body.guildId);
    const userId = String(req.body.userId || '');
    const reason = String(req.body.reason || 'Без причины').slice(0, 400);
    if (!/^\d{17,20}$/.test(userId)) throw new Error('Укажи корректный Discord ID участника.');
    const warnings = getWarnings(guild.id, userId);
    warnings.push(createWarning(reason, 'Dashboard'));
    saveStore();
    const count = countActiveWarnings(warnings);
    addLog('warning', 'Выдано предупреждение', `${userId}: ${reason}`, guild, 'Dashboard');
    const noticeSent = await publishWarningNotice(guild, 'Новое предупреждение', userId, 'Dashboard', reason, count);
    res.json({ ok: true, count, noticeSent });
  } catch (error) { safeError(res, error); }
});
app.post('/api/warnings/remove', async (req, res) => {
  try {
    const guild = getGuild(req.body.guildId);
    const userId = String(req.body.userId || '');
    const warningId = String(req.body.warningId || '');
    const reason = String(req.body.reason || 'Причина не указана').slice(0, 400);
    if (!/^\d{17,20}$/.test(userId)) throw new Error('Укажи корректный Discord ID участника.');
    const warnings = getWarnings(guild.id, userId);
    const warning = warningId
      ? warnings.find(item => item.id === warningId && item.active !== false)
      : [...warnings].reverse().find(item => item.active !== false);
    if (!warning) throw new Error('Активное предупреждение не найдено.');
    warning.active = false;
    warning.removedBy = 'Dashboard';
    warning.removedAt = new Date().toISOString();
    warning.removalReason = reason;
    saveStore();
    const count = countActiveWarnings(warnings);
    addLog('warning', 'Предупреждение снято', `${userId}: ${reason}`, guild, 'Dashboard');
    const noticeSent = await publishWarningNotice(guild, 'Предупреждение снято', userId, 'Dashboard', reason, count);
    res.json({ ok: true, count, noticeSent });
  } catch (error) { safeError(res, error); }
});
app.get('/api/warnings/:guildId/:userId', (req, res) => {
  try {
    getGuild(req.params.guildId);
    const userId = String(req.params.userId || '');
    if (!/^\d{17,20}$/.test(userId)) throw new Error('Некорректный Discord ID.');
    const warnings = getWarnings(req.params.guildId, userId);
    res.json({ warnings });
  } catch (error) { safeError(res, error); }
});

app.get('/api/levels/:guildId', async (req, res) => {
  try {
    const guild = getGuild(req.params.guildId);
    const settings = getSettings(guild.id);
    const leaderboard = getGuildLeaderboard(guild.id, 20);
    const enriched = leaderboard.map(item => {
      const member = guild.members.cache.get(item.userId);
      return {
        ...item,
        displayName: member?.displayName || member?.user?.tag || item.userId,
        avatar: member?.user?.displayAvatarURL({ extension: 'png', size: 64 }) || null
      };
    });
    res.json({ enabled: Boolean(settings.levelEnabled), leaderboard: enriched, participants: Object.keys(store.levels || {}).filter(key => key.startsWith(`${guild.id}:`)).length });
  } catch (error) { safeError(res, error); }
});
app.get('/api/levels/:guildId/:userId', (req, res) => {
  try {
    const guild = getGuild(req.params.guildId);
    const userId = String(req.params.userId || '');
    if (!/^\d{17,20}$/.test(userId)) throw new Error('Некорректный Discord ID.');
    const profile = getLevelProfile(guild.id, userId);
    const rank = getGuildRank(guild.id, userId, profile);
    res.json({ userId, ...profile, xpToNext: xpForNextLevel(profile.level), rank: rank || null });
  } catch (error) { safeError(res, error); }
});

app.get('/api/settings/:guildId', (req, res) => {
  try { getGuild(req.params.guildId); res.json(getSettings(req.params.guildId)); }
  catch (error) { safeError(res, error); }
});
app.put('/api/settings/:guildId', (req, res) => {
  try {
    const guild = getGuild(req.params.guildId);
    const body = req.body || {};
    const patch = {};
    if ('antiSpam' in body) patch.antiSpam = Boolean(body.antiSpam);
    if ('blockInvites' in body) patch.blockInvites = Boolean(body.blockInvites);
    if ('spamLimit' in body) patch.spamLimit = Math.max(3, Math.min(10, Number(body.spamLimit) || 5));
    if ('welcomeChannel' in body) patch.welcomeChannel = String(body.welcomeChannel || '');
    if ('welcomeEnabled' in body) patch.welcomeEnabled = Boolean(body.welcomeEnabled);
    if ('autoRoleId' in body) patch.autoRoleId = String(body.autoRoleId || '');
    if ('autoRoleEnabled' in body) patch.autoRoleEnabled = Boolean(body.autoRoleEnabled);
    if ('duplicateFilter' in body) patch.duplicateFilter = Boolean(body.duplicateFilter);
    if ('duplicateLimit' in body) patch.duplicateLimit = Math.max(2, Math.min(6, Number(body.duplicateLimit) || 3));
    if ('mentionFilter' in body) patch.mentionFilter = Boolean(body.mentionFilter);
    if ('mentionLimit' in body) patch.mentionLimit = Math.max(2, Math.min(20, Number(body.mentionLimit) || 5));
    if ('blockMassMentions' in body) patch.blockMassMentions = Boolean(body.blockMassMentions);

    if ('welcomeTitle' in body) patch.welcomeTitle = String(body.welcomeTitle || '').trim().slice(0, 256);
    if ('welcomeMessage' in body) patch.welcomeMessage = String(body.welcomeMessage || '').trim().slice(0, 4000);
    if ('welcomeColor' in body) {
      const value = String(body.welcomeColor || '#e9a9c5');
      if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error('Цвет приветствия должен быть в формате #RRGGBB.');
      patch.welcomeColor = value;
    }
    if ('welcomeImageUrl' in body) {
      const value = String(body.welcomeImageUrl || '').trim();
      if (value && !isSafeHttpsUrl(value)) throw new Error('Изображение приветствия должно иметь HTTPS-ссылку.');
      patch.welcomeImageUrl = value.slice(0, 1000);
    }
    if ('welcomeFooter' in body) patch.welcomeFooter = String(body.welcomeFooter || '').trim().slice(0, 200);

    if ('levelEnabled' in body) patch.levelEnabled = Boolean(body.levelEnabled);
    if ('xpMin' in body) patch.xpMin = Math.max(1, Math.min(100, Number(body.xpMin) || 15));
    if ('xpMax' in body) patch.xpMax = Math.max(1, Math.min(100, Number(body.xpMax) || 25));
    if ('xpCooldownSeconds' in body) patch.xpCooldownSeconds = Math.max(10, Math.min(3600, Number(body.xpCooldownSeconds) || 60));
    if ('levelUpChannel' in body) patch.levelUpChannel = String(body.levelUpChannel || '');
    if ('levelUpMessage' in body) patch.levelUpMessage = String(body.levelUpMessage || '').trim().slice(0, 1900);
    if ('levelRewards' in body) {
      if (!Array.isArray(body.levelRewards)) throw new Error('Награды уровней должны быть массивом.');
      patch.levelRewards = body.levelRewards.slice(0, 30).map(item => ({
        level: Math.max(1, Math.min(500, Number(item.level) || 1)), roleId: String(item.roleId || '')
      })).filter(item => /^\d{17,20}$/.test(item.roleId));
    }

    if ('autoReplies' in body) {
      if (!Array.isArray(body.autoReplies)) throw new Error('Список автоответов должен быть массивом.');
      patch.autoReplies = body.autoReplies.slice(0, 30).map(rule => ({
        id: String(rule.id || `${Date.now()}-${Math.random()}`),
        trigger: String(rule.trigger || '').trim().slice(0, 100),
        response: String(rule.response || '').trim().slice(0, 1900),
        enabled: rule.enabled !== false
      })).filter(rule => rule.trigger && rule.response);
    }
    const xpMin = patch.xpMin ?? getSettings(guild.id).xpMin;
    const xpMax = patch.xpMax ?? getSettings(guild.id).xpMax;
    if (xpMax < xpMin) throw new Error('Максимальный XP должен быть не меньше минимального.');
    const settings = setSettings(guild.id, patch);
    addLog('settings', 'Настройки обновлены', 'Обновлены настройки сервера', guild);
    res.json({ ok: true, settings });
  } catch (error) { safeError(res, error); }
});

app.post('/api/channels/slowmode', async (req, res) => {
  try {
    const guild = getGuild(req.body.guildId);
    const channel = guild.channels.cache.get(req.body.channelId);
    const seconds = Math.max(0, Math.min(21600, Number(req.body.seconds) || 0));
    const me = await guild.members.fetchMe();
    if (!channel || !channel.setRateLimitPerUser || !me.permissions.has(PermissionFlagsBits.ManageChannels)) throw new Error('Канал недоступен или нет права Manage Channels.');
    await channel.setRateLimitPerUser(seconds, 'IkuBot Dashboard');
    addLog('settings', 'Медленный режим', `#${channel.name}: ${seconds} сек.`, guild);
    res.json({ ok: true });
  } catch (error) { safeError(res, error); }
});

app.post('/api/channels/clear', async (req, res) => {
  try {
    const guild = getGuild(req.body.guildId);
    const channel = guild.channels.cache.get(req.body.channelId);
    const amount = Math.max(1, Math.min(100, Number(req.body.amount) || 10));
    const me = await guild.members.fetchMe();
    if (!channel || !channel.bulkDelete || !me.permissions.has(PermissionFlagsBits.ManageMessages)) throw new Error('Канал недоступен или нет права Manage Messages.');
    const result = await channel.bulkDelete(amount, true);
    addLog('moderation', 'Очистка сообщений', `Удалено ${result.size} сообщений в #${channel.name}`, guild);
    res.json({ ok: true, deleted: result.size });
  } catch (error) { safeError(res, error); }
});

const dashboardServer = app.listen(3000, '127.0.0.1', () => console.log('IkuBot Dashboard: http://localhost:3000'));

async function shutdown(signal) {
  console.log(`[SYSTEM] ${signal}: сохранение данных и остановка IkuBot...`);
  try { await flushStore(); }
  catch (error) { console.error('[STORE SHUTDOWN SAVE]', error.message); }
  client.destroy();
  dashboardServer.close(() => process.exit(0));
}
process.once('SIGINT', () => { void shutdown('SIGINT'); });
process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
if (!process.env.DISCORD_TOKEN) {
  console.error('DISCORD_TOKEN не найден в .env');
  process.exit(1);
}
client.login(process.env.DISCORD_TOKEN).catch(error => {
  console.error('[LOGIN]', error);
  process.exit(1);
});