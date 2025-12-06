const {
    SlashCommandBuilder,
    ContainerBuilder,
    MessageFlags
} = require('discord.js');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');

const BADGES = {
    Staff: '<:staff:1234567890>',
    Partner: '<:partner:1234567890>',
    Hypesquad: '<:hypesquad:1234567890>',
    BugHunterLevel1: '🐛',
    BugHunterLevel2: '🐛🐛',
    HypeSquadOnlineHouse1: '🏠', // Bravery
    HypeSquadOnlineHouse2: '🏠', // Brilliance
    HypeSquadOnlineHouse3: '🏠', // Balance
    PremiumEarlySupporter: '👑',
    VerifiedBot: '✅',
    VerifiedDeveloper: '👨‍💻',
    CertifiedModerator: '🛡️',
    ActiveDeveloper: '💻'
};

function formatDate(date) {
    return `<t:${Math.floor(date.getTime() / 1000)}:F> (<t:${Math.floor(date.getTime() / 1000)}:R>)`;
}

function getStatusEmoji(status) {
    switch (status) {
        case 'online': return '🟢';
        case 'idle': return '🌙';
        case 'dnd': return '🔴';
        default: return '⚫';
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('user')
        .setDescription('Отримати інформацію про користувача')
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
                    flags: MessageFlags.Ephemeral
                });
            }
        } else {
            member = interaction.member;
        }

        const user = member.user;

        // Fetch full user for banner
        const fetchedUser = await user.fetch().catch(() => user);

        // Build container
        const container = new ContainerBuilder().setAccentColor(member.displayColor || 0x5865F2);

        // Header section
        container.addSectionComponents(section =>
            section
                .addTextDisplayComponents(
                    td => td.setContent(`### 👤 ${user.username}`),
                    td => td.setContent(`**ID:** \`${user.id}\``),
                    td => td.setContent(user.bot ? '🤖 Бот' : '👤 Користувач')
                )
                .setThumbnailAccessory(thumb =>
                    thumb.setURL(user.displayAvatarURL({ size: 256, dynamic: true }))
                )
        );

        container.addSeparatorComponents(sep => sep);

        // Account info
        container.addTextDisplayComponents(
            td => td.setContent('**📋 Інформація про акаунт**'),
            td => td.setContent(`**Глобальне ім'я:** ${user.globalName || 'Немає'}`),
            td => td.setContent(`**Тег:** ${user.tag}`),
            td => td.setContent(`**Створено:** ${formatDate(user.createdAt)}`)
        );

        container.addSeparatorComponents(sep => sep);

        // Server info
        const roles = member.roles.cache
            .filter(r => r.id !== interaction.guild.id)
            .sort((a, b) => b.position - a.position)
            .map(r => `${r}`)
            .slice(0, 10);

        const rolesText = roles.length > 0
            ? roles.join(', ') + (member.roles.cache.size > 11 ? ` +${member.roles.cache.size - 11}` : '')
            : 'Немає ролей';

        container.addTextDisplayComponents(
            td => td.setContent('**🏠 Інформація на сервері**'),
            td => td.setContent(`**Приєднався:** ${formatDate(member.joinedAt)}`),
            td => td.setContent(`**Нікнейм:** ${member.nickname || 'Немає'}`),
            td => td.setContent(`**Найвища роль:** ${member.roles.highest}`),
            td => td.setContent(`**Ролі (${member.roles.cache.size - 1}):** ${rolesText}`)
        );

        // Status (if presence available)
        if (member.presence) {
            container.addSeparatorComponents(sep => sep);

            const status = member.presence.status;
            const activity = member.presence.activities[0];

            container.addTextDisplayComponents(
                td => td.setContent('**🎮 Статус**'),
                td => td.setContent(`${getStatusEmoji(status)} ${status.charAt(0).toUpperCase() + status.slice(1)}`)
            );

            if (activity) {
                let activityText = '';
                switch (activity.type) {
                    case 0: activityText = `🎮 Грає в ${activity.name}`; break;
                    case 1: activityText = `📺 Стрімить ${activity.name}`; break;
                    case 2: activityText = `🎧 Слухає ${activity.name}`; break;
                    case 3: activityText = `📺 Дивиться ${activity.name}`; break;
                    case 4: activityText = `💬 ${activity.state || activity.name}`; break;
                    case 5: activityText = `🏆 Змагається в ${activity.name}`; break;
                }
                if (activityText) {
                    container.addTextDisplayComponents(
                        td => td.setContent(activityText)
                    );
                }
            }
        }

        // Badges
        const flags = fetchedUser.flags?.toArray() || [];
        if (flags.length > 0) {
            container.addSeparatorComponents(sep => sep);
            const badgeList = flags.map(f => BADGES[f] || `\`${f}\``).join(' ');
            container.addTextDisplayComponents(
                td => td.setContent('**🏅 Значки**'),
                td => td.setContent(badgeList)
            );
        }

        // Banner
        if (fetchedUser.banner) {
            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(
                td => td.setContent('**🎨 Банер**')
            );
            container.addMediaGalleryComponents(gallery =>
                gallery.addItems(item =>
                    item.setURL(fetchedUser.bannerURL({ size: 1024, dynamic: true }))
                        .setDescription('Банер користувача')
                )
            );
        }

        // Permissions summary
        const keyPerms = [];
        if (member.permissions.has('Administrator')) keyPerms.push('👑 Адміністратор');
        else {
            if (member.permissions.has('ManageGuild')) keyPerms.push('⚙️ Керування сервером');
            if (member.permissions.has('ManageMessages')) keyPerms.push('📝 Керування повідомленнями');
            if (member.permissions.has('BanMembers')) keyPerms.push('🔨 Бан учасників');
            if (member.permissions.has('KickMembers')) keyPerms.push('👢 Кік учасників');
            if (member.permissions.has('ModerateMembers')) keyPerms.push('⏱️ Тайм-аут учасників');
        }

        if (keyPerms.length > 0) {
            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(
                td => td.setContent('**🔑 Ключові права**'),
                td => td.setContent(keyPerms.join('\n'))
            );
        }

        await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2
        });
    }
};
