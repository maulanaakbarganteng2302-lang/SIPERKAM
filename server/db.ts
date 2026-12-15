import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import type pg from 'pg';
import type {
  AnnouncementRecord,
  AppSettings,
  AvailabilityResult,
  BookingRecord,
  BookingStatus,
  FacilityItem,
  RoomCategory,
  RoomRecord,
  RoomStatus,
  UserRole,
} from '../src/shared/types.ts';
import { getPgPool, isPostgresConfigured, testPgConnectionWithRetry } from './pg.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'siperkam-uploads')
  : path.resolve(process.cwd(), 'uploads');

export function ensureUploadsDir(): string {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  return UPLOADS_DIR;
}

const DB_PATH = path.join(DATA_DIR, 'siperkam.db');

let sqliteInstance: DatabaseSyncType | null = null;

function ensureSqliteSchema(db: DatabaseSyncType): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MAHASISWA')),
      full_name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      nim TEXT NOT NULL UNIQUE,
      fakultas TEXT NOT NULL,
      prodi TEXT NOT NULL,
      kelas TEXT NOT NULL,
      no_hp TEXT NOT NULL,
      angkatan TEXT NOT NULL DEFAULT '2024',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('Ruang Kelas', 'Aula', 'Auditorium', 'Ruang Rapat', 'Laboratorium', 'Gedung Serbaguna')),
      building TEXT NOT NULL,
      floor TEXT NOT NULL DEFAULT 'Lantai 1',
      capacity INTEGER NOT NULL CHECK (capacity > 0),
      image_url TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'TERSEDIA' CHECK (status IN ('TERSEDIA', 'PEMELIHARAAN', 'TIDAK_TERSEDIA')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS facilities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'Unit',
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS room_facilities (
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL DEFAULT 1,
      condition_note TEXT NOT NULL DEFAULT 'Baik',
      PRIMARY KEY (room_id, facility_id)
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      student_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      borrower_name TEXT NOT NULL,
      borrower_nim TEXT NOT NULL,
      borrower_fakultas TEXT NOT NULL,
      borrower_prodi TEXT NOT NULL,
      borrower_kelas TEXT NOT NULL,
      borrower_phone TEXT NOT NULL,
      borrower_email TEXT NOT NULL,
      booking_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      participants INTEGER NOT NULL CHECK (participants > 0),
      purpose TEXT NOT NULL,
      description TEXT NOT NULL,
      letter_file_path TEXT,
      letter_original_name TEXT,
      status TEXT NOT NULL DEFAULT 'MENUNGGU' CHECK (status IN ('MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN', 'SELESAI')),
      admin_note TEXT,
      processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      processed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_room_date_status ON bookings (room_id, booking_date, status);
    CREATE INDEX IF NOT EXISTS idx_bookings_student ON bookings (student_user_id);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      target_role TEXT CHECK (target_role IN ('ADMIN', 'MAHASISWA')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'INFO' CHECK (type IN ('INFO', 'SUCCESS', 'WARNING', 'ERROR')),
      related_booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'UMUM',
      is_published INTEGER NOT NULL DEFAULT 1,
      author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

async function getSqliteDb(options?: { readOnly?: boolean }): Promise<DatabaseSyncType> {
  if (!options?.readOnly && !fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const { DatabaseSync } = await import('node:sqlite');
  if (options?.readOnly) {
    return new DatabaseSync(DB_PATH, { readOnly: true });
  }
  if (!sqliteInstance) {
    sqliteInstance = new DatabaseSync(DB_PATH);
    ensureSqliteSchema(sqliteInstance);
  }
  return sqliteInstance;
}

let activeEngine: 'postgres' | 'sqlite' | null = null;
let lastPgError: string | null = null;
const pgTxStorage = new AsyncLocalStorage<pg.PoolClient>();

export function getActiveDbEngine(): 'postgres' | 'sqlite' {
  if (activeEngine) return activeEngine;
  return isPostgresConfigured() ? 'postgres' : 'sqlite';
}

export function getLastPgError(): string | null {
  return lastPgError;
}

export function isUsingPostgres(): boolean {
  return getActiveDbEngine() === 'postgres';
}

function assertEngineForQuery(): 'postgres' | 'sqlite' {
  if (isPostgresConfigured()) {
    if (activeEngine !== 'postgres') {
      throw new Error(
        'Koneksi PostgreSQL Supabase belum aktif. Operasi database ke SQLite diblokir untuk mencegah fallback diam-diam.',
      );
    }
    return 'postgres';
  }
  if (activeEngine !== 'sqlite') {
    throw new Error('Database SQLite lokal belum diinisialisasi.');
  }
  return 'sqlite';
}

export function sqlNow(): string {
  return isUsingPostgres() ? 'NOW()' : "datetime('now')";
}

export function sqlBool(val: boolean): boolean | number {
  return isUsingPostgres() ? val : val ? 1 : 0;
}

export function sqlTrue(): string {
  return isUsingPostgres() ? 'TRUE' : '1';
}

export function sqlYearMonth(columnExpr: string): string {
  return isUsingPostgres()
    ? `TO_CHAR(${columnExpr}, 'YYYY-MM')`
    : `substr(${columnExpr}, 1, 7)`;
}

export function normalizeFlag(val: unknown): boolean {
  return val === true || val === 1 || val === '1' || val === 'true';
}

function toPgPlaceholders(sql: string): string {
  let idx = 0;
  let inSingleQuote = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
      continue;
    }
    if (!inSingleQuote && ch === '?') {
      idx++;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

type SqlParam = string | number | boolean | null | undefined;

function toSqliteParams(params: SqlParam[]): Array<string | number | null> {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

function toPgParams(params: SqlParam[]): Array<string | number | boolean | null> {
  return params.map((p) => (p === undefined ? null : p));
}

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v instanceof Date) {
      out[k] = v.toISOString();
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function queryAll<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: SqlParam[] = [],
): Promise<T[]> {
  const engine = assertEngineForQuery();
  if (engine === 'postgres') {
    const pgSql = toPgPlaceholders(sql);
    const pgParams = toPgParams(params);
    const txClient = pgTxStorage.getStore();
    const runner = txClient ?? getPgPool()!;
    const res = await runner.query(pgSql, pgParams);
    return res.rows.map((r) => normalizeRow(r as Record<string, unknown>)) as T[];
  }
  const sqlite = await getSqliteDb();
  const rows = sqlite.prepare(sql).all(...toSqliteParams(params)) as Array<Record<string, unknown>>;
  return rows.map(normalizeRow) as T[];
}

export async function queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: SqlParam[] = [],
): Promise<T | undefined> {
  const rows = await queryAll<T>(sql, params);
  return rows[0];
}

export async function execute(sql: string, params: SqlParam[] = []): Promise<{ rowCount: number }> {
  const engine = assertEngineForQuery();
  if (engine === 'postgres') {
    const pgSql = toPgPlaceholders(sql);
    const pgParams = toPgParams(params);
    const txClient = pgTxStorage.getStore();
    const runner = txClient ?? getPgPool()!;
    const res = await runner.query(pgSql, pgParams);
    return { rowCount: res.rowCount ?? 0 };
  }
  const sqlite = await getSqliteDb();
  const info = sqlite.prepare(sql).run(...toSqliteParams(params));
  return { rowCount: Number(info.changes ?? 0) };
}

export async function insertReturningId(sql: string, params: SqlParam[] = []): Promise<number> {
  const engine = assertEngineForQuery();
  if (engine === 'postgres') {
    const withReturning = /\bRETURNING\b/i.test(sql) ? sql : `${sql.trim().replace(/;$/, '')} RETURNING id`;
    const pgSql = toPgPlaceholders(withReturning);
    const pgParams = toPgParams(params);
    const txClient = pgTxStorage.getStore();
    const runner = txClient ?? getPgPool()!;
    const res = await runner.query<{ id: number }>(pgSql, pgParams);
    return Number(res.rows[0]?.id ?? 0);
  }
  const sqlite = await getSqliteDb();
  const info = sqlite.prepare(sql).run(...toSqliteParams(params));
  return Number(info.lastInsertRowid ?? 0);
}

export async function withDbTransaction<T>(
  fn: () => Promise<T>,
  advisoryLockKey?: number,
): Promise<T> {
  const engine = assertEngineForQuery();
  if (engine === 'postgres') {
    const existingClient = pgTxStorage.getStore();
    if (existingClient) {
      if (advisoryLockKey !== undefined) {
        await existingClient.query('SELECT pg_advisory_xact_lock($1)', [advisoryLockKey]);
      }
      return await fn();
    }
    const pool = getPgPool()!;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (advisoryLockKey !== undefined) {
        await client.query('SELECT pg_advisory_xact_lock($1)', [advisoryLockKey]);
      }
      const result = await pgTxStorage.run(client, fn);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure
      }
      throw error;
    } finally {
      client.release();
    }
  }

  const sqlite = await getSqliteDb();
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn();
    sqlite.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      sqlite.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure
    }
    throw error;
  }
}

