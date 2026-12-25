import { readFileSync } from "node:fs";
import path from "node:path";
import { resolveSupabaseDbUrl } from "@/lib/outreach-db.server";

const SECURITY_MIGRATION = "20250622000000_fix_security_rls.sql";

function loadSecuritySql(): string {
  try {
    const sqlPath = path.join(process.cwd(), "supabase", "migrations", SECURITY_MIGRATION);
    return readFileSync(sqlPath, "utf8");
  } catch {
    // Migration files are not in the Cloudflare Worker bundle; the admin
    // UI then shows no SQL instead of 500ing. Run migrations via the
    // Supabase SQL editor.
    return "";
  }
}

async function createPgClient(dbUrl: string) {
  const { default: pg } = await import("pg");
  return new pg.Client({
    connectionString: dbUrl,
    ssl: { rejectUnauthorized: false },
  });
}

export async function checkSiteUsersRlsEnabled(): Promise<boolean> {
  const dbUrl = resolveSupabaseDbUrl();
  if (!dbUrl) return false;

  const client = await createPgClient(dbUrl);

  try {
    await client.connect();
    const { rows } = await client.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'site_users'`,
    );
    const row = rows[0];
    return Boolean(row?.relrowsecurity);
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

export async function applySecurityRlsFix(): Promise<{ ok: boolean; error?: string }> {
  const dbUrl = resolveSupabaseDbUrl();
  if (!dbUrl) {
    return {
      ok: false,
      error:
        "Database password not configured. Add SUPABASE_DB_PASSWORD in Vercel (Supabase → Settings → Database → database password).",
    };
  }

  const client = await createPgClient(dbUrl);

  try {
    await client.connect();
    const sql = loadSecuritySql();
    if (!sql.trim()) {
      return {
        ok: false,
        error: "Migration SQL is not bundled on Cloudflare. Run it in the Supabase SQL editor.",
      };
    }
    await client.query(sql);
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Security migration failed.";
    return { ok: false, error: message };
  } finally {
    await client.end().catch(() => undefined);
  }
}

export function getSecurityRlsSql(): string {
  return loadSecuritySql();
}
