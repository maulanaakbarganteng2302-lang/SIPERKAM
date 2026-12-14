import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  createAuthToken,
  hashPassword,
  loadUserWithProfile,
  requireAdmin,
  requireAuth,
  verifyEnvAdminPasscode,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  BOOKING_SELECT_BASE,
  UPLOADS_DIR,
  createNotification,
  db,
  findApprovedConflicts,
  formatIsoDateLocal,
  getAppSettings,
  getRoomAvailability,
  getRoomById,
  listAllRooms,
  listPublishedAnnouncements,
  mapBookingRow,
  recordActivityLog,
  seedInitialData,
  updateAppSettings,
  withImmediateTransaction,
} from './server/db.ts';
import {
  BOOKING_STATUS_LABEL,
  ROOM_CATEGORIES,
  type BookingStatus,
  type RoomCategory,
  type RoomStatus,
} from './src/shared/types.ts';

dotenv.config();
seedInitialData();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Konfigurasi Upload Aman (Surat Permohonan & Foto Ruangan)
const ALLOWED_DOC_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.docx']);
const ALLOWED_IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const uploadLetter = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_DOC_EXT.has(ext)) {
      cb(new Error('Format surat tidak didukung. Gunakan PDF, JPG, PNG, atau DOCX (maks 5 MB).'));
      return;
    }
    cb(null, true);
  },
});

const uploadRoomImage = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_IMG_EXT.has(ext)) {
      cb(new Error('Format foto ruangan harus JPG, PNG, atau WEBP (maks 5 MB).'));
      return;
    }
    cb(null, true);
  },
});

// Skema Validasi Zod
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const registerSchema = z.object({
  fullName: z.string().trim().min(3, 'Nama lengkap minimal 3 karakter').max(120),
  nim: z.string().trim().min(5, 'NIM minimal 5 karakter').max(30),
  fakultas: z.string().trim().min(2, 'Fakultas wajib dipilih').max(120),
  prodi: z.string().trim().min(2, 'Program studi wajib dipilih').max(120),
  kelas: z.string().trim().min(1, 'Kelas wajib diisi').max(40),
  noHp: z.string().trim().min(8, 'Nomor HP tidak valid').max(25),
  angkatan: z.string().trim().max(10).optional().default('2024'),
  email: z.string().trim().email('Format email tidak valid').max(150),
  password: z.string().min(6, 'Kata sandi minimal 6 karakter').max(100),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email atau NIM wajib diisi').max(150),
  password: z.string().min(1, 'Kata sandi wajib diisi').max(100),
  roleHint: z.enum(['ADMIN', 'MAHASISWA']).optional(),
});

const bootstrapAdminSchema = z.object({
  fullName: z.string().trim().min(3, 'Nama admin minimal 3 karakter').max(120),
  email: z.string().trim().email('Format email admin tidak valid').max(150),
  password: z.string().min(6, 'Kata sandi minimal 6 karakter').max(100),
});

const roomSchema = z.object({
  code: z.string().trim().min(2, 'Kode ruangan wajib diisi').max(30),
  name: z.string().trim().min(3, 'Nama ruangan wajib diisi').max(150),
  category: z.enum([
    'Ruang Kelas',
    'Aula',
    'Auditorium',
    'Ruang Rapat',
    'Laboratorium',
    'Gedung Serbaguna',
  ]),
  building: z.string().trim().min(2, 'Gedung/lokasi wajib diisi').max(150),
  floor: z.string().trim().min(1, 'Lantai wajib diisi').max(50).default('Lantai 1'),
  capacity: z.coerce.number().int().min(1, 'Kapasitas minimal 1 orang').max(10000),
  imageUrl: z.string().trim().min(1, 'Foto ruangan wajib diisi').max(400),
  description: z.string().trim().min(5, 'Deskripsi ruangan minimal 5 karakter').max(2000),
  status: z.enum(['TERSEDIA', 'PEMELIHARAAN', 'TIDAK_TERSEDIA']).default('TERSEDIA'),
  facilities: z
    .array(
      z.object({
        facilityId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().min(1).max(1000).default(1),
        conditionNote: z.string().trim().max(120).default('Baik'),
      }),
    )
    .optional()
    .default([]),
});

const facilitySchema = z.object({
  name: z.string().trim().min(2, 'Nama fasilitas wajib diisi').max(120),
  category: z.string().trim().min(2, 'Kategori fasilitas wajib diisi').max(80),
  unit: z.string().trim().min(1, 'Satuan wajib diisi').max(40),
  description: z.string().trim().max(500).optional().default(''),
});

const bookingPayloadSchema = z.object({
  roomId: z.coerce.number().int().positive('Ruangan wajib dipilih'),
  borrowerName: z.string().trim().min(3, 'Nama peminjam wajib diisi').max(120),
  borrowerNim: z.string().trim().min(3, 'NIM wajib diisi').max(40),
  borrowerFakultas: z.string().trim().min(2, 'Fakultas wajib diisi').max(120),
  borrowerProdi: z.string().trim().min(2, 'Program studi wajib diisi').max(120),
  borrowerKelas: z.string().trim().min(1, 'Kelas wajib diisi').max(40),
  borrowerPhone: z.string().trim().min(8, 'Nomor HP wajib diisi').max(30),
  borrowerEmail: z.string().trim().email('Email tidak valid').max(150),
  bookingDate: z.string().regex(dateRegex, 'Format tanggal harus YYYY-MM-DD'),
  startTime: z.string().regex(timeRegex, 'Format jam mulai harus HH:MM'),
  endTime: z.string().regex(timeRegex, 'Format jam selesai harus HH:MM'),
  participants: z.coerce.number().int().min(1, 'Jumlah peserta minimal 1 orang').max(10000),
  purpose: z.string().trim().min(3, 'Keperluan peminjaman wajib diisi').max(200),
  description: z.string().trim().min(5, 'Deskripsi kegiatan wajib diisi').max(2000),
  status: z.enum(['MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN', 'SELESAI']).optional(),
  adminNote: z.string().trim().max(1000).nullable().optional(),
});

function generateBookingCode(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  const countRow = db.prepare('SELECT COUNT(*) as total FROM bookings').get() as { total: number };
  const seq = String(countRow.total + 1).padStart(4, '0');
  return `PINJ-${year}-${seq}-${suffix}`;
}

function validateBookingBusinessRules(params: {
  roomId: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
  participants: number;
  hasLetter: boolean;
  isAdminAction: boolean;
}): { ok: true; room: NonNullable<ReturnType<typeof getRoomById>> } | { ok: false; status: number; message: string } {
  const room = getRoomById(params.roomId);
  if (!room) {
    return { ok: false, status: 404, message: 'Data ruangan tidak ditemukan.' };
  }
  if (!params.isAdminAction && room.status !== 'TERSEDIA') {
    return {
      ok: false,
      status: 400,
      message: `Ruangan ${room.name} saat ini berstatus ${room.status === 'PEMELIHARAAN' ? 'Pemeliharaan' : 'Tidak Tersedia'} dan tidak dapat diajukan.`,
    };
  }
  if (params.startTime >= params.endTime) {
    return {
      ok: false,
      status: 400,
      message: 'Jam selesai harus lebih akhir daripada jam mulai.',
    };
  }

  const settings = getAppSettings();
  if (!params.isAdminAction) {
    if (params.startTime < settings.openHour || params.endTime > settings.closeHour) {
      return {
        ok: false,
        status: 400,
        message: `Jam peminjaman harus berada dalam jam operasional kampus (${settings.openHour} – ${settings.closeHour}).`,
      };
    }

    const todayStr = formatIsoDateLocal(new Date());
    if (params.bookingDate < todayStr) {
      return {
        ok: false,
        status: 400,
        message: 'Tanggal peminjaman tidak boleh di masa lalu.',
      };
    }

    if (params.participants > room.capacity) {
      return {
        ok: false,
        status: 400,
        message: `Jumlah peserta (${params.participants} orang) melebihi kapasitas maksimal ruangan (${room.capacity} orang).`,
      };
    }

    if (settings.requireLetterForLargeRoom && room.capacity >= settings.largeRoomThreshold && !params.hasLetter) {
      return {
        ok: false,
        status: 400,
        message: `Ruangan berkapasitas besar (≥ ${settings.largeRoomThreshold} orang) wajib melampirkan surat permohonan.`,
      };
    }
  }

  return { ok: true, room };
}

// ==================================================
// AUTH & PUBLIC ENDPOINTS
// ==================================================

app.get('/api/auth/status', (_req, res) => {
  try {
    const adminRow = db
      .prepare(`SELECT COUNT(*) as total FROM users WHERE role = 'ADMIN' AND is_active = 1`)
      .get() as { total: number };
    const settings = getAppSettings();
    const announcements = listPublishedAnnouncements().slice(0, 3);
    res.json({
      hasAdmin: adminRow.total > 0,
      hasEnvPasscode: Boolean(process.env.ADMIN_PASSCODE?.trim()),
      settings,
      announcements,
    });
  } catch (error) {
    console.error('Auth status error:', error);
    res.status(500).json({ error: 'Gagal memuat status sistem.' });
  }
});

