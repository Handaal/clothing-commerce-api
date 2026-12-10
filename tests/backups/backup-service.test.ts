import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BackupService,
  backupFileName,
  filesToPrune,
  type BackupRepository,
} from "../../src/backups/service";

describe("backups", () => {
  it("names files by local time and prunes only its own files, oldest first", () => {
    expect(backupFileName(new Date(2026, 11, 9, 7, 5, 3))).toBe("zee-backup-20261209-070503.dump");
    const names = [
      "zee-backup-20261201-010000.dump",
      "zee-backup-20261203-010000.dump",
      "notes.txt",
      "zee-backup-20261202-010000.dump",
    ];
    expect(filesToPrune(names, 2)).toEqual(["zee-backup-20261201-010000.dump"]);
  });

  it("writes a dump, keeps the newest N and records the run; the daily check skips a fresh one", async () => {
    const folder = await mkdtemp(path.join(os.tmpdir(), "zee-backup-test-"));
    for (const day of ["01", "02", "03"])
      await writeFile(path.join(folder, `zee-backup-202612${day}-010000.dump`), "old");
    const runs: Parameters<BackupRepository["record"]>[0][] = [];
    const repository: BackupRepository = {
      settings: async () => ({ enabled: true, folder, keepLast: 2 }),
      enabledTenants: async () => ["t1"],
      record: async (run) => {
        runs.push(run);
      },
      runs: async () =>
        runs.map((run, i) => ({
          id: `a0000000-0000-4000-8000-00000000000${i}`,
          trigger: run.trigger,
          startedAt: run.startedAt.toISOString(),
          finishedAt: run.finishedAt.toISOString(),
          ok: run.ok,
          fileName: run.fileName,
          sizeBytes: run.sizeBytes,
          error: run.error,
        })),
    };
    const now = new Date(2026, 11, 9, 7, 0, 0);
    const service = new BackupService(
      null,
      repository,
      { available: async () => true, write: async (file) => writeFile(file, "dump") },
      () => now,
    );
    await service.runDue();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ ok: true, trigger: "automatic", sizeBytes: 4 });
    expect((await readdir(folder)).sort()).toEqual([
      "zee-backup-20261203-010000.dump",
      "zee-backup-20261209-070000.dump",
    ]);
    await service.runDue();
    expect(runs).toHaveLength(1);
  });

  it("records a failed dump and leaves no partial file", async () => {
    const folder = await mkdtemp(path.join(os.tmpdir(), "zee-backup-test-"));
    const runs: { ok: boolean; error: string | null }[] = [];
    const service = new BackupService(
      null,
      {
        settings: async () => ({ enabled: true, folder, keepLast: 3 }),
        enabledTenants: async () => ["t1"],
        record: async (run) => {
          runs.push(run);
        },
        runs: async () => [],
      },
      {
        available: async () => true,
        write: async (file) => {
          await writeFile(file, "half");
          throw new Error("disk full");
        },
      },
    );
    await service.runDue();
    expect(runs).toEqual([expect.objectContaining({ ok: false, error: "disk full" })]);
    expect(await readdir(folder)).toEqual([]);
  });
});
