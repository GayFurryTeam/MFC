const { setBirthday, removeBirthday } = require('../services/birthdayService');
const db = require('../db');

const TEST_USER_ID = '999999999'; // Test user

async function verify() {
    console.log('Starting verification...');

    try {
        // cleanup for clean slate
        await db.query('DELETE FROM birthdays WHERE user_id = $1', [TEST_USER_ID]);

        console.log('1. Setting initial birthday...');
        const res1 = await setBirthday(TEST_USER_ID, 1, 1, 2000);
        console.log('Success:', res1);

        console.log('2. Trying to change immediately (should fail)...');
        try {
            await setBirthday(TEST_USER_ID, 2, 1, 2000);
            console.error('FAIL: Should have thrown error');
        } catch (e) {
            console.log('Success (caught expected error):', e.message);
        }

        console.log('3. Simulating 1 month passing...');
        // Manually update last_changed_at to > 1 month ago
        await db.query(`
            UPDATE birthdays 
            SET last_changed_at = NOW() - INTERVAL '35 days' 
            WHERE user_id = $1
        `, [TEST_USER_ID]);

        console.log('4. Setting birthday 2nd time...');
        const res2 = await setBirthday(TEST_USER_ID, 2, 1, 2000);
        console.log('Success:', res2);

        console.log('5. Simulating 1 month passing...');
        await db.query(`
            UPDATE birthdays 
            SET last_changed_at = NOW() - INTERVAL '35 days' 
            WHERE user_id = $1
        `, [TEST_USER_ID]);

        console.log('6. Setting birthday 3rd time (Max reached after this)...');
        const res3 = await setBirthday(TEST_USER_ID, 3, 1, 2000);
        console.log('Success:', res3);

        console.log('7. Simulating 1 month passing...');
        await db.query(`
            UPDATE birthdays 
            SET last_changed_at = NOW() - INTERVAL '35 days' 
            WHERE user_id = $1
        `, [TEST_USER_ID]);

        console.log('8. Trying 4th change (should fail due to max limit)...');
        try {
            await setBirthday(TEST_USER_ID, 4, 1, 2000);
            console.error('FAIL: Should have thrown error');
        } catch (e) {
            console.log('Success (caught expected error):', e.message);
        }

        console.log('9. Removing birthday...');
        const resRemove = await removeBirthday(TEST_USER_ID);
        console.log('Success:', resRemove);

        // cleanup
        await db.query('DELETE FROM birthdays WHERE user_id = $1', [TEST_USER_ID]);
        
        console.log('Verification completed successfully!');
        process.exit(0);

    } catch (error) {
        console.error('Verification failed:', error);
        process.exit(1);
    }
}

verify();
