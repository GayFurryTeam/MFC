const db = require('../db');
const Logger = require('../utils/logger');

const TABLE_NAME = 'counting_game_state';

class CountingService {
    constructor() {
        this.init();
    }

    async init() {
        try {
            await db.query(`
                CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
                    guild_id VARCHAR(20) PRIMARY KEY,
                    current_number INTEGER DEFAULT 0,
                    last_user_id VARCHAR(20),
                    last_message_id VARCHAR(20),
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            `);
            await db.query(`ALTER TABLE ${TABLE_NAME} ENABLE ROW LEVEL SECURITY`);
        } catch (error) {
            console.error('Failed to initialize counting game table:', error);
        }
    }

    /**
     * Handles a message in the counting channel.
     * @param {import('discord.js').Message} message 
     */
    async handleMessage(message) {
        if (message.author.bot) return;
        if (!message.guild) return;

        // 1. Validate content is a number
        const number = parseInt(message.content.trim(), 10);
        if (isNaN(number) || message.content.trim() !== number.toString()) {
            await this.handleInvalidMessage(message, 'Тільки цифри дозволені!');
            return;
        }

        try {
            // 2. Get current state
            const res = await db.query(`SELECT * FROM ${TABLE_NAME} WHERE guild_id = $1`, [message.guild.id]);
            let state = res.rows[0];

            if (!state) {
                // Initialize state for this guild if not exists
                state = { current_number: 0, last_user_id: null };
                await db.query(`INSERT INTO ${TABLE_NAME} (guild_id, current_number) VALUES ($1, 0)`, [message.guild.id]);
            }

            // 3. Check rules
            const nextNumber = state.current_number + 1;

            if (number !== nextNumber) {
                await this.handleInvalidMessage(message, `Невірне число! Наступне число має бути **${nextNumber}**.`);
                return;
            }

            if (state.last_user_id === message.author.id) {
                await this.handleInvalidMessage(message, 'Ви не можете рахувати двічі поспіль!');
                return;
            }

            // 4. Update state
            await db.query(`
                UPDATE ${TABLE_NAME} 
                SET current_number = $1, last_user_id = $2, last_message_id = $3, updated_at = CURRENT_TIMESTAMP 
                WHERE guild_id = $4
            `, [number, message.author.id, message.id, message.guild.id]);
            await this.pinMilestoneMessage(message, number);

            await message.react('✅');

        } catch (error) {
            console.error('Error in counting game:', error);
            await message.react('❌');
        }
    }

    shouldPinMilestoneNumber(number) {
        const value = number.toString();
        return number % 100 === 0 || (value.length >= 4 && /^(\d)\1+$/.test(value));
    }

    async pinMilestoneMessage(message, number) {
        if (!this.shouldPinMilestoneNumber(number)) return;
        if (message.pinned) return;

        try {
            if (message.pinnable === false) {
                console.warn(`[Counting] Cannot pin milestone message ${message.id} for number ${number}: missing permissions or unsupported channel.`);
                return;
            }

            await message.pin(`Counting milestone: ${number}`);
        } catch (error) {
            console.error(`[Counting] Failed to pin milestone message ${message.id} for number ${number}:`, error);
        }
    }

    async handleInvalidMessage(message, reason) {
        try {
            await message.channel.send(`<@${message.author.id}>, ${reason}`);
        } catch (error) {
            console.error('Failed to handle invalid message:', error);
        }
    }
}

module.exports = new CountingService();
