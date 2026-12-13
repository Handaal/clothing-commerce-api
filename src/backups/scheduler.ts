import { readSupabasePrivilegedConfiguration } from "../config/auth-environment";
import { createSupabasePushDeviceRepository, sendDaySummaries } from "../notifications/push-alerts";
import { getManagementApiBoundary } from "../management/server-management-boundary";

const FIRST_CHECK_MS = 2 * 60 * 1000;
const EVERY_MS = 60 * 60 * 1000;

let started = false;

/** Checks every hour whether a business with backups on is due its daily backup. */
export function startBackupScheduler() {
  if (started) return;
  started = true;
  const tick = () => {
    try {
      // SDK 0.79: the same hourly check sends the end-of-day summary to the owners' phones.
      void sendDaySummaries(
        createSupabasePushDeviceRepository(readSupabasePrivilegedConfiguration(process.env)),
      );
      void getManagementApiBoundary()
        .backupService.runDue()
        .catch(() => undefined);
    } catch {
      // The API is not configured yet (no database settings); try again next hour.
    }
  };
  setTimeout(tick, FIRST_CHECK_MS).unref?.();
  setInterval(tick, EVERY_MS).unref?.();
}
