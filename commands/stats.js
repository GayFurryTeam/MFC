const {
    SlashCommandBuilder,
    ContainerBuilder,
    SectionBuilder,
    TextDisplayBuilder,
    MessageFlags
} = require('discord.js');
const db = require('../db');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('stats')
        .setDescription('Показує статистику бота (Uptime, Memory, Commands).'),
    async execute(interaction) {
        const { client } = interaction;

        // 1. Calculate Uptime
        const uptimeMs = Date.now() - client.startTime;
        const days = Math.floor(uptimeMs / (1000 * 60 * 60 * 24));
        const hours = Math.floor((uptimeMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((uptimeMs % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((uptimeMs % (1000 * 60)) / 1000);
        const uptimeStr = `${days}d ${hours}h ${minutes}m ${seconds}s`;

        // 2. Memory Usage
        const memoryUsage = process.memoryUsage().heapUsed / 1024 / 1024;
        const memoryStr = `${memoryUsage.toFixed(2)} MB`;

        // 3. General Stats
        const serverCount = client.guilds.cache.size;
        const totalMembers = client.guilds.cache.reduce((acc, guild) => acc + guild.memberCount, 0);
        const nodeVersion = process.version;
        const djsVersion = require('discord.js').version;
        const platform = process.platform;

        // 4. Fetch Command Stats from DB (All-time)
        let allTimeStats = [];
        let totalAllTime = 0;
        try {
            const res = await db.query('SELECT command_name, usage_count FROM command_stats ORDER BY usage_count DESC LIMIT 5');
            allTimeStats = res.rows;
            const totalRes = await db.query('SELECT SUM(usage_count) as total FROM command_stats');
            totalAllTime = totalRes.rows[0]?.total || 0;
        } catch (err) {
            console.error('Failed to fetch stats from DB:', err);
        }

        // 4. Fetch Session Stats
        const sessionStats = [...client.commandStats.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5);
        const totalSession = [...client.commandStats.values()].reduce((a, b) => a + b, 0);

        // Format Lists
        const formatList = (list) => {
            if (list.length === 0) return 'Ще нічого...';
            return list.map((item, i) => {
                const name = Array.isArray(item) ? item[0] : item.command_name;
                const count = Array.isArray(item) ? item[1] : item.usage_count;
                const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '🔹';
                return `${medal} **/${name}**: ${count}`;
            }).join('\n');
        };

        // Build UI
        const container = new ContainerBuilder().setAccentColor(0xFF00FF); // Magenta for FluffyBot

        container.addSectionComponents(section =>
            section
                .addTextDisplayComponents(
                    td => td.setContent(`### 🤖 FluffyBot Statistics`),
                    td => td.setContent(`> Статистика використання та ресурси.`)
                )
                .setThumbnailAccessory(thumb => thumb.setURL(client.user.displayAvatarURL({ size: 1024 })))
        );

        container
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(
                td => td.setContent(`**⏱️ Аптайм:** ${uptimeStr}`),
                td => td.setContent(`**🧠 Пам'ять:** ${memoryStr}`),
                td => td.setContent(`**🔌 Ping:** ${client.ws.ping}ms`),
                td => td.setContent(`**🌍 Сервери:** ${serverCount}`),
                td => td.setContent(`**👥 Користувачі:** ${totalMembers}`),
                td => td.setContent(`**️ Node.js:** ${nodeVersion}`),
                td => td.setContent(`**📚 Discord.js:** v${djsVersion}`),
                td => td.setContent(`**💻 Платформа:** ${platform}`)
            );

        container
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(
                td => td.setContent(`**📊 Топ команд (За весь час):**\nВсього: ${totalAllTime}\n\n${formatList(allTimeStats)}`),
                td => td.setContent(`**📈 Топ команд (Ця сесія):**\nВсього: ${totalSession}\n\n${formatList(sessionStats)}`)
            );

        await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2
        });
    },
};