app.post('/api/auth/bootstrap-admin', (req, res) => {
  const parsed = bootstrapAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data admin tidak valid.' });
    return;
  }

  try {
    const { fullName, email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase();

    const result = withImmediateTransaction(() => {
      const existingAdmins = db
        .prepare(`SELECT COUNT(*) as total FROM users WHERE role = 'ADMIN'`)
        .get() as { total: number };

      if (existingAdmins.total > 0) {
        return { conflict: true as const };
      }

      const existingEmail = db
        .prepare(`SELECT id FROM users WHERE LOWER(email) = LOWER(?)`)
        .get(normalizedEmail) as { id: number } | undefined;

      if (existingEmail) {
        return { emailTaken: true as const };
      }

      const passwordHash = hashPassword(password);
      const info = db
        .prepare(
          `INSERT INTO users (email, password_hash, role, full_name, is_active)
           VALUES (?, ?, 'ADMIN', ?, 1)`,
        )
        .run(normalizedEmail, passwordHash, fullName);

      const userId = Number(info.lastInsertRowid);
      recordActivityLog({
        userId,
        userName: fullName,
        userRole: 'ADMIN',
        action: 'BOOTSTRAP_ADMIN',
        entityType: 'USER',
        entityId: userId,
        details: `Aktivasi akun administrator pertama (${normalizedEmail})`,
      });

      return { userId };
    });

    if ('conflict' in result) {
      res.status(409).json({
        error: 'Akun administrator sudah aktif. Silakan masuk menggunakan form login.',
      });
      return;
    }
    if ('emailTaken' in result) {
      res.status(409).json({ error: 'Email tersebut sudah terdaftar di sistem.' });
      return;
    }

    const user = loadUserWithProfile(result.userId);
    const token = createAuthToken(result.userId, 'ADMIN');
    res.status(201).json({ token, user });
  } catch (error) {
    console.error('Bootstrap admin failed:', error);
    res.status(500).json({ error: 'Gagal mengaktifkan akun administrator.' });
  }
});

app.post('/api/auth/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data registrasi tidak valid.' });
    return;
  }

  const data = parsed.data;
  const normalizedEmail = data.email.toLowerCase();

  try {
    const out = withImmediateTransaction(() => {
      const existingEmail = db
        .prepare(`SELECT id, password_hash FROM users WHERE LOWER(email) = LOWER(?)`)
        .get(normalizedEmail) as { id: number; password_hash: string | null } | undefined;

      if (existingEmail) {
        return { error: 'Email sudah terdaftar. Silakan login atau gunakan email lain.' };
      }

      const existingNim = db
        .prepare(`SELECT id FROM students WHERE nim = ?`)
        .get(data.nim) as { id: number } | undefined;

      if (existingNim) {
        return { error: 'NIM sudah terdaftar dalam sistem. Hubungi admin jika Anda lupa akun.' };
      }

      const passwordHash = hashPassword(data.password);
      // Role dipaksa selalu MAHASISWA pada registrasi publik
      const userInfo = db
        .prepare(
          `INSERT INTO users (email, password_hash, role, full_name, is_active)
           VALUES (?, ?, 'MAHASISWA', ?, 1)`,
        )
        .run(normalizedEmail, passwordHash, data.fullName);

      const userId = Number(userInfo.lastInsertRowid);
      db.prepare(
        `INSERT INTO students (user_id, nim, fakultas, prodi, kelas, no_hp, angkatan)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(userId, data.nim, data.fakultas, data.prodi, data.kelas, data.noHp, data.angkatan);

      recordActivityLog({
        userId,
        userName: data.fullName,
        userRole: 'MAHASISWA',
        action: 'REGISTER_MAHASISWA',
        entityType: 'STUDENT',
        entityId: userId,
        details: `Registrasi akun mahasiswa baru NIM ${data.nim}`,
      });

      return { userId };
    });

    if ('error' in out) {
      res.status(409).json({ error: out.error });
      return;
    }

    const user = loadUserWithProfile(out.userId);
    const token = createAuthToken(out.userId, 'MAHASISWA');
    res.status(201).json({ token, user });
  } catch (error) {
    console.error('Register failed:', error);
    res.status(500).json({ error: 'Gagal mendaftarkan akun mahasiswa.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data login tidak valid.' });
    return;
  }

  const { identifier, password, roleHint } = parsed.data;
  const trimmedId = identifier.trim();

  try {
    // Cari user berdasarkan email ATAU NIM
    let userRow = db
      .prepare(
        `SELECT id, email, password_hash, role, full_name, is_active
         FROM users WHERE LOWER(email) = LOWER(?)`,
      )
      .get(trimmedId) as
      | {
          id: number;
          email: string;
          password_hash: string | null;
          role: 'ADMIN' | 'MAHASISWA';
          full_name: string;
          is_active: number;
        }
      | undefined;

    if (!userRow) {
      userRow = db
        .prepare(
          `SELECT u.id, u.email, u.password_hash, u.role, u.full_name, u.is_active
           FROM users u
           JOIN students s ON s.user_id = u.id
           WHERE s.nim = ?`,
        )
        .get(trimmedId) as typeof userRow;
    }

    if (!userRow) {
      res.status(401).json({ error: 'Email/NIM atau kata sandi salah.' });
      return;
    }

    if (roleHint && userRow.role !== roleHint) {
      res.status(403).json({
        error:
          roleHint === 'ADMIN'
            ? 'Akun ini terdaftar sebagai Mahasiswa, bukan Administrator.'
            : 'Akun ini terdaftar sebagai Administrator. Gunakan tab Login Admin.',
      });
      return;
    }

    if (userRow.is_active !== 1) {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan. Hubungi administrator kampus.' });
      return;
    }

    const passwordMatches =
      verifyPassword(password, userRow.password_hash) ||
      (userRow.role === 'ADMIN' && verifyEnvAdminPasscode(password));

    if (!passwordMatches) {
      res.status(401).json({ error: 'Email/NIM atau kata sandi salah.' });
      return;
    }

    const user = loadUserWithProfile(userRow.id);
    const token = createAuthToken(userRow.id, userRow.role);
    res.json({ token, user });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat proses login.' });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.authUser });
});

// ==================================================
// PROFILE (MAHASISWA & ADMIN)
// ==================================================

app.put('/api/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const profileSchema = z.object({
    fullName: z.string().trim().min(3).max(120),
    fakultas: z.string().trim().min(2).max(120).optional(),
    prodi: z.string().trim().min(2).max(120).optional(),
    kelas: z.string().trim().min(1).max(40).optional(),
    noHp: z.string().trim().min(8).max(25).optional(),
    angkatan: z.string().trim().max(10).optional(),
    currentPassword: z.string().optional(),
    newPassword: z.string().min(6, 'Kata sandi baru minimal 6 karakter').max(100).optional(),
  });

  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data profil tidak valid.' });
    return;
  }

  const data = parsed.data;
  try {
    if (data.newPassword) {
      const row = db
        .prepare('SELECT password_hash FROM users WHERE id = ?')
        .get(user.id) as { password_hash: string | null };
      if (!data.currentPassword || !verifyPassword(data.currentPassword, row?.password_hash)) {
        res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
        return;
      }
    }

    withImmediateTransaction(() => {
      if (data.newPassword) {
        const nextHash = hashPassword(data.newPassword);
        db.prepare(`UPDATE users SET full_name = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
          data.fullName,
          nextHash,
          user.id,
        );
      } else {
        db.prepare(`UPDATE users SET full_name = ?, updated_at = datetime('now') WHERE id = ?`).run(
          data.fullName,
          user.id,
        );
      }

      if (user.role === 'MAHASISWA') {
        db.prepare(
          `UPDATE students
           SET fakultas = COALESCE(?, fakultas),
               prodi = COALESCE(?, prodi),
               kelas = COALESCE(?, kelas),
               no_hp = COALESCE(?, no_hp),
               angkatan = COALESCE(?, angkatan),
               updated_at = datetime('now')
           WHERE user_id = ?`,
        ).run(
          data.fakultas ?? null,
          data.prodi ?? null,
          data.kelas ?? null,
          data.noHp ?? null,
          data.angkatan ?? null,
          user.id,
        );
      }
    });

    const updated = loadUserWithProfile(user.id);
    res.json({ user: updated });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Gagal memperbarui profil.' });
  }
});

// ==================================================
// SHARED AUTHENTICATED ROUTES (ROOMS, AVAILABILITY, CALENDAR, ANNOUNCEMENTS, NOTIFICATIONS)
// ==================================================

app.get('/api/settings/public', requireAuth, (_req, res) => {
  res.json({ settings: getAppSettings() });
});

app.get('/api/announcements', requireAuth, (req: AuthenticatedRequest, res) => {
  const isAdmin = req.authUser!.role === 'ADMIN';
  const rows = db
    .prepare(
      `SELECT a.*, u.full_name AS author_name
       FROM announcements a
       LEFT JOIN users u ON u.id = a.author_id
       ${isAdmin ? '' : 'WHERE a.is_published = 1'}
       ORDER BY a.created_at DESC`,
    )
    .all() as Array<Record<string, unknown>>;

  res.json({
    announcements: rows.map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      content: String(r.content),
      category: String(r.category),
      isPublished: Number(r.is_published) === 1,
      authorName: r.author_name ? String(r.author_name) : 'Administrator',
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
  });
});

