/**
 * Runs once when the API server starts. SDK 0.71: the daily automatic backup check (see
 * src/backups/service.ts). Off under tests and when BACKUP_SCHEDULER=off.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV === "test" || process.env.BACKUP_SCHEDULER === "off") return;
  const { startBackupScheduler } = await import("./src/backups/scheduler");
  startBackupScheduler();
}
