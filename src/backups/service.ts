import { spawn, execFile } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createDatabaseClient, type DatabaseClient, type DatabaseConfiguration } from "../database";
import { z } from "zod";
import type { AuthorizationContext, AuthorizationService } from "../authorization";
import {
  BackupRunSchema,
  BackupSettingsSchema,
  type BackupPhotoList,
  type BackupStatus,
} from "../contracts/management/settings";
import { mediaDirectory } from "../merchandising/media-storage";

/**
 * Automatic database backups (SDK 0.71, copied from Modar's "Automatic backup"). The owner picks a folder
 * on the computer that runs the API and how many copies to keep (Settings → Backups). The API writes a
 * full PostgreSQL dump (`pg_dump -Fc`, restorable with `pg_restore`) into that folder:
 *
 *  - on request ("Back up now", settings.manage), and
 *  - once a day while the API runs, when backups are on (see `instrumentation.ts`).
 *
 * The dump is made one of two ways. With `DATABASE_BACKUP_URL` set (the owner login, for a server without
 * Docker access) the `pg_dump` program on this computer is used. Otherwise it runs inside the local database
 * container with `docker exec`, so nothing has to be installed. Container: `DATABASE_BACKUP_CONTAINER`
 * (default `clothing-commerce-db`). Files are named `zee-backup-YYYYMMDD-HHMMSS.dump`; only those are ever
 * deleted when pruning to `keepLast`.
 *
 * Photos are ordinary files in `MEDIA_DIRECTORY`, not part of the dump. Every backup also brings
 * `zee-photos` in the same folder up to date. A photo never changes once uploaded, so one copy serves every
 * dump: only new photos are copied and none is ever deleted there. To restore, copy `zee-photos` back.
 *
 * Hosted server (SDK 0.83, ADR-048): with `BACKUP_DIRECTORY` set, the dumps go into that server folder
 * (the owner's `folder` is then not used) and photos are not copied there, since they already live on the
 * server. Each till copies the newest dump and any new photos into a folder on its own computer:
 * `openFile` streams a dump and `photos` lists the photo files, both for settings.manage only.
 *
 * Security: a dump holds every record, including password verifiers. Keep the folder private to the shop
 * computer's owner. Only settings.manage can set the folder or start a backup.
 */

export type BackupErrorCode =
  "BACKUP_FOLDER_MISSING" | "BACKUP_UNAVAILABLE" | "BACKUP_FAILED" | "BACKUP_NOT_FOUND";
const errors: Record<BackupErrorCode, readonly [number, string]> = {
  BACKUP_FOLDER_MISSING: [422, "Choose a backup folder first."],
  BACKUP_UNAVAILABLE: [
    503,
    "Backups are not available on this computer (the database container was not found).",
  ],
  BACKUP_FAILED: [500, "The backup did not finish. See the backup history for the reason."],
  BACKUP_NOT_FOUND: [404, "That backup is not on the server."],
};

/** The server folder for backups on a hosted server, or null when the owner picks the folder. */
export function hostedBackupDirectory(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  return environment.BACKUP_DIRECTORY?.trim() || null;
}

/** Every photo file under `source`, relative and with forward slashes; none for a missing folder. */
export async function listPhotoFiles(
  source: string = mediaDirectory(),
): Promise<BackupPhotoList["photos"]> {
  const root = path.resolve(/* turbopackIgnore: true */ source);
  let entries;
  try {
    entries = await readdir(root, { recursive: true, withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const photos: BackupPhotoList["photos"] = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.endsWith(".partial")) continue;
    const file = path.join(entry.parentPath, entry.name);
    const { size } = await stat(file);
    photos.push({ path: path.relative(root, file).split(path.sep).join("/"), sizeBytes: size });
  }
  return photos.sort((a, b) => a.path.localeCompare(b.path));
}

export class BackupError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: BackupErrorCode) {
    super(errors[code][1]);
    this.name = "BackupError";
    this.httpStatus = errors[code][0];
  }
}