app.get('/api/rooms', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const category = typeof req.query.category === 'string' ? req.query.category : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const rooms = listAllRooms({ search, category, status });
  res.json({ rooms });
});

app.get('/api/rooms/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID ruangan tidak valid.' });
    return;
  }
  const room = getRoomById(id);
  if (!room) {
    res.status(404).json({ error: 'Ruangan tidak ditemukan.' });
    return;
  }
  res.json({ room });
});

app.get('/api/facilities', requireAuth, (_req, res) => {
  const facilities = db
    .prepare('SELECT id, name, category, unit, description FROM facilities ORDER BY category ASC, name ASC')
    .all();
  res.json({ facilities });
});

app.get('/api/availability', requireAuth, (req, res) => {
  const roomId = Number(req.query.roomId);
  const date = typeof req.query.date === 'string' ? req.query.date : '';
  const startTime = typeof req.query.startTime === 'string' ? req.query.startTime : undefined;
  const endTime = typeof req.query.endTime === 'string' ? req.query.endTime : undefined;
  const excludeBookingId =
    typeof req.query.excludeBookingId === 'string' && req.query.excludeBookingId
      ? Number(req.query.excludeBookingId)
      : undefined;

  if (!Number.isInteger(roomId) || roomId <= 0) {
    res.status(400).json({ error: 'Parameter ruangan tidak valid.' });
    return;
  }
  if (!dateRegex.test(date)) {
    res.status(400).json({ error: 'Parameter tanggal tidak valid (YYYY-MM-DD).' });
    return;
  }
  if (startTime && !timeRegex.test(startTime)) {
    res.status(400).json({ error: 'Format jam mulai tidak valid.' });
    return;
  }
  if (endTime && !timeRegex.test(endTime)) {
    res.status(400).json({ error: 'Format jam selesai tidak valid.' });
    return;
  }

  const availability = getRoomAvailability(roomId, date, startTime, endTime, excludeBookingId);
  if (!availability) {
    res.status(404).json({ error: 'Ruangan tidak ditemukan.' });
    return;
  }
  res.json(availability);
});

app.get('/api/calendar', requireAuth, (req: AuthenticatedRequest, res) => {
  const month = typeof req.query.month === 'string' ? req.query.month : formatIsoDateLocal(new Date()).slice(0, 7);
  const roomId = typeof req.query.roomId === 'string' && req.query.roomId !== 'ALL' ? Number(req.query.roomId) : null;
  const isAdmin = req.authUser!.role === 'ADMIN';

  if (!/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: 'Format bulan harus YYYY-MM.' });
    return;
  }

  const rows = db
    .prepare(
      `${BOOKING_SELECT_BASE}
       WHERE substr(b.booking_date, 1, 7) = ?
         AND (? IS NULL OR b.room_id = ?)
         AND (${isAdmin ? "b.status IN ('MENUNGGU','DISETUJUI','SELESAI')" : "b.status IN ('DISETUJUI','SELESAI')"})
       ORDER BY b.booking_date ASC, b.start_time ASC`,
    )
    .all(month, roomId, roomId) as Array<Record<string, unknown>>;

  const bookings = rows.map((r) => {
    const mapped = mapBookingRow(r);
    if (!isAdmin && mapped.studentUserId !== req.authUser!.id) {
      // Lindungi data pribadi mahasiswa lain (nomor HP & email disembunyikan dari sesama mahasiswa)
      return {
        ...mapped,
        borrowerPhone: '-',
        borrowerEmail: '-',
      };
    }
    return mapped;
  });

  res.json({ bookings });
});

app.get('/api/files/:filename', requireAuth, (req: AuthenticatedRequest, res) => {
  const rawName = path.basename(String(req.params.filename ?? ''));
  if (!rawName) {
    res.status(400).json({ error: 'Nama berkas tidak valid.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, rawName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Berkas tidak ditemukan.' });
    return;
  }

  // Untuk file surat permohonan, pastikan hanya admin atau pemilik pengajuan yang boleh mengunduh
  const bookingRow = db
    .prepare('SELECT student_user_id, letter_original_name FROM bookings WHERE letter_file_path = ?')
    .get(rawName) as { student_user_id: number | null; letter_original_name: string | null } | undefined;

  if (bookingRow && req.authUser!.role !== 'ADMIN' && bookingRow.student_user_id !== req.authUser!.id) {
    res.status(403).json({ error: 'Anda tidak memiliki izin mengakses dokumen ini.' });
    return;
  }

  res.download(resolved, bookingRow?.letter_original_name ?? rawName);
});

app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const rows =
    user.role === 'ADMIN'
      ? (db
          .prepare(
            `SELECT * FROM notifications
             WHERE target_role = 'ADMIN' OR user_id = ?
             ORDER BY created_at DESC LIMIT 60`,
          )
          .all(user.id) as Array<Record<string, unknown>>)
      : (db
          .prepare(
            `SELECT * FROM notifications
             WHERE user_id = ?
             ORDER BY created_at DESC LIMIT 60`,
          )
          .all(user.id) as Array<Record<string, unknown>>);

  res.json({
    notifications: rows.map((r) => ({
      id: Number(r.id),
      userId: r.user_id !== null ? Number(r.user_id) : null,
      targetRole: r.target_role ? String(r.target_role) : null,
      title: String(r.title),
      message: String(r.message),
      type: String(r.type),
      relatedBookingId: r.related_booking_id !== null ? Number(r.related_booking_id) : null,
      isRead: Number(r.is_read) === 1,
      createdAt: String(r.created_at),
    })),
  });
});

