/**
 * Simple Markov Chain Service
 * Standard unigram approach - each word maps to possible next words
 */

const db = require('../db');

const MAX_MESSAGES = 1500;
const MAX_GENERATION_LENGTH = 30;
const MIN_GENERATION_LENGTH = 5;

let initialized = false;
let messageCount = 0;

/**
 * Initialize the service and create necessary tables
 */
async function init() {
    try {
        // Create simple markov table: word -> next_word with frequency
        await db.query(`
            CREATE TABLE IF NOT EXISTS markov_chain (
                id SERIAL PRIMARY KEY,
                word TEXT NOT NULL,
                next_word TEXT NOT NULL,
                frequency INTEGER DEFAULT 1,
                UNIQUE(word, next_word)
            )
        `);

        await db.query(`
            CREATE INDEX IF NOT EXISTS idx_markov_word ON markov_chain(word)
        `);

        await db.query(`
            CREATE TABLE IF NOT EXISTS markov_messages (
                id SERIAL PRIMARY KEY,
                content_hash TEXT UNIQUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        const result = await db.query('SELECT COUNT(*) FROM markov_messages');
        messageCount = parseInt(result.rows[0].count, 10);

        initialized = true;
        console.log(`[Markov] Initialized with ${messageCount} messages`);
    } catch (error) {
        console.error('[Markov] Failed to initialize:', error);
    }
}

async function isEmpty() {
    try {
        const result = await db.query('SELECT COUNT(*) FROM markov_chain');
        return parseInt(result.rows[0].count, 10) === 0;
    } catch (error) {
        return true;
    }
}

/**
 * Normalize and tokenize text
 */
function tokenize(text) {
    return text
        .toLowerCase()
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/<@!?\d+>/g, '')
        .replace(/<#\d+>/g, '')
        .replace(/<@&\d+>/g, '')
        .replace(/<a?:\w+:\d+>/g, '')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')  // Keep only letters, numbers, spaces
        .split(/\s+/)
        .filter(w => w.length > 0);
}

function hashMessage(text) {
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
        hash = ((hash << 5) - hash) + text.charCodeAt(i);
        hash = hash & hash;
    }
    return hash.toString(16);
}

/**
 * Train on new text - simple word to next word mapping
 */
async function train(text) {
    if (!initialized) return;

    const words = tokenize(text);
    if (words.length < 3) return;

    const contentHash = hashMessage(text.toLowerCase());

    try {
        const existing = await db.query(
            'SELECT id FROM markov_messages WHERE content_hash = $1',
            [contentHash]
        );
        if (existing.rows.length > 0) return;

        await db.query(
            'INSERT INTO markov_messages (content_hash) VALUES ($1) ON CONFLICT DO NOTHING',
            [contentHash]
        );
        messageCount++;

        // Simple: each word -> next word
        for (let i = 0; i < words.length - 1; i++) {
            const word = words[i];
            const nextWord = words[i + 1];

            await db.query(`
                INSERT INTO markov_chain (word, next_word, frequency)
                VALUES ($1, $2, 1)
                ON CONFLICT (word, next_word)
                DO UPDATE SET frequency = markov_chain.frequency + 1
            `, [word, nextWord]);
        }

    } catch (error) {
        console.error('[Markov] Training error:', error);
    }
}

/**
 * Generate text using simple random walk
 */
async function generate() {
    if (!initialized) return null;

    try {
        // Start with a random word from the database
        const startResult = await db.query(`
            SELECT word FROM markov_chain 
            ORDER BY RANDOM() 
            LIMIT 1
        `);

        if (startResult.rows.length === 0) return null;

        const words = [startResult.rows[0].word];
        let currentWord = words[0];

        for (let i = 0; i < MAX_GENERATION_LENGTH; i++) {
            // Get possible next words weighted by frequency
            const result = await db.query(`
                SELECT next_word, frequency 
                FROM markov_chain 
                WHERE word = $1
            `, [currentWord]);

            if (result.rows.length === 0) break;

            // Weighted random selection
            const totalFreq = result.rows.reduce((sum, r) => sum + r.frequency, 0);
            let rand = Math.random() * totalFreq;

            let nextWord = result.rows[0].next_word;
            for (const row of result.rows) {
                rand -= row.frequency;
                if (rand <= 0) {
                    nextWord = row.next_word;
                    break;
                }
            }

            words.push(nextWord);
            currentWord = nextWord;
        }

        if (words.length < MIN_GENERATION_LENGTH) return null;

        let text = words.join(' ');
        text = text.charAt(0).toUpperCase() + text.slice(1);

        return text;
    } catch (error) {
        console.error('[Markov] Generation error:', error);
        return null;
    }
}

async function backfill(channel) {
    try {
        console.log(`[Markov] Starting backfill from ${channel.name}`);

        let lastId = null;
        let count = 0;

        while (count < MAX_MESSAGES) {
            const opts = { limit: 100 };
            if (lastId) opts.before = lastId;

            const messages = await channel.messages.fetch(opts);
            if (messages.size === 0) break;

            for (const [, msg] of messages) {
                if (msg.author.bot || !msg.content) continue;
                await train(msg.content);
                count++;
                if (count >= MAX_MESSAGES) break;
            }

            lastId = messages.last()?.id;
            await new Promise(r => setTimeout(r, 100));
        }

        console.log(`[Markov] Backfill complete: ${count} messages`);
    } catch (error) {
        console.error('[Markov] Backfill error:', error);
    }
}

async function getStats() {
    try {
        const msgs = await db.query('SELECT COUNT(*) FROM markov_messages');
        const chains = await db.query('SELECT COUNT(*) FROM markov_chain');
        return {
            messages: parseInt(msgs.rows[0].count, 10),
            chains: parseInt(chains.rows[0].count, 10)
        };
    } catch {
        return { messages: 0, chains: 0 };
    }
}

module.exports = {
    init,
    isEmpty,
    train,
    generate,
    backfill,
    getStats
};
