const db = require('../db');

async function migrate() {
    try {
        console.log('Starting migration (adding hidden column)...');
        
        await db.query(`
            ALTER TABLE birthdays 
            ADD COLUMN IF NOT EXISTS hidden BOOLEAN DEFAULT FALSE;
        `);
        
        console.log('Migration completed successfully.');
        process.exit(0);
    } catch (error) {
        console.error('Migration failed:', error);
        process.exit(1);
    }
}

migrate();