app.patch('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const user = req.authUser!;
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID notifikasi tidak valid.' });
    return;
  }
  const notif = db.prepare('SELECT id, user_id, target_role FROM notifications WHERE id = ?').get(id) as
    | { id: number; user_id: number | null; target_role: string | null }
    | undefined;
  if (!notif) {
    res.status(404).json({ error: 'Notifikasi tidak ditemukan.' });
    return;
  }
  if (user.role !== 'ADMIN' && notif.user_id !== user.id) {
    res.status(403).json({ error: 'Tidak memiliki akses ke notifikasi ini.' });
    return;
  }
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  if (user.role === 'ADMIN') {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE target_role = 'ADMIN' OR user_id = ?`).run(user.id);
  } else {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(user.id);
  }
  res.json({ ok: true });
});

// ==================================================
// MAHASISWA ROUTES
// ==================================================

app.get('/api/student/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  try {
    const rows = db
      .prepare(`${BOOKING_SELECT_BASE} WHERE b.student_user_id = ? ORDER BY b.created_at DESC`)
      .all(user.id) as Array<Record<string, unknown>>;

    const bookings = rows.map(mapBookingRow);
    const availableRoomsRow = db
      .prepare(`SELECT COUNT(*) as total FROM rooms WHERE status = 'TERSEDIA'`)
      .get() as { total: number };

    res.json({
      totalMyBookings: bookings.length,
      pendingCount: bookings.filter((b) => b.status === 'MENUNGGU').length,
      approvedCount: bookings.filter((b) => b.status === 'DISETUJUI').length,
      rejectedCount: bookings.filter((b) => b.status === 'DITOLAK').length,
      completedCount: bookings.filter((b) => b.status === 'SELESAI').length,
      availableRoomsCount: availableRoomsRow.total,
      recentMyBookings: bookings.slice(0, 6),
      announcements: listPublishedAnnouncements().slice(0, 4),
    });
  } catch (error) {
    console.error('Student dashboard error:', error);
    res.status(500).json({ error: 'Gagal memuat dashboard mahasiswa.' });
  }
});

app.get('/api/bookings/mine', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
  const rows = db
    .prepare(
      `${BOOKING_SELECT_BASE}
       WHERE b.student_user_id = ?
         AND (? = 'ALL' OR b.status = ?)
       ORDER BY b.booking_date DESC, b.start_time DESC, b.id DESC`,
    )
    .all(user.id, status, status) as Array<Record<string, unknown>>;

  res.json({ bookings: rows.map(mapBookingRow) });
});

app.post('/api/bookings', requireAuth, uploadLetter.single('letterFile'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const parsed = bookingPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    if (req.file) fs.unlink(req.file.path, () => undefined);
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pengajuan tidak lengkap.' });
    return;
  }

  const data = parsed.data;
  const isAdmin = user.role === 'ADMIN';
  const targetStatus: BookingStatus = isAdmin && data.status ? data.status : 'MENUNGGU';
  const hasLetter = Boolean(req.file);

  const check = validateBookingBusinessRules({
    roomId: data.roomId,
    bookingDate: data.bookingDate,
    startTime: data.startTime,
    endTime: data.endTime,
    participants: data.participants,
    hasLetter,
    isAdminAction: isAdmin,
  });

  if (!check.ok) {
    if (req.file) fs.unlink(req.file.path, () => undefined);
    res.status(check.status).json({ error: check.message });
    return;
  }

  try {
    const txResult = withImmediateTransaction(() => {
      const conflicts = findApprovedConflicts(
        data.roomId,
        data.bookingDate,
        data.startTime,
        data.endTime,
      );

      if (conflicts.length > 0) {
        return { conflict: conflicts[0] };
      }

      const bookingCode = generateBookingCode();
      const letterPath = req.file ? path.basename(req.file.path) : null;
      const letterOriginal = req.file ? req.file.originalname : null;

      const insertRes = db
        .prepare(
          `INSERT INTO bookings (
            booking_code, room_id, student_user_id,
            borrower_name, borrower_nim, borrower_fakultas, borrower_prodi, borrower_kelas, borrower_phone, borrower_email,
            booking_date, start_time, end_time, participants, purpose, description,
            letter_file_path, letter_original_name, status, admin_note, processed_by, processed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          bookingCode,
          data.roomId,
          isAdmin ? null : user.id,
          data.borrowerName,
          data.borrowerNim,
          data.borrowerFakultas,
          data.borrowerProdi,
          data.borrowerKelas,
          data.borrowerPhone,
          data.borrowerEmail,
          data.bookingDate,
          data.startTime,
          data.endTime,
          data.participants,
          data.purpose,
          data.description,
          letterPath,
          letterOriginal,
          targetStatus,
          isAdmin ? (data.adminNote ?? null) : null,
          isAdmin && targetStatus !== 'MENUNGGU' ? user.id : null,
          isAdmin && targetStatus !== 'MENUNGGU' ? new Date().toISOString() : null,
        );

      const newId = Number(insertRes.lastInsertRowid);

      if (!isAdmin) {
        createNotification({
          userId: user.id,
          targetRole: 'MAHASISWA',
          title: 'Pengajuan Peminjaman Terkirim',
          message: `Pengajuan ${bookingCode} untuk ${check.room.name} pada ${data.bookingDate} (${data.startTime}–${data.endTime}) berhasil dikirim dan menunggu persetujuan admin.`,
          type: 'INFO',
          relatedBookingId: newId,
        });
        createNotification({
          userId: null,
          targetRole: 'ADMIN',
          title: 'Pengajuan Peminjaman Baru',
          message: `${data.borrowerName} (${data.borrowerNim}) mengajukan peminjaman ${check.room.name} pada ${data.bookingDate} pukul ${data.startTime}–${data.endTime}.`,
          type: 'INFO',
          relatedBookingId: newId,
        });
      }

      recordActivityLog({
        userId: user.id,
        userName: user.fullName,
        userRole: user.role,
        action: 'CREATE_BOOKING',
        entityType: 'BOOKING',
        entityId: newId,
        details: `${bookingCode} - ${check.room.name} (${data.bookingDate} ${data.startTime}-${data.endTime})`,
      });

      const createdRow = db
        .prepare(`${BOOKING_SELECT_BASE} WHERE b.id = ?`)
        .get(newId) as Record<string, unknown>;
      return { booking: mapBookingRow(createdRow) };
    });

    if ('conflict' in txResult && txResult.conflict) {
      if (req.file) fs.unlink(req.file.path, () => undefined);
      res.status(409).json({
        error: `Jadwal bentrok! Ruangan sudah disetujui untuk "${txResult.conflict.purpose}" pada pukul ${txResult.conflict.startTime}–${txResult.conflict.endTime}.`,
      });
      return;
    }

    res.status(201).json({ booking: txResult.booking });
  } catch (error) {
    if (req.file) fs.unlink(req.file.path, () => undefined);
    console.error('Create booking failed:', error);
    res.status(500).json({ error: 'Gagal menyimpan pengajuan peminjaman.' });
  }
});