const FILE_PATTERN = /^zee-backup-\d{8}-\d{6}\.dump$/;
/** Beside the dumps: one copy of every photo the shop ever uploaded. */
export const PHOTO_BACKUP_FOLDER = "zee-photos";
const DAY_MS = 24 * 60 * 60 * 1000;

export function backupFileName(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `zee-backup-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(
    at.getHours(),
  )}${pad(at.getMinutes())}${pad(at.getSeconds())}.dump`;
}

/** The backup files in a folder to delete so that only the newest `keepLast` remain. */
export function filesToPrune(names: readonly string[], keepLast: number): string[] {
  return names
    .filter((name) => FILE_PATTERN.test(name))
    .sort()
    .reverse()
    .slice(keepLast);
}

export interface BackupDump {
  /** Whether a dump can be made here. */
  available(): Promise<boolean>;
  /** Write a full dump to `file`. */
  write(file: string): Promise<void>;
}

export interface PhotoBackup {
  /** Copies the photos that `folder` does not hold yet. */
  copyTo(folder: string): Promise<void>;
}

export class FolderPhotoBackup implements PhotoBackup {
  constructor(private readonly source: () => string = () => mediaDirectory()) {}

  async copyTo(folder: string): Promise<void> {
    const source = path.resolve(/* turbopackIgnore: true */ this.source());
    const target = path.resolve(/* turbopackIgnore: true */ folder);
    const inside = path.relative(source, target);
    if (inside === "" || (!inside.startsWith("..") && !path.isAbsolute(inside)))
      throw new Error("The backup folder is inside the photo folder. Choose another one.");
    let entries;
    try {
      entries = await readdir(source, { recursive: true, withFileTypes: true });
    } catch (error) {
      // A new shop has no photo folder until its first upload.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.endsWith(".partial")) continue;
      const from = path.join(entry.parentPath, entry.name);
      const to = path.join(target, path.relative(source, from));
      const [original, copy] = await Promise.all([stat(from), stat(to).catch(() => null)]);
      if (copy?.size === original.size) continue;
      await mkdir(path.dirname(to), { recursive: true });
      // Copied under another name first, so an interrupted backup never leaves half a photo behind.
      await copyFile(from, `${to}.partial`);
      await rename(`${to}.partial`, to);
    }
  }
}

/** Runs a dump command and streams what it prints into the file. */
async function dumpToFile(
  command: string,
  args: readonly string[],
  file: string,
  environment?: NodeJS.ProcessEnv,
): Promise<void> {
  const child = spawn(command, args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: environment,
  });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-2000);
  });
  const exited = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
  const [, code] = await Promise.all([pipeline(child.stdout, createWriteStream(file)), exited]);
  if (code !== 0) throw new Error(stderr.trim() || `pg_dump exited with ${code}`);
}

function succeeds(command: string, args: readonly string[], expected?: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(command, args, { windowsHide: true, timeout: 15_000 }, (error, stdout) =>
      resolve(!error && (expected === undefined || stdout.trim() === expected)),
    );
  });
}

/** `docker exec <container> pg_dump -Fc`. */
export class DockerPgDump implements BackupDump {
  constructor(
    private readonly container = process.env.DATABASE_BACKUP_CONTAINER ?? "clothing-commerce-db",
  ) {}

  available(): Promise<boolean> {
    return succeeds("docker", ["inspect", "-f", "{{.State.Running}}", this.container], "true");
  }

  write(file: string): Promise<void> {
    return dumpToFile(
      "docker",
      ["exec", this.container, "pg_dump", "-U", "commerce_admin", "-d", "commerce", "-Fc"],
      file,
    );
  }
}

/** The `pg_dump` installed on this computer. The password goes through the environment, not the command. */
export class LocalPgDump implements BackupDump {
  constructor(private readonly url: string) {}

  available(): Promise<boolean> {
    return succeeds("pg_dump", ["--version"]);
  }

  write(file: string): Promise<void> {
    const url = new URL(this.url);
    return dumpToFile("pg_dump", ["--format=custom", "--no-password"], file, {
      ...process.env,
      PGHOST: url.hostname,
      PGPORT: url.port || "5432",
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
      PGSSLMODE: url.searchParams.get("sslmode") ?? "prefer",
    });
  }
}

