const {
    SlashCommandBuilder,
    ContainerBuilder,
    MessageFlags,
    ButtonBuilder,
    ButtonStyle,
    ActionRowBuilder
} = require('discord.js');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');

// User Flags - ці бейджі повертаються через user.flags.toArray()
const BADGES = {
    // Staff & Partner
    Staff: '<:discordstaff:1234567890>',
    Partner: '<:discordpartner:1234567890>',
    
    // HypeSquad
    Hypesquad: '<:hypesquadevents:1234567890>', // HypeSquad Events
    HypeSquadOnlineHouse1: '<:hypesquadbravery:1446964268812730378>', // Bravery
    HypeSquadOnlineHouse2: '<:hypesquadbrilliance:1446964269941002260>', // Brilliance
    HypeSquadOnlineHouse3: '<:hypesquadbalance:1446964267227152465>', // Balance
    
    // Bug Hunters
    BugHunterLevel1: '<:discordbughunter1:1446964253545464042>',
    BugHunterLevel2: '<:discordbughunter2:1446964254891577428>',
    
    // Early Supporter & Developers
    PremiumEarlySupporter: '<:discordearlysupporter:1446964256523292812>',
    VerifiedDeveloper: '<:discordbotdev:1446964252647624929>', // Early Verified Bot Developer
    ActiveDeveloper: '<:activedeveloper:1446964203784110121>',
    
    // Bot & Moderator
    VerifiedBot: '<:Verified:1446964283303788604>',
    CertifiedModerator: '<:discordmod:1446964257508818945>', // Moderator Programs Alumni
    BotHTTPInteractions: '<:bothttp:1234567890>',
    
    // Quest & Special (якщо доступні через flags)
    CompletedQuest: '<:quest:1446966635033399468>',
    UsesAutomod: '<:automod:1446964205705105699>',
    
    // System flags (зазвичай не показуються публічно)
    Spammer: '🚫',
    Quarantined: '⚠️',
    TeamPseudoUser: '👥',
    System: '⚙️'
};

// Server Booster бейджі - визначаються через member.premiumSince, НЕ через user.flags
// Nitro бейджі (Bronze, Silver, Gold, тощо) НЕ доступні через Discord API для ботів
const BOOSTER_BADGES = [
    { months: 24, emoji: '<:discordboost9:1446964250995065077>' },
    { months: 18, emoji: '<:discordboost8:1446964249657344173>' },
    { months: 15, emoji: '<:discordboost7:1446964248373887036>' },
    { months: 12, emoji: '<:discordboost6:1446964246721073232>' },
    { months: 9, emoji: '<:discordboost5:1446964244917784586>' },
    { months: 6, emoji: '<:discordboost4:1446964241591697543>' },
    { months: 3, emoji: '<:discordboost3:1446964239762718781>' },
    { months: 2, emoji: '<:discordboost2:1446964236642156544>' },
    { months: 1, emoji: '<:discordboost1:1446964234142617745>' },
    { months: 0, emoji: '<:discordboost1:1446964234142617745>' }
];

// Функція для отримання бустер бейджу за тривалістю
function getBoosterBadge(premiumSince) {
    if (!premiumSince) return null;
    
    const now = new Date();
    const boostStart = new Date(premiumSince);
    const monthsDiff = (now.getFullYear() - boostStart.getFullYear()) * 12 
                     + (now.getMonth() - boostStart.getMonth());
    
    for (const tier of BOOSTER_BADGES) {
        if (monthsDiff >= tier.months) {
            return tier.emoji;
        }
    }
    return BOOSTER_BADGES[BOOSTER_BADGES.length - 1].emoji;
}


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

// Fetch user data with clan info via Discord API
async function fetchUserWithClan(client, userId) {
    try {
        const response = await fetch(`https://discord.com/api/v10/users/${userId}`, {
            headers: {
                'Authorization': `Bot ${client.token}`
            }
        });
        if (response.ok) {
            return await response.json();
        }
    } catch (error) {
        console.error('Failed to fetch user with clan:', error);
    }
    return null;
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
        
        // Fetch user with clan info via API
        const apiUser = await fetchUserWithClan(interaction.client, user.id);
        const clan = apiUser?.clan || null;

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
        const accountInfoComponents = [
            td => td.setContent('**📋 Інформація про акаунт**'),
            td => td.setContent(`**Юзернейм:** ${user.username}`),
            td => td.setContent(`**Глобальне ім'я:** ${user.globalName || 'Немає'}`),
            td => td.setContent(`**Створено:** ${formatDate(user.createdAt)}`)
        ];

        // Add clan tag if exists
        if (clan && clan.tag) {
            accountInfoComponents.push(td => td.setContent(`**Тег:** ${clan.tag}`));
        }

        container.addTextDisplayComponents(...accountInfoComponents);

        // Clan badge image
        if (clan && clan.badge && clan.identityGuildId) {
            const badgeUrl = `https://cdn.discordapp.com/guild-tag-badges/${clan.identityGuildId}/${clan.badge}.png`;
            container.addMediaGalleryComponents(gallery =>
                gallery.addItems(item =>
                    item.setURL(badgeUrl)
                        .setDescription('Бейдж тегу')
                )
            );
        }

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
        const badgeEmojis = flags.map(f => BADGES[f] || `\`${f}\``);
        
        // Додаємо Server Booster бейдж якщо учасник бустить сервер
        const boosterBadge = getBoosterBadge(member.premiumSince);
        if (boosterBadge) {
            badgeEmojis.push(boosterBadge);
        }
        
        if (badgeEmojis.length > 0) {
            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(
                td => td.setContent('**🏅 Значки**'),
                td => td.setContent(badgeEmojis.join(' '))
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

        // Add Tag Info button if clan exists
        if (clan && clan.identityGuildId) {
            container.addSeparatorComponents(sep => sep);
            container.addActionRowComponents(row =>
                row.addComponents(
                    new ButtonBuilder()
                        .setCustomId(`taginfo_${clan.identityGuildId}`)
                        .setLabel('Інформація про тег')
                        .setStyle(ButtonStyle.Primary)
                        .setEmoji('🏷️')
                )
            );
        }

        await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2
        });
    }
};