app.put('/api/bookings/:id', requireAuth, uploadLetter.single('letterFile'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const bookingId = Number(req.params.id);
  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    if (req.file) fs.unlink(req.file.path, () => undefined);
    res.status(400).json({ error: 'ID pengajuan tidak valid.' });
    return;
  }

  const parsed = bookingPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    if (req.file) fs.unlink(req.file.path, () => undefined);
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pengajuan tidak valid.' });
    return;
  }

  const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    if (req.file) fs.unlink(req.file.path, () => undefined);
    res.status(404).json({ error: 'Pengajuan peminjaman tidak ditemukan.' });
    return;
  }

  const isAdmin = user.role === 'ADMIN';
  if (!isAdmin) {
    if (Number(existing.student_user_id) !== user.id) {
      if (req.file) fs.unlink(req.file.path, () => undefined);
      res.status(403).json({ error: 'Anda tidak berhak mengubah pengajuan mahasiswa lain.' });
      return;
    }
    if (String(existing.status) !== 'MENUNGGU') {
      if (req.file) fs.unlink(req.file.path, () => undefined);
      res.status(400).json({
        error: 'Pengajuan yang sudah diproses admin tidak dapat diubah lagi oleh mahasiswa.',
      });
      return;
    }
  }

  const data = parsed.data;
  const nextStatus: BookingStatus = isAdmin && data.status ? data.status : (String(existing.status) as BookingStatus);
  const hasLetter = Boolean(req.file || existing.letter_file_path);

  const check = validateBookingBusinessRules({
    roomId: data.roomId,
    bookingDate: data.bookingDate,
    startTime: data.startTime,
    endTime: data.endTime,
    participants: data.participants,
    hasLetter,
    isAdminAction: isAdmin,
  });

  if (!check.ok) {
    if (req.file) fs.unlink(req.file.path, () => undefined);
    res.status(check.status).json({ error: check.message });
    return;
  }

  try {
    const txResult = withImmediateTransaction(() => {
      if (nextStatus === 'DISETUJUI' || !isAdmin) {
        const conflicts = findApprovedConflicts(
          data.roomId,
          data.bookingDate,
          data.startTime,
          data.endTime,
          bookingId,
        );
        if (conflicts.length > 0) {
          return { conflict: conflicts[0] };
        }
      }

      const letterPath = req.file ? path.basename(req.file.path) : (existing.letter_file_path as string | null);
      const letterOriginal = req.file ? req.file.originalname : (existing.letter_original_name as string | null);

      db.prepare(
        `UPDATE bookings SET
           room_id = ?,
           borrower_name = ?,
           borrower_nim = ?,
           borrower_fakultas = ?,
           borrower_prodi = ?,
           borrower_kelas = ?,
           borrower_phone = ?,
           borrower_email = ?,
           booking_date = ?,
           start_time = ?,
           end_time = ?,
           participants = ?,
           purpose = ?,
           description = ?,
           letter_file_path = ?,
           letter_original_name = ?,
           status = ?,
           admin_note = ?,
           processed_by = ?,
           processed_at = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
      ).run(
        data.roomId,
        data.borrowerName,
        data.borrowerNim,
        data.borrowerFakultas,
        data.borrowerProdi,
        data.borrowerKelas,
        data.borrowerPhone,
        data.borrowerEmail,
        data.bookingDate,
        data.startTime,
        data.endTime,
        data.participants,
        data.purpose,
        data.description,
        letterPath,
        letterOriginal,
        nextStatus,
        isAdmin ? (data.adminNote !== undefined ? data.adminNote : (existing.admin_note as string | null)) : (existing.admin_note as string | null),
        isAdmin ? user.id : (existing.processed_by as number | null),
        isAdmin && nextStatus !== 'MENUNGGU' ? new Date().toISOString() : (existing.processed_at as string | null),
        bookingId,
      );

      if (!isAdmin) {
        createNotification({
          userId: null,
          targetRole: 'ADMIN',
          title: 'Perubahan Pengajuan Mahasiswa',
          message: `${data.borrowerName} memperbarui data pengajuan ${String(existing.booking_code)} (${check.room.name}, ${data.bookingDate}).`,
          type: 'INFO',
          relatedBookingId: bookingId,
        });
      } else if (existing.student_user_id) {
        createNotification({
          userId: Number(existing.student_user_id),
          targetRole: 'MAHASISWA',
          title: 'Informasi Peminjaman Diperbarui Admin',
          message: `Pengajuan ${String(existing.booking_code)} (${check.room.name}) telah diperbarui oleh admin. Status saat ini: ${BOOKING_STATUS_LABEL[nextStatus]}.`,
          type: nextStatus === 'DISETUJUI' ? 'SUCCESS' : nextStatus === 'DITOLAK' ? 'ERROR' : 'INFO',
          relatedBookingId: bookingId,
        });
      }

      recordActivityLog({
        userId: user.id,
        userName: user.fullName,
        userRole: user.role,
        action: 'UPDATE_BOOKING',
        entityType: 'BOOKING',
        entityId: bookingId,
        details: `Memperbarui pengajuan ${String(existing.booking_code)} (status: ${nextStatus})`,
      });

      const updatedRow = db
        .prepare(`${BOOKING_SELECT_BASE} WHERE b.id = ?`)
        .get(bookingId) as Record<string, unknown>;
      return { booking: mapBookingRow(updatedRow) };
    });

    if ('conflict' in txResult && txResult.conflict) {
      if (req.file) fs.unlink(req.file.path, () => undefined);
      res.status(409).json({
        error: `Jadwal bentrok dengan peminjaman yang telah disetujui (${txResult.conflict.startTime}–${txResult.conflict.endTime}).`,
      });
      return;
    }

    res.json({ booking: txResult.booking });
  } catch (error) {
    if (req.file) fs.unlink(req.file.path, () => undefined);
    console.error('Update booking failed:', error);
    res.status(500).json({ error: 'Gagal memperbarui pengajuan peminjaman.' });
  }
});

app.post('/api/bookings/:id/cancel', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const bookingId = Number(req.params.id);
  if (!Number.isInteger(bookingId) || bookingId <= 0) {
    res.status(400).json({ error: 'ID pengajuan tidak valid.' });
    return;
  }

  const existing = db.prepare(`${BOOKING_SELECT_BASE} WHERE b.id = ?`).get(bookingId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Pengajuan tidak ditemukan.' });
    return;
  }

  if (user.role !== 'ADMIN' && Number(existing.student_user_id) !== user.id) {
    res.status(403).json({ error: 'Anda tidak berhak membatalkan pengajuan milik mahasiswa lain.' });
    return;
  }

  const currentStatus = String(existing.status) as BookingStatus;
  const settings = getAppSettings();

  if (user.role !== 'ADMIN') {
    const canCancelPending = currentStatus === 'MENUNGGU';
    const canCancelApproved =
      currentStatus === 'DISETUJUI' &&
      settings.allowStudentCancelApproved &&
      String(existing.booking_date) >= formatIsoDateLocal(new Date());

    if (!canCancelPending && !canCancelApproved) {
      res.status(400).json({
        error: 'Pengajuan dengan status ini tidak memenuhi syarat pembatalan.',
      });
      return;
    }
  }

  withImmediateTransaction(() => {
    db.prepare(
      `UPDATE bookings SET status = 'DIBATALKAN', updated_at = datetime('now') WHERE id = ?`,
    ).run(bookingId);

    if (user.role !== 'ADMIN') {
      createNotification({
        userId: user.id,
        targetRole: 'MAHASISWA',
        title: 'Pengajuan Dibatalkan',
        message: `Pengajuan ${String(existing.booking_code)} untuk ${String(existing.room_name)} telah Anda batalkan.`,
        type: 'WARNING',
        relatedBookingId: bookingId,
      });
      createNotification({
        userId: null,
        targetRole: 'ADMIN',
        title: 'Pembatalan Pengajuan Mahasiswa',
        message: `${String(existing.borrower_name)} membatalkan pengajuan ${String(existing.booking_code)} (${String(existing.room_name)}, ${String(existing.booking_date)}).`,
        type: 'WARNING',
        relatedBookingId: bookingId,
      });
    }

    recordActivityLog({
      userId: user.id,
      userName: user.fullName,
      userRole: user.role,
      action: 'CANCEL_BOOKING',
      entityType: 'BOOKING',
      entityId: bookingId,
      details: `Membatalkan pengajuan ${String(existing.booking_code)}`,
    });
  });

  const updated = db.prepare(`${BOOKING_SELECT_BASE} WHERE b.id = ?`).get(bookingId) as Record<string, unknown>;
  res.json({ booking: mapBookingRow(updated) });
});

// ==================================================
// ADMIN-ONLY ROUTES (DILINDUNGI requireAuth + requireAdmin)
// ==================================================

app.get('/api/admin/dashboard', requireAuth, requireAdmin, (_req, res) => {
  try {
    const now = new Date();
    const todayStr = formatIsoDateLocal(now);
    const currentHm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const totalStudents = (
      db.prepare(`SELECT COUNT(*) as total FROM students`).get() as { total: number }
    ).total;
    const totalRooms = (
      db.prepare(`SELECT COUNT(*) as total FROM rooms`).get() as { total: number }
    ).total;
    const totalBookings = (
      db.prepare(`SELECT COUNT(*) as total FROM bookings`).get() as { total: number }
    ).total;
    const pendingCount = (
      db.prepare(`SELECT COUNT(*) as total FROM bookings WHERE status = 'MENUNGGU'`).get() as { total: number }
    ).total;
    const approvedCount = (
      db.prepare(`SELECT COUNT(*) as total FROM bookings WHERE status = 'DISETUJUI'`).get() as { total: number }
    ).total;
    const rejectedCount = (
      db.prepare(`SELECT COUNT(*) as total FROM bookings WHERE status = 'DITOLAK'`).get() as { total: number }
    ).total;
    const ongoingCount = (
      db
        .prepare(
          `SELECT COUNT(*) as total FROM bookings
           WHERE booking_date = ? AND status = 'DISETUJUI' AND start_time <= ? AND end_time >= ?`,
        )
        .get(todayStr, currentHm, currentHm) as { total: number }
    ).total;

    const todayRows = db
      .prepare(
        `${BOOKING_SELECT_BASE}
         WHERE b.booking_date = ? AND b.status IN ('DISETUJUI', 'MENUNGGU', 'SELESAI')
         ORDER BY b.start_time ASC`,
      )
      .all(todayStr) as Array<Record<string, unknown>>;

    const recentRows = db
      .prepare(`${BOOKING_SELECT_BASE} ORDER BY b.created_at DESC, b.id DESC LIMIT 8`)
      .all() as Array<Record<string, unknown>>;

    // Statistik 6 bulan terakhir
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const monthlyStats: Array<{
      month: string;
      label: string;
      total: number;
      approved: number;
      pending: number;
      rejected: number;
    }> = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
      const agg = db
        .prepare(
          `SELECT
             COUNT(*) as total,
             SUM(CASE WHEN status IN ('DISETUJUI', 'SELESAI') THEN 1 ELSE 0 END) as approved,
             SUM(CASE WHEN status = 'MENUNGGU' THEN 1 ELSE 0 END) as pending,
             SUM(CASE WHEN status = 'DITOLAK' THEN 1 ELSE 0 END) as rejected
           FROM bookings
           WHERE substr(booking_date, 1, 7) = ?`,
        )
        .get(ym) as {
        total: number;
        approved: number | null;
        pending: number | null;
        rejected: number | null;
      };

      monthlyStats.push({
        month: ym,
        label,
        total: agg.total ?? 0,
        approved: agg.approved ?? 0,
        pending: agg.pending ?? 0,
        rejected: agg.rejected ?? 0,
      });
    }

    res.json({
      totalStudents,
      totalRooms,
      totalBookings,
      pendingCount,
      approvedCount,
      rejectedCount,
      ongoingCount,
      todaySchedules: todayRows.map(mapBookingRow),
      recentBookings: recentRows.map(mapBookingRow),
      monthlyStats,
    });
  } catch (error) {
    console.error('Admin dashboard error:', error);
    res.status(500).json({ error: 'Gagal memuat data dashboard admin.' });
  }
});

// ADMIN ROOMS & FACILITIES
app.post(
  '/api/admin/upload-room-image',
  requireAuth,
  requireAdmin,
  uploadRoomImage.single('image'),
  (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'File gambar ruangan tidak ditemukan.' });
      return;
    }
    const filename = path.basename(req.file.path);
    res.status(201).json({ imageUrl: `/api/room-images/${filename}` });
  },
);

app.get('/api/room-images/:filename', (req, res) => {
  const rawName = path.basename(String(req.params.filename ?? ''));
  const resolved = path.resolve(UPLOADS_DIR, rawName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).end();
    return;
  }
  const ext = path.extname(rawName).toLowerCase();
  if (!ALLOWED_IMG_EXT.has(ext)) {
    res.status(403).end();
    return;
  }
  res.sendFile(resolved);
});

app.post('/api/admin/rooms', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = roomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data ruangan tidak valid.' });
    return;
  }

  const data = parsed.data;
  try {
    const roomId = withImmediateTransaction(() => {
      const existing = db.prepare('SELECT id FROM rooms WHERE LOWER(code) = LOWER(?)').get(data.code);
      if (existing) {
        throw new Error('DUPLICATE_CODE');
      }
      const info = db
        .prepare(
          `INSERT INTO rooms (code, name, category, building, floor, capacity, image_url, description, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          data.code.toUpperCase(),
          data.name,
          data.category,
          data.building,
          data.floor,
          data.capacity,
          data.imageUrl,
          data.description,
          data.status,
        );
      const id = Number(info.lastInsertRowid);
      const insertRf = db.prepare(
        `INSERT INTO room_facilities (room_id, facility_id, quantity, condition_note) VALUES (?, ?, ?, ?)`,
      );
      for (const f of data.facilities) {
        insertRf.run(id, f.facilityId, f.quantity, f.conditionNote);
      }

      recordActivityLog({
        userId: req.authUser!.id,
        userName: req.authUser!.fullName,
        userRole: 'ADMIN',
        action: 'CREATE_ROOM',
        entityType: 'ROOM',
        entityId: id,
        details: `Menambahkan ruangan ${data.code.toUpperCase()} - ${data.name}`,
      });
      return id;
    });

    res.status(201).json({ room: getRoomById(roomId) });
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_CODE') {
      res.status(409).json({ error: 'Kode ruangan sudah digunakan.' });
      return;
    }
    console.error('Create room error:', error);
    res.status(500).json({ error: 'Gagal menambahkan data ruangan.' });
  }
});

