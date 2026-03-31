const { SlashCommandBuilder, ContainerBuilder, MessageFlags } = require('discord.js');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');
const levelingService = require('../services/levelingService');
const voiceTrackingService = require('../services/voiceTrackingService');

function formatNumber(num) {
    const isNegative = num < 0;
    const absNum = Math.abs(num);
    if (absNum >= 1000000) return (isNegative ? '-' : '') + (absNum / 1000000).toFixed(1) + 'M';
    if (absNum >= 1000) return (isNegative ? '-' : '') + (absNum / 1000).toFixed(1) + 'K';
    return num.toString();
}

function buildProgressBar(current, required, length = 16) {
    const progress = required > 0 ? Math.max(0, Math.min(current / required, 1)) : 0;
    const filled = Math.round(progress * length);
    const empty = Math.max(0, length - filled);
    const bar = '▓'.repeat(filled) + '░'.repeat(empty);
    const percent = Math.round(progress * 100);
    return `\`${bar}\` **${percent}%**`;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('rank')
        .setDescription('Показати картку рангу')
        .addStringOption(option =>
            option.setName('user')
                .setDescription('Учасник (ID, згадка або username)')
                .setRequired(false)
                .setAutocomplete(true)),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused();
        const choices = await getMemberAutocomplete(interaction.guild, focusedValue);
        await interaction.respond(choices);
    },

    async execute(interaction) {
        const userInput = interaction.options.getString('user');

        let member;
        if (userInput) {
            member = await resolveMember(interaction.guild, userInput);
            if (!member) {
                return interaction.reply({
                    content: '❌ Учасника не знайдено.',
                    flags: MessageFlags.Ephemeral,
                });
            }
        } else {
            member = interaction.member;
        }

        await interaction.deferReply();

        const userId = member.user.id;

        const [userData, rank, voiceSeconds] = await Promise.all([
            levelingService.getUserData(userId),
            levelingService.getRank(userId),
            voiceTrackingService.getVoiceTime(userId),
        ]);

        const level = userData.level;
        const totalXpForCurrentLevel = levelingService.getTotalXpForLevel(level);
        const totalXpForNextLevel = levelingService.getTotalXpForLevel(level + 1);
        const currentXp = Math.max(0, userData.xp - totalXpForCurrentLevel);
        const requiredXp = totalXpForNextLevel - totalXpForCurrentLevel;
        const voiceTime = voiceTrackingService.formatVoiceTime(voiceSeconds);

        const container = new ContainerBuilder()
            .setAccentColor(member.displayColor || 0xff73fa);

        // Header: avatar + name + rank
        container.addSectionComponents(section =>
            section
                .addTextDisplayComponents(
                    { type: 10, content: `### ${member.displayName}` },
                    { type: 10, content: `@${member.user.username} · **LVL ${level}** · Ранг **#${rank}**` }
                )
                .setThumbnailAccessory(thumb =>
                    thumb.setURL(member.user.displayAvatarURL({ size: 256 }))
                )
        );

        container.addSeparatorComponents(sep => sep);

        // Progress bar
        container.addTextDisplayComponents(
            { type: 10, content: `**Прогрес до LVL ${level + 1}**` },
            { type: 10, content: `${buildProgressBar(currentXp, requiredXp)}` },
            { type: 10, content: `\`${formatNumber(currentXp)} / ${formatNumber(requiredXp)} XP\`` }
        );

        container.addSeparatorComponents(sep => sep);

        // Stats
        container.addTextDisplayComponents(
            { type: 10, content: `**📊 Статистика**` },
            { type: 10, content: `Всього XP: **${formatNumber(userData.xp)}**\nПовідомлень: **${formatNumber(userData.total_messages)}**\nГолосовий час: **${voiceTime || '0хв'}**` }
        );

        await interaction.editReply({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
        });

        setTimeout(async () => {
            try {
                await interaction.deleteReply();
            } catch {}
        }, 5000);
    },
};
