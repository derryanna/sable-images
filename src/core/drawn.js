// How many pictures the services gave today: people pay per picture. Pure.

/** The person's own calendar day, as «2026-12-22». */
const dayOf = (now) => [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');

export function drawnToday(settings, now = new Date()) {
    return settings?.drawnDay === dayOf(now) ? Math.max(0, Math.floor(Number(settings.drawnCount)) || 0) : 0;
}

/** One more picture has arrived; a new day starts from one. */
export function countDrawn(settings, now = new Date()) {
    settings.drawnCount = drawnToday(settings, now) + 1;
    settings.drawnDay = dayOf(now);
    return settings.drawnCount;
}