app.put('/api/admin/rooms/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID ruangan tidak valid.' });
    return;
  }
  const parsed = roomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data ruangan tidak valid.' });
    return;
  }

  const data = parsed.data;
  try {
    withImmediateTransaction(() => {
      const existing = db.prepare('SELECT id FROM rooms WHERE id = ?').get(id);
      if (!existing) throw new Error('NOT_FOUND');

      const dup = db
        .prepare('SELECT id FROM rooms WHERE LOWER(code) = LOWER(?) AND id != ?')
        .get(data.code, id);
      if (dup) throw new Error('DUPLICATE_CODE');

      db.prepare(
        `UPDATE rooms SET
           code = ?, name = ?, category = ?, building = ?, floor = ?,
           capacity = ?, image_url = ?, description = ?, status = ?, updated_at = datetime('now')
         WHERE id = ?`,
      ).run(
        data.code.toUpperCase(),
        data.name,
        data.category,
        data.building,
        data.floor,
        data.capacity,
        data.imageUrl,
        data.description,
        data.status,
        id,
      );

      db.prepare('DELETE FROM room_facilities WHERE room_id = ?').run(id);
      const insertRf = db.prepare(
        `INSERT INTO room_facilities (room_id, facility_id, quantity, condition_note) VALUES (?, ?, ?, ?)`,
      );
      for (const f of data.facilities) {
        insertRf.run(id, f.facilityId, f.quantity, f.conditionNote);
      }

      recordActivityLog({
        userId: req.authUser!.id,
        userName: req.authUser!.fullName,
        userRole: 'ADMIN',
        action: 'UPDATE_ROOM',
        entityType: 'ROOM',
        entityId: id,
        details: `Mengubah data ruangan ${data.code.toUpperCase()} - ${data.name}`,
      });
    });

    res.json({ room: getRoomById(id) });
  } catch (error) {
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Ruangan tidak ditemukan.' });
      return;
    }
    if (error instanceof Error && error.message === 'DUPLICATE_CODE') {
      res.status(409).json({ error: 'Kode ruangan sudah dipakai ruangan lain.' });
      return;
    }
    console.error('Update room error:', error);
    res.status(500).json({ error: 'Gagal memperbarui data ruangan.' });
  }
});

app.delete('/api/admin/rooms/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const existing = getRoomById(id);
  if (!existing) {
    res.status(404).json({ error: 'Ruangan tidak ditemukan.' });
    return;
  }

  withImmediateTransaction(() => {
    db.prepare('DELETE FROM rooms WHERE id = ?').run(id);
    recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'DELETE_ROOM',
      entityType: 'ROOM',
      entityId: id,
      details: `Menghapus ruangan ${existing.code} - ${existing.name}`,
    });
  });

  res.json({ ok: true });
});

app.post('/api/admin/facilities', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = facilitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data fasilitas tidak valid.' });
    return;
  }
  const data = parsed.data;
  try {
    const info = db
      .prepare('INSERT INTO facilities (name, category, unit, description) VALUES (?, ?, ?, ?)')
      .run(data.name, data.category, data.unit, data.description);
    const id = Number(info.lastInsertRowid);
    recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'CREATE_FACILITY',
      entityType: 'FACILITY',
      entityId: id,
      details: `Menambah fasilitas kampus: ${data.name}`,
    });
    res.status(201).json({ facility: { id, ...data } });
  } catch {
    res.status(409).json({ error: 'Nama fasilitas sudah ada.' });
  }
});

app.put('/api/admin/facilities/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const parsed = facilitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data fasilitas tidak valid.' });
    return;
  }
  const data = parsed.data;
  try {
    const result = db
      .prepare('UPDATE facilities SET name = ?, category = ?, unit = ?, description = ? WHERE id = ?')
      .run(data.name, data.category, data.unit, data.description, id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Fasilitas tidak ditemukan.' });
      return;
    }
    recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'UPDATE_FACILITY',
      entityType: 'FACILITY',
      entityId: id,
      details: `Memperbarui fasilitas kampus: ${data.name}`,
    });
    res.json({ facility: { id, ...data } });
  } catch {
    res.status(409).json({ error: 'Nama fasilitas sudah digunakan.' });
  }
});

app.delete('/api/admin/facilities/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT name FROM facilities WHERE id = ?').get(id) as { name: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Fasilitas tidak ditemukan.' });
    return;
  }
  db.prepare('DELETE FROM facilities WHERE id = ?').run(id);
  recordActivityLog({
    userId: req.authUser!.id,
    userName: req.authUser!.fullName,
    userRole: 'ADMIN',
    action: 'DELETE_FACILITY',
    entityType: 'FACILITY',
    entityId: id,
    details: `Menghapus fasilitas kampus: ${existing.name}`,
  });
  res.json({ ok: true });
});

// ADMIN BOOKINGS MANAGEMENT
app.get('/api/admin/bookings', requireAuth, requireAdmin, (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
  const roomId = typeof req.query.roomId === 'string' && req.query.roomId !== 'ALL' ? Number(req.query.roomId) : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const date = typeof req.query.date === 'string' ? req.query.date : '';

  const rows = db
    .prepare(
      `${BOOKING_SELECT_BASE}
       WHERE (? = 'ALL' OR b.status = ?)
         AND (? IS NULL OR b.room_id = ?)
         AND (? = '' OR b.booking_date = ?)
       ORDER BY b.booking_date DESC, b.start_time ASC, b.id DESC`,
    )
    .all(status, status, roomId, roomId, date, date) as Array<Record<string, unknown>>;

  const mapped = rows.map(mapBookingRow).filter((b) => {
    if (!search) return true;
    const hay = `${b.bookingCode} ${b.borrowerName} ${b.borrowerNim} ${b.roomName ?? ''} ${b.purpose} ${b.borrowerProdi}`.toLowerCase();
    return hay.includes(search);
  });

  res.json({ bookings: mapped });
});

