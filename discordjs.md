# Discord.js Reference Guide

> **Версія:** 14.16.3 | **Node.js:** 22.12.0+ | **Оновлено:** Грудень 2024\
> 📚 [Документація](https://discord.js.org) | 📖
> [Guide](https://discordjs.guide) | 💬 [Discord](https://discord.gg/djs)

---

## Зміст

- [Встановлення](#встановлення)
- [Gateway Intents](#gateway-intents)
- [Події (Events)](#події-events)
- [Slash Commands](#slash-commands)
- [Subcommands](#subcommands)
- [Context Menu Commands](#context-menu-commands)
- [Autocomplete](#autocomplete)
- [EmbedBuilder](#embedbuilder)
- [Компоненти](#компоненти)
- [V2 Components](#v2-components)
- [Collectors](#collectors)
- [AuditLogs](#auditlogs)
- [Permissions](#permissions)
- [Presence та Voice](#presence-та-voice)
- [Guild Members](#guild-members)
- [Кешування](#кешування)
- [Періодичні завдання](#періодичні-завдання)
- [Error Handling](#error-handling)
- [Структура проекту](#структура-проекту)
- [PostgreSQL інтеграція](#postgresql-інтеграція)
- [Повний приклад бота](#повний-приклад-бота)

---

## Встановлення

```bash
npm install discord.js pg dotenv
```

---

## Gateway Intents

```javascript
const { Client, GatewayIntentBits, Partials } = require("discord.js");

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent, // ⚠️ Privileged
        GatewayIntentBits.GuildMembers, // ⚠️ Privileged
        GatewayIntentBits.GuildPresences, // ⚠️ Privileged (для статусів)
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildInvites,
    ],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});
```

| Intent             | Опис                      | Privileged |
| ------------------ | ------------------------- | :--------: |
| `Guilds`           | Сервери, канали, ролі     |     ❌     |
| `GuildMessages`    | Повідомлення на серверах  |     ❌     |
| `MessageContent`   | Текст повідомлень         |     ✅     |
| `GuildMembers`     | Учасники серверів         |     ✅     |
| `GuildPresences`   | Статуси (online/idle/dnd) |     ✅     |
| `GuildVoiceStates` | Голосові стани            |     ❌     |
| `GuildInvites`     | Події інвайтів            |     ❌     |

---

## Події (Events)

### Основні події

```javascript
const { Events } = require("discord.js");

client.once(Events.ClientReady, (c) => {/* ready */});
client.on(Events.InteractionCreate, async (i) => {/* interactions */});
client.on(Events.MessageCreate, (msg) => {/* нове */});
client.on(Events.MessageDelete, (msg) => {/* видалено */});
client.on(Events.MessageUpdate, (old, new_) => {/* редаговано */});
client.on(Events.GuildMemberAdd, (member) => {/* приєднався */});
client.on(Events.GuildMemberRemove, (member) => {/* вийшов */});
client.on(Events.GuildRoleCreate, (role) => {/* роль+ */});
client.on(Events.GuildRoleDelete, (role) => {/* роль- */});
client.on(Events.GuildRoleUpdate, (old, new_) => {/* роль~ */});
client.on(Events.InviteCreate, (invite) => {/* інвайт+ */});
client.on(Events.InviteDelete, (invite) => {/* інвайт- */});
client.on(Events.VoiceStateUpdate, (old, new_) => {/* голос */});
```

### Кілька подій у файлі

```javascript
// events/guildEvents.js
module.exports = [
  { name: Events.GuildRoleCreate, execute: async (role) => { ... } },
  { name: Events.GuildRoleDelete, execute: async (role) => { ... } },
];

// index.js — підтримка масиву
for (const file of eventFiles) {
  const event = require(`./events/${file}`);
  if (Array.isArray(event)) {
    for (const e of event) {
      if (e.once) client.once(e.name, (...args) => e.execute(...args));
      else client.on(e.name, (...args) => e.execute(...args));
    }
  } else {
    if (event.once) client.once(event.name, (...args) => event.execute(...args));
    else client.on(event.name, (...args) => event.execute(...args));
  }
}
```

---

## Slash Commands

### Реєстрація (deploy-commands.js)

```javascript
const { REST, Routes } = require("discord.js");
const fs = require("fs");
require("dotenv").config();

const commands = [];
const commandFiles = fs.readdirSync("./commands").filter((f) =>
    f.endsWith(".js")
);

for (const file of commandFiles) {
    const command = require(`./commands/${file}`);
    commands.push(command.data.toJSON());
}

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);

(async () => {
    // Отримання Client ID з токена
    const tokenParts = process.env.DISCORD_TOKEN.split(".");
    const clientId = Buffer.from(tokenParts[0], "base64").toString("utf-8");

    // Видалити глобальні (уникнути дублювання)
    await rest.put(Routes.applicationCommands(clientId), { body: [] });

    // Guild-specific (миттєво)
    await rest.put(
        Routes.applicationGuildCommands(clientId, process.env.GUILD_ID),
        { body: commands },
    );

    console.log(`Registered ${commands.length} commands`);
})();
```

### Типи опцій

| Метод                | Отримання                               | Тип                |
| -------------------- | --------------------------------------- | ------------------ |
| `addStringOption()`  | `getString('name')`                     | string             |
| `addIntegerOption()` | `getInteger('name')`                    | number             |
| `addBooleanOption()` | `getBoolean('name')`                    | boolean            |
| `addUserOption()`    | `getUser('name')` / `getMember('name')` | User / GuildMember |
| `addChannelOption()` | `getChannel('name')`                    | Channel            |
| `addRoleOption()`    | `getRole('name')`                       | Role               |

### deferReply та editReply

```javascript
// Для довгих операцій (>3 сек)
await interaction.deferReply({ ephemeral: true }); // "Bot is thinking..."

// ... тривала операція ...

await interaction.editReply({ content: "Готово!", embeds: [embed] });

// Додаткові повідомлення
await interaction.followUp({ content: "Ще щось", ephemeral: true });
```

---

## Subcommands

```javascript
new SlashCommandBuilder()
    .setName("url_blacklist")
    .setDescription("Керування чорним списком")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
        sub
            .setName("add")
            .setDescription("Додати")
            .addStringOption((opt) => opt.setName("url").setRequired(true))
    )
    .addSubcommand((sub) =>
        sub
            .setName("remove")
            .setDescription("Видалити")
            .addStringOption((opt) => opt.setName("url").setRequired(true))
    )
    .addSubcommand((sub) =>
        sub
            .setName("list")
            .setDescription("Показати список")
    );

// Обробка
const subcommand = interaction.options.getSubcommand();

if (subcommand === "add") {
    const url = interaction.options.getString("url");
    // ...
} else if (subcommand === "remove") {
    // ...
} else if (subcommand === "list") {
    // ...
}
```

---

## Context Menu Commands

```javascript
const { ApplicationCommandType, ContextMenuCommandBuilder } = require(
    "discord.js",
);

new ContextMenuCommandBuilder()
    .setName("Інформація")
    .setType(ApplicationCommandType.User);

// Обробка
if (interaction.isContextMenuCommand()) {
    const user = interaction.targetUser; // User type
    const message = interaction.targetMessage; // Message type
}
```

---

## Autocomplete

```javascript
.addStringOption(opt => opt.setName('query').setAutocomplete(true).setRequired(true))

// Обробка
if (interaction.isAutocomplete()) {
  const focused = interaction.options.getFocused();
  const choices = ['apple', 'banana'].filter(c => c.startsWith(focused)).slice(0, 25);
  await interaction.respond(choices.map(c => ({ name: c, value: c })));
}
```

---

## EmbedBuilder

```javascript
const { EmbedBuilder } = require("discord.js");

const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle("Заголовок")
    .setDescription("Опис")
    .addFields(
        { name: "Field", value: "Value", inline: true },
        { name: "\u200B", value: "\u200B" }, // порожня лінія
    )
    .setTimestamp()
    .setFooter({ text: "Footer" });
```

**Ліміти:** Title: 256 | Description: 4096 | Fields: 25 | Total: 6000 chars

---

## Компоненти

### Buttons

```javascript
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("accept").setLabel("OK").setStyle(
        ButtonStyle.Success,
    ),
    new ButtonBuilder().setLabel("Link").setStyle(ButtonStyle.Link).setURL(
        "https://...",
    ),
);

// Обробка
if (interaction.isButton()) {
    await interaction.update({ content: "Done!", components: [] });
}
```

### Select Menus

```javascript
const {
    StringSelectMenuBuilder,
    UserSelectMenuBuilder,
    ChannelSelectMenuBuilder,
} = require("discord.js");

// String
new StringSelectMenuBuilder()
    .setCustomId("roles")
    .addOptions({ label: "Геймер", value: "gamer", emoji: "🎮" });

// User / Channel / Role
new UserSelectMenuBuilder().setCustomId("users").setMaxValues(5);

// Обробка
if (interaction.isStringSelectMenu()) {
    const values = interaction.values; // ['gamer']
}
if (interaction.isUserSelectMenu()) {
    const users = interaction.users; // Collection<User>
}
```

### Modals

```javascript
const { ModalBuilder, TextInputBuilder, TextInputStyle } = require(
    "discord.js",
);

const modal = new ModalBuilder().setCustomId("feedback").setTitle("Feedback");
const input = new TextInputBuilder()
    .setCustomId("message")
    .setLabel("Message")
    .setStyle(TextInputStyle.Paragraph);
modal.addComponents(new ActionRowBuilder().addComponents(input));

await interaction.showModal(modal);

// Обробка
if (interaction.isModalSubmit()) {
    const message = interaction.fields.getTextInputValue("message");
}
```

---

## V2 Components

```javascript
const { ContainerBuilder, MessageFlags, ButtonBuilder, ButtonStyle } = require(
    "discord.js",
);

const container = new ContainerBuilder().setAccentColor(0x5865F2);

// Секція з thumbnail
container.addSectionComponents((section) =>
    section
        .addTextDisplayComponents(
            (td) => td.setContent(`### Заголовок`),
            (td) => td.setContent(`> Цитата`),
        )
        .setThumbnailAccessory((t) => t.setURL(guild.iconURL()))
);

// Роздільник + текст
container
    .addSeparatorComponents((sep) => sep)
    .addTextDisplayComponents(
        (td) => td.setContent(`**Поле 1:** значення`),
        (td) => td.setContent(`**Поле 2:** значення`),
    );

// Кнопки
container.addActionRowComponents((ar) =>
    ar.addComponents(
        new ButtonBuilder().setCustomId("tab1").setLabel("Tab 1").setStyle(
            ButtonStyle.Primary,
        ),
        new ButtonBuilder().setCustomId("tab2").setLabel("Tab 2").setStyle(
            ButtonStyle.Secondary,
        ),
    )
);

// Відправка (обов'язково IsComponentsV2)
await interaction.reply({
    components: [container],
    flags: MessageFlags.IsComponentsV2,
});

// Оновлення
await i.update({
    components: [newContainer],
    flags: MessageFlags.IsComponentsV2,
});
```

---

## Collectors

```javascript
const { ComponentType } = require("discord.js");

const response = await interaction.reply({
    components: [row],
    fetchReply: true,
});

const collector = response.createMessageComponentCollector({
    componentType: ComponentType.Button,
    time: 60_000,
});

collector.on("collect", async (i) => {
    if (i.user.id !== interaction.user.id) {
        return i.reply({
            content: "Не для вас!",
            flags: MessageFlags.Ephemeral,
        });
    }
    await i.update({ content: "Clicked", components: [] });
});

collector.on("end", () => {
    response.edit({ components: [] }).catch(() => {});
});
```

---

## AuditLogs

```javascript
const { AuditLogEvent } = require("discord.js");

// Хто видалив повідомлення?
const auditLogs = await guild.fetchAuditLogs({
    limit: 1,
    type: AuditLogEvent.MessageDelete, // 72
});

const log = auditLogs.entries.first();
if (
    log &&
    log.target.id === message.author.id &&
    log.extra.channel.id === message.channel.id &&
    (Date.now() - log.createdTimestamp) < 5000
) {
    const moderator = log.executor;
}
```

---

## Permissions

```javascript
const { PermissionFlagsBits, MessageFlags } = require("discord.js");

// Перевірка прав
if (!interaction.member.permissions.has(PermissionFlagsBits.BanMembers)) {
    return interaction.reply({
        content: "Недостатньо прав!",
        flags: MessageFlags.Ephemeral,
    });
}

// Чи може бот забанити?
const member = await guild.members.fetch(userId).catch(() => null);
if (!member || !member.bannable) {
    return interaction.reply({
        content: "Не можу забанити",
        flags: MessageFlags.Ephemeral,
    });
}

// В команді
new SlashCommandBuilder()
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false);
```

---

## Presence та Voice

### Статуси користувачів

```javascript
// Потрібен GuildPresences intent!
client.on(Events.MessageCreate, (message) => {
    const member = message.member;
    if (!member.presence) return;

    const status = member.presence.status; // 'online' | 'idle' | 'dnd' | 'offline'
});

// Підрахунок статусів
let online = 0, idle = 0, dnd = 0;
guild.members.cache.forEach((member) => {
    if (member.user.bot || !member.presence) return;
    switch (member.presence.status) {
        case "online":
            online++;
            break;
        case "idle":
            idle++;
            break;
        case "dnd":
            dnd++;
            break;
    }
});
```

### VoiceStateUpdate

```javascript
client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    const member = newState.member;
    if (!member || member.user.bot) return;

    if (!oldState.channelId && newState.channelId) {
        // Приєднався до голосового
    } else if (oldState.channelId && !newState.channelId) {
        // Вийшов з голосового
    } else if (oldState.channelId !== newState.channelId) {
        // Перейшов між каналами
    }
});
```

---

## Guild Members

### Fetch vs Cache

```javascript
// Cache — швидко, але може бути неповним
const member = guild.members.cache.get(userId);

// Fetch — завжди актуально, але повільніше
const member = await guild.members.fetch(userId).catch(() => null);

// Fetch всіх учасників (для великих серверів)
if (guild.members.cache.size < guild.memberCount) {
    await guild.members.fetch();
}

// Фільтрація
const bots = guild.members.cache.filter((m) => m.user.bot).size;
const humans = guild.memberCount - bots;
```

### Бан/Кік

```javascript
await member.kick("Причина");
await member.ban({
    reason: "Причина",
    deleteMessageSeconds: 7 * 24 * 60 * 60, // 7 днів
});
```

---

## Кешування

### Кеш з TTL

```javascript
const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000; // 5 хвилин

async function getMemberStats(guild) {
  const now = Date.now();
  const cached = cache.get(guild.id);

  // Повернути кешоване якщо свіже
  if (cached && (now - cached.timestamp < CACHE_TTL)) {
    return cached.stats;
  }

  // Обчислити нові дані
  const stats = { ... };

  // Зберегти в кеш
  cache.set(guild.id, { stats, timestamp: now });
  return stats;
}
```

---

## Періодичні завдання

### setInterval для оновлень

```javascript
function init(client) {
    // Запустити одразу
    updateStats(client);

    // Повторювати кожні 15 хвилин
    setInterval(() => updateStats(client), 15 * 60 * 1000);
}

async function updateStats(client) {
    const guild = client.guilds.cache.get(process.env.GUILD_ID);
    if (!guild) return;

    // Оновити назву каналу (rate limit: 2 per 10 min)
    const channel = guild.channels.cache.get("CHANNEL_ID");
    if (channel) {
        const newName = `👥 Members: ${guild.memberCount}`;
        if (channel.name !== newName) {
            await channel.setName(newName);
        }
    }
}
```

### Intl.DateTimeFormat

```javascript
const now = new Date();
const formatter = new Intl.DateTimeFormat("uk-UA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/Kiev",
});

let dateStr = formatter.format(now); // "п'ятниця, 6 грудня"
dateStr = dateStr.charAt(0).toUpperCase() + dateStr.slice(1); // Capitalize
```

---

## Error Handling

```javascript
// Глобальні
client.on("error", (error) => console.error("[Error]", error));
process.on(
    "unhandledRejection",
    (error) => console.error("[Unhandled]", error),
);

// Коди помилок Discord
try {
    await message.delete();
} catch (error) {
    if (error.code === 10008) { /* Unknown Message */ }
    else if (error.code === 50007) { /* Cannot DM user */ }
}

// Безпечна відповідь
if (interaction.replied || interaction.deferred) {
    await interaction.followUp({
        content: "Error",
        flags: MessageFlags.Ephemeral,
    });
} else {
    await interaction.reply({
        content: "Error",
        flags: MessageFlags.Ephemeral,
    });
}
```

---

## Структура проекту

```
bot/
├── commands/
│   ├── ban.js
│   ├── serverinfo.js
│   └── url_blacklist.js
├── events/
│   ├── ready.js
│   ├── interactionCreate.js
│   └── guildEvents.js
├── services/
│   ├── activityService.js
│   ├── statsService.js
│   └── moderationService.js
├── utils/
│   └── logger.js
├── db.js
├── index.js
├── deploy-commands.js
└── .env
```

### Logger Service

```javascript
// utils/logger.js
const { EmbedBuilder } = require("discord.js");

class Logger {
    static async log(guild, title, description, color = 0x0099FF, fields = []) {
        const channel = guild.channels.cache.get(process.env.LOG_CHANNEL_ID);
        if (!channel) return;

        const embed = new EmbedBuilder()
            .setTitle(title)
            .setDescription(description)
            .setColor(color)
            .setTimestamp();

        if (fields.length) embed.addFields(fields);
        await channel.send({ embeds: [embed] }).catch(console.error);
    }
}
module.exports = Logger;
```

---

## PostgreSQL інтеграція

### db.js

```javascript
const { Pool } = require("pg");
require("dotenv").config();

const pool = new Pool({
    connectionString: process.env.DB_CONNECTION_STRING,
    ssl: { rejectUnauthorized: false },
});

pool.on("error", (err) => {
    console.error("DB Error:", err);
    process.exit(-1);
});

module.exports = {
    query: (text, params) => pool.query(text, params),
    pool,
};
```

### Service Pattern

```javascript
// services/activityService.js
const db = require("../db");

async function init() {
    await db.query(`
    CREATE TABLE IF NOT EXISTS user_activity (
      user_id TEXT PRIMARY KEY,
      username TEXT,
      last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

async function updateActivity(userId, username) {
    await db.query(
        `
    INSERT INTO user_activity (user_id, username, last_seen)
    VALUES ($1, $2, CURRENT_TIMESTAMP)
    ON CONFLICT (user_id)
    DO UPDATE SET last_seen = CURRENT_TIMESTAMP, username = $2
  `,
        [userId, username],
    );
}

async function getLastSeen(userId) {
    const res = await db.query(
        "SELECT last_seen FROM user_activity WHERE user_id = $1",
        [userId],
    );
    return res.rows[0]?.last_seen || null;
}

module.exports = { init, updateActivity, getLastSeen };
```

---

## Chunking довгого контенту

```javascript
// Розбиття тексту на частини
function chunkContent(text, maxLength = 3900) {
    const chunks = [];
    let current = "";

    for (const line of text.split("\n")) {
        if (current.length + line.length > maxLength) {
            chunks.push(current);
            current = "";
        }
        current += line + "\n";
    }
    if (current) chunks.push(current);
    return chunks;
}

// Використання
const chunks = chunkContent(longList);

// Перша частина
await interaction.editReply({
    embeds: [new EmbedBuilder().setDescription(chunks[0])],
});

// Решта через followUp
for (let i = 1; i < chunks.length; i++) {
    await interaction.followUp({
        embeds: [new EmbedBuilder().setDescription(chunks[i])],
        ephemeral: true,
    });
}
```

---

## Повний приклад бота

```javascript
const { Client, GatewayIntentBits, Collection, Partials, Events } = require(
    "discord.js",
);
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildPresences,
        GatewayIntentBits.GuildVoiceStates,
    ],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

client.commands = new Collection();
client.commandStats = new Collection();
client.startTime = Date.now();

// Load Events
const eventsPath = path.join(__dirname, "events");
for (
    const file of fs.readdirSync(eventsPath).filter((f) => f.endsWith(".js"))
) {
    const event = require(path.join(eventsPath, file));
    if (Array.isArray(event)) {
        for (const e of event) {
            if (e.once) client.once(e.name, (...args) => e.execute(...args));
            else client.on(e.name, (...args) => e.execute(...args));
        }
    } else {
        if (event.once) {client.once(
                event.name,
                (...args) => event.execute(...args),
            );} else client.on(event.name, (...args) => event.execute(...args));
    }
}

// Load Commands
const commandsPath = path.join(__dirname, "commands");
for (
    const file of fs.readdirSync(commandsPath).filter((f) => f.endsWith(".js"))
) {
    const command = require(path.join(commandsPath, file));
    if ("data" in command && "execute" in command) {
        client.commands.set(command.data.name, command);
    }
}

client.on("error", (e) => console.error("[Error]", e));
process.on("unhandledRejection", (e) => console.error("[Unhandled]", e));

client.login(process.env.DISCORD_TOKEN);
```

---

## Корисне

### Часові мітки Discord

```javascript
const ts = Math.floor(Date.now() / 1000);
`<t:${ts}>`; // 6 грудня 2024, 17:00
`<t:${ts}:R>`; // 5 хвилин тому
`<t:${ts}:F>`; // повна дата
`<t:${ts}:D>`; // тільки дата
`<t:${ts}:t>`; // тільки час
```

### Згадки

```javascript
`<@${userId}>`; // @User
`<@&${roleId}>`; // @Role
`<#${channelId}>`; // #channel
`</${cmdName}:${cmdId}>`; // /command
```

---

## Посилання

- 📚 [Discord.js Docs](https://discord.js.org/docs)
- 📖 [Discord.js Guide](https://discordjs.guide)
- 🔧 [Developer Portal](https://discord.com/developers/applications)