export function createBackupDump(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): BackupDump {
  const url = environment.DATABASE_BACKUP_URL?.trim();
  return url ? new LocalPgDump(url) : new DockerPgDump(environment.DATABASE_BACKUP_CONTAINER);
}

const SettingsRowSchema = z.object({
  backup_enabled: z.boolean(),
  backup_folder: z.string().nullable(),
  backup_keep_last: z.number().int(),
});

export interface BackupRepository {
  settings(tenantId: string): Promise<z.infer<typeof BackupSettingsSchema>>;
  /** Businesses with daily backups on; `needsFolder`: only those that chose a folder. */
  enabledTenants(needsFolder: boolean): Promise<string[]>;
  record(run: {
    tenantId: string;
    trigger: "manual" | "automatic";
    startedAt: Date;
    finishedAt: Date;
    ok: boolean;
    fileName: string | null;
    sizeBytes: number | null;
    error: string | null;
    actor: string | null;
  }): Promise<void>;
  runs(tenantId: string): Promise<z.infer<typeof BackupRunSchema>[]>;
}

export class PostgresBackupRepository implements BackupRepository {
  constructor(private readonly client: DatabaseClient) {}

  async settings(tenantId: string) {
    const { data, error } = await this.client
      .from("tenants")
      .select("backup_enabled, backup_folder, backup_keep_last")
      .eq("id", tenantId)
      .single();
    if (error) throw new Error("Could not read the backup settings.");
    const row = SettingsRowSchema.parse(data);
    return {
      enabled: row.backup_enabled,
      folder: row.backup_folder,
      keepLast: row.backup_keep_last,
    };
  }

  async enabledTenants(needsFolder: boolean) {
    const query = this.client.from("tenants").select("id").eq("backup_enabled", true);
    const { data, error } = await (needsFolder ? query.not("backup_folder", "is", null) : query);
    if (error) throw new Error("Could not list backup settings.");
    return z
      .array(z.object({ id: z.uuid() }))
      .parse(data ?? [])
      .map((row) => row.id);
  }

  async record(run: Parameters<BackupRepository["record"]>[0]) {
    const { error } = await this.client.schema("settings_private").rpc("record_backup_run", {
      p_tenant: run.tenantId,
      p_trigger: run.trigger,
      p_started: run.startedAt.toISOString(),
      p_finished: run.finishedAt.toISOString(),
      p_ok: run.ok,
      p_file: run.fileName,
      p_size: run.sizeBytes,
      p_error: run.error,
      p_actor: run.actor,
    });
    if (error) throw new Error("Could not record the backup run.");
  }

  async runs(tenantId: string) {
    const { data, error } = await this.client
      .schema("settings_private")
      .rpc("recent_backup_runs", { p_tenant: tenantId });
    if (error) throw new Error("Could not read the backup history.");
    return z
      .array(z.record(z.string(), z.unknown()))
      .parse(data ?? [])
      .map((row) =>
        BackupRunSchema.parse({
          ...row,
          startedAt: new Date(String(row.startedAt)).toISOString(),
          finishedAt: new Date(String(row.finishedAt)).toISOString(),
        }),
      );
  }
}

export class BackupService {
  private running = new Set<string>();

  constructor(
    private readonly authorization: AuthorizationService | null,
    private readonly repository: BackupRepository,
    private readonly dump: BackupDump = createBackupDump(),
    private readonly now: () => Date = () => new Date(),
    private readonly photos: PhotoBackup = new FolderPhotoBackup(),
    private readonly hostedFolder: string | null = hostedBackupDirectory(),
    private readonly photoSource: () => string = () => mediaDirectory(),
  ) {}

  private async authorize(context: AuthorizationContext) {
    if (!this.authorization) throw new Error("Backups need authorization.");
    await this.authorization.authorize(context, { permissionKey: "settings.manage" });
  }

  async status(context: AuthorizationContext): Promise<BackupStatus> {
    await this.authorize(context);
    const [settings, available, runs] = await Promise.all([
      this.repository.settings(context.tenant.id),
      this.dump.available(),
      this.repository.runs(context.tenant.id),
    ]);
    return { settings, available, hosted: this.hostedFolder !== null, runs };
  }

