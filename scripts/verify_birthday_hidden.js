const { setBirthday, removeBirthday } = require('../services/birthdayService');
const db = require('../db');

const TEST_USER_ID = '888888888'; // Different test user

async function verify() {
    console.log('Starting verification for Hidden/Restore logic...');

    try {
        // Cleanup
        await db.query('DELETE FROM birthdays WHERE user_id = $1', [TEST_USER_ID]);

        console.log('1. Setting initial birthday...');
        const res1 = await setBirthday(TEST_USER_ID, 15, 5, 1995);
        console.log('Set Result:', res1);

        console.log('2. removing birthday (Soft Delete)...');
        const resRemove = await removeBirthday(TEST_USER_ID);
        console.log('Remove Result:', resRemove);

        // Verify hidden in DB
        const check1 = await db.query('SELECT hidden FROM birthdays WHERE user_id = $1', [TEST_USER_ID]);
        if (check1.rows[0].hidden !== true) throw new Error('FAIL: Row should be hidden');
        console.log('DB Check: Row is hidden.');

        console.log('3. Restoring SAME birthday...');
        const resRestore = await setBirthday(TEST_USER_ID, 15, 5, 1995);
        console.log('Restore Result:', resRestore);
        
        if (!resRestore.includes('повернули')) throw new Error('FAIL: Message should mention "returned/restored"');
        console.log('Message validation passed.');

        // Verify not hidden
        const check2 = await db.query('SELECT hidden, changes_count FROM birthdays WHERE user_id = $1', [TEST_USER_ID]);
        if (check2.rows[0].hidden !== false) throw new Error('FAIL: Row should be visible (hidden=false)');
        console.log('DB Check: Row is visible.');
        
        if (check2.rows[0].changes_count !== 1) throw new Error(`FAIL: Changes count should be 1, got ${check2.rows[0].changes_count}`);
        console.log('DB Check: Limit NOT consumed.');

        console.log('4. Removing again...');
        await removeBirthday(TEST_USER_ID);

        console.log('5. Setting DIFFERENT birthday (Should count as change)...');
        // We need to trick the time limit 1/month check for testing if we want this to succeed, 
        // OR we verify it FAILS because of time limit, which proves it's treated as a change!
        // The previous setBirthday (restore) did NOT update last_changed_at?
        // Let's check logic:
        // formatting: restore logic returns EARLY. So last_changed_at is NOT updated.
        // So the "last change" was step 1.
        // So step 5 is distinct change from step 1.
        // Does step 1 timestamp block step 5? Yes, because it was just now.
        
        try {
            await setBirthday(TEST_USER_ID, 16, 5, 1995);
            console.log('Change Result (Expected Fail): Success?');
        } catch (e) {
            console.log('Change Result (Expected Fail):', e.message);
            if (!e.message.includes('раз на місяць')) throw new Error('FAIL: Should be blocked by frequency limit');
        }

        console.log('Verification completed successfully!');
        process.exit(0);

    } catch (error) {
        console.error('Verification failed:', error);
        process.exit(1);
    }
}

verify();
