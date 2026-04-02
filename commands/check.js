const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { checkAndAssignRole } = require('../services/tagService');
const { checkAndAssignNitroRole } = require('../services/nitroService');

async function checkMember(member, client) {
    const user = await client.users.fetch(member.id, { force: true });
    const tagResult = await checkAndAssignRole(member, user);
    const nitroResult = await checkAndAssignNitroRole(member, user);
    return { tagResult, nitroResult };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('check')
        .setDescription('Примусова перевірка тегу та Nitro.')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(sub =>
            sub.setName('check')
                .setDescription('Перевірити конкретного учасника.')
                .addUserOption(opt =>
                    opt.setName('user')
                        .setDescription('Учасник для перевірки')
                        .setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub.setName('scan')
                .setDescription('Перевірити всіх учасників сервера.')
        ),

    execute: async (interaction) => {
        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'check') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const targetUser = interaction.options.getUser('user');
            const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
            if (!member) {
                return interaction.editReply({ content: 'Учасника не знайдено на сервері.' });
            }

            const { tagResult, nitroResult } = await checkMember(member, interaction.client);

            const lines = [`**${targetUser.tag}:**`];
            lines.push(`Тег: ${formatAction(tagResult)}`);
            lines.push(`Nitro: ${formatAction(nitroResult)}`);

            await interaction.editReply({ content: lines.join('\n') });
        }

        if (subcommand === 'scan') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await interaction.editReply({ content: '🔄 Сканування учасників...' });

            const members = await interaction.guild.members.fetch();
            const stats = { tag: { added: 0, removed: 0 }, nitro: { added: 0, removed: 0 }, errors: 0 };

            for (const [, member] of members) {
                if (member.user.bot) continue;

                try {
                    const { tagResult, nitroResult } = await checkMember(member, interaction.client);

                    if (tagResult.action === 'added') stats.tag.added++;
                    else if (tagResult.action === 'removed') stats.tag.removed++;

                    if (nitroResult.action === 'added') stats.nitro.added++;
                    else if (nitroResult.action === 'removed') stats.nitro.removed++;
                } catch (e) {
                    console.error(`[VerifyScan] Error for ${member.user.tag}:`, e);
                    stats.errors++;
                }
            }

            await interaction.editReply({
                content: `✅ Сканування завершено!\n\n` +
                    `**Тег:**\n➕ Видано: **${stats.tag.added}** | ➖ Забрано: **${stats.tag.removed}**\n\n` +
                    `**Nitro:**\n➕ Видано: **${stats.nitro.added}** | ➖ Забрано: **${stats.nitro.removed}**` +
                    (stats.errors > 0 ? `\n\n⚠️ Помилок: **${stats.errors}**` : ''),
            });
        }
    },
};

function formatAction(result) {
    switch (result.action) {
        case 'added': return '✅ роль видано';
        case 'removed': return '❌ роль забрано';
        case 'none': return 'без змін';
        case 'error': return `⚠️ ${result.message}`;
        default: return '—';
    }
}
