const { EmbedBuilder } = require('discord.js');

module.exports = [
    {
        name: 'playerStart',
        isPlayerEvent: true,
        event: 'playerStart',
        execute(queue, track) {
            // Skip notification if the play command already replied for this track
            if (track._silentStart) return;

            const embed = new EmbedBuilder()
                .setColor(0x5865F2)
                .setTitle('🎵 Зараз грає')
                .setDescription(`[${track.title}](${track.url})`)
                .addFields(
                    { name: 'Автор', value: track.author || 'Невідомо', inline: true },
                    { name: 'Тривалість', value: track.duration || 'Live', inline: true },
                    { name: 'Запросив', value: `${track.requestedBy}`, inline: true }
                )
                .setThumbnail(track.thumbnail)
                .setTimestamp();

            queue.metadata.channel.send({ embeds: [embed] });
        }
    },
    {
        name: 'emptyQueue',
        isPlayerEvent: true,
        event: 'emptyQueue',
        execute(queue) {
            const embed = new EmbedBuilder()
                .setColor(0xFFA500)
                .setDescription('⏹️ Черга закінчилась. Від\'єднуюсь...');

            queue.metadata.channel.send({ embeds: [embed] });
        }
    },
    {
        name: 'emptyChannel',
        isPlayerEvent: true,
        event: 'emptyChannel',
        execute(queue) {
            const embed = new EmbedBuilder()
                .setColor(0xFFA500)
                .setDescription('👋 Голосовий канал порожній. Від\'єднуюсь...');

            queue.metadata.channel.send({ embeds: [embed] });
        }
    },
    {
        name: 'playerError',
        isPlayerEvent: true,
        event: 'playerError',
        execute(queue, error) {
            console.error('[Player Error]', error);
            const embed = new EmbedBuilder()
                .setColor(0xFF0000)
                .setDescription(`❌ Помилка відтворення: ${error.message}`);

            queue.metadata.channel.send({ embeds: [embed] });
        }
    },
    {
        name: 'error',
        isPlayerEvent: true,
        event: 'error',
        execute(queue, error) {
            console.error('[Player General Error]', error);
        }
    }
];
