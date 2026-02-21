/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const fs = require('fs');
const path = require('path');

// In-memory storage
const activeUsers = new Set();
const greetedUsers = new Set();

function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        const configFile = fs.readFileSync(configPath, 'utf8');
        return JSON.parse(configFile);
    } catch (error) {
        return { features: { newYearGreeting: false } };
    }
}

/**
 * Check if we're in the New Year greeting period (28.12 00:00 - 29.12 00:00)
 */
function isNewYearPeriod() {
    const config = getConfig();
    if (!config.features?.newYearGreeting) return false;

    const now = new Date();
    const startDate = new Date(config.newYear?.startDate || '2025-12-28T00:00:00+01:00');
    const endDate = new Date(config.newYear?.endDate || '2025-12-29T00:00:00+01:00');

    return now >= startDate && now < endDate;
}

/**
 * Track user activity and immediately greet during New Year period
 */
async function trackActivity(member) {
    if (!isNewYearPeriod()) return;
    if (!member || member.user?.bot) return;
    if (greetedUsers.has(member.id)) return; // Already greeted

    greetedUsers.add(member.id);
    console.log(`[NewYear] User ${member.user.tag} is active. Sending greeting...`);

    await sendGreeting(member);
}

/**
 * Check if user has been active
 */
function isActive(userId) {
    return activeUsers.has(userId);
}

/**
 * Check if user has already received greeting
 */
function hasBeenGreeted(userId) {
    return greetedUsers.has(userId);
}

async function sendGreeting(member, client) {
    const { EmbedBuilder } = require('discord.js');
    const config = getConfig();
    const roleId = config.newYear?.roleId;

    if (!roleId) {
        console.error('[NewYear] No role ID configured');
        return false;
    }

    try {
        // Assign role
        const role = member.guild.roles.cache.get(roleId);
        if (role) {
            await member.roles.add(role);
            console.log(`[NewYear] Added role to ${member.user.tag}`);
        } else {
            console.warn(`[NewYear] Role ${roleId} not found`);
        }

        // Send DM with embed
        const embed = new EmbedBuilder()
            .setColor(0x00ff88)
            .setTitle('🎄 Вітаю з Новим 2026 Роком! 🎉')
            .setDescription(`Привіт, **${member.user.username}**!\n\nДякую, що ти був з нами цей 2025 рік! Твоя присутність та активність на нашому сервері робить його кращим і цікавішим.`)
            .addFields(
                {
                    name: '✨ Бажаю тобі у 2026 році:',
                    value: '• Успіхів у всіх починаннях\n• Сил та натхнення\n• Здійснення всіх мрій\n• Любові та підтримки близьких\n• Багато класних моментів разом з нами'
                }
            )
            .setFooter({ text: 'З найкращими побажаннями, команда МФС 🎊' })
            .setTimestamp()
            .setThumbnail(member.guild.iconURL({ dynamic: true }));

        await member.send({ embeds: [embed] });
        console.log(`[NewYear] Sent greeting DM to ${member.user.tag}`);

        greetedUsers.add(member.id);
        return true;
    } catch (error) {
        if (error.code === 50007) {
            console.log(`[NewYear] Cannot send DM to ${member.user.tag} (DMs disabled)`);
        } else {
            console.error(`[NewYear] Error greeting ${member.user.tag}:`, error);
        }
        // Still mark as greeted to avoid retrying
        greetedUsers.add(member.id);
        return false;
    }
}

/**
 * Run the New Year greeting job
 */
async function runNewYearJob(client) {
    const config = getConfig();
    if (!config.features?.newYearGreeting) {
        console.log('[NewYear] Feature disabled, skipping job');
        return;
    }

    const guildId = config.guildId;
    if (!guildId) {
        console.error('[NewYear] No guild ID configured');
        return;
    }

    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
        console.error(`[NewYear] Guild ${guildId} not found`);
        return;
    }

    console.log(`[NewYear] Starting New Year greeting job. Active users: ${activeUsers.size}`);

    let successCount = 0;
    let skipCount = 0;

    for (const userId of activeUsers) {
        if (hasBeenGreeted(userId)) {
            skipCount++;
            continue;
        }

        try {
            const member = await guild.members.fetch(userId).catch(() => null);
            if (member && !member.user.bot) {
                const success = await sendGreeting(member, client);
                if (success) successCount++;
            }
        } catch (error) {
            console.error(`[NewYear] Error processing user ${userId}:`, error);
        }

        // Small delay to avoid rate limits
        await new Promise(r => setTimeout(r, 1000));
    }

    console.log(`[NewYear] Job completed. Greeted: ${successCount}, Skipped: ${skipCount}`);
}

/**
 * Schedule the New Year job to run at 29.12 00:00
 */
function scheduleJob(client) {
    const config = getConfig();
    if (!config.features?.newYearGreeting) {
        console.log('[NewYear] Feature disabled, not scheduling job');
        return;
    }

    const endDate = new Date(config.newYear?.endDate || '2025-12-29T00:00:00+01:00');
    const now = new Date();
    const delay = endDate.getTime() - now.getTime();

    if (delay <= 0) {
        console.log('[NewYear] End date already passed, running job immediately');
        runNewYearJob(client);
        return;
    }

    console.log(`[NewYear] Job scheduled to run in ${Math.round(delay / 1000 / 60)} minutes (at ${endDate.toISOString()})`);

    setTimeout(() => {
        runNewYearJob(client);
    }, delay);
}

/**
 * Get current stats (for debugging)
 */
function getStats() {
    return {
        activeUsers: activeUsers.size,
        greetedUsers: greetedUsers.size,
        isActive: isNewYearPeriod()
    };
}

module.exports = {
    trackActivity,
    isActive,
    hasBeenGreeted,
    sendGreeting,
    runNewYearJob,
    scheduleJob,
    getStats,
    isNewYearPeriod
};