const POSTGRES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MAHASISWA')),
  full_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  nim TEXT NOT NULL UNIQUE,
  fakultas TEXT NOT NULL,
  prodi TEXT NOT NULL,
  kelas TEXT NOT NULL,
  no_hp TEXT NOT NULL,
  angkatan TEXT NOT NULL DEFAULT '2024',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rooms (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Ruang Kelas', 'Aula', 'Auditorium', 'Ruang Rapat', 'Laboratorium', 'Gedung Serbaguna')),
  building TEXT NOT NULL,
  floor TEXT NOT NULL DEFAULT 'Lantai 1',
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  image_url TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'TERSEDIA' CHECK (status IN ('TERSEDIA', 'PEMELIHARAAN', 'TIDAK_TERSEDIA')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS facilities (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Unit',
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_facilities (
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  facility_id INTEGER NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1,
  condition_note TEXT NOT NULL DEFAULT 'Baik',
  PRIMARY KEY (room_id, facility_id)
);

CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  booking_code TEXT NOT NULL UNIQUE,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  student_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  borrower_name TEXT NOT NULL,
  borrower_nim TEXT NOT NULL,
  borrower_fakultas TEXT NOT NULL,
  borrower_prodi TEXT NOT NULL,
  borrower_kelas TEXT NOT NULL,
  borrower_phone TEXT NOT NULL,
  borrower_email TEXT NOT NULL,
  booking_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  participants INTEGER NOT NULL CHECK (participants > 0),
  purpose TEXT NOT NULL,
  description TEXT NOT NULL,
  letter_file_path TEXT,
  letter_original_name TEXT,
  status TEXT NOT NULL DEFAULT 'MENUNGGU' CHECK (status IN ('MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN', 'SELESAI')),
  admin_note TEXT,
  processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_room_date_status ON bookings (room_id, booking_date, status);
CREATE INDEX IF NOT EXISTS idx_bookings_student ON bookings (student_user_id);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  target_role TEXT CHECK (target_role IN ('ADMIN', 'MAHASISWA')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'INFO' CHECK (type IN ('INFO', 'SUCCESS', 'WARNING', 'ERROR')),
  related_booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'UMUM',
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE
      users, students, rooms, facilities, room_facilities,
      bookings, notifications, announcements, activity_logs, app_settings
    FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE
      users, students, rooms, facilities, room_facilities,
      bookings, notifications, announcements, activity_logs, app_settings
    FROM authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
  END IF;
  REVOKE ALL ON TABLE
    users, students, rooms, facilities, room_facilities,
    bookings, notifications, announcements, activity_logs, app_settings
  FROM PUBLIC;
  REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
END
$$;
`;

async function ensurePostgresSchemaAndSecurity(pool: pg.Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(POSTGRES_SCHEMA_SQL);
    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function migrateSqliteToPostgres(pool: pg.Pool): Promise<void> {
  if (!fs.existsSync(DB_PATH)) return;
  const sqliteSource = await getSqliteDb({ readOnly: true });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(POSTGRES_SCHEMA_SQL);

    // 1. app_settings
    const settingsRows = sqliteSource.prepare('SELECT key, value, updated_at FROM app_settings').all() as Array<{
      key: string;
      value: string;
      updated_at: string;
    }>;
    for (const s of settingsRows) {
      await client.query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ($1, $2, COALESCE($3::timestamptz, NOW()))
         ON CONFLICT (key) DO NOTHING`,
        [s.key, s.value, s.updated_at],
      );
    }

    // 2. facilities (petakan id lama -> id Postgres via name unik)
    const facIdMap = new Map<number, number>();
    const facRows = sqliteSource
      .prepare('SELECT id, name, category, unit, description, created_at FROM facilities ORDER BY id ASC')
      .all() as Array<{
      id: number;
      name: string;
      category: string;
      unit: string;
      description: string;
      created_at: string;
    }>;
    for (const f of facRows) {
      await client.query(
        `INSERT INTO facilities (name, category, unit, description, created_at)
         VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, NOW()))
         ON CONFLICT (name) DO NOTHING`,
        [f.name, f.category, f.unit, f.description, f.created_at],
      );
      const found = await client.query<{ id: number }>('SELECT id FROM facilities WHERE name = $1', [f.name]);
      if (found.rows[0]) {
        facIdMap.set(f.id, found.rows[0].id);
      }
    }

    // 3. rooms (petakan id lama -> id Postgres via code unik)
    const roomIdMap = new Map<number, number>();
    const roomRows = sqliteSource
      .prepare(
        `SELECT id, code, name, category, building, floor, capacity, image_url, description, status, created_at, updated_at
         FROM rooms ORDER BY id ASC`,
      )
      .all() as Array<Record<string, unknown>>;
    for (const r of roomRows) {
      await client.query(
        `INSERT INTO rooms (code, name, category, building, floor, capacity, image_url, description, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::timestamptz, NOW()), COALESCE($11::timestamptz, NOW()))
         ON CONFLICT (code) DO NOTHING`,
        [
          String(r.code),
          String(r.name),
          String(r.category),
          String(r.building),
          String(r.floor),
          Number(r.capacity),
          String(r.image_url),
          String(r.description),
          String(r.status),
          String(r.created_at),
          String(r.updated_at),
        ],
      );
      const found = await client.query<{ id: number }>('SELECT id FROM rooms WHERE code = $1', [String(r.code)]);
      if (found.rows[0]) {
        roomIdMap.set(Number(r.id), found.rows[0].id);
      }
    }

    // 4. room_facilities
    const rfRows = sqliteSource
      .prepare('SELECT room_id, facility_id, quantity, condition_note FROM room_facilities')
      .all() as Array<{ room_id: number; facility_id: number; quantity: number; condition_note: string }>;
    for (const rf of rfRows) {
      const pgRoomId = roomIdMap.get(rf.room_id);
      const pgFacId = facIdMap.get(rf.facility_id);
      if (pgRoomId && pgFacId) {
        await client.query(
          `INSERT INTO room_facilities (room_id, facility_id, quantity, condition_note)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (room_id, facility_id) DO NOTHING`,
          [pgRoomId, pgFacId, rf.quantity, rf.condition_note],
        );
      }
    }

    // 5. users (petakan id lama -> id Postgres via LOWER(email))
    const userIdMap = new Map<number, number>();
    const userRows = sqliteSource
      .prepare('SELECT id, email, password_hash, role, full_name, is_active, created_at, updated_at FROM users ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>;
    for (const u of userRows) {
      const email = String(u.email).toLowerCase();
      const existing = await client.query<{ id: number }>('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [
        email,
      ]);
      if (existing.rows[0]) {
        userIdMap.set(Number(u.id), existing.rows[0].id);
      } else {
        const ins = await client.query<{ id: number }>(
          `INSERT INTO users (email, password_hash, role, full_name, is_active, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()), COALESCE($7::timestamptz, NOW()))
           RETURNING id`,
          [
            email,
            u.password_hash ? String(u.password_hash) : null,
            String(u.role),
            String(u.full_name),
            Number(u.is_active) === 1,
            String(u.created_at),
            String(u.updated_at),
          ],
        );
        userIdMap.set(Number(u.id), ins.rows[0].id);
      }
    }

    // 6. students
    const studentRows = sqliteSource
      .prepare('SELECT user_id, nim, fakultas, prodi, kelas, no_hp, angkatan, created_at, updated_at FROM students ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>;
    for (const s of studentRows) {
      const pgUserId = userIdMap.get(Number(s.user_id));
      if (!pgUserId) continue;
      await client.query(
        `INSERT INTO students (user_id, nim, fakultas, prodi, kelas, no_hp, angkatan, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, NOW()), COALESCE($9::timestamptz, NOW()))
         ON CONFLICT (nim) DO NOTHING`,
        [
          pgUserId,
          String(s.nim),
          String(s.fakultas),
          String(s.prodi),
          String(s.kelas),
          String(s.no_hp),
          String(s.angkatan),
          String(s.created_at),
          String(s.updated_at),
        ],
      );
    }

    // 7. bookings
    const bookingIdMap = new Map<number, number>();
    const bookingRows = sqliteSource.prepare('SELECT * FROM bookings ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    for (const b of bookingRows) {
      const pgRoomId = roomIdMap.get(Number(b.room_id));
      if (!pgRoomId) continue;
      const pgStudentId = b.student_user_id !== null ? (userIdMap.get(Number(b.student_user_id)) ?? null) : null;
      const pgProcBy = b.processed_by !== null ? (userIdMap.get(Number(b.processed_by)) ?? null) : null;

      const existing = await client.query<{ id: number }>('SELECT id FROM bookings WHERE booking_code = $1', [
        String(b.booking_code),
      ]);
      if (existing.rows[0]) {
        bookingIdMap.set(Number(b.id), existing.rows[0].id);
      } else {
        const ins = await client.query<{ id: number }>(
          `INSERT INTO bookings (
             booking_code, room_id, student_user_id,
             borrower_name, borrower_nim, borrower_fakultas, borrower_prodi, borrower_kelas, borrower_phone, borrower_email,
             booking_date, start_time, end_time, participants, purpose, description,
             letter_file_path, letter_original_name, status, admin_note, processed_by, processed_at, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
             $11::date, $12::time, $13::time, $14, $15, $16,
             $17, $18, $19, $20, $21, $22::timestamptz, COALESCE($23::timestamptz, NOW()), COALESCE($24::timestamptz, NOW())
           ) RETURNING id`,
          [
            String(b.booking_code),
            pgRoomId,
            pgStudentId,
            String(b.borrower_name),
            String(b.borrower_nim),
            String(b.borrower_fakultas),
            String(b.borrower_prodi),
            String(b.borrower_kelas),
            String(b.borrower_phone),
            String(b.borrower_email),
            String(b.booking_date),
            String(b.start_time),
            String(b.end_time),
            Number(b.participants),
            String(b.purpose),
            String(b.description),
            b.letter_file_path ? String(b.letter_file_path) : null,
            b.letter_original_name ? String(b.letter_original_name) : null,
            String(b.status),
            b.admin_note ? String(b.admin_note) : null,
            pgProcBy,
            b.processed_at ? String(b.processed_at) : null,
            String(b.created_at),
            String(b.updated_at),
          ],
        );
        bookingIdMap.set(Number(b.id), ins.rows[0].id);
      }
    }

    // 8. announcements (hanya salin jika belum ada pengumuman dengan judul yang sama)
    const annRows = sqliteSource.prepare('SELECT * FROM announcements ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    for (const a of annRows) {
      const existing = await client.query<{ id: number }>('SELECT id FROM announcements WHERE title = $1', [
        String(a.title),
      ]);
      if (!existing.rows[0]) {
        const pgAuthorId = a.author_id !== null ? (userIdMap.get(Number(a.author_id)) ?? null) : null;
        await client.query(
          `INSERT INTO announcements (title, content, category, is_published, author_id, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()), COALESCE($7::timestamptz, NOW()))`,
          [
            String(a.title),
            String(a.content),
            String(a.category),
            Number(a.is_published) === 1,
            pgAuthorId,
            String(a.created_at),
            String(a.updated_at),
          ],
        );
      }
    }

    // 9. notifications (hanya bila tabel PG masih kosong agar tidak duplikat)
    const notifCountRes = await client.query<{ total: string }>('SELECT COUNT(*) AS total FROM notifications');
    if (Number(notifCountRes.rows[0]?.total ?? 0) === 0) {
      const notifRows = sqliteSource.prepare('SELECT * FROM notifications ORDER BY id ASC').all() as Array<Record<string, unknown>>;
      for (const n of notifRows) {
        const pgUid = n.user_id !== null ? (userIdMap.get(Number(n.user_id)) ?? null) : null;
        const pgBid = n.related_booking_id !== null ? (bookingIdMap.get(Number(n.related_booking_id)) ?? null) : null;
        await client.query(
          `INSERT INTO notifications (user_id, target_role, title, message, type, related_booking_id, is_read, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, NOW()))`,
          [
            pgUid,
            n.target_role ? String(n.target_role) : null,
            String(n.title),
            String(n.message),
            String(n.type),
            pgBid,
            Number(n.is_read) === 1,
            String(n.created_at),
          ],
        );
      }
    }

    // 10. activity_logs (hanya bila tabel PG masih kosong)
    const logCountRes = await client.query<{ total: string }>('SELECT COUNT(*) AS total FROM activity_logs');
    if (Number(logCountRes.rows[0]?.total ?? 0) === 0) {
      const logRows = sqliteSource.prepare('SELECT * FROM activity_logs ORDER BY id ASC').all() as Array<Record<string, unknown>>;
      for (const l of logRows) {
        const pgUid = l.user_id !== null ? (userIdMap.get(Number(l.user_id)) ?? null) : null;
        await client.query(
          `INSERT INTO activity_logs (user_id, user_name, user_role, action, entity_type, entity_id, details, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, NOW()))`,
          [
            pgUid,
            String(l.user_name),
            String(l.user_role),
            String(l.action),
            String(l.entity_type),
            l.entity_id ? String(l.entity_id) : null,
            String(l.details),
            String(l.created_at),
          ],
        );
      }
    }

    // 11. Sinkronisasi sequence SERIAL
    for (const tbl of [
      'users',
      'students',
      'rooms',
      'facilities',
      'bookings',
      'notifications',
      'announcements',
      'activity_logs',
    ]) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('${tbl}', 'id'), COALESCE((SELECT MAX(id) FROM ${tbl}), 1), (SELECT COUNT(*) > 0 FROM ${tbl}))`,
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error
    }
    throw err;
  } finally {
    sqliteSource.close();
    client.release();
  }
}

export async function initializeDatabase(): Promise<{
  engine: 'postgres' | 'sqlite';
  pgConnected: boolean;
  pgError?: string;
}> {
  if (isPostgresConfigured()) {
    const pgCheck = await testPgConnectionWithRetry(3, 800);
    const pool = getPgPool();
    if (!pgCheck.connected || !pool) {
      activeEngine = null;
      lastPgError = pgCheck.error ?? 'Koneksi PostgreSQL Supabase gagal.';
      throw new Error(
        `[DB FATAL] DATABASE_URL terkonfigurasi tetapi koneksi PostgreSQL gagal (${lastPgError}). Fallback diam-diam ke SQLite dinonaktifkan.`,
      );
    }

    try {
      await ensurePostgresSchemaAndSecurity(pool);
      const pgRoomCount = await pool.query<{ total: string }>('SELECT COUNT(*) AS total FROM rooms');
      if (Number(pgRoomCount.rows[0]?.total ?? 0) === 0 && fs.existsSync(DB_PATH)) {
        await migrateSqliteToPostgres(pool);
      }
      activeEngine = 'postgres';
      lastPgError = null;
      await seedInitialData();
      return { engine: 'postgres', pgConnected: true };
    } catch (err) {
      activeEngine = null;
      lastPgError = err instanceof Error ? err.message : 'Gagal inisialisasi skema PostgreSQL.';
      throw new Error(`[DB FATAL] Inisialisasi PostgreSQL gagal (${lastPgError}).`);
    }
  }

  if (process.env.VERCEL) {
    activeEngine = null;
    lastPgError = 'DATABASE_URL belum dikonfigurasi pada environment Vercel.';
    throw new Error(
      '[DB FATAL] Environment Vercel wajib memiliki DATABASE_URL (Supabase PostgreSQL). SQLite lokal tidak tersedia pada Serverless Functions.',
    );
  }

  // Hanya digunakan jika DATABASE_URL sama sekali belum dikonfigurasi (mode lokal offline)
  await getSqliteDb();
  activeEngine = 'sqlite';
  lastPgError = 'DATABASE_URL belum dikonfigurasi.';
  await seedInitialData();
  return {
    engine: 'sqlite',
    pgConnected: false,
    pgError: lastPgError,
  };
}

export function formatIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function getAppSettings(): Promise<AppSettings> {
  const rows = await queryAll<{ key: string; value: string }>('SELECT key, value FROM app_settings');
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    campusName: map.get('campusName') ?? 'UIN Siber Syekh Nurjati Cirebon',
    unitName: map.get('unitName') ?? 'Bagian Umum & Sarana Prasarana UINSSC',
    openHour: map.get('openHour') ?? '07:00',
    closeHour: map.get('closeHour') ?? '21:00',
    maxAdvanceDays: Number(map.get('maxAdvanceDays') ?? '90'),
    allowStudentCancelApproved: (map.get('allowStudentCancelApproved') ?? 'true') === 'true',
    requireLetterForLargeRoom: (map.get('requireLetterForLargeRoom') ?? 'true') === 'true',
    largeRoomThreshold: Number(map.get('largeRoomThreshold') ?? '100'),
  };
}

export async function updateAppSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const entries = Object.entries(partial).filter(([, v]) => v !== undefined);
  await withDbTransaction(async () => {
    for (const [k, v] of entries) {
      await execute(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ${sqlNow()})
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = ${sqlNow()}`,
        [k, String(v)],
      );
    }
  });
  return getAppSettings();
}