app.patch('/api/admin/bookings/:id/status', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const bookingId = Number(req.params.id);
  const statusSchema = z.object({
    status: z.enum(['MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN', 'SELESAI']),
    adminNote: z.string().trim().max(1000).nullable().optional(),
  });
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Status peminjaman tidak valid.' });
    return;
  }

  const existing = db.prepare(`${BOOKING_SELECT_BASE} WHERE b.id = ?`).get(bookingId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Data pengajuan tidak ditemukan.' });
    return;
  }

  const { status, adminNote } = parsed.data;
  if (status === 'DITOLAK' && (!adminNote || adminNote.trim().length < 3)) {
    res.status(400).json({ error: 'Harap cantumkan alasan penolakan minimal 3 karakter.' });
    return;
  }

  try {
    const txRes = withImmediateTransaction(() => {
      if (status === 'DISETUJUI') {
        const conflicts = findApprovedConflicts(
          Number(existing.room_id),
          String(existing.booking_date),
          String(existing.start_time),
          String(existing.end_time),
          bookingId,
        );
        if (conflicts.length > 0) {
          return { conflict: conflicts[0] };
        }
      }

      db.prepare(
        `UPDATE bookings SET
           status = ?,
           admin_note = ?,
           processed_by = ?,
           processed_at = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
      ).run(
        status,
        adminNote !== undefined ? adminNote : (existing.admin_note as string | null),
        req.authUser!.id,
        new Date().toISOString(),
        bookingId,
      );

      if (existing.student_user_id) {
        const titleMap: Record<BookingStatus, string> = {
          MENUNGGU: 'Status Peminjaman Menunggu Verifikasi',
          DISETUJUI: 'Pengajuan Peminjaman Disetujui',
          DITOLAK: 'Pengajuan Peminjaman Ditolak',
          DIBATALKAN: 'Peminjaman Dibatalkan Admin',
          SELESAI: 'Peminjaman Telah Selesai',
        };
        const typeMap: Record<BookingStatus, 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR'> = {
          MENUNGGU: 'INFO',
          DISETUJUI: 'SUCCESS',
          DITOLAK: 'ERROR',
          DIBATALKAN: 'WARNING',
          SELESAI: 'SUCCESS',
        };
        createNotification({
          userId: Number(existing.student_user_id),
          targetRole: 'MAHASISWA',
          title: titleMap[status],
          message: `Pengajuan ${String(existing.booking_code)} (${String(existing.room_name)}, ${String(existing.booking_date)} ${String(existing.start_time)}–${String(existing.end_time)}) kini berstatus ${BOOKING_STATUS_LABEL[status]}.${adminNote ? ` Catatan: ${adminNote}` : ''}`,
          type: typeMap[status],
          relatedBookingId: bookingId,
        });
      }

      recordActivityLog({
        userId: req.authUser!.id,
        userName: req.authUser!.fullName,
        userRole: 'ADMIN',
        action: `STATUS_${status}`,
        entityType: 'BOOKING',
        entityId: bookingId,
        details: `Mengubah status ${String(existing.booking_code)} menjadi ${BOOKING_STATUS_LABEL[status]}`,
      });

      const updatedRow = db.prepare(`${BOOKING_SELECT_BASE} WHERE b.id = ?`).get(bookingId) as Record<string, unknown>;
      return { booking: mapBookingRow(updatedRow) };
    });

    if ('conflict' in txRes && txRes.conflict) {
      res.status(409).json({
        error: `Tidak dapat menyetujui! Bentrok dengan pengajuan ${txRes.conflict.bookingCode} (${txRes.conflict.startTime}–${txRes.conflict.endTime}).`,
      });
      return;
    }

    res.json({ booking: txRes.booking });
  } catch (error) {
    console.error('Status update error:', error);
    res.status(500).json({ error: 'Gagal mengubah status pengajuan.' });
  }
});

app.delete('/api/admin/bookings/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const bookingId = Number(req.params.id);
  const existing = db.prepare('SELECT id, booking_code, letter_file_path FROM bookings WHERE id = ?').get(bookingId) as
    | { id: number; booking_code: string; letter_file_path: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Data peminjaman tidak ditemukan.' });
    return;
  }

  withImmediateTransaction(() => {
    db.prepare('DELETE FROM bookings WHERE id = ?').run(bookingId);
    recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'DELETE_BOOKING',
      entityType: 'BOOKING',
      entityId: bookingId,
      details: `Menghapus peminjaman ${existing.booking_code}`,
    });
  });

  if (existing.letter_file_path) {
    const resolved = path.resolve(UPLOADS_DIR, path.basename(existing.letter_file_path));
    if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlink(resolved, () => undefined);
    }
  }

  res.json({ ok: true });
});

// ADMIN STUDENTS MANAGEMENT
app.get('/api/admin/students', requireAuth, requireAdmin, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const fakultas = typeof req.query.fakultas === 'string' ? req.query.fakultas : 'ALL';
  const prodi = typeof req.query.prodi === 'string' ? req.query.prodi : 'ALL';

  const rows = db
    .prepare(
      `SELECT s.*, u.email, u.full_name, u.is_active
       FROM students s
       JOIN users u ON u.id = s.user_id
       ORDER BY u.full_name ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  const students = rows
    .map((r) => ({
      id: Number(r.id),
      userId: Number(r.user_id),
      nim: String(r.nim),
      fullName: String(r.full_name),
      email: String(r.email),
      fakultas: String(r.fakultas),
      prodi: String(r.prodi),
      kelas: String(r.kelas),
      noHp: String(r.no_hp),
      angkatan: String(r.angkatan),
      isActive: Number(r.is_active) === 1,
      createdAt: String(r.created_at),
    }))
    .filter((s) => {
      if (fakultas !== 'ALL' && s.fakultas !== fakultas) return false;
      if (prodi !== 'ALL' && s.prodi !== prodi) return false;
      if (search) {
        const hay = `${s.fullName} ${s.nim} ${s.email} ${s.prodi}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

  res.json({ students });
});

app.post('/api/admin/students', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const schema = registerSchema;
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data mahasiswa tidak valid.' });
    return;
  }

  const data = parsed.data;
  const normalizedEmail = data.email.toLowerCase();
  try {
    const created = withImmediateTransaction(() => {
      if (db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(normalizedEmail)) {
        throw new Error('EMAIL_TAKEN');
      }
      if (db.prepare('SELECT id FROM students WHERE nim = ?').get(data.nim)) {
        throw new Error('NIM_TAKEN');
      }

      const uInfo = db
        .prepare(
          `INSERT INTO users (email, password_hash, role, full_name, is_active)
           VALUES (?, ?, 'MAHASISWA', ?, 1)`,
        )
        .run(normalizedEmail, hashPassword(data.password), data.fullName);
      const userId = Number(uInfo.lastInsertRowid);

      const sInfo = db
        .prepare(
          `INSERT INTO students (user_id, nim, fakultas, prodi, kelas, no_hp, angkatan)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(userId, data.nim, data.fakultas, data.prodi, data.kelas, data.noHp, data.angkatan);

      recordActivityLog({
        userId: req.authUser!.id,
        userName: req.authUser!.fullName,
        userRole: 'ADMIN',
        action: 'CREATE_STUDENT',
        entityType: 'STUDENT',
        entityId: Number(sInfo.lastInsertRowid),
        details: `Menambahkan mahasiswa ${data.fullName} (${data.nim})`,
      });

      return userId;
    });

    res.status(201).json({ user: loadUserWithProfile(created) });
  } catch (error) {
    if (error instanceof Error && error.message === 'EMAIL_TAKEN') {
      res.status(409).json({ error: 'Email sudah terdaftar.' });
      return;
    }
    if (error instanceof Error && error.message === 'NIM_TAKEN') {
      res.status(409).json({ error: 'NIM sudah terdaftar.' });
      return;
    }
    console.error('Admin create student error:', error);
    res.status(500).json({ error: 'Gagal menambahkan data mahasiswa.' });
  }
});

app.put('/api/admin/students/:userId', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetUserId = Number(req.params.userId);
  const schema = z.object({
    fullName: z.string().trim().min(3).max(120),
    email: z.string().trim().email().max(150),
    nim: z.string().trim().min(5).max(30),
    fakultas: z.string().trim().min(2).max(120),
    prodi: z.string().trim().min(2).max(120),
    kelas: z.string().trim().min(1).max(40),
    noHp: z.string().trim().min(8).max(25),
    angkatan: z.string().trim().max(10).default('2024'),
    isActive: z.boolean().default(true),
    newPassword: z.string().min(6).max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data mahasiswa tidak valid.' });
    return;
  }

  const data = parsed.data;
  const normalizedEmail = data.email.toLowerCase();

  try {
    withImmediateTransaction(() => {
      const existing = db.prepare(`SELECT id FROM users WHERE id = ? AND role = 'MAHASISWA'`).get(targetUserId);
      if (!existing) throw new Error('NOT_FOUND');

      if (db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?').get(normalizedEmail, targetUserId)) {
        throw new Error('EMAIL_TAKEN');
      }
      if (db.prepare('SELECT id FROM students WHERE nim = ? AND user_id != ?').get(data.nim, targetUserId)) {
        throw new Error('NIM_TAKEN');
      }

      if (data.newPassword) {
        db.prepare(
          `UPDATE users SET full_name = ?, email = ?, is_active = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(data.fullName, normalizedEmail, data.isActive ? 1 : 0, hashPassword(data.newPassword), targetUserId);
      } else {
        db.prepare(
          `UPDATE users SET full_name = ?, email = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(data.fullName, normalizedEmail, data.isActive ? 1 : 0, targetUserId);
      }

      db.prepare(
        `UPDATE students SET nim = ?, fakultas = ?, prodi = ?, kelas = ?, no_hp = ?, angkatan = ?, updated_at = datetime('now') WHERE user_id = ?`,
      ).run(data.nim, data.fakultas, data.prodi, data.kelas, data.noHp, data.angkatan, targetUserId);

      recordActivityLog({
        userId: req.authUser!.id,
        userName: req.authUser!.fullName,
        userRole: 'ADMIN',
        action: 'UPDATE_STUDENT',
        entityType: 'STUDENT',
        entityId: targetUserId,
        details: `Memperbarui data mahasiswa ${data.fullName} (${data.nim})`,
      });
    });

    res.json({ user: loadUserWithProfile(targetUserId) });
  } catch (error) {
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Data mahasiswa tidak ditemukan.' });
      return;
    }
    if (error instanceof Error && error.message === 'EMAIL_TAKEN') {
      res.status(409).json({ error: 'Email sudah dipakai akun lain.' });
      return;
    }
    if (error instanceof Error && error.message === 'NIM_TAKEN') {
      res.status(409).json({ error: 'NIM sudah dipakai mahasiswa lain.' });
      return;
    }
    console.error('Update student error:', error);
    res.status(500).json({ error: 'Gagal memperbarui data mahasiswa.' });
  }
});

app.patch('/api/admin/users/:userId/toggle-active', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetUserId = Number(req.params.userId);
  if (targetUserId === req.authUser!.id) {
    res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.' });
    return;
  }
  const row = db.prepare('SELECT id, full_name, is_active FROM users WHERE id = ?').get(targetUserId) as
    | { id: number; full_name: string; is_active: number }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    return;
  }
  const nextActive = row.is_active === 1 ? 0 : 1;
  db.prepare(`UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(nextActive, targetUserId);
  recordActivityLog({
    userId: req.authUser!.id,
    userName: req.authUser!.fullName,
    userRole: 'ADMIN',
    action: nextActive === 1 ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
    entityType: 'USER',
    entityId: targetUserId,
    details: `${nextActive === 1 ? 'Mengaktifkan' : 'Menonaktifkan'} akun ${row.full_name}`,
  });
  res.json({ isActive: nextActive === 1 });
});

app.delete('/api/admin/students/:userId', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetUserId = Number(req.params.userId);
  const row = db.prepare(`SELECT id, full_name FROM users WHERE id = ? AND role = 'MAHASISWA'`).get(targetUserId) as
    | { id: number; full_name: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Akun mahasiswa tidak ditemukan.' });
    return;
  }
  withImmediateTransaction(() => {
    db.prepare('DELETE FROM users WHERE id = ?').run(targetUserId);
    recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'DELETE_STUDENT',
      entityType: 'STUDENT',
      entityId: targetUserId,
      details: `Menghapus akun mahasiswa ${row.full_name}`,
    });
  });
  res.json({ ok: true });
});

// ADMIN ACCOUNT MANAGEMENT (Kelola semua akun pengguna termasuk tambah Admin)
app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.email, u.role, u.full_name, u.is_active, u.created_at, s.nim, s.fakultas
       FROM users u
       LEFT JOIN students s ON s.user_id = u.id
       ORDER BY u.role ASC, u.full_name ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  res.json({
    users: rows.map((r) => ({
      id: Number(r.id),
      email: String(r.email),
      role: String(r.role),
      fullName: String(r.full_name),
      isActive: Number(r.is_active) === 1,
      nim: r.nim ? String(r.nim) : null,
      fakultas: r.fakultas ? String(r.fakultas) : null,
      createdAt: String(r.created_at),
    })),
  });
});

app.post('/api/admin/users/admin', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const parsed = bootstrapAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data admin tidak valid.' });
    return;
  }
  const { fullName, email, password } = parsed.data;
  const normalizedEmail = email.toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(normalizedEmail)) {
    res.status(409).json({ error: 'Email sudah digunakan.' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO users (email, password_hash, role, full_name, is_active) VALUES (?, ?, 'ADMIN', ?, 1)`,
    )
    .run(normalizedEmail, hashPassword(password), fullName);
  recordActivityLog({
    userId: req.authUser!.id,
    userName: req.authUser!.fullName,
    userRole: 'ADMIN',
    action: 'CREATE_ADMIN',
    entityType: 'USER',
    entityId: Number(info.lastInsertRowid),
    details: `Menambahkan akun administrator ${fullName} (${normalizedEmail})`,
  });
  res.status(201).json({ ok: true });
});

