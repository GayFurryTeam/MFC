const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
} = require('discord.js');
const levelingService = require('../services/levelingService');
const voiceTrackingService = require('../services/voiceTrackingService');

const PAGE_SIZE = 10;

function getMedal(index) {
    if (index === 0) return '🥇';
    if (index === 1) return '🥈';
    if (index === 2) return '🥉';
    return `**#${index + 1}**`;
}

function formatNumber(num) {
    return num.toLocaleString('uk-UA');
}

async function buildTextPage(offset, client) {
    const { rows, total } = await levelingService.getLeaderboard(PAGE_SIZE, offset);

    const lines = await Promise.all(rows.map(async (row, i) => {
        const globalIndex = offset + i;
        const medal = getMedal(globalIndex);
        let username = `<@${row.user_id}>`;
        return `${medal} ${username} — Рівень **${row.level}** | ${formatNumber(row.xp)} XP | ${formatNumber(row.total_messages)} повідомлень`;
    }));

    const embed = new EmbedBuilder()
        .setTitle('📊 Таблиця лідерів — Текст')
        .setDescription(lines.length > 0 ? lines.join('\n') : 'Поки що немає даних.')
        .setColor(0xff73fa)
        .setFooter({ text: `Сторінка ${Math.floor(offset / PAGE_SIZE) + 1} з ${Math.max(1, Math.ceil(total / PAGE_SIZE))} • Всього: ${total}` });

    return { embed, total };
}

async function buildVoicePage(offset, client) {
    const { rows, total } = await voiceTrackingService.getVoiceLeaderboard(PAGE_SIZE, offset);

    const lines = await Promise.all(rows.map(async (row, i) => {
        const globalIndex = offset + i;
        const medal = getMedal(globalIndex);
        let username = `<@${row.user_id}>`;
        return `${medal} ${username} — ${voiceTrackingService.formatVoiceTime(row.total_seconds)}`;
    }));

    const embed = new EmbedBuilder()
        .setTitle('🎙️ Таблиця лідерів — Голос')
        .setDescription(lines.length > 0 ? lines.join('\n') : 'Поки що немає даних.')
        .setColor(0xa855f7)
        .setFooter({ text: `Сторінка ${Math.floor(offset / PAGE_SIZE) + 1} з ${Math.max(1, Math.ceil(total / PAGE_SIZE))} • Всього: ${total}` });

    return { embed, total };
}

function buildButtons(offset, total, type) {
    const maxPage = Math.ceil(total / PAGE_SIZE);
    const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`lb_prev`)
            .setLabel('◀ Назад')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(offset === 0),
        new ButtonBuilder()
            .setCustomId(`lb_next`)
            .setLabel('Вперед ▶')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(currentPage >= maxPage),
        new ButtonBuilder()
            .setCustomId(`lb_switch`)
            .setLabel(type === 'text' ? '🎙️ Голос' : '📊 Текст')
            .setStyle(ButtonStyle.Primary),
    );
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('leaderboard')
        .setDescription('Таблиця лідерів')
        .addStringOption(option =>
            option.setName('type')
                .setDescription('Тип таблиці')
                .setRequired(false)
                .addChoices(
                    { name: 'Текст (XP)', value: 'text' },
                    { name: 'Голос (Час)', value: 'voice' },
                )),

    async execute(interaction) {
        let type = interaction.options.getString('type') || 'text';
        let offset = 0;

        await interaction.deferReply();

        const { embed, total } = type === 'text'
            ? await buildTextPage(offset, interaction.client)
            : await buildVoicePage(offset, interaction.client);

        const row = buildButtons(offset, total, type);
        const response = await interaction.editReply({ embeds: [embed], components: [row] });

        const collector = response.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 120_000,
        });

        collector.on('collect', async (btnInteraction) => {
            if (btnInteraction.user.id !== interaction.user.id) {
                return btnInteraction.reply({
                    content: '❌ Тільки автор команди може перемикати сторінки.',
                    ephemeral: true,
                });
            }

            if (btnInteraction.customId === 'lb_prev') {
                offset = Math.max(0, offset - PAGE_SIZE);
            } else if (btnInteraction.customId === 'lb_next') {
                offset += PAGE_SIZE;
            } else if (btnInteraction.customId === 'lb_switch') {
                type = type === 'text' ? 'voice' : 'text';
                offset = 0;
            }

            const { embed: newEmbed, total: newTotal } = type === 'text'
                ? await buildTextPage(offset, interaction.client)
                : await buildVoicePage(offset, interaction.client);

            const newRow = buildButtons(offset, newTotal, type);
            await btnInteraction.update({ embeds: [newEmbed], components: [newRow] });
        });

        collector.on('end', async () => {
            try {
                const disabledRow = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('lb_prev').setLabel('◀ Назад').setStyle(ButtonStyle.Secondary).setDisabled(true),
                    new ButtonBuilder().setCustomId('lb_next').setLabel('Вперед ▶').setStyle(ButtonStyle.Secondary).setDisabled(true),
                    new ButtonBuilder().setCustomId('lb_switch').setLabel(type === 'text' ? '🎙️ Голос' : '📊 Текст').setStyle(ButtonStyle.Primary).setDisabled(true),
                );
                await response.edit({ components: [disabledRow] });
            } catch {
                // Message may have been deleted
            }
        });
    },
};
