const { ContainerBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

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
            headers: { 'Authorization': `Bot ${client.token}` }
        });
        if (response.ok) {
            return await response.json();
        }
    } catch (error) {
        console.error('Failed to fetch user with clan:', error);
    }
    return null;
}

// Fetch server-specific member data (for server banner)
async function fetchMemberData(client, guildId, userId) {
    try {
        const response = await fetch(`https://discord.com/api/v10/guilds/${guildId}/members/${userId}`, {
            headers: { 'Authorization': `Bot ${client.token}` }
        });
        if (response.ok) {
            return await response.json();
        }
    } catch (error) { }
    return null;
}

// Build full V2 container for user info
async function buildFullUserContainer(client, guild, member, fetchedUser, clan) {
    const user = member.user;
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
                thumb.setURL(user.displayAvatarURL({ size: 256 }))
            )
    );

    container.addSeparatorComponents(sep => sep);

    // Account info
    container.addTextDisplayComponents(
        td => td.setContent('**📋 Інформація про акаунт**'),
        td => td.setContent(`**Юзернейм:** ${user.username}`),
        td => td.setContent(`**Глобальне ім'я:** ${user.globalName || 'Немає'}`),
        td => td.setContent(`**Створено:** ${formatDate(user.createdAt)}`)
    );

    // Clan tag
    if (clan && clan.tag) {
        container.addTextDisplayComponents(
            td => td.setContent(`**🏷️ Тег:** ${clan.tag}`)
        );

        // Clan badge image
        if (clan.badge && clan.identityGuildId) {
            const badgeUrl = `https://cdn.discordapp.com/guild-tag-badges/${clan.identityGuildId}/${clan.badge}.png`;
            container.addMediaGalleryComponents(gallery =>
                gallery.addItems(item =>
                    item.setURL(badgeUrl).setDescription('Бейдж тегу')
                )
            );
        }
    }

    container.addSeparatorComponents(sep => sep);

    // Server info
    const roles = member.roles.cache
        .filter(r => r.id !== guild.id)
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

    // Status
    if (member.presence) {
        container.addSeparatorComponents(sep => sep);
        const status = member.presence.status;
        container.addTextDisplayComponents(
            td => td.setContent('**🎮 Статус**'),
            td => td.setContent(`${getStatusEmoji(status)} ${status.charAt(0).toUpperCase() + status.slice(1)}`)
        );

        const activity = member.presence.activities[0];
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
                container.addTextDisplayComponents(td => td.setContent(activityText));
            }
        }
    }

    // Global Banner
    if (fetchedUser.banner) {
        container.addSeparatorComponents(sep => sep);
        container.addTextDisplayComponents(td => td.setContent('**🎨 Банер**'));
        container.addMediaGalleryComponents(gallery =>
            gallery.addItems(item =>
                item.setURL(fetchedUser.bannerURL({ size: 1024 }))
                    .setDescription('Глобальний банер')
            )
        );
    }

    // Server avatar (Nitro)
    if (member.avatar) {
        container.addSeparatorComponents(sep => sep);
        container.addSectionComponents(section =>
            section
                .addTextDisplayComponents(
                    td => td.setContent('**🏠 Аватар на сервері**'),
                    td => td.setContent('Nitro: персональний аватар')
                )
                .setThumbnailAccessory(thumb =>
                    thumb.setURL(member.displayAvatarURL({ size: 256 }))
                )
        );
    }

    // Server banner (Nitro)
    const memberData = await fetchMemberData(client, guild.id, user.id);
    if (memberData && memberData.banner) {
        const ext = memberData.banner.startsWith('a_') ? 'gif' : 'png';
        const serverBannerUrl = `https://cdn.discordapp.com/guilds/${guild.id}/users/${user.id}/banners/${memberData.banner}.${ext}?size=1024`;

        container.addSeparatorComponents(sep => sep);
        container.addTextDisplayComponents(td => td.setContent('**🏠 Банер на сервері**'));
        container.addMediaGalleryComponents(gallery =>
            gallery.addItems(item =>
                item.setURL(serverBannerUrl).setDescription('Nitro: персональний банер')
            )
        );
    }

    // Permissions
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

    // Tag Info button
    if (clan && clan.identityGuildId) {
        container.addSeparatorComponents(sep => sep);
        container.addActionRowComponents(row =>
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(`taginfo_${clan.identityGuildId}`)
                    .setLabel('Інформація про тег')
                    .setStyle(ButtonStyle.Secondary)
                    .setEmoji('🏷️')
            )
        );
    }

    return container;
}

module.exports = {
    formatDate,
    getStatusEmoji,
    fetchUserWithClan,
    fetchMemberData,
    buildFullUserContainer
};
