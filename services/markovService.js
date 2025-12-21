const db = require('../db');

class MarkovService {
    async init() {
        try {
            await db.query(`
                CREATE TABLE IF NOT EXISTS markov_transitions (
                    prefix TEXT,
                    next_word TEXT,
                    frequency INTEGER DEFAULT 1,
                    PRIMARY KEY (prefix, next_word)
                )
            `);

            // Fix RLS warnings
            await db.query('ALTER TABLE markov_transitions ENABLE ROW LEVEL SECURITY');

        } catch (error) {
            console.error('Failed to initialize Markov table:', error);
        }
    }

    async isEmpty() {
        try {
            const res = await db.query('SELECT 1 FROM markov_transitions LIMIT 1');
            return res.rowCount === 0;
        } catch (error) {
            console.error('Error checking if Markov table is empty:', error);
            return false; // Assume not empty to avoid accidental loops/errors
        }
    }

    tokenize(text) {
        // Regex explanation:
        // 1. URLs: https?:\/\/[^\s]+
        // 2. Discord User Mentions: <@!?[0-9]+> (NOT roles with &)
        // 3. Discord Channels: <#[0-9]+>
        // 4. Custom Emojis: <a?:[a-zA-Z0-9_]+:[0-9]+>
        // 5. Words (letters, numbers, apostrophes, dashes): [\p{L}\p{N}'-]+
        // 6. Punctuation: [.,!?;:]
        // Note: Role mentions (<@&ID>) are intentionally excluded
        const regex = /https?:\/\/[^\s]+|<@!?[0-9]+>|<#[0-9]+>|<a?:[a-zA-Z0-9_]+:[0-9]+>|[\p{L}\p{N}'-]+|[.,!?;:]/gu;
        return text.match(regex) || [];
    }

    async train(text) {
        if (!text) return;
        const tokens = this.tokenize(text);
        if (tokens.length === 0) return;

        try {
            // Add start token
            await this.saveTransition('__START__', tokens[0]);

            for (let i = 0; i < tokens.length - 1; i++) {
                await this.saveTransition(tokens[i], tokens[i + 1]);
            }

            // Add end token
            await this.saveTransition(tokens[tokens.length - 1], '__END__');
        } catch (error) {
            console.error('Error training Markov chain:', error);
        }
    }

    async saveTransition(prefix, next) {
        await db.query(`
            INSERT INTO markov_transitions (prefix, next_word, frequency)
            VALUES ($1, $2, 1)
            ON CONFLICT (prefix, next_word)
            DO UPDATE SET frequency = markov_transitions.frequency + 1
        `, [prefix, next]);
    }

    async generate(maxLength = 50) {
        try {
            let current = '__START__';
            let output = [];

            for (let i = 0; i < maxLength; i++) {
                const next = await this.getNextWord(current);
                if (!next || next === '__END__') break;
                output.push(next);
                current = next;
            }

            return this.detokenize(output);
        } catch (error) {
            console.error('Error generating Markov text:', error);
            return null;
        }
    }

    async getNextWord(prefix) {
        const res = await db.query('SELECT next_word, frequency FROM markov_transitions WHERE prefix = $1', [prefix]);
        if (res.rows.length === 0) return null;

        const total = res.rows.reduce((sum, row) => sum + row.frequency, 0);
        let rand = Math.random() * total;

        for (const row of res.rows) {
            rand -= row.frequency;
            if (rand <= 0) return row.next_word;
        }
        return res.rows[0].next_word;
    }

    detokenize(tokens) {
        let text = '';
        for (const token of tokens) {
            // If it's punctuation, attach to previous word (no space)
            if (/^[.,!?;:]$/.test(token)) {
                text += token;
            } else {
                // Add space if not the start
                text += (text ? ' ' : '') + token;
            }
        }
        return text;
    }

    async backfill(channel) {
        console.log('Starting Markov backfill...');
        let fetched = 0;
        let lastId;
        const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

        try {
            while (fetched < 500) {
                const options = { limit: 100 };
                if (lastId) options.before = lastId;

                const messages = await channel.messages.fetch(options);
                if (messages.size === 0) break;

                for (const msg of messages.values()) {
                    if (msg.createdTimestamp < oneWeekAgo) {
                        fetched = 500; // Stop loop
                        break;
                    }
                    if (!msg.author.bot && msg.content) {
                        await this.train(msg.content);
                    }
                    lastId = msg.id;
                    fetched++;
                }
            }
            console.log(`Markov backfill complete. Processed ${fetched} messages.`);
        } catch (error) {
            console.error('Error during Markov backfill:', error);
        }
    }
}

module.exports = new MarkovService();
