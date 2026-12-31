import { db } from './db';
import type { DiagnosticLogRecord } from '../types';

const MAX_LOG_ROWS = 400;

export function logDiagnostic(
  level: DiagnosticLogRecord['level'],
  scope: string,
  message: string,
  details?: unknown,
): void {
  const entry: DiagnosticLogRecord = {
    timestamp: Date.now(),
    level,
    scope,
    message,
    details:
      details === undefined
        ? undefined
        : details instanceof Error
          ? `${details.name}: ${details.message}`
          : typeof details === 'string'
            ? details
            : JSON.stringify(details).slice(0, 1000),
  };

  // Never log sensitive content in console unnecessarily; keep structured
  if (level === 'error') {
    console.error(`[EyeGiveUp:${scope}]`, message, entry.details ?? '');
  } else if (level === 'warn') {
    console.warn(`[EyeGiveUp:${scope}]`, message, entry.details ?? '');
  }

  void db.diagnosticLogs
    .add(entry)
    .then(async () => {
      const count = await db.diagnosticLogs.count();
      if (count > MAX_LOG_ROWS) {
        const excess = count - MAX_LOG_ROWS;
        const oldest = await db.diagnosticLogs.orderBy('timestamp').limit(excess).primaryKeys();
        if (oldest.length > 0) {
          await db.diagnosticLogs.bulkDelete(oldest);
        }
      }
    })
    .catch(() => {
      // Never throw from logger
    });
}

export async function getRecentLogs(limit = 100): Promise<DiagnosticLogRecord[]> {
  return db.diagnosticLogs.orderBy('timestamp').reverse().limit(limit).toArray();
}

export async function clearLogs(): Promise<void> {
  await db.diagnosticLogs.clear();
}
