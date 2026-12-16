import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BackupService,
  FolderPhotoBackup,
  PHOTO_BACKUP_FOLDER,
  backupFileName,
  filesToPrune,
  listPhotoFiles,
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
      { copyTo: async () => undefined },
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

  it("copies every photo beside the dumps, then only new ones, and never deletes one", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "zee-backup-test-"));
    const source = path.join(root, "media");
    const target = path.join(root, "backups", PHOTO_BACKUP_FOLDER);
    await mkdir(path.join(source, "product-media", "shop"), { recursive: true });
    await writeFile(path.join(source, "product-media", "shop", "a.png"), "photo a");
    await writeFile(path.join(source, "product-media", "shop", "b.png.1.partial"), "half");
    const photos = new FolderPhotoBackup(() => source);
    await photos.copyTo(target);
    expect(await readdir(path.join(target, "product-media", "shop"))).toEqual(["a.png"]);
    expect(await readFile(path.join(target, "product-media", "shop", "a.png"), "utf8")).toBe(
      "photo a",
    );

    // A copy cut short by a full disk is made again; a photo no longer in the shop stays.
    await writeFile(path.join(target, "product-media", "shop", "a.png"), "pho");
    await writeFile(path.join(target, "product-media", "shop", "old.png"), "older photo");
    await photos.copyTo(target);
    expect(await readFile(path.join(target, "product-media", "shop", "a.png"), "utf8")).toBe(
      "photo a",
    );
    expect((await readdir(path.join(target, "product-media", "shop"))).sort()).toEqual([
      "a.png",
      "old.png",
    ]);
  });

  it("accepts a shop without photos and refuses a backup folder inside the photo folder", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "zee-backup-test-"));
    await new FolderPhotoBackup(() => path.join(root, "none")).copyTo(path.join(root, "to"));
    await expect(
      new FolderPhotoBackup(() => root).copyTo(path.join(root, "backups")),
    ).rejects.toThrow("inside the photo folder");
  });

  it("keeps the dump and prunes nothing when the photos could not be copied", async () => {
    const folder = await mkdtemp(path.join(os.tmpdir(), "zee-backup-test-"));
    await writeFile(path.join(folder, "zee-backup-20261201-010000.dump"), "old");
    const runs: unknown[] = [];
    const service = new BackupService(
      null,
      {
        settings: async () => ({ enabled: true, folder, keepLast: 1 }),
        enabledTenants: async () => ["t1"],
        record: async (run) => {
          runs.push(run);
        },
        runs: async () => [],
      },
      { available: async () => true, write: async (file) => writeFile(file, "dump") },
      () => new Date(2026, 11, 9, 7, 0, 0),
      {
        copyTo: async () => {
          throw new Error("disk full");
        },
      },
    );
    await service.runDue();
    expect(runs).toEqual([
      expect.objectContaining({
        ok: false,
        fileName: "zee-backup-20261209-070000.dump",
        sizeBytes: 4,
        error: "The data was saved, but the photos were not: disk full",
      }),
    ]);
    expect(await readdir(folder)).toHaveLength(2);
  });

  describe("on a hosted server", () => {
    const allow = { authorize: async () => undefined } as unknown as ConstructorParameters<
      typeof BackupService
    >[0];
    const context = { tenant: { id: "t1" }, membership: { id: "m1" } } as unknown as Parameters<
      BackupService["status"]
    >[0];

    async function hosted(keepLast = 2) {
      const server = await mkdtemp(path.join(os.tmpdir(), "zee-hosted-backups-"));
      const media = await mkdtemp(path.join(os.tmpdir(), "zee-hosted-media-"));
      const runs: Parameters<BackupRepository["record"]>[0][] = [];
      const needsFolder: boolean[] = [];
      let photosCopied = 0;
      const service = new BackupService(
        allow,
        {
          // The owner's folder is not used on a hosted server.
          settings: async () => ({ enabled: true, folder: null, keepLast }),
          enabledTenants: async (needs) => {
            needsFolder.push(needs);
            return ["t1"];
          },
          record: async (run) => {
            runs.push(run);
          },
          runs: async () => [],
        },
        { available: async () => true, write: async (file) => writeFile(file, "dump") },
        () => new Date(2026, 11, 16, 3, 0, 0),
        {
          copyTo: async () => {
            photosCopied += 1;
          },
        },
        server,
        () => media,
      );
      return { service, server, media, runs, needsFolder, photosCopied: () => photosCopied };
    }

    it("backs up into the server folder without a chosen folder and copies no photos there", async () => {
      const { service, server, runs, needsFolder, photosCopied } = await hosted();
      await service.runDue();
      expect(needsFolder).toEqual([false]);
      expect(runs[0]).toMatchObject({ ok: true, fileName: "zee-backup-20261216-030000.dump" });
      expect(await readdir(server)).toEqual(["zee-backup-20261216-030000.dump"]);
      expect(photosCopied()).toBe(0);
      expect((await service.status(context)).hosted).toBe(true);
    });

    it("hands a till a kept backup, and refuses names outside the backup pattern", async () => {
      const { service, server } = await hosted();
      await writeFile(path.join(server, "zee-backup-20261216-030000.dump"), "dump-bytes");
      await writeFile(path.join(server, "secret.txt"), "no");
      const file = await service.openFile(context, "zee-backup-20261216-030000.dump");
      expect(file.sizeBytes).toBe(10);
      expect(await new Response(file.body).text()).toBe("dump-bytes");
      for (const name of [
        "secret.txt",
        "../zee-backup-20261216-030000.dump",
        "zee-backup-20261201-010000.dump",
      ])
        await expect(service.openFile(context, name)).rejects.toMatchObject({
          code: "BACKUP_NOT_FOUND",
        });
    });

    it("lists the photo files with forward slashes, skipping half-written ones", async () => {
      const { service, media } = await hosted();
      await mkdir(path.join(media, "products", "p1"), { recursive: true });
      await writeFile(path.join(media, "products", "p1", "a.webp"), "12345");
      await writeFile(path.join(media, "products", "p1", "b.webp.partial"), "1");
      expect(await service.photoList(context)).toEqual({
        photos: [{ path: "products/p1/a.webp", sizeBytes: 5 }],
      });
      expect(await listPhotoFiles(path.join(media, "missing"))).toEqual([]);
    });

    it("keeps refusing downloads when the owner picks the folder (not hosted)", async () => {
      const service = new BackupService(
        allow,
        {
          settings: async () => ({ enabled: true, folder: "x", keepLast: 1 }),
          enabledTenants: async () => [],
          record: async () => undefined,
          runs: async () => [],
        },
        { available: async () => true, write: async () => undefined },
        () => new Date(),
        { copyTo: async () => undefined },
        null,
      );
      await expect(
        service.openFile(context, "zee-backup-20261216-030000.dump"),
      ).rejects.toMatchObject({ code: "BACKUP_NOT_FOUND" });
      expect((await service.status(context)).hosted).toBe(false);
    });
  });
});