// ADMIN REPORTS
app.get('/api/admin/reports', requireAuth, requireAdmin, (req, res) => {
  const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';
  const month = typeof req.query.month === 'string' ? req.query.month : '';
  const year = typeof req.query.year === 'string' ? req.query.year : '';
  const roomId = typeof req.query.roomId === 'string' && req.query.roomId !== 'ALL' ? Number(req.query.roomId) : null;
  const category = typeof req.query.category === 'string' ? req.query.category : 'ALL';
  const fakultas = typeof req.query.fakultas === 'string' ? req.query.fakultas : 'ALL';
  const prodi = typeof req.query.prodi === 'string' ? req.query.prodi : 'ALL';
  const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const rows = db
    .prepare(`${BOOKING_SELECT_BASE} ORDER BY b.booking_date DESC, b.start_time ASC`)
    .all() as Array<Record<string, unknown>>;

  const filtered = rows.map(mapBookingRow).filter((b) => {
    if (dateFrom && b.bookingDate < dateFrom) return false;
    if (dateTo && b.bookingDate > dateTo) return false;
    if (year && b.bookingDate.slice(0, 4) !== year) return false;
    if (month && b.bookingDate.slice(5, 7) !== month.padStart(2, '0')) return false;
    if (roomId && b.roomId !== roomId) return false;
    if (category !== 'ALL' && b.roomCategory !== category) return false;
    if (fakultas !== 'ALL' && b.borrowerFakultas !== fakultas) return false;
    if (prodi !== 'ALL' && b.borrowerProdi !== prodi) return false;
    if (status !== 'ALL' && b.status !== status) return false;
    if (search) {
      const hay = `${b.bookingCode} ${b.borrowerName} ${b.borrowerNim} ${b.roomName ?? ''} ${b.purpose}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const summary = {
    total: filtered.length,
    menunggu: filtered.filter((b) => b.status === 'MENUNGGU').length,
    disetujui: filtered.filter((b) => b.status === 'DISETUJUI').length,
    ditolak: filtered.filter((b) => b.status === 'DITOLAK').length,
    dibatalkan: filtered.filter((b) => b.status === 'DIBATALKAN').length,
    selesai: filtered.filter((b) => b.status === 'SELESAI').length,
    totalParticipants: filtered.reduce((acc, b) => acc + b.participants, 0),
  };

  res.json({ bookings: filtered, summary });
});

// ADMIN ANNOUNCEMENTS
app.post('/api/admin/announcements', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    title: z.string().trim().min(3).max(160),
    content: z.string().trim().min(5).max(3000),
    category: z.enum(['UMUM', 'JADWAL', 'PERATURAN', 'PEMELIHARAAN']).default('UMUM'),
    isPublished: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pengumuman tidak valid.' });
    return;
  }
  const d = parsed.data;
  const info = db
    .prepare(
      `INSERT INTO announcements (title, content, category, is_published, author_id)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(d.title, d.content, d.category, d.isPublished ? 1 : 0, req.authUser!.id);

  recordActivityLog({
    userId: req.authUser!.id,
    userName: req.authUser!.fullName,
    userRole: 'ADMIN',
    action: 'CREATE_ANNOUNCEMENT',
    entityType: 'ANNOUNCEMENT',
    entityId: Number(info.lastInsertRowid),
    details: `Mempublikasikan pengumuman: ${d.title}`,
  });

  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.put('/api/admin/announcements/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    title: z.string().trim().min(3).max(160),
    content: z.string().trim().min(5).max(3000),
    category: z.enum(['UMUM', 'JADWAL', 'PERATURAN', 'PEMELIHARAAN']).default('UMUM'),
    isPublished: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pengumuman tidak valid.' });
    return;
  }
  const d = parsed.data;
  const result = db
    .prepare(
      `UPDATE announcements SET title = ?, content = ?, category = ?, is_published = ?, updated_at = datetime('now') WHERE id = ?`,
    )
    .run(d.title, d.content, d.category, d.isPublished ? 1 : 0, id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
    return;
  }
  recordActivityLog({
    userId: req.authUser!.id,
    userName: req.authUser!.fullName,
    userRole: 'ADMIN',
    action: 'UPDATE_ANNOUNCEMENT',
    entityType: 'ANNOUNCEMENT',
    entityId: id,
    details: `Memperbarui pengumuman: ${d.title}`,
  });
  res.json({ ok: true });
});

app.delete('/api/admin/announcements/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT title FROM announcements WHERE id = ?').get(id) as { title: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
    return;
  }
  db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
  recordActivityLog({
    userId: req.authUser!.id,
    userName: req.authUser!.fullName,
    userRole: 'ADMIN',
    action: 'DELETE_ANNOUNCEMENT',
    entityType: 'ANNOUNCEMENT',
    entityId: id,
    details: `Menghapus pengumuman: ${row.title}`,
  });
  res.json({ ok: true });
});

// ADMIN SETTINGS & ACTIVITY LOGS
app.get('/api/admin/settings', requireAuth, requireAdmin, (_req, res) => {
  res.json({ settings: getAppSettings() });
});

app.put('/api/admin/settings', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    campusName: z.string().trim().min(3).max(160),
    unitName: z.string().trim().min(3).max(160),
    openHour: z.string().regex(timeRegex),
    closeHour: z.string().regex(timeRegex),
    maxAdvanceDays: z.coerce.number().int().min(1).max(365),
    allowStudentCancelApproved: z.boolean(),
    requireLetterForLargeRoom: z.boolean(),
    largeRoomThreshold: z.coerce.number().int().min(10).max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Pengaturan aplikasi tidak valid.' });
    return;
  }
  if (parsed.data.openHour >= parsed.data.closeHour) {
    res.status(400).json({ error: 'Jam tutup harus lebih akhir daripada jam buka.' });
    return;
  }
  const updated = updateAppSettings(parsed.data);
  recordActivityLog({
    userId: req.authUser!.id,
    userName: req.authUser!.fullName,
    userRole: 'ADMIN',
    action: 'UPDATE_SETTINGS',
    entityType: 'SETTINGS',
    entityId: 'app',
    details: `Memperbarui pengaturan operasional kampus (${updated.openHour}–${updated.closeHour})`,
  });
  res.json({ settings: updated });
});

app.get('/api/admin/activity-logs', requireAuth, requireAdmin, (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 100')
    .all() as Array<Record<string, unknown>>;
  res.json({
    logs: rows.map((r) => ({
      id: Number(r.id),
      userId: r.user_id !== null ? Number(r.user_id) : null,
      userName: String(r.user_name),
      userRole: String(r.user_role),
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: r.entity_id ? String(r.entity_id) : null,
      details: String(r.details),
      createdAt: String(r.created_at),
    })),
  });
});

// Error handler untuk Multer & JSON error
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: `Gagal unggah berkas: ${err.message}` });
    return;
  }
  if (err instanceof Error) {
    res.status(400).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: 'Terjadi kesalahan internal server.' });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SIPERKAM server berjalan pada http://0.0.0.0:${PORT}`);
  });
}

startServer();
