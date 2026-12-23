/**
 * A change mark for everyone's alert settings (notif:<user>:settings), so the alert dispatcher can keep the settings it
 * read instead of reading them again every minute (Dec 9, 2026).
 *
 * The dispatcher finds those keys by walking every key in Redis (about 900,000 on Dec 9), and it did so once a
 * minute: 46 million SCAN calls from Dec 5 to Dec 9, 70% of Redis's command time, on a server short of processors.
 * Whatever writes someone's settings bumps this mark; the dispatcher reads the mark each minute (one GET) and walks
 * again only when it moved or its copy is 10 minutes old (lib/alert-dispatcher.ts SETTINGS_KEEP_MS).
 */
import { redis } from '../db/redis'

export const ALERT_SETTINGS_MARK_KEY = 'notif:settings:changed'

/** Notes that someone's alert settings changed. Best effort: a missed mark is caught by the 10-minute reread. */
export async function markAlertSettingsChanged(): Promise<void> {
  try {
    await redis.incr(ALERT_SETTINGS_MARK_KEY)
  } catch {
    // Redis unreachable (or a test double without incr): the dispatcher's copy lasts 10 minutes at most
  }
}
