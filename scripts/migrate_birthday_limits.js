const db = require('../db');

async function migrate() {
    try {
        console.log('Starting migration...');
        
        await db.query(`
            ALTER TABLE birthdays 
            ADD COLUMN IF NOT EXISTS last_changed_at TIMESTAMP,
            ADD COLUMN IF NOT EXISTS changes_count INTEGER DEFAULT 0;
        `);
        
        console.log('Migration completed successfully.');
        process.exit(0);
    } catch (error) {
        console.error('Migration failed:', error);
        process.exit(1);
    }
}

migrate();