export async function seedInitialData(): Promise<void> {
  const roomCountRow = await queryOne<{ total: number | string }>('SELECT COUNT(*) as total FROM rooms');
  if (Number(roomCountRow?.total ?? 0) > 0) return;

  await withDbTransaction(async () => {
    const defaultSettings: Array<[string, string]> = [
      ['campusName', 'UIN Siber Syekh Nurjati Cirebon'],
      ['unitName', 'Bagian Umum & Sarana Prasarana UINSSC'],
      ['openHour', '07:00'],
      ['closeHour', '21:00'],
      ['maxAdvanceDays', '90'],
      ['allowStudentCancelApproved', 'true'],
      ['requireLetterForLargeRoom', 'true'],
      ['largeRoomThreshold', '100'],
    ];
    for (const [k, v] of defaultSettings) {
      await execute(
        `INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING`,
        [k, v],
      );
    }

    const facilitySeeds: Array<[string, string, string, string]> = [
      ['Proyektor Laser 4K', 'Audiovisual', 'Unit', 'Proyektor resolusi tinggi dengan konektivitas HDMI & nirkabel'],
      ['Sound System & Mic Wireless', 'Audiovisual', 'Set', 'Tata suara ruangan lengkap dengan mikrofon nirkabel'],
      ['AC Central', 'Kenyamanan', 'Unit', 'Pendingin udara terpusat dengan pengatur suhu otomatis'],
      ['Papan Tulis Interaktif', 'Akademik', 'Unit', 'Smartboard sentuh 75 inci untuk perkuliahan & presentasi'],
      ['Wi-Fi Kampus Dedicated', 'Jaringan', 'Access Point', 'Koneksi internet kecepatan tinggi hingga 1 Gbps'],
      ['Kamera Video Konferensi', 'Audiovisual', 'Unit', 'Kamera PTZ 4K untuk rapat hybrid dan siaran langsung'],
      ['Komputer Workstation', 'Komputasi', 'Unit', 'PC desktop prosesor terbaru dengan monitor Full HD'],
      ['Podium & Mimbar Acara', 'Perlengkapan Acara', 'Unit', 'Podium kayu resmi untuk pembicara dan MC'],
      ['Layar LED Videotron', 'Audiovisual', 'Unit', 'Layar tampilan utama berukuran besar di area panggung'],
      ['Kursi Kuliah Ergonomis', 'Furnitur', 'Unit', 'Kursi nyaman berstandar ruang akademik'],
      ['Meja Konferensi Modular', 'Furnitur', 'Set', 'Meja rapat panjang dengan stopkontak terintegrasi'],
      ['Genset & UPS Cadangan', 'Kelistrikan', 'Sistem', 'Daya cadangan otomatis saat gangguan listrik'],
    ];

    const facIds: number[] = [];
    for (const [name, category, unit, desc] of facilitySeeds) {
      const existingFac = await queryOne<{ id: number }>('SELECT id FROM facilities WHERE name = ?', [name]);
      if (existingFac) {
        facIds.push(Number(existingFac.id));
      } else {
        const id = await insertReturningId(
          'INSERT INTO facilities (name, category, unit, description) VALUES (?, ?, ?, ?)',
          [name, category, unit, desc],
        );
        facIds.push(id);
      }
    }

    const roomSeeds: Array<{
      code: string;
      name: string;
      category: RoomCategory;
      building: string;
      floor: string;
      capacity: number;
      imageUrl: string;
      description: string;
      status: RoomStatus;
      facIndices: Array<[number, number]>;
    }> = [
      {
        code: 'AUD-01',
        name: 'Auditorium Pascasarjana UINSSC',
        category: 'Auditorium',
        building: 'Gedung Pascasarjana / ICC',
        floor: 'Lantai 1',
        capacity: 450,
        imageUrl: '/src/assets/images/room_auditorium_1797238346679.jpg',
        description:
          'Auditorium utama kampus UIN Siber Syekh Nurjati Cirebon dengan kursi bertingkat, panel akustik, panggung luas, dan tata suara lengkap untuk seminar nasional dan kuliah umum.',
        status: 'TERSEDIA',
        facIndices: [
          [1, 2],
          [2, 6],
          [4, 4],
          [7, 1],
          [8, 1],
          [11, 1],
        ],
      },
      {
        code: 'AUL-01',
        name: 'Aula Rektorat Lt. 3',
        category: 'Aula',
        building: 'Gedung Rektorat UINSSC',
        floor: 'Lantai 3',
        capacity: 250,
        imageUrl: '/src/assets/images/room_aula_1797238346457.jpg',
        description:
          'Aula serba guna dengan pencahayaan alami, tata letak kursi fleksibel, cocok untuk rapat akbar, seminar fakultas, dan kegiatan kemahasiswaan.',
        status: 'TERSEDIA',
        facIndices: [
          [0, 2],
          [1, 1],
          [2, 4],
          [4, 2],
          [7, 1],
        ],
      },
      {
        code: 'RPT-01',
        name: 'Ruang Rapat Senat & Pimpinan',
        category: 'Ruang Rapat',
        building: 'Gedung Rektorat UINSSC',
        floor: 'Lantai 2',
        capacity: 28,
        imageUrl: '/src/assets/images/room_rapat_1797238345905.jpg',
        description:
          'Ruang rapat eksekutif dengan meja konferensi modular, partisi kaca kedap suara, dan perangkat video konferensi hybrid untuk koordinasi pimpinan dan PJJ.',
        status: 'TERSEDIA',
        facIndices: [
          [2, 2],
          [4, 1],
          [5, 1],
          [10, 1],
        ],
      },
      {
        code: 'LAB-01',
        name: 'Laboratorium Komputer & Siber (SBSN)',
        category: 'Laboratorium',
        building: 'Gedung Siber / SBSN',
        floor: 'Lantai 2',
        capacity: 45,
        imageUrl: '/src/assets/images/room_lab_1797238348400.jpg',
        description:
          'Laboratorium komputasi terintegrasi dengan 45 workstation, jaringan fiber optik, dan smartboard interaktif untuk praktikum serta pelatihan digital.',
        status: 'TERSEDIA',
        facIndices: [
          [0, 1],
          [2, 2],
          [3, 1],
          [4, 2],
          [6, 45],
        ],
      },
      {
        code: 'KLS-204',
        name: 'Ruang Kuliah Smart FITK-204',
        category: 'Ruang Kelas',
        building: 'Gedung FITK',
        floor: 'Lantai 2',
        capacity: 60,
        imageUrl: '/src/assets/images/room_kelas_1797238347895.jpg',
        description:
          'Ruang kelas modern dengan smartboard interaktif 75 inci, tata akustik optimal, dan kursi kuliah ergonomis.',
        status: 'TERSEDIA',
        facIndices: [
          [0, 1],
          [2, 2],
          [3, 1],
          [4, 1],
          [9, 60],
        ],
      },
      {
        code: 'KLS-302',
        name: 'Ruang Kuliah FEBI & Syariah B-302',
        category: 'Ruang Kelas',
        building: 'Gedung FEBI / Syariah',
        floor: 'Lantai 3',
        capacity: 50,
        imageUrl: '/src/assets/images/room_kelas_1797238347895.jpg',
        description:
          'Ruang perkuliahan dan diskusi akademik dilengkapi proyektor laser dan jaringan Wi-Fi kampus dedicated.',
        status: 'TERSEDIA',
        facIndices: [
          [0, 1],
          [2, 2],
          [4, 1],
          [9, 50],
        ],
      },
      {
        code: 'GSG-01',
        name: 'Gedung Student Center & Serbaguna',
        category: 'Gedung Serbaguna',
        building: 'Kompleks Student Center UINSSC',
        floor: 'Lantai 1',
        capacity: 600,
        imageUrl: '/src/assets/images/room_aula_1797238346457.jpg',
        description:
          'Gedung berkapasitas besar untuk kegiatan PBAK, bazar UKM, pentas seni mahasiswa, dan kegiatan ormawa tingkat universitas.',
        status: 'TERSEDIA',
        facIndices: [
          [1, 2],
          [2, 8],
          [4, 4],
          [7, 1],
          [8, 1],
          [11, 1],
        ],
      },
      {
        code: 'RPT-02',
        name: 'Ruang Rapat Ormawa & UKM',
        category: 'Ruang Rapat',
        building: 'Kompleks Student Center UINSSC',
        floor: 'Lantai 2',
        capacity: 20,
        imageUrl: '/src/assets/images/room_rapat_1797238345905.jpg',
        description:
          'Ruang rapat khusus pengurus SEMA, DEMA, HMJ, dan UKM untuk koordinasi program kerja mahasiswa.',
        status: 'TERSEDIA',
        facIndices: [
          [0, 1],
          [2, 1],
          [4, 1],
          [10, 1],
        ],
      },
    ];

    for (const r of roomSeeds) {
      const existingRoom = await queryOne<{ id: number }>('SELECT id FROM rooms WHERE code = ?', [r.code]);
      if (existingRoom) continue;
      const roomId = await insertReturningId(
        `INSERT INTO rooms (code, name, category, building, floor, capacity, image_url, description, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [r.code, r.name, r.category, r.building, r.floor, r.capacity, r.imageUrl, r.description, r.status],
      );
      for (const [facIdx, qty] of r.facIndices) {
        const facId = facIds[facIdx];
        if (facId) {
          await execute(
            `INSERT INTO room_facilities (room_id, facility_id, quantity, condition_note)
             VALUES (?, ?, ?, 'Baik') ON CONFLICT (room_id, facility_id) DO NOTHING`,
            [roomId, facId, qty],
          );
        }
      }
    }

    const annCount = await queryOne<{ total: number | string }>('SELECT COUNT(*) as total FROM announcements');
    if (Number(annCount?.total ?? 0) === 0) {
      const seeds: Array<[string, string, string]> = [
        [
          'Tata Tertib Peminjaman Ruangan UIN Siber Syekh Nurjati Cirebon',
          'Mahasiswa wajib mengajukan peminjaman maksimal H-3 sebelum kegiatan berlangsung dan menjaga kebersihan serta kelengkapan fasilitas ruangan setelah selesai digunakan.',
          'PERATURAN',
        ],
        [
          'Ketentuan Surat Permohonan Untuk Aula & Auditorium',
          'Peminjaman ruangan berkapasitas di atas 100 peserta (Aula, Auditorium, dan Gedung Student Center) wajib melampirkan surat permohonan resmi yang ditandatangani Pembina/Ketua Ormawa.',
          'UMUM',
        ],
        [
          'Jam Operasional Layanan Peminjaman Kampus',
          'Penggunaan ruangan kampus dilayani setiap hari pukul 07.00 hingga 21.00 WIB. Penggunaan di luar jam operasional memerlukan persetujuan khusus Bagian Umum UINSSC.',
          'JADWAL',
        ],
      ];
      for (const [title, content, category] of seeds) {
        await execute(
          `INSERT INTO announcements (title, content, category, is_published)
           VALUES (?, ?, ?, ?)`,
          [title, content, category, sqlBool(true)],
        );
      }
    }
  });
}

export async function getRoomById(roomId: number): Promise<RoomRecord | null> {
  const row = await queryOne<{
    id: number;
    code: string;
    name: string;
    category: RoomCategory;
    building: string;
    floor: string;
    capacity: number;
    image_url: string;
    description: string;
    status: RoomStatus;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, code, name, category, building, floor, capacity, image_url, description, status, created_at, updated_at
     FROM rooms WHERE id = ?`,
    [roomId],
  );

  if (!row) return null;

  const facilities = await queryAll<{
    id: number;
    name: string;
    category: string;
    unit: string;
    description: string;
    quantity: number;
    condition_note: string;
  }>(
    `SELECT f.id, f.name, f.category, f.unit, f.description, rf.quantity, rf.condition_note
     FROM room_facilities rf
     JOIN facilities f ON f.id = rf.facility_id
     WHERE rf.room_id = ?
     ORDER BY f.name ASC`,
    [roomId],
  );

  return {
    id: Number(row.id),
    code: String(row.code),
    name: String(row.name),
    category: row.category,
    building: String(row.building),
    floor: String(row.floor),
    capacity: Number(row.capacity),
    imageUrl: String(row.image_url),
    description: String(row.description),
    status: row.status,
    facilities: facilities.map((f) => ({
      id: Number(f.id),
      name: String(f.name),
      category: String(f.category),
      unit: String(f.unit),
      description: String(f.description),
      quantity: Number(f.quantity),
      conditionNote: String(f.condition_note),
    })),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listAllRooms(filters?: {
  search?: string;
  category?: string;
  status?: string;
}): Promise<RoomRecord[]> {
  const roomsRows = await queryAll<{
    id: number;
    code: string;
    name: string;
    category: RoomCategory;
    building: string;
    floor: string;
    capacity: number;
    image_url: string;
    description: string;
    status: RoomStatus;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, code, name, category, building, floor, capacity, image_url, description, status, created_at, updated_at
     FROM rooms
     ORDER BY category ASC, name ASC`,
  );

  const rfRows = await queryAll<{
    room_id: number;
    id: number;
    name: string;
    category: string;
    unit: string;
    description: string;
    quantity: number;
    condition_note: string;
  }>(
    `SELECT rf.room_id, f.id, f.name, f.category, f.unit, f.description, rf.quantity, rf.condition_note
     FROM room_facilities rf
     JOIN facilities f ON f.id = rf.facility_id
     ORDER BY f.name ASC`,
  );

  const facByRoom = new Map<number, FacilityItem[]>();
  for (const row of rfRows) {
    const rid = Number(row.room_id);
    const arr = facByRoom.get(rid) ?? [];
    arr.push({
      id: Number(row.id),
      name: String(row.name),
      category: String(row.category),
      unit: String(row.unit),
      description: String(row.description),
      quantity: Number(row.quantity),
      conditionNote: String(row.condition_note),
    });
    facByRoom.set(rid, arr);
  }

  const searchLower = filters?.search?.trim().toLowerCase() ?? '';
  return roomsRows
    .map((r) => ({
      id: Number(r.id),
      code: String(r.code),
      name: String(r.name),
      category: r.category,
      building: String(r.building),
      floor: String(r.floor),
      capacity: Number(r.capacity),
      imageUrl: String(r.image_url),
      description: String(r.description),
      status: r.status,
      facilities: facByRoom.get(Number(r.id)) ?? [],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }))
    .filter((room) => {
      if (filters?.category && filters.category !== 'ALL' && room.category !== filters.category) {
        return false;
      }
      if (filters?.status && filters.status !== 'ALL' && room.status !== filters.status) {
        return false;
      }
      if (searchLower) {
        const hay = `${room.code} ${room.name} ${room.building} ${room.category}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    });
}

export function mapBookingRow(r: Record<string, unknown>): BookingRecord {
  const rawDate = String(r.booking_date ?? '').slice(0, 10);
  const rawStart = String(r.start_time ?? '').slice(0, 5);
  const rawEnd = String(r.end_time ?? '').slice(0, 5);
  return {
    id: Number(r.id),
    bookingCode: String(r.booking_code),
    roomId: Number(r.room_id),
    roomCode: r.room_code ? String(r.room_code) : undefined,
    roomName: r.room_name ? String(r.room_name) : undefined,
    roomCategory: r.room_category ? (String(r.room_category) as RoomCategory) : undefined,
    roomBuilding: r.room_building ? String(r.room_building) : undefined,
    roomCapacity: r.room_capacity !== undefined ? Number(r.room_capacity) : undefined,
    studentUserId: r.student_user_id !== null && r.student_user_id !== undefined ? Number(r.student_user_id) : null,
    borrowerName: String(r.borrower_name),
    borrowerNim: String(r.borrower_nim),
    borrowerFakultas: String(r.borrower_fakultas),
    borrowerProdi: String(r.borrower_prodi),
    borrowerKelas: String(r.borrower_kelas),
    borrowerPhone: String(r.borrower_phone),
    borrowerEmail: String(r.borrower_email),
    bookingDate: rawDate,
    startTime: rawStart,
    endTime: rawEnd,
    participants: Number(r.participants),
    purpose: String(r.purpose),
    description: String(r.description),
    letterFilePath: r.letter_file_path ? String(r.letter_file_path) : null,
    letterOriginalName: r.letter_original_name ? String(r.letter_original_name) : null,
    status: String(r.status) as BookingStatus,
    adminNote: r.admin_note ? String(r.admin_note) : null,
    processedByName: r.processed_by_name ? String(r.processed_by_name) : null,
    processedAt: r.processed_at ? String(r.processed_at) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export const BOOKING_SELECT_BASE = `
  SELECT
    b.*,
    r.code AS room_code,
    r.name AS room_name,
    r.category AS room_category,
    r.building AS room_building,
    r.capacity AS room_capacity,
    pu.full_name AS processed_by_name
  FROM bookings b
  JOIN rooms r ON r.id = b.room_id
  LEFT JOIN users pu ON pu.id = b.processed_by
`;

export async function findApprovedConflicts(
  roomId: number,
  bookingDate: string,
  startTime: string,
  endTime: string,
  excludeBookingId?: number,
): Promise<BookingRecord[]> {
  const params: SqlParam[] = [roomId, bookingDate];
  let excludeClause = '';
  if (excludeBookingId !== undefined) {
    excludeClause = 'AND b.id != ?';
    params.push(excludeBookingId);
  }
  params.push(endTime, startTime);

  const rows = await queryAll(
    `${BOOKING_SELECT_BASE}
     WHERE b.room_id = ?
       AND b.booking_date = ?
       AND b.status = 'DISETUJUI'
       ${excludeClause}
       AND (b.start_time < ? AND b.end_time > ?)
     ORDER BY b.start_time ASC`,
    params,
  );

  return rows.map(mapBookingRow);
}

export async function getRoomAvailability(
  roomId: number,
  date: string,
  startTime?: string,
  endTime?: string,
  excludeBookingId?: number,
): Promise<AvailabilityResult | null> {
  const room = await getRoomById(roomId);
  if (!room) return null;

  const settings = await getAppSettings();
  const params: SqlParam[] = [roomId, date];
  let excludeClause = '';
  if (excludeBookingId !== undefined) {
    excludeClause = 'AND id != ?';
    params.push(excludeBookingId);
  }

  const occupiedRows = await queryAll<{
    id: number;
    booking_code: string;
    start_time: string;
    end_time: string;
    purpose: string;
    borrower_name: string;
    status: BookingStatus;
  }>(
    `SELECT id, booking_code, start_time, end_time, purpose, borrower_name, status
     FROM bookings
     WHERE room_id = ?
       AND booking_date = ?
       AND status = 'DISETUJUI'
       ${excludeClause}
     ORDER BY start_time ASC`,
    params,
  );

  const occupiedSlots = occupiedRows.map((row) => ({
    id: Number(row.id),
    bookingCode: String(row.booking_code),
    startTime: String(row.start_time).slice(0, 5),
    endTime: String(row.end_time).slice(0, 5),
    purpose: String(row.purpose),
    borrowerName: String(row.borrower_name),
    status: row.status,
  }));

  const freeSlots: Array<{ startTime: string; endTime: string }> = [];
  let cursor = settings.openHour;
  for (const slot of occupiedSlots) {
    if (slot.startTime > cursor) {
      freeSlots.push({
        startTime: cursor,
        endTime: slot.startTime < settings.closeHour ? slot.startTime : settings.closeHour,
      });
    }
    if (slot.endTime > cursor) {
      cursor = slot.endTime;
    }
  }
  if (cursor < settings.closeHour) {
    freeSlots.push({ startTime: cursor, endTime: settings.closeHour });
  }

  let conflictingBookings: BookingRecord[] = [];
  if (startTime && endTime && startTime < endTime) {
    conflictingBookings = await findApprovedConflicts(
      roomId,
      date,
      startTime,
      endTime,
      excludeBookingId,
    );
  }

  return {
    room,
    date,
    isRoomOperational: room.status === 'TERSEDIA',
    hasConflict: conflictingBookings.length > 0 || room.status !== 'TERSEDIA',
    conflictingBookings,
    occupiedSlots,
    freeSlots,
  };
}

export async function createNotification(params: {
  userId?: number | null;
  targetRole?: UserRole | null;
  title: string;
  message: string;
  type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  relatedBookingId?: number | null;
}): Promise<void> {
  await execute(
    `INSERT INTO notifications (user_id, target_role, title, message, type, related_booking_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      params.userId ?? null,
      params.targetRole ?? null,
      params.title,
      params.message,
      params.type ?? 'INFO',
      params.relatedBookingId ?? null,
    ],
  );
}

export async function recordActivityLog(params: {
  userId?: number | null;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details: string;
}): Promise<void> {
  await execute(
    `INSERT INTO activity_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      params.userId ?? null,
      params.userName,
      params.userRole,
      params.action,
      params.entityType,
      params.entityId !== undefined && params.entityId !== null ? String(params.entityId) : null,
      params.details,
    ],
  );
}

export async function listPublishedAnnouncements(): Promise<AnnouncementRecord[]> {
  const rows = await queryAll<Record<string, unknown>>(
    `SELECT a.*, u.full_name AS author_name
     FROM announcements a
     LEFT JOIN users u ON u.id = a.author_id
     WHERE a.is_published = ${sqlTrue()}
     ORDER BY a.created_at DESC`,
  );

  return rows.map((r) => ({
    id: Number(r.id),
    title: String(r.title),
    content: String(r.content),
    category: String(r.category) as AnnouncementRecord['category'],
    isPublished: normalizeFlag(r.is_published),
    authorName: r.author_name ? String(r.author_name) : 'Administrator',
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}
