const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

const STAFF_ROLES = [
    { id: '1265987798914301952', name: 'Власники' },
    { id: '1472394440915292382', name: 'Старший адміністратор' },
    { id: '1474142692433858580', name: 'Адміністратор' },
    { id: '1474145472078942279', name: 'Технічний адміністратор' },
    { id: '1474144464208527577', name: 'Модератор' },
];

let cache = null;
let cacheTimestamp = 0;
const CACHE_TTL = 24 * 60 * 60 * 1000; // 1 day

module.exports = {
    data: new SlashCommandBuilder()
        .setName('staff')
        .setDescription('Показує персонал сервера.'),

    execute: async (interaction) => {
        const now = Date.now();

        if (cache && now - cacheTimestamp < CACHE_TTL) {
            return interaction.reply({ embeds: [cache] });
        }

        await interaction.deferReply();

        await interaction.guild.members.fetch();

        const fields = [];

        for (const staffRole of STAFF_ROLES) {
            const role = interaction.guild.roles.cache.get(staffRole.id);
            if (!role) continue;

            const members = role.members.map(m => `<@${m.id}>`);
            if (members.length === 0) continue;

            fields.push({ name: `${role.name} — ${staffRole.name}`, value: members.join('\n'), inline: false });
        }

        const embed = new EmbedBuilder()
            .setTitle('👮 Персонал сервера')
            .setDescription('Учасники, які слідкують за порядком на сервері.')
            .setColor(0xff73fa)
            .addFields(fields)
            .setFooter({ text: 'Оновлюється раз на добу' })
            .setTimestamp();

        cache = embed;
        cacheTimestamp = now;

        await interaction.editReply({ embeds: [embed] });
    },
};
