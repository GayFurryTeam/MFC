const {
    SlashCommandBuilder,
    MessageFlags,
    ButtonBuilder,
    ButtonStyle,
    ActionRowBuilder,
    EmbedBuilder
} = require('discord.js');
const { canPropose, divorce, getMarriage, getStats, getAllMarriages } = require('../services/marriageService');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('marriage')
        .setDescription('Система шлюбів')
        .addSubcommand(sub =>
            sub
                .setName('propose')
                .setDescription('Зробити пропозицію одружитися')
                .addUserOption(option =>
                    option.setName('user')
                        .setDescription('Кому зробити пропозицію')
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub
                .setName('divorce')
                .setDescription('Розлучитися'))
        .addSubcommand(sub =>
            sub
                .setName('status')
                .setDescription('Переглянути статус шлюбу')
                .addUserOption(option =>
                    option.setName('user')
                        .setDescription('Чий статус переглянути')
                        .setRequired(false)))
        .addSubcommand(sub =>
            sub
                .setName('top')
                .setDescription('Топ найдовших шлюбів на сервері')),

    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand();

        try {
            if (subcommand === 'propose') {
                const target = interaction.options.getUser('user');

                // Validation
                if (target.bot) {
                    return interaction.reply({
                        content: '❌ Не можна одружитися з ботом!',
                        flags: MessageFlags.Ephemeral
                    });
                }

                if (target.id === interaction.user.id) {
                    return interaction.reply({
                        content: '❌ Не можна одружитися з самим собою!',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const check = await canPropose(interaction.user.id, target.id);
                if (!check.ok) {
                    return interaction.reply({
                        content: `❌ ${check.reason}`,
                        flags: MessageFlags.Ephemeral
                    });
                }

                // Build proposal embed
                const embed = new EmbedBuilder()
                    .setColor("#FF69B4")
                    .setTitle('💍 Пропозиція одружитися!')
                    .setDescription(`${interaction.user} пропонує ${target} одружитися!\n\n${target}, ви приймаєте пропозицію?`)
                    .setThumbnail('https://cdn.discordapp.com/emojis/1136281571979378758.gif')
                    .setTimestamp();

                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`marriage_accept_${interaction.user.id}_${target.id}`)
                        .setLabel('Прийняти')
                        .setStyle(ButtonStyle.Success)
                        .setEmoji('✅'),
                    new ButtonBuilder()
                        .setCustomId(`marriage_decline_${interaction.user.id}_${target.id}`)
                        .setLabel('Відхилити')
                        .setStyle(ButtonStyle.Danger)
                        .setEmoji('❌')
                );

                const reply = await interaction.reply({
                    content: `${target}, тобі надійшла пропозиція одружитися! 💍`,
                    embeds: [embed],
                    components: [row],
                    fetchReply: true
                });

                // Auto-expire after 5 minutes
                setTimeout(async () => {
                    try {
                        const msg = await interaction.channel.messages.fetch(reply.id).catch(() => null);
                        if (msg && msg.components.length > 0) {
                            const disabledRow = new ActionRowBuilder().addComponents(
                                new ButtonBuilder()
                                    .setCustomId(`marriage_accept_expired`)
                                    .setLabel('Прийняти')
                                    .setStyle(ButtonStyle.Success)
                                    .setEmoji('✅')
                                    .setDisabled(true),
                                new ButtonBuilder()
                                    .setCustomId(`marriage_decline_expired`)
                                    .setLabel('Відхилити')
                                    .setStyle(ButtonStyle.Danger)
                                    .setEmoji('❌')
                                    .setDisabled(true)
                            );

                            const expiredEmbed = EmbedBuilder.from(msg.embeds[0])
                                .setColor("#95A5A6")
                                .setFooter({ text: 'Пропозиція закінчилась' });

                            await msg.edit({ embeds: [expiredEmbed], components: [disabledRow] });
                        }
                    } catch (err) {
                        // Message might be deleted, ignore
                    }
                }, 5 * 60 * 1000);

            } else if (subcommand === 'divorce') {
                const marriage = await getMarriage(interaction.user.id);
                if (!marriage) {
                    return interaction.reply({
                        content: '❌ Ви не одружені.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const partnerId = marriage.user1_id === interaction.user.id
                    ? marriage.user2_id
                    : marriage.user1_id;

                const embed = new EmbedBuilder()
                    .setColor("#FF4444")
                    .setTitle('⚠️ Підтвердження розлучення')
                    .setDescription(`Ви впевнені, що хочете розлучитися з <@${partnerId}>?\nЦю дію не можна скасувати.`)
                    .setTimestamp();

                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`divorce_confirm_${interaction.user.id}`)
                        .setLabel('Підтвердити')
                        .setStyle(ButtonStyle.Danger)
                        .setEmoji('💔'),
                    new ButtonBuilder()
                        .setCustomId(`divorce_cancel_${interaction.user.id}`)
                        .setLabel('Скасувати')
                        .setStyle(ButtonStyle.Secondary)
                        .setEmoji('❌')
                );

                const reply = await interaction.reply({
                    embeds: [embed],
                    components: [row],
                    flags: MessageFlags.Ephemeral,
                    fetchReply: true
                });

                // Auto-expire after 1 minute
                setTimeout(async () => {
                    try {
                        const msg = await interaction.channel.messages.fetch(reply.id).catch(() => null);
                        if (msg && msg.components.length > 0) {
                            const disabledRow = new ActionRowBuilder().addComponents(
                                new ButtonBuilder()
                                    .setCustomId('divorce_confirm_expired')
                                    .setLabel('Підтвердити')
                                    .setStyle(ButtonStyle.Danger)
                                    .setDisabled(true),
                                new ButtonBuilder()
                                    .setCustomId('divorce_cancel_expired')
                                    .setLabel('Скасувати')
                                    .setStyle(ButtonStyle.Secondary)
                                    .setDisabled(true)
                            );
                            await msg.edit({ components: [disabledRow] }).catch(() => { });
                        }
                    } catch (err) { }
                }, 60 * 1000);

            } else if (subcommand === 'status') {
                const targetUser = interaction.options.getUser('user') || interaction.user;

                await interaction.deferReply({ flags: MessageFlags.Ephemeral });

                const marriage = await getMarriage(targetUser.id);

                if (!marriage) {
                    return interaction.editReply({
                        content: targetUser.id === interaction.user.id
                            ? '💔 Ви не одружені.'
                            : `💔 ${targetUser} не одружений/одружена.`,
                        flags: MessageFlags.Ephemeral
                    });
                }

                const partnerId = marriage.user1_id === targetUser.id
                    ? marriage.user2_id
                    : marriage.user1_id;
                const marriedAt = new Date(marriage.married_at);
                const timestamp = Math.floor(marriedAt.getTime() / 1000);

                // Calculate duration
                const now = new Date();
                const diffMs = now - marriedAt;
                const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
                const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                let durationStr;
                if (days > 0) {
                    durationStr = `${days} дн. ${hours} год.`;
                } else {
                    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
                    durationStr = `${hours} год. ${minutes} хв.`;
                }

                // Server stats
                const stats = await getStats();

                const embed = new EmbedBuilder()
                    .setColor("#FF69B4")
                    .setTitle('💕 Статус шлюбу')
                    .addFields(
                        { name: '👤 Партнер', value: `<@${partnerId}>`, inline: true },
                        { name: '📅 Дата шлюбу', value: `<t:${timestamp}:D> (<t:${timestamp}:R>)`, inline: true },
                        { name: '⏳ Разом вже', value: durationStr, inline: true },
                        { name: '💒 Шлюбів на сервері', value: `${stats.total}`, inline: true }
                    )
                    .setTimestamp();

                if (targetUser.id !== interaction.user.id) {
                    embed.setAuthor({
                        name: targetUser.globalName || targetUser.username,
                        iconURL: targetUser.displayAvatarURL({ size: 64 })
                    });
                }

                await interaction.editReply({ embeds: [embed], flags: MessageFlags.Ephemeral });

            } else if (subcommand === 'top') {
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });

                const marriages = await getAllMarriages(10);
                const stats = await getStats();

                if (marriages.length === 0) {
                    return interaction.editReply({
                        content: '💔 На сервері ще немає жодного шлюбу.',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const now = new Date();
                const lines = marriages.map((m, i) => {
                    const diffMs = now - new Date(m.married_at);
                    const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
                    const medal = i === 0 ? '👑' : i === 1 ? '🥈' : i === 2 ? '🥉' : `**${i + 1}.**`;
                    return `${medal} <@${m.user1_id}> 💕 <@${m.user2_id}> — **${days}** дн.`;
                });

                const embed = new EmbedBuilder()
                    .setColor("#FF69B4")
                    .setTitle('💒 Топ шлюбів на сервері')
                    .setDescription(lines.join('\n'))
                    .setFooter({ text: `Всього шлюбів: ${stats.total}` })
                    .setTimestamp();

                await interaction.editReply({ embeds: [embed], flags: MessageFlags.Ephemeral });
            }
        } catch (error) {
            console.error('[Marriage] Command error:', error);
            const content = error.message || 'Сталася помилка при обробці запиту.';
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ content: `❌ ${content}`, flags: MessageFlags.Ephemeral });
            } else {
                await interaction.reply({ content: `❌ ${content}`, flags: MessageFlags.Ephemeral });
            }
        }
    },
};
