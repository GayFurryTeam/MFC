const db = require('../db');

const MONTH_NAMES_UA = [
    'Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень',
    'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'
];

async function setBirthday(userId, day, month, year = null) {
    if (day < 1 || day > 31) throw new Error('День має бути від 1 до 31.');
    if (month < 1 || month > 12) throw new Error('Місяць має бути від 1 до 12.');
    if (year) {
        if (year < 1900 || year > new Date().getFullYear()) {
            throw new Error('Рік має бути в межах від 1900 до поточного.');
        }
        const currentYear = new Date().getFullYear();
        const age = currentYear - year;
        if (age < 13) {
            throw new Error('Ваш вік має бути від 13 років.');
        }
        if (age > 100) {
            throw new Error('Будь ласка, вкажіть справжній вік.');
        }
    }

    const query = `
        INSERT INTO birthdays (user_id, day, month, year)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (user_id)
        DO UPDATE SET day = EXCLUDED.day, month = EXCLUDED.month, year = EXCLUDED.year;
    `;
    
    await db.query(query, [userId, day, month, year]);
    return `День народження встановлено на ${day} ${MONTH_NAMES_UA[month - 1]}${year ? ` ${year} року` : ''}.`;
}

async function getUpcomingBirthdays(limit = 10) {
    const now = new Date();
    const currentMonth = now.getMonth() + 1;
    const currentDay = now.getDate();

    // Logic to fetch upcoming birthdays, handling year wrap-around is complex in SQL alone effectively without complex sorting.
    // Simpler approach: Fetch all, sort in JS, or use a smart query.
    // Let's use a query that ranks birthdays.
    
    const query = `
        SELECT user_id, day, month, year
        FROM birthdays
        ORDER BY 
            CASE 
                WHEN month > $1 OR (month = $1 AND day >= $2) THEN 0 
                ELSE 1 
            END,
            month ASC,
            day ASC
        LIMIT $3;
    `;

    const result = await db.query(query, [currentMonth, currentDay, limit]);
    return result.rows;
}

async function getBirthdaysForDate(day, month) {
    const query = `SELECT user_id, year FROM birthdays WHERE day = $1 AND month = $2`;
    const result = await db.query(query, [day, month]);
    return result.rows;
}

function calculateAge(birthYear) {
    if (!birthYear) return null;
    const today = new Date();
    return today.getFullYear() - birthYear;
}

async function formatBirthdayList(birthdays, client) {
    if (birthdays.length === 0) return 'Список днів народження порожній.';

    const lines = await Promise.all(birthdays.map(async (b) => {
        let userTag = b.user_id;
        try {
            const user = await client.users.fetch(b.user_id);
            userTag = user.username; // Or user.toString() for mention, but list usually prefers names
        } catch (e) {
            console.error(`User ${b.user_id} not found`);
        }

        let dateStr = `${b.day} ${MONTH_NAMES_UA[b.month - 1]}`;
        let ageStr = '';
        
        if (b.year) {
             // Calculate age they WILL turn this upcoming birthday, or simply show birth year.
             // Usually lists show "25 January (1995)" or similar.
             // Let's just show the year.
             dateStr += ` ${b.year}`;
             const currentYear = new Date().getFullYear();
             // Simple approximate age check for display
             // If today is past their birthday this year, they are (current - birth).
             // But upcoming list usually implies "next birthday".
             // Let's just leave it as date for now or handle complexity if requested.
             // User just asked for list.
        }

        return `• **${userTag}** — ${dateStr}`;
    }));

    return `🎉 **Найближчі дні народження:**\n${lines.join('\n')}`;
}

module.exports = {
    setBirthday,
    getUpcomingBirthdays,
    getBirthdaysForDate,
    calculateAge,
    formatBirthdayList,
    MONTH_NAMES_UA
};
