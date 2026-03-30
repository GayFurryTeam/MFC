const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const path = require('path');

GlobalFonts.registerFromPath(path.join(__dirname, '../assets/fonts/NotoSans-Regular.ttf'), 'Noto Sans');
GlobalFonts.registerFromPath(path.join(__dirname, '../assets/fonts/NotoSans-Bold.ttf'), 'Noto Sans');

const CARD_WIDTH = 920;
const CARD_HEIGHT = 280;
const ACCENT_COLOR = '#ff73fa';
const BG_PRIMARY = '#1a1a2e';
const BG_SECONDARY = '#16213e';
const TEXT_PRIMARY = '#ffffff';
const TEXT_SECONDARY = '#a0a0b0';
const BAR_BG = '#2a2a4a';
const PADDING = 30;
const AVATAR_SIZE = 120;

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function formatNumber(num) {
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toString();
}

async function generateRankCard({
    avatarUrl,
    username,
    displayName,
    level,
    currentXp,
    requiredXp,
    totalXp,
    rank,
    voiceTime,
    totalMessages,
}) {
    const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
    const ctx = canvas.getContext('2d');

    // --- Background gradient ---
    const bgGrad = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
    bgGrad.addColorStop(0, BG_PRIMARY);
    bgGrad.addColorStop(1, BG_SECONDARY);
    ctx.fillStyle = bgGrad;
    roundRect(ctx, 0, 0, CARD_WIDTH, CARD_HEIGHT, 20);
    ctx.fill();

    // Subtle accent glow (top-right)
    const glowGrad = ctx.createRadialGradient(CARD_WIDTH - 100, 50, 10, CARD_WIDTH - 100, 50, 250);
    glowGrad.addColorStop(0, 'rgba(255, 115, 250, 0.12)');
    glowGrad.addColorStop(1, 'rgba(255, 115, 250, 0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

    // --- Avatar ---
    const avatarX = PADDING + AVATAR_SIZE / 2;
    const avatarY = CARD_HEIGHT / 2;

    // Avatar border
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, AVATAR_SIZE / 2 + 3, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT_COLOR;
    ctx.fill();

    // Draw avatar
    try {
        const avatarBuffer = await fetchImage(avatarUrl);
        const avatar = await loadImage(avatarBuffer);

        ctx.save();
        ctx.beginPath();
        ctx.arc(avatarX, avatarY, AVATAR_SIZE / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatar, avatarX - AVATAR_SIZE / 2, avatarY - AVATAR_SIZE / 2, AVATAR_SIZE, AVATAR_SIZE);
        ctx.restore();
    } catch {
        // Fallback: draw a placeholder circle
        ctx.beginPath();
        ctx.arc(avatarX, avatarY, AVATAR_SIZE / 2, 0, Math.PI * 2);
        ctx.fillStyle = '#3a3a5a';
        ctx.fill();
    }

    // --- Text area ---
    const textX = PADDING + AVATAR_SIZE + 25;
    const textMaxWidth = CARD_WIDTH - textX - PADDING - 100; // Reserve space for rank

    // Display name
    ctx.fillStyle = TEXT_PRIMARY;
    ctx.font = 'bold 26px "Noto Sans"';
    const nameText = displayName || username;
    ctx.fillText(truncateText(ctx, nameText, textMaxWidth - 120), textX, 55);

    // Username (if different from display name)
    if (displayName && displayName !== username) {
        ctx.fillStyle = TEXT_SECONDARY;
        ctx.font = '16px "Noto Sans"';
        ctx.fillText(`@${username}`, textX, 78);
    }

    // Level badge
    const levelText = `LVL ${level}`;
    ctx.font = 'bold 18px "Noto Sans"';
    const levelWidth = ctx.measureText(levelText).width + 20;
    const levelX = textX + ctx.measureText(truncateText(ctx, nameText, textMaxWidth - 120)).width + 15;

    // Badge background
    roundRect(ctx, Math.min(levelX, CARD_WIDTH - PADDING - 200), 35, levelWidth, 28, 14);
    ctx.fillStyle = ACCENT_COLOR;
    ctx.fill();

    // Badge text
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px "Noto Sans"';
    ctx.fillText(levelText, Math.min(levelX, CARD_WIDTH - PADDING - 200) + 10, 54);

    // --- Circular XP Progress ---
    const circleRadius = 90;
    const circleLineWidth = 10;
    const circleCenterX = CARD_WIDTH - PADDING - circleRadius - 10;
    const circleCenterY = CARD_HEIGHT / 2;
    const progress = requiredXp > 0 ? Math.min(currentXp / requiredXp, 1) : 0;
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + (Math.PI * 2 * progress);

    // Circle background track
    ctx.beginPath();
    ctx.arc(circleCenterX, circleCenterY, circleRadius, 0, Math.PI * 2);
    ctx.strokeStyle = BAR_BG;
    ctx.lineWidth = circleLineWidth;
    ctx.stroke();

    // Circle progress fill
    if (progress > 0) {
        ctx.beginPath();
        ctx.arc(circleCenterX, circleCenterY, circleRadius, startAngle, endAngle);
        const arcGrad = ctx.createLinearGradient(
            circleCenterX - circleRadius, circleCenterY - circleRadius,
            circleCenterX + circleRadius, circleCenterY + circleRadius
        );
        arcGrad.addColorStop(0, '#ff73fa');
        arcGrad.addColorStop(1, '#a855f7');
        ctx.strokeStyle = arcGrad;
        ctx.lineWidth = circleLineWidth;
        ctx.lineCap = 'round';
        ctx.stroke();
    }

    // XP text inside circle
    ctx.textAlign = 'center';
    ctx.fillStyle = TEXT_PRIMARY;
    ctx.font = 'bold 22px "Noto Sans"';
    ctx.fillText(`${formatNumber(currentXp)}`, circleCenterX, circleCenterY - 8);
    ctx.fillStyle = TEXT_SECONDARY;
    ctx.font = '14px "Noto Sans"';
    ctx.fillText(`/ ${formatNumber(requiredXp)} XP`, circleCenterX, circleCenterY + 14);

    // Percentage below
    ctx.fillStyle = ACCENT_COLOR;
    ctx.font = 'bold 16px "Noto Sans"';
    ctx.fillText(`${Math.round(progress * 100)}%`, circleCenterX, circleCenterY + 38);
    ctx.textAlign = 'left';

    // --- Rank number ---
    ctx.fillStyle = TEXT_SECONDARY;
    ctx.font = '14px "Noto Sans"';
    ctx.fillText('RANK', textX, 100);
    ctx.fillStyle = ACCENT_COLOR;
    ctx.font = 'bold 30px "Noto Sans"';
    ctx.fillText(`#${rank}`, textX + 50, 100);

    // --- Stats row ---
    const statsY = 140;
    const maxStatsWidth = circleCenterX - circleRadius - circleLineWidth - textX - 10;

    // Total XP
    ctx.fillStyle = TEXT_SECONDARY;
    ctx.font = '15px "Noto Sans"';
    ctx.fillText('Всього XP:', textX, statsY);
    ctx.fillStyle = TEXT_PRIMARY;
    ctx.font = 'bold 15px "Noto Sans"';
    ctx.fillText(formatNumber(totalXp), textX + 82, statsY);

    // Messages
    ctx.fillStyle = TEXT_SECONDARY;
    ctx.font = '15px "Noto Sans"';
    ctx.fillText('Повідомлень:', textX, statsY + 28);
    ctx.fillStyle = TEXT_PRIMARY;
    ctx.font = 'bold 15px "Noto Sans"';
    ctx.fillText(formatNumber(totalMessages), textX + 110, statsY + 28);

    // Voice time
    ctx.fillStyle = TEXT_SECONDARY;
    ctx.font = '15px "Noto Sans"';
    ctx.fillText('Голосовий час:', textX, statsY + 56);
    ctx.fillStyle = TEXT_PRIMARY;
    ctx.font = 'bold 15px "Noto Sans"';
    ctx.fillText(voiceTime || '0хв', textX + 116, statsY + 56);

    // --- Decorative bottom line ---
    const lineGrad = ctx.createLinearGradient(PADDING, 0, CARD_WIDTH - PADDING, 0);
    lineGrad.addColorStop(0, 'rgba(255, 115, 250, 0.5)');
    lineGrad.addColorStop(0.5, 'rgba(168, 85, 247, 0.5)');
    lineGrad.addColorStop(1, 'rgba(255, 115, 250, 0)');
    ctx.fillStyle = lineGrad;
    roundRect(ctx, PADDING, CARD_HEIGHT - 4, CARD_WIDTH - PADDING * 2, 2, 1);
    ctx.fill();

    return canvas.toBuffer('image/png');
}

async function fetchImage(url) {
    const response = await fetch(url);
    return Buffer.from(await response.arrayBuffer());
}

function truncateText(ctx, text, maxWidth) {
    let width = ctx.measureText(text).width;
    if (width <= maxWidth) return text;
    let truncated = text;
    while (width > maxWidth && truncated.length > 0) {
        truncated = truncated.slice(0, -1);
        width = ctx.measureText(truncated + '...').width;
    }
    return truncated + '...';
}

module.exports = { generateRankCard };
