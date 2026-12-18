import type { BaseSessionService } from '@google/adk';
import type { Logger } from '../../logger.js';
import { ADMIN_USER_ID, APP_NAME } from './chat.service.js';

const PAGE_SIZE = 100;

/** Deletes conversations that have been idle for longer than `ttlMs`. Returns how many were removed. */
export async function deleteIdleSessions(
  sessions: BaseSessionService,
  ttlMs: number,
  now = Date.now(),
): Promise<number> {
  const { sessions: oldest } = await sessions.listSessions({
    appName: APP_NAME,
    userId: ADMIN_USER_ID,
    order: 'asc',
    limit: PAGE_SIZE,
  });
  const idle = oldest.filter((session) => session.lastUpdateTime < now - ttlMs);
  for (const { id } of idle) {
    await sessions.deleteSession({ appName: APP_NAME, userId: ADMIN_USER_ID, sessionId: id });
  }
  return idle.length;
}

/**
 * Deletes idle sessions once a minute and logs the result. The timer does not keep the process
 * alive.
 */
export function startSessionCleaner(sessions: BaseSessionService, ttlMs: number, logger: Logger): NodeJS.Timeout {
  /** One cleanup pass. Logs a failure instead of throwing, so the timer keeps running. */
  const clean = async () => {
    try {
      const deleted = await deleteIdleSessions(sessions, ttlMs);
      if (deleted > 0) logger.info({ deleted }, 'idle sessions deleted');
    } catch (err) {
      logger.error({ err }, 'session cleanup failed');
    }
  };
  return setInterval(() => void clean(), 60_000).unref();
}
