const {
    SlashCommandBuilder,
    ContainerBuilder,
    MessageFlags,
    ButtonBuilder,
    ButtonStyle,
    ActionRowBuilder
} = require('discord.js');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');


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
        // Global Banner (separate from server profile)
        if (fetchedUser.banner) {
            container.addSeparatorComponents(sep => sep);
            container.addSectionComponents(section =>
                section
                    .addTextDisplayComponents(
                        td => td.setContent('**🎨 Банер**'),
                        td => td.setContent('Глобальний банер профілю')
                    )
                    .setThumbnailAccessory(thumb =>
                        thumb.setURL(fetchedUser.bannerURL({ size: 256 }))
                    )
            );
        }
        
        // Server Profile section (Nitro feature: per-server avatar and banner)
        const hasServerAvatar = member.avatar !== null;
        
        // Fetch server-specific banner via API (Nitro feature)
        let serverBannerHash = null;
        try {
            const memberData = await fetch(`https://discord.com/api/v10/guilds/${interaction.guild.id}/members/${user.id}`, {
                headers: { 'Authorization': `Bot ${interaction.client.token}` }
            }).then(r => r.json());
            serverBannerHash = memberData.banner || null;
        } catch (e) {
            // Ignore errors
        }
        
        // Show server profile only if user has Nitro customizations for this server
        if (hasServerAvatar) {
            container.addSeparatorComponents(sep => sep);
            container.addSectionComponents(section =>
                section
                    .addTextDisplayComponents(
                        td => td.setContent('**🏠 Аватар на сервері**'),
                        td => td.setContent('Nitro: персональний аватар')
                    )
                    .setThumbnailAccessory(thumb =>
                        thumb.setURL(member.displayAvatarURL({ size: 256, extension: 'png' }))
                    )
            );
        }
        
        if (serverBannerHash) {
            const ext = serverBannerHash.startsWith('a_') ? 'gif' : 'png';
            const serverBannerUrl = `https://cdn.discordapp.com/guilds/${interaction.guild.id}/users/${user.id}/banners/${serverBannerHash}.${ext}?size=256`;
            
            container.addSeparatorComponents(sep => sep);
            container.addSectionComponents(section =>
                section
                    .addTextDisplayComponents(
                        td => td.setContent('**🏠 Банер на сервері**'),
                        td => td.setContent('Nitro: персональний банер')
                    )
                    .setThumbnailAccessory(thumb =>
                        thumb.setURL(serverBannerUrl)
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
