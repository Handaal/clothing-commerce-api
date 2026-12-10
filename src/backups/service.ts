import { spawn, execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { AuthorizationContext, AuthorizationService } from "../authorization";
import {
  BackupRunSchema,
  BackupSettingsSchema,
  type BackupStatus,
} from "../contracts/management/settings";

/**
 * Automatic database backups (SDK 0.71, copied from Modar's "Automatic backup"). The owner picks a folder
 * on the computer that runs the API and how many copies to keep (Settings → Backups). The API writes a
 * full PostgreSQL dump (`pg_dump -Fc`, restorable with `pg_restore`) into that folder:
 *
 *  - on request ("Back up now", settings.manage), and
 *  - once a day while the API runs, when backups are on (see `instrumentation.ts`).
 *
 * The dump is made inside the local Supabase database container with `docker exec`, the same way the
 * workspace archive script does (`.runtime/archive-local-database.mjs`), so nothing new is installed.
 * Container: `DATABASE_BACKUP_CONTAINER` (default `supabase_db_clothing-commerce-api`). Files are named
 * `zee-backup-YYYYMMDD-HHMMSS.dump`; only those are ever deleted when pruning to `keepLast`.
 *
 * Security: a dump holds every record, including password verifiers. Keep the folder private to the shop
 * computer's owner. Only settings.manage can set the folder or start a backup.
 */

export type BackupErrorCode = "BACKUP_FOLDER_MISSING" | "BACKUP_UNAVAILABLE" | "BACKUP_FAILED";
const errors: Record<BackupErrorCode, readonly [number, string]> = {
  BACKUP_FOLDER_MISSING: [422, "Choose a backup folder first."],
  BACKUP_UNAVAILABLE: [
    503,
    "Backups are not available on this computer (the database container was not found).",
  ],
  BACKUP_FAILED: [500, "The backup did not finish. See the backup history for the reason."],
};

export class BackupError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: BackupErrorCode) {
    super(errors[code][1]);
    this.name = "BackupError";
    this.httpStatus = errors[code][0];
  }
}

const FILE_PATTERN = /^zee-backup-\d{8}-\d{6}\.dump$/;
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

/** `docker exec <container> pg_dump -Fc`, streamed to the file. */
export class DockerPgDump implements BackupDump {
  constructor(
    private readonly container = process.env.DATABASE_BACKUP_CONTAINER ??
      "supabase_db_clothing-commerce-api",
  ) {}

  available(): Promise<boolean> {
    return new Promise((resolve) => {
      execFile(
        "docker",
        ["inspect", "-f", "{{.State.Running}}", this.container],
        { windowsHide: true, timeout: 15_000 },
        (error, stdout) => resolve(!error && stdout.trim() === "true"),
      );
    });
  }

  async write(file: string): Promise<void> {
    const child = spawn(
      "docker",
      ["exec", this.container, "pg_dump", "-U", "supabase_admin", "-d", "postgres", "-Fc"],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });
    const exited = new Promise<number>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => resolve(code ?? 1));
    });
    await pipeline(child.stdout, createWriteStream(file));
    const code = await exited;
    if (code !== 0) throw new Error(stderr.trim() || `pg_dump exited with ${code}`);
  }
}

const SettingsRowSchema = z.object({
  backup_enabled: z.boolean(),
  backup_folder: z.string().nullable(),
  backup_keep_last: z.number().int(),
});

export interface BackupRepository {
  settings(tenantId: string): Promise<z.infer<typeof BackupSettingsSchema>>;
  enabledTenants(): Promise<string[]>;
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

export class SupabaseBackupRepository implements BackupRepository {
  constructor(private readonly client: SupabaseClient) {}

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

  async enabledTenants() {
    const { data, error } = await this.client
      .from("tenants")
      .select("id")
      .eq("backup_enabled", true)
      .not("backup_folder", "is", null);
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
    private readonly dump: BackupDump = new DockerPgDump(),
    private readonly now: () => Date = () => new Date(),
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
    return { settings, available, runs };
  }

  async runNow(context: AuthorizationContext): Promise<BackupStatus> {
    await this.authorize(context);
    await this.run(context.tenant.id, "manual", context.membership.id, true);
    return this.status(context);
  }

  /** The daily check: back up every business with backups on whose last good backup is a day old. */
  async runDue(): Promise<void> {
    for (const tenantId of await this.repository.enabledTenants()) {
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
    if (!settings.folder) throw new BackupError("BACKUP_FOLDER_MISSING");
    if (this.running.has(tenantId)) return;
    if (!(await this.dump.available())) {
      if (throwOnFailure) throw new BackupError("BACKUP_UNAVAILABLE");
      return;
    }
    this.running.add(tenantId);
    const startedAt = this.now();
    const fileName = backupFileName(startedAt);
    const file = path.join(settings.folder, fileName);
    try {
      await mkdir(settings.folder, { recursive: true });
      await this.dump.write(file);
      const { size } = await stat(file);
      for (const old of filesToPrune(await readdir(settings.folder), settings.keepLast))
        await rm(path.join(settings.folder, old), { force: true });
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
      await rm(file, { force: true }).catch(() => undefined);
      await this.repository.record({
        tenantId,
        trigger,
        startedAt,
        finishedAt: this.now(),
        ok: false,
        fileName: null,
        sizeBytes: null,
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

export function createBackupRepository(configuration: { url: string; serviceRoleKey: string }) {
  return new SupabaseBackupRepository(
    createClient(configuration.url, configuration.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  );
}
