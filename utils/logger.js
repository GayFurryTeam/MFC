/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const { EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

function getConfig() {
    const configPath = path.join(__dirname, '../config.json');
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

class Logger {
    static applyEmbedOptions(embed, fields, options) {
        if (fields.length > 0) embed.addFields(fields);
        if (options.thumbnail) embed.setThumbnail(options.thumbnail);
        if (options.image) embed.setImage(options.image);
    }

    static async log(guild, title, description, color = 0x0099FF, fields = [], options = {}) {
        const config = getConfig();
        const logChannelId = options.channelId || config.channels?.serverLogs;
        if (!logChannelId) return;

        const channel = guild.channels.cache.get(logChannelId);
        if (!channel) return;

        const embed = new EmbedBuilder()
            .setTitle(title)
            .setDescription(description)
            .setColor(color)
            .setTimestamp();

        this.applyEmbedOptions(embed, fields, options);

        try {
            await channel.send({ embeds: [embed], files: options.files || [] });
        } catch (error) {
            console.error('Failed to send log:', error);
        }
    }
}

module.exports = Logger;
