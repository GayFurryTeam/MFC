const { EmbedBuilder } = require('discord.js');

class Logger {
    static async log(guild, title, description, color = 0x0099FF, fields = [], options = {}) {
        const logChannelId = options.channelId || process.env.LOG_CHANNEL_ID;
        if (!logChannelId) return;

        const channel = guild.channels.cache.get(logChannelId);
        if (!channel) return;

        const embed = new EmbedBuilder()
            .setTitle(title)
            .setDescription(description)
            .setColor(color)
            .setTimestamp();

        if (fields.length > 0) {
            embed.addFields(fields);
        }

        if (options.thumbnail) {
            embed.setThumbnail(options.thumbnail);
        }

        if (options.image) {
            embed.setImage(options.image);
        }

        try {
            await channel.send({ embeds: [embed], files: options.files || [] });
        } catch (error) {
            console.error('Failed to send log:', error);
        }
    }
}

module.exports = Logger;
