const {
    SlashCommandBuilder,
    ContainerBuilder,
    MessageFlags
} = require('discord.js');

function formatDate(date) {
    return `<t:${Math.floor(date.getTime() / 1000)}:F> (<t:${Math.floor(date.getTime() / 1000)}:R>)`;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('inviteinfo')
        .setDescription('Отримати інформацію про інвайт (навіть про прострочений)')
        .addStringOption(option =>
            option.setName('code')
                .setDescription('Код інвайту або повне посилання')
                .setRequired(true)),

    async execute(interaction) {
        const input = interaction.options.getString('code');

        // Extract code from URL or use as-is
        let code = input;
        const urlMatch = input.match(/(?:discord\.gg\/|discord\.com\/invite\/)([a-zA-Z0-9-]+)/);
        if (urlMatch) {
            code = urlMatch[1];
        }

        await interaction.deferReply();

        try {
            const invite = await interaction.client.fetchInvite(code);

            const container = new ContainerBuilder().setAccentColor(0x5865F2);

            // Header with guild info
            if (invite.guild) {
                container.addSectionComponents(section =>
                    section
                        .addTextDisplayComponents(
                            td => td.setContent(`### 📨 Інвайт: ${code}`),
                            td => td.setContent(`**Сервер:** ${invite.guild.name}`),
                            td => td.setContent(`**ID Сервера:** \`${invite.guild.id}\``)
                        )
                        .setThumbnailAccessory(thumb =>
                            thumb.setURL(invite.guild.iconURL({ size: 256, dynamic: true }) || 'https://cdn.discordapp.com/embed/avatars/0.png')
                        )
                );
            } else {
                container.addSectionComponents(section =>
                    section.addTextDisplayComponents(
                        td => td.setContent(`### 📨 Інвайт: ${code}`),
                        td => td.setContent('**Сервер:** Невідомо (можливо, груповий DM)')
                    )
                );
            }

            container.addSeparatorComponents(sep => sep);

            // Invite details
            const details = [];

            if (invite.guild) {
                details.push(`**👥 Учасників:** ~${invite.memberCount?.toLocaleString() || 'Невідомо'}`);
                details.push(`**🟢 Онлайн:** ~${invite.presenceCount?.toLocaleString() || 'Невідомо'}`);

                if (invite.guild.description) {
                    details.push(`**📝 Опис:** ${invite.guild.description}`);
                }

                if (invite.guild.verificationLevel !== undefined) {
                    const levels = ['Немає', 'Низький', 'Середній', 'Високий', 'Дуже високий'];
                    details.push(`**🔒 Верифікація:** ${levels[invite.guild.verificationLevel] || invite.guild.verificationLevel}`);
                }

                if (invite.guild.features?.length > 0) {
                    const featuresStr = invite.guild.features.slice(0, 5).map(f => `\`${f}\``).join(', ');
                    details.push(`**✨ Особливості:** ${featuresStr}${invite.guild.features.length > 5 ? ` +${invite.guild.features.length - 5}` : ''}`);
                }
            }

            // Channel info
            if (invite.channel) {
                details.push(`**📢 Канал:** #${invite.channel.name}`);
            }

            // Inviter info
            if (invite.inviter) {
                details.push(`**👤 Запросив:** ${invite.inviter.tag} (\`${invite.inviter.id}\`)`);
            }

            // Expiration
            if (invite.expiresAt) {
                details.push(`**⏰ Закінчується:** ${formatDate(invite.expiresAt)}`);
            } else if (invite.maxAge === 0) {
                details.push('**⏰ Термін дії:** Безстроковий');
            }

            // Uses
            if (invite.uses !== null && invite.uses !== undefined) {
                const usesStr = invite.maxUses ? `${invite.uses}/${invite.maxUses}` : `${invite.uses}`;
                details.push(`**🔢 Використань:** ${usesStr}`);
            }

            // Creation date
            if (invite.createdAt) {
                details.push(`**📅 Створено:** ${formatDate(invite.createdAt)}`);
            }

            // Temporary membership
            if (invite.temporary) {
                details.push('**⚠️ Тимчасове членство:** Так');
            }

            container.addTextDisplayComponents(
                td => td.setContent('**📊 Деталі інвайту**'),
                ...details.map(d => td => td.setContent(d))
            );

            // Banner if available
            if (invite.guild?.banner) {
                container.addSeparatorComponents(sep => sep);
                container.addMediaGalleryComponents(gallery =>
                    gallery.addItems(item =>
                        item.setURL(invite.guild.bannerURL({ size: 1024 }))
                            .setDescription('Банер сервера')
                    )
                );
            }

            // Splash if available
            if (invite.guild?.splash) {
                container.addMediaGalleryComponents(gallery =>
                    gallery.addItems(item =>
                        item.setURL(invite.guild.splashURL({ size: 1024 }))
                            .setDescription('Splash зображення')
                    )
                );
            }

            await interaction.editReply({
                components: [container],
                flags: MessageFlags.IsComponentsV2
            });

        } catch (error) {
            console.error('Invite fetch error:', error);

            if (error.code === 10006) {
                // Unknown Invite
                await interaction.editReply({
                    content: `❌ Інвайт \`${code}\` не знайдено або він прострочений.\n\n` +
                        '> *Примітка: Discord API не надає інформацію про прострочені інвайти. ' +
                        'Можливо отримати лише дані про активні інвайти.*'
                });
            } else {
                await interaction.editReply({
                    content: `❌ Помилка при отриманні інформації: ${error.message}`
                });
            }
        }
    }
};