  /** A dump kept on the hosted server, for a till to save on its own computer. */
  async openFile(
    context: AuthorizationContext,
    fileName: string,
  ): Promise<{ body: ReadableStream<Uint8Array>; sizeBytes: number; fileName: string }> {
    await this.authorize(context);
    if (!this.hostedFolder || !FILE_PATTERN.test(fileName))
      throw new BackupError("BACKUP_NOT_FOUND");
    const file = path.join(this.hostedFolder, fileName);
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) throw new BackupError("BACKUP_NOT_FOUND");
    return {
      body: Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>,
      sizeBytes: info.size,
      fileName,
    };
  }

  /** Every photo file, so a till can copy the ones it does not have yet. */
  async photoList(context: AuthorizationContext): Promise<BackupPhotoList> {
    await this.authorize(context);
    return { photos: await listPhotoFiles(this.photoSource()) };
  }

  async runNow(context: AuthorizationContext): Promise<BackupStatus> {
    await this.authorize(context);
    await this.run(context.tenant.id, "manual", context.membership.id, true);
    return this.status(context);
  }

  /** The daily check: back up every business with backups on whose last good backup is a day old. */
  async runDue(): Promise<void> {
    for (const tenantId of await this.repository.enabledTenants(this.hostedFolder === null)) {
      const last = (await this.repository.runs(tenantId)).find((run) => run.ok);
      if (last && this.now().getTime() - new Date(last.startedAt).getTime() < DAY_MS) continue;
      await this.run(tenantId, "automatic", null, false).catch(() => undefined);
    }
  }

  private async run(
    tenantId: string,
    trigger: "manual" | "automatic",
    actor: string | null,
    throwOnFailure: boolean,
  ) {
    const settings = await this.repository.settings(tenantId);
    const folder = this.hostedFolder ?? settings.folder;
    if (!folder) throw new BackupError("BACKUP_FOLDER_MISSING");
    if (this.running.has(tenantId)) return;
    if (!(await this.dump.available())) {
      if (throwOnFailure) throw new BackupError("BACKUP_UNAVAILABLE");
      return;
    }
    this.running.add(tenantId);
    const startedAt = this.now();
    const fileName = backupFileName(startedAt);
    const file = path.join(folder, fileName);
    let saved = null as { fileName: string; sizeBytes: number } | null;
    try {
      await mkdir(folder, { recursive: true });
      await this.dump.write(file);
      const { size } = await stat(file);
      try {
        // On a hosted server the photos already live there; each till copies them to its own computer.
        if (!this.hostedFolder) await this.photos.copyTo(path.join(folder, PHOTO_BACKUP_FOLDER));
      } catch (error) {
        // The finished dump is kept, and so are the older ones: nothing is pruned after a problem.
        saved = { fileName, sizeBytes: size };
        const reason = error instanceof Error ? error.message : "Unknown error";
        throw new Error(`The data was saved, but the photos were not: ${reason}`, { cause: error });
      }
      for (const old of filesToPrune(await readdir(folder), settings.keepLast))
        await rm(path.join(folder, old), { force: true });
      await this.repository.record({
        tenantId,
        trigger,
        startedAt,
        finishedAt: this.now(),
        ok: true,
        fileName,
        sizeBytes: size,
        error: null,
        actor,
      });
    } catch (error) {
      if (!saved) await rm(file, { force: true }).catch(() => undefined);
      await this.repository.record({
        tenantId,
        trigger,
        startedAt,
        finishedAt: this.now(),
        ok: false,
        fileName: saved?.fileName ?? null,
        sizeBytes: saved?.sizeBytes ?? null,
        error:
          error instanceof Error
            ? error.message.slice(0, 1000) || "Unknown error"
            : "Unknown error",
        actor,
      });
      if (throwOnFailure) throw new BackupError("BACKUP_FAILED");
    } finally {
      this.running.delete(tenantId);
    }
  }
}

export function createBackupRepository(configuration: DatabaseConfiguration) {
  return new PostgresBackupRepository(createDatabaseClient(configuration));
}
