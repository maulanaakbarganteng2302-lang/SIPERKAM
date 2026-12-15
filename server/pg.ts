import pg from 'pg';

const { Pool, types } = pg;

// Pastikan kolom DATE (OID 1082) dikembalikan sebagai string YYYY-MM-DD tanpa pergeseran zona waktu JS Date
types.setTypeParser(1082, (val: string) => val);

let poolInstance: pg.Pool | null = null;

function shouldUseSsl(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslMode === 'disable') return false;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
    return true;
  } catch {
    return true;
  }
}

function readNormalizedDatabaseUrl(): string | null {
  let raw = process.env.DATABASE_URL?.trim();
  if (!raw) return null;
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1).trim();
  }
  return raw || null;
}

export function isPostgresConfigured(): boolean {
  return Boolean(readNormalizedDatabaseUrl());
}

export function getPgPool(): pg.Pool | null {
  const connectionString = readNormalizedDatabaseUrl();
  if (!connectionString) return null;

  if (!poolInstance) {
    const useSsl = shouldUseSsl(connectionString);
    const isServerless = Boolean(process.env.VERCEL);
    poolInstance = new Pool({
      connectionString,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
      max: isServerless ? 3 : 5,
      idleTimeoutMillis: isServerless ? 10_000 : 30_000,
      connectionTimeoutMillis: 10_000,
    });

    poolInstance.on('error', (err) => {
      console.error('[PG Pool] Kesalahan koneksi idle PostgreSQL:', err.message);
    });
  }

  return poolInstance;
}

export interface PgConnectionCheckResult {
  configured: boolean;
  connected: boolean;
  sslEnabled: boolean;
  postgresVersion?: string;
  currentDatabase?: string;
  serverTime?: string;
  error?: string;
}

export async function testPgConnection(): Promise<PgConnectionCheckResult> {
  const connectionString = readNormalizedDatabaseUrl();
  if (!connectionString) {
    return {
      configured: false,
      connected: false,
      sslEnabled: false,
      error: 'DATABASE_URL belum tersedia pada environment server.',
    };
  }

  const sslEnabled = shouldUseSsl(connectionString);
  const pool = getPgPool();
  if (!pool) {
    return {
      configured: false,
      connected: false,
      sslEnabled,
      error: 'Gagal menginisialisasi PostgreSQL Pool.',
    };
  }

  let client: pg.PoolClient | null = null;
  try {
    client = await pool.connect();
    const res = await client.query<{
      version: string;
      db_name: string;
      server_time: string;
    }>(
      `SELECT
         version() AS version,
         current_database() AS db_name,
         NOW()::text AS server_time`,
    );
    const row = res.rows[0];
    return {
      configured: true,
      connected: true,
      sslEnabled,
      postgresVersion: row?.version?.split(',')[0] ?? 'PostgreSQL',
      currentDatabase: row?.db_name ?? 'postgres',
      serverTime: row?.server_time ?? undefined,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      sslEnabled,
      error: err instanceof Error ? err.message : 'Koneksi PostgreSQL gagal.',
    };
  } finally {
    if (client) client.release();
  }
}

export async function testPgConnectionWithRetry(
  attempts = 3,
  delayMs = 800,
): Promise<PgConnectionCheckResult> {
  let lastResult = await testPgConnection();
  for (let i = 1; i < attempts && !lastResult.connected; i++) {
    await new Promise((resolve) => setTimeout(resolve, delayMs * i));
    lastResult = await testPgConnection();
  }
  return lastResult;
}

