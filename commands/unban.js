const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags
} = require('discord.js');
const Logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('unban')
        .setDescription('Розбанити користувача')
        .addStringOption(option =>
            option.setName('user')
                .setDescription('ID користувача для розбану')
                .setRequired(true)
                .setAutocomplete(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Причина розбану')
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused().toLowerCase();

        try {
            const bans = await interaction.guild.bans.fetch();
            const filtered = bans
                .filter(ban =>
                    ban.user.username.toLowerCase().includes(focusedValue) ||
                    ban.user.id.includes(focusedValue) ||
                    (ban.user.globalName?.toLowerCase().includes(focusedValue))
                )
                .first(25);

            const choices = Array.from(filtered.values()).map(ban => ({
                name: `${ban.user.username} (${ban.user.id})`.slice(0, 100),
                value: ban.user.id
            }));

            await interaction.respond(choices);
        } catch (error) {
            console.error('Unban autocomplete error:', error);
            await interaction.respond([]);
        }
    },

    async execute(interaction) {
        const userId = interaction.options.getString('user');
        const reason = interaction.options.getString('reason') || 'Причина не вказана';

        // Validate user ID format
        if (!/^\d{17,19}$/.test(userId)) {
            return interaction.reply({
                content: '❌ Невірний формат ID користувача.',
                flags: MessageFlags.Ephemeral
            });
        }

        try {
            // Check if user is banned
            const ban = await interaction.guild.bans.fetch(userId).catch(() => null);

            if (!ban) {
                return interaction.reply({
                    content: '❌ Цей користувач не забанений на сервері.',
                    flags: MessageFlags.Ephemeral
                });
            }

            const user = ban.user;
            const fullReason = `${reason} | Unbanned by ${interaction.user.tag}`;

            await interaction.guild.members.unban(userId, fullReason);

            await Logger.log(
                interaction.guild,
                '🔓 Користувача розбанено',
                `Користувач <@${user.id}> був розбанений модератором <@${interaction.user.id}>.`,
                0x00FF00, // Green
                [
                    { name: 'Користувач', value: `${user.tag} (\`${user.id}\`)`, inline: true },
                    { name: 'Модератор', value: `${interaction.user.tag} (<@${interaction.user.id}>)`, inline: true },
                    { name: 'Причина бану', value: ban.reason || 'Не вказана', inline: false },
                    { name: 'Причина розбану', value: reason }
                ]
            );

            await interaction.reply({
                content: `✅ Користувача **${user.tag}** було розбанено.\n**Причина:** ${reason}`,
                flags: MessageFlags.Ephemeral
            });

        } catch (error) {
            console.error('Unban error:', error);

            if (error.code === 10026) {
                await interaction.reply({
                    content: '❌ Цей користувач не забанений на сервері.',
                    flags: MessageFlags.Ephemeral
                });
            } else {
                await interaction.reply({
                    content: '❌ Сталася помилка при спробі розбанити користувача.',
                    flags: MessageFlags.Ephemeral
                });
            }
        }
    }
};
