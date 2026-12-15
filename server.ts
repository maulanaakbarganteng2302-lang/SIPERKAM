import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  clearSessionCookie,
  createAuthToken,
  hashPassword,
  isSessionSecretConfigured,
  loadUserWithProfile,
  requireAdmin,
  requireAuth,
  setSessionCookie,
  verifyEnvAdminPasscode,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  BOOKING_SELECT_BASE,
  UPLOADS_DIR,
  createNotification,
  ensureUploadsDir,
  execute,
  findApprovedConflicts,
  formatIsoDateLocal,
  getActiveDbEngine,
  getAppSettings,
  getRoomAvailability,
  getRoomById,
  initializeDatabase,
  insertReturningId,
  listAllRooms,
  listPublishedAnnouncements,
  mapBookingRow,
  normalizeFlag,
  queryAll,
  queryOne,
  recordActivityLog,
  sqlBool,
  sqlNow,
  sqlTrue,
  sqlYearMonth,
  updateAppSettings,
  withDbTransaction,
} from './server/db.ts';
import {
  BOOKING_STATUS_LABEL,
  type BookingStatus,
} from './src/shared/types.ts';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Wrapper async handler untuk Express 4 agar penolakan Promise diteruskan ke error middleware
const ah =
  <T extends express.Request>(
    fn: (req: T, res: express.Response, next: express.NextFunction) => Promise<void> | void,
  ): express.RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req as T, res, next)).catch(next);
  };

function cleanInputText(val: string): string {
  return val.replace(/\u00A0/g, ' ').trim();
}

const cleanStr = (v: unknown) => (typeof v === 'string' ? cleanInputText(v) : v);

// Konfigurasi Upload Aman (Surat Permohonan & Foto Ruangan)
const ALLOWED_DOC_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.docx']);
const ALLOWED_IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const MAX_UPLOAD_BYTES = process.env.VERCEL ? 4 * 1024 * 1024 : 5 * 1024 * 1024;

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, ensureUploadsDir());
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const uploadLetter = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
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
  limits: { fileSize: MAX_UPLOAD_BYTES },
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
  fullName: z.preprocess(cleanStr, z.string().min(3, 'Nama lengkap minimal 3 karakter').max(120)),
  nim: z.preprocess(cleanStr, z.string().min(5, 'NIM minimal 5 karakter').max(30)),
  fakultas: z.preprocess(cleanStr, z.string().min(2, 'Fakultas wajib dipilih').max(120)),
  prodi: z.preprocess(cleanStr, z.string().min(2, 'Program studi wajib dipilih').max(120)),
  kelas: z.preprocess(cleanStr, z.string().min(1, 'Kelas wajib diisi').max(40)),
  noHp: z.preprocess(cleanStr, z.string().min(8, 'Nomor HP tidak valid').max(25)),
  angkatan: z.preprocess(cleanStr, z.string().max(10).optional().default('2024')),
  email: z.preprocess(cleanStr, z.string().email('Format email tidak valid').max(150)),
  password: z.string().min(6, 'Kata sandi minimal 6 karakter').max(100),
});

const loginSchema = z.object({
  identifier: z.preprocess(cleanStr, z.string().min(3, 'Email atau NIM wajib diisi').max(150)),
  password: z.string().min(1, 'Kata sandi wajib diisi').max(100),
  roleHint: z.enum(['ADMIN', 'MAHASISWA']).optional(),
});

const bootstrapAdminSchema = z.object({
  fullName: z.preprocess(cleanStr, z.string().min(3, 'Nama admin minimal 3 karakter').max(120)),
  email: z.preprocess(cleanStr, z.string().email('Format email admin tidak valid').max(150)),
  password: z.string().min(6, 'Kata sandi minimal 6 karakter').max(100),
});

const roomSchema = z.object({
  code: z.preprocess(cleanStr, z.string().min(2, 'Kode ruangan wajib diisi').max(30)),
  name: z.preprocess(cleanStr, z.string().min(3, 'Nama ruangan wajib diisi').max(150)),
  category: z.enum([
    'Ruang Kelas',
    'Aula',
    'Auditorium',
    'Ruang Rapat',
    'Laboratorium',
    'Gedung Serbaguna',
  ]),
  building: z.preprocess(cleanStr, z.string().min(2, 'Gedung/lokasi wajib diisi').max(150)),
  floor: z.preprocess(cleanStr, z.string().min(1, 'Lantai wajib diisi').max(50).default('Lantai 1')),
  capacity: z.coerce.number().int().min(1, 'Kapasitas minimal 1 orang').max(10000),
  imageUrl: z.preprocess(cleanStr, z.string().min(1, 'Foto ruangan wajib diisi').max(400)),
  description: z.preprocess(cleanStr, z.string().min(5, 'Deskripsi ruangan minimal 5 karakter').max(2000)),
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
  name: z.preprocess(cleanStr, z.string().min(2, 'Nama fasilitas wajib diisi').max(120)),
  category: z.preprocess(cleanStr, z.string().min(2, 'Kategori fasilitas wajib diisi').max(80)),
  unit: z.preprocess(cleanStr, z.string().min(1, 'Satuan wajib diisi').max(40)),
  description: z.preprocess(cleanStr, z.string().max(500).optional().default('')),
});

const bookingPayloadSchema = z.object({
  roomId: z.coerce.number().int().positive('Ruangan wajib dipilih'),
  borrowerName: z.preprocess(cleanStr, z.string().min(3, 'Nama peminjam wajib diisi').max(120)),
  borrowerNim: z.preprocess(cleanStr, z.string().min(3, 'NIM wajib diisi').max(40)),
  borrowerFakultas: z.preprocess(cleanStr, z.string().min(2, 'Fakultas wajib diisi').max(120)),
  borrowerProdi: z.preprocess(cleanStr, z.string().min(2, 'Program studi wajib diisi').max(120)),
  borrowerKelas: z.preprocess(cleanStr, z.string().min(1, 'Kelas wajib diisi').max(40)),
  borrowerPhone: z.preprocess(cleanStr, z.string().min(8, 'Nomor HP wajib diisi').max(30)),
  borrowerEmail: z.preprocess(cleanStr, z.string().email('Email tidak valid').max(150)),
  bookingDate: z.string().regex(dateRegex, 'Format tanggal harus YYYY-MM-DD'),
  startTime: z.string().regex(timeRegex, 'Format jam mulai harus HH:MM'),
  endTime: z.string().regex(timeRegex, 'Format jam selesai harus HH:MM'),
  participants: z.coerce.number().int().min(1, 'Jumlah peserta minimal 1 orang').max(10000),
  purpose: z.preprocess(cleanStr, z.string().min(3, 'Keperluan peminjaman wajib diisi').max(200)),
  description: z.preprocess(cleanStr, z.string().min(5, 'Deskripsi kegiatan wajib diisi').max(2000)),
  status: z.enum(['MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN', 'SELESAI']).optional(),
  adminNote: z.string().trim().max(1000).nullable().optional(),
});

async function generateBookingCode(): Promise<string> {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  const countRow = await queryOne<{ total: number | string }>('SELECT COUNT(*) as total FROM bookings');
  const seq = String(Number(countRow?.total ?? 0) + 1).padStart(4, '0');
  return `PINJ-${year}-${seq}-${suffix}`;
}

async function validateBookingBusinessRules(params: {
  roomId: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
  participants: number;
  hasLetter: boolean;
  isAdminAction: boolean;
}): Promise<
  | { ok: true; room: NonNullable<Awaited<ReturnType<typeof getRoomById>>> }
  | { ok: false; status: number; message: string }
> {
  const room = await getRoomById(params.roomId);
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

  const settings = await getAppSettings();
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

// Inisialisasi database lazy-singleton untuk lingkungan long-running maupun Vercel Serverless
let dbReadyPromise: Promise<Awaited<ReturnType<typeof initializeDatabase>>> | null = null;

export async function ensureDbReady() {
  if (!dbReadyPromise) {
    dbReadyPromise = initializeDatabase().catch((err) => {
      dbReadyPromise = null;
      throw err;
    });
  }
  return dbReadyPromise;
}

// ==================================================
// AUTH & PUBLIC ENDPOINTS
// ==================================================

app.use(
  '/api',
  ah(async (_req, _res, next) => {
    await ensureDbReady();
    next();
  }),
);

app.get(
  '/api/auth/status',
  ah(async (_req, res) => {
    try {
      const adminRow = await queryOne<{ total: number | string }>(
        `SELECT COUNT(*) as total FROM users WHERE role = 'ADMIN' AND is_active = ${sqlTrue()}`,
      );
      const [settings, announcements] = await Promise.all([
        getAppSettings(),
        listPublishedAnnouncements(),
      ]);
      res.json({
        hasAdmin: Number(adminRow?.total ?? 0) > 0,
        hasEnvPasscode: Boolean(process.env.ADMIN_PASSCODE?.trim()),
        settings,
        announcements: announcements.slice(0, 3),
      });
    } catch (error) {
      console.error('Auth status error:', error);
      res.status(500).json({ error: 'Gagal memuat status sistem.' });
    }
  }),
);

app.post(
  '/api/auth/bootstrap-admin',
  ah(async (req, res) => {
    const parsed = bootstrapAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data admin tidak valid.' });
      return;
    }

    try {
      const { fullName, email, password } = parsed.data;
      const normalizedEmail = email.toLowerCase();

      const result = await withDbTransaction(async () => {
        const existingAdmins = await queryOne<{ total: number | string }>(
          `SELECT COUNT(*) as total FROM users WHERE role = 'ADMIN'`,
        );

        if (Number(existingAdmins?.total ?? 0) > 0) {
          return { conflict: true as const };
        }

        const existingEmail = await queryOne<{ id: number }>(
          `SELECT id FROM users WHERE LOWER(email) = LOWER(?)`,
          [normalizedEmail],
        );

        if (existingEmail) {
          return { emailTaken: true as const };
        }

        const passwordHash = hashPassword(password);
        const userId = await insertReturningId(
          `INSERT INTO users (email, password_hash, role, full_name, is_active)
           VALUES (?, ?, 'ADMIN', ?, ?)`,
          [normalizedEmail, passwordHash, fullName, sqlBool(true)],
        );

        await recordActivityLog({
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

      const user = await loadUserWithProfile(result.userId);
      const token = createAuthToken(result.userId, 'ADMIN');
      setSessionCookie(req, res, token);
      res.status(201).json({ token, user });
    } catch (error) {
      console.error('Bootstrap admin failed:', error);
      res.status(500).json({ error: 'Gagal mengaktifkan akun administrator.' });
    }
  }),
);

app.post(
  '/api/auth/register',
  ah(async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data registrasi tidak valid.' });
      return;
    }

    const data = parsed.data;
    const normalizedEmail = data.email.toLowerCase();

    try {
      const out = await withDbTransaction(async () => {
        const existingEmail = await queryOne<{ id: number; password_hash: string | null }>(
          `SELECT id, password_hash FROM users WHERE LOWER(email) = LOWER(?)`,
          [normalizedEmail],
        );

        if (existingEmail) {
          return { error: 'Email sudah terdaftar. Silakan login atau gunakan email lain.' };
        }

        const existingNim = await queryOne<{ id: number }>(
          `SELECT id FROM students WHERE TRIM(nim) = ?`,
          [data.nim],
        );

        if (existingNim) {
          return { error: 'NIM sudah terdaftar dalam sistem. Hubungi admin jika Anda lupa akun.' };
        }

        const passwordHash = hashPassword(data.password);
        // Role dipaksa selalu MAHASISWA pada registrasi publik
        const userId = await insertReturningId(
          `INSERT INTO users (email, password_hash, role, full_name, is_active)
           VALUES (?, ?, 'MAHASISWA', ?, ?)`,
          [normalizedEmail, passwordHash, data.fullName, sqlBool(true)],
        );

        await execute(
          `INSERT INTO students (user_id, nim, fakultas, prodi, kelas, no_hp, angkatan)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [userId, data.nim, data.fakultas, data.prodi, data.kelas, data.noHp, data.angkatan],
        );

        await recordActivityLog({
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

      const user = await loadUserWithProfile(out.userId);
      const token = createAuthToken(out.userId, 'MAHASISWA');
      setSessionCookie(req, res, token);
      res.status(201).json({ token, user });
    } catch (error) {
      console.error('Register failed:', error);
      res.status(500).json({ error: 'Gagal mendaftarkan akun mahasiswa.' });
    }
  }),
);

app.post(
  '/api/auth/login',
  ah(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data login tidak valid.' });
      return;
    }

    const { identifier, password, roleHint } = parsed.data;
    const trimmedId = cleanInputText(identifier);

    try {
      type LoginUserRow = {
        id: number;
        email: string;
        password_hash: string | null;
        role: 'ADMIN' | 'MAHASISWA';
        full_name: string;
        is_active: number | boolean;
      };

      // Cari user berdasarkan email ATAU NIM
      let userRow = await queryOne<LoginUserRow>(
        `SELECT id, email, password_hash, role, full_name, is_active
         FROM users WHERE LOWER(email) = LOWER(?)`,
        [trimmedId],
      );

      if (!userRow) {
        userRow = await queryOne<LoginUserRow>(
          `SELECT u.id, u.email, u.password_hash, u.role, u.full_name, u.is_active
           FROM users u
           JOIN students s ON s.user_id = u.id
           WHERE TRIM(s.nim) = ?`,
          [trimmedId],
        );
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

      if (!normalizeFlag(userRow.is_active)) {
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

      const userId = Number(userRow.id);
      const user = await loadUserWithProfile(userId);
      const token = createAuthToken(userId, userRow.role);
      setSessionCookie(req, res, token);
      res.json({ token, user });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Terjadi kesalahan saat proses login.' });
    }
  }),
);

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const token = createAuthToken(user.id, user.role);
  res.json({ user, token });
});

// ==================================================
// PROFILE (MAHASISWA & ADMIN)
// ==================================================

app.put(
  '/api/profile',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
    const user = req.authUser!;
    const profileSchema = z.object({
      fullName: z.preprocess(cleanStr, z.string().min(3).max(120)),
      fakultas: z.preprocess(cleanStr, z.string().min(2).max(120)).optional(),
      prodi: z.preprocess(cleanStr, z.string().min(2).max(120)).optional(),
      kelas: z.preprocess(cleanStr, z.string().min(1).max(40)).optional(),
      noHp: z.preprocess(cleanStr, z.string().min(8).max(25)).optional(),
      angkatan: z.preprocess(cleanStr, z.string().max(10)).optional(),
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
        const row = await queryOne<{ password_hash: string | null }>(
          'SELECT password_hash FROM users WHERE id = ?',
          [user.id],
        );
        if (!data.currentPassword || !verifyPassword(data.currentPassword, row?.password_hash)) {
          res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
          return;
        }
      }

      await withDbTransaction(async () => {
        if (data.newPassword) {
          const nextHash = hashPassword(data.newPassword);
          await execute(
            `UPDATE users SET full_name = ?, password_hash = ?, updated_at = ${sqlNow()} WHERE id = ?`,
            [data.fullName, nextHash, user.id],
          );
        } else {
          await execute(
            `UPDATE users SET full_name = ?, updated_at = ${sqlNow()} WHERE id = ?`,
            [data.fullName, user.id],
          );
        }

        if (user.role === 'MAHASISWA') {
          await execute(
            `UPDATE students
             SET fakultas = COALESCE(?, fakultas),
                 prodi = COALESCE(?, prodi),
                 kelas = COALESCE(?, kelas),
                 no_hp = COALESCE(?, no_hp),
                 angkatan = COALESCE(?, angkatan),
                 updated_at = ${sqlNow()}
             WHERE user_id = ?`,
            [
              data.fakultas ?? null,
              data.prodi ?? null,
              data.kelas ?? null,
              data.noHp ?? null,
              data.angkatan ?? null,
              user.id,
            ],
          );
        }
      });

      const updated = await loadUserWithProfile(user.id);
      res.json({ user: updated });
    } catch (error) {
      console.error('Update profile error:', error);
      res.status(500).json({ error: 'Gagal memperbarui profil.' });
    }
  }),
);

// ==================================================
// SHARED AUTHENTICATED ROUTES (ROOMS, AVAILABILITY, CALENDAR, ANNOUNCEMENTS, NOTIFICATIONS)
// ==================================================

app.get(
  '/api/settings/public',
  requireAuth,
  ah(async (_req, res) => {
    const settings = await getAppSettings();
    res.json({ settings });
  }),
);

app.get(
  '/api/announcements',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
    const isAdmin = req.authUser!.role === 'ADMIN';
    const rows = await queryAll<Record<string, unknown>>(
      `SELECT a.*, u.full_name AS author_name
       FROM announcements a
       LEFT JOIN users u ON u.id = a.author_id
       ${isAdmin ? '' : `WHERE a.is_published = ${sqlTrue()}`}
       ORDER BY a.created_at DESC`,
    );

    res.json({
      announcements: rows.map((r) => ({
        id: Number(r.id),
        title: String(r.title),
        content: String(r.content),
        category: String(r.category),
        isPublished: normalizeFlag(r.is_published),
        authorName: r.author_name ? String(r.author_name) : 'Administrator',
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      })),
    });
  }),
);

app.get(
  '/api/rooms',
  requireAuth,
  ah(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const rooms = await listAllRooms({ search, category, status });
    res.json({ rooms });
  }),
);

app.get(
  '/api/rooms/:id',
  requireAuth,
  ah(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID ruangan tidak valid.' });
      return;
    }
    const room = await getRoomById(id);
    if (!room) {
      res.status(404).json({ error: 'Ruangan tidak ditemukan.' });
      return;
    }
    res.json({ room });
  }),
);

app.get(
  '/api/facilities',
  requireAuth,
  ah(async (_req, res) => {
    const facilities = await queryAll(
      'SELECT id, name, category, unit, description FROM facilities ORDER BY category ASC, name ASC',
    );
    res.json({ facilities });
  }),
);

app.get(
  '/api/availability',
  requireAuth,
  ah(async (req, res) => {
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

    const availability = await getRoomAvailability(roomId, date, startTime, endTime, excludeBookingId);
    if (!availability) {
      res.status(404).json({ error: 'Ruangan tidak ditemukan.' });
      return;
    }
    res.json(availability);
  }),
);

app.get(
  '/api/calendar',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
    const month = typeof req.query.month === 'string' ? req.query.month : formatIsoDateLocal(new Date()).slice(0, 7);
    const roomId = typeof req.query.roomId === 'string' && req.query.roomId !== 'ALL' ? Number(req.query.roomId) : null;
    const isAdmin = req.authUser!.role === 'ADMIN';

    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: 'Format bulan harus YYYY-MM.' });
      return;
    }

    const conditions: string[] = [
      `${sqlYearMonth('b.booking_date')} = ?`,
      isAdmin ? "b.status IN ('MENUNGGU','DISETUJUI','SELESAI')" : "b.status IN ('DISETUJUI','SELESAI')",
    ];
    const params: Array<string | number> = [month];
    if (roomId !== null && Number.isInteger(roomId) && roomId > 0) {
      conditions.push('b.room_id = ?');
      params.push(roomId);
    }

    const rows = await queryAll<Record<string, unknown>>(
      `${BOOKING_SELECT_BASE}
       WHERE ${conditions.join(' AND ')}
       ORDER BY b.booking_date ASC, b.start_time ASC`,
      params,
    );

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
  }),
);

app.get(
  '/api/files/:filename',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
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
    const bookingRow = await queryOne<{ student_user_id: number | null; letter_original_name: string | null }>(
      'SELECT student_user_id, letter_original_name FROM bookings WHERE letter_file_path = ?',
      [rawName],
    );

    if (bookingRow && req.authUser!.role !== 'ADMIN' && Number(bookingRow.student_user_id) !== req.authUser!.id) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengakses dokumen ini.' });
      return;
    }

    res.download(resolved, bookingRow?.letter_original_name ?? rawName);
  }),
);

app.get(
  '/api/notifications',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
    const user = req.authUser!;
    const rows =
      user.role === 'ADMIN'
        ? await queryAll<Record<string, unknown>>(
            `SELECT * FROM notifications
             WHERE target_role = 'ADMIN' OR user_id = ?
             ORDER BY created_at DESC LIMIT 60`,
            [user.id],
          )
        : await queryAll<Record<string, unknown>>(
            `SELECT * FROM notifications
             WHERE user_id = ?
             ORDER BY created_at DESC LIMIT 60`,
            [user.id],
          );

    res.json({
      notifications: rows.map((r) => ({
        id: Number(r.id),
        userId: r.user_id !== null ? Number(r.user_id) : null,
        targetRole: r.target_role ? String(r.target_role) : null,
        title: String(r.title),
        message: String(r.message),
        type: String(r.type),
        relatedBookingId: r.related_booking_id !== null ? Number(r.related_booking_id) : null,
        isRead: normalizeFlag(r.is_read),
        createdAt: String(r.created_at),
      })),
    });
  }),
);

app.patch(
  '/api/notifications/:id/read',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
    const id = Number(req.params.id);
    const user = req.authUser!;
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID notifikasi tidak valid.' });
      return;
    }
    const notif = await queryOne<{ id: number; user_id: number | null; target_role: string | null }>(
      'SELECT id, user_id, target_role FROM notifications WHERE id = ?',
      [id],
    );
    if (!notif) {
      res.status(404).json({ error: 'Notifikasi tidak ditemukan.' });
      return;
    }
    if (user.role !== 'ADMIN' && Number(notif.user_id) !== user.id) {
      res.status(403).json({ error: 'Tidak memiliki akses ke notifikasi ini.' });
      return;
    }
    await execute('UPDATE notifications SET is_read = ? WHERE id = ?', [sqlBool(true), id]);
    res.json({ ok: true });
  }),
);

app.post(
  '/api/notifications/read-all',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
    const user = req.authUser!;
    if (user.role === 'ADMIN') {
      await execute(
        `UPDATE notifications SET is_read = ? WHERE target_role = 'ADMIN' OR user_id = ?`,
        [sqlBool(true), user.id],
      );
    } else {
      await execute(`UPDATE notifications SET is_read = ? WHERE user_id = ?`, [sqlBool(true), user.id]);
    }
    res.json({ ok: true });
  }),
);

// ==================================================
// MAHASISWA ROUTES
// ==================================================

app.get(
  '/api/student/dashboard',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
    const user = req.authUser!;
    try {
      const [rows, availableRoomsRow, announcements] = await Promise.all([
        queryAll<Record<string, unknown>>(
          `${BOOKING_SELECT_BASE} WHERE b.student_user_id = ? ORDER BY b.created_at DESC`,
          [user.id],
        ),
        queryOne<{ total: number | string }>(`SELECT COUNT(*) as total FROM rooms WHERE status = 'TERSEDIA'`),
        listPublishedAnnouncements(),
      ]);

      const bookings = rows.map(mapBookingRow);

      res.json({
        totalMyBookings: bookings.length,
        pendingCount: bookings.filter((b) => b.status === 'MENUNGGU').length,
        approvedCount: bookings.filter((b) => b.status === 'DISETUJUI').length,
        rejectedCount: bookings.filter((b) => b.status === 'DITOLAK').length,
        completedCount: bookings.filter((b) => b.status === 'SELESAI').length,
        availableRoomsCount: Number(availableRoomsRow?.total ?? 0),
        recentMyBookings: bookings.slice(0, 6),
        announcements: announcements.slice(0, 4),
      });
    } catch (error) {
      console.error('Student dashboard error:', error);
      res.status(500).json({ error: 'Gagal memuat dashboard mahasiswa.' });
    }
  }),
);

app.get(
  '/api/bookings/mine',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
    const user = req.authUser!;
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
    const params: Array<string | number> = [user.id];
    let statusFilter = '';
    if (status !== 'ALL') {
      statusFilter = 'AND b.status = ?';
      params.push(status);
    }
    const rows = await queryAll<Record<string, unknown>>(
      `${BOOKING_SELECT_BASE}
       WHERE b.student_user_id = ?
         ${statusFilter}
       ORDER BY b.booking_date DESC, b.start_time DESC, b.id DESC`,
      params,
    );

    res.json({ bookings: rows.map(mapBookingRow) });
  }),
);

app.post(
  '/api/bookings',
  requireAuth,
  uploadLetter.single('letterFile'),
  ah<AuthenticatedRequest>(async (req, res) => {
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

    const check = await validateBookingBusinessRules({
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
      const txResult = await withDbTransaction(async () => {
        const conflicts = await findApprovedConflicts(
          data.roomId,
          data.bookingDate,
          data.startTime,
          data.endTime,
        );

        if (conflicts.length > 0) {
          return { conflict: conflicts[0] };
        }

        const bookingCode = await generateBookingCode();
        const letterPath = req.file ? path.basename(req.file.path) : null;
        const letterOriginal = req.file ? req.file.originalname : null;

        const newId = await insertReturningId(
          `INSERT INTO bookings (
            booking_code, room_id, student_user_id,
            borrower_name, borrower_nim, borrower_fakultas, borrower_prodi, borrower_kelas, borrower_phone, borrower_email,
            booking_date, start_time, end_time, participants, purpose, description,
            letter_file_path, letter_original_name, status, admin_note, processed_by, processed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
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
          ],
        );

        if (!isAdmin) {
          await createNotification({
            userId: user.id,
            targetRole: 'MAHASISWA',
            title: 'Pengajuan Peminjaman Terkirim',
            message: `Pengajuan ${bookingCode} untuk ${check.room.name} pada ${data.bookingDate} (${data.startTime}–${data.endTime}) berhasil dikirim dan menunggu persetujuan admin.`,
            type: 'INFO',
            relatedBookingId: newId,
          });
          await createNotification({
            userId: null,
            targetRole: 'ADMIN',
            title: 'Pengajuan Peminjaman Baru',
            message: `${data.borrowerName} (${data.borrowerNim}) mengajukan peminjaman ${check.room.name} pada ${data.bookingDate} pukul ${data.startTime}–${data.endTime}.`,
            type: 'INFO',
            relatedBookingId: newId,
          });
        }

        await recordActivityLog({
          userId: user.id,
          userName: user.fullName,
          userRole: user.role,
          action: 'CREATE_BOOKING',
          entityType: 'BOOKING',
          entityId: newId,
          details: `${bookingCode} - ${check.room.name} (${data.bookingDate} ${data.startTime}-${data.endTime})`,
        });

        const createdRow = await queryOne<Record<string, unknown>>(
          `${BOOKING_SELECT_BASE} WHERE b.id = ?`,
          [newId],
        );
        return { booking: mapBookingRow(createdRow!) };
      }, data.roomId);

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
  }),
);

app.put(
  '/api/bookings/:id',
  requireAuth,
  uploadLetter.single('letterFile'),
  ah<AuthenticatedRequest>(async (req, res) => {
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

    const existing = await queryOne<Record<string, unknown>>('SELECT * FROM bookings WHERE id = ?', [bookingId]);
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

    const check = await validateBookingBusinessRules({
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
      const txResult = await withDbTransaction(async () => {
        if (nextStatus === 'DISETUJUI' || !isAdmin) {
          const conflicts = await findApprovedConflicts(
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

        await execute(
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
             updated_at = ${sqlNow()}
           WHERE id = ?`,
          [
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
            isAdmin && nextStatus !== 'MENUNGGU' ? new Date().toISOString() : (existing.processed_at ? String(existing.processed_at) : null),
            bookingId,
          ],
        );

        if (!isAdmin) {
          await createNotification({
            userId: null,
            targetRole: 'ADMIN',
            title: 'Perubahan Pengajuan Mahasiswa',
            message: `${data.borrowerName} memperbarui data pengajuan ${String(existing.booking_code)} (${check.room.name}, ${data.bookingDate}).`,
            type: 'INFO',
            relatedBookingId: bookingId,
          });
        } else if (existing.student_user_id) {
          await createNotification({
            userId: Number(existing.student_user_id),
            targetRole: 'MAHASISWA',
            title: 'Informasi Peminjaman Diperbarui Admin',
            message: `Pengajuan ${String(existing.booking_code)} (${check.room.name}) telah diperbarui oleh admin. Status saat ini: ${BOOKING_STATUS_LABEL[nextStatus]}.`,
            type: nextStatus === 'DISETUJUI' ? 'SUCCESS' : nextStatus === 'DITOLAK' ? 'ERROR' : 'INFO',
            relatedBookingId: bookingId,
          });
        }

        await recordActivityLog({
          userId: user.id,
          userName: user.fullName,
          userRole: user.role,
          action: 'UPDATE_BOOKING',
          entityType: 'BOOKING',
          entityId: bookingId,
          details: `Memperbarui pengajuan ${String(existing.booking_code)} (status: ${nextStatus})`,
        });

        const updatedRow = await queryOne<Record<string, unknown>>(
          `${BOOKING_SELECT_BASE} WHERE b.id = ?`,
          [bookingId],
        );
        return { booking: mapBookingRow(updatedRow!) };
      }, data.roomId);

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
  }),
);

app.post(
  '/api/bookings/:id/cancel',
  requireAuth,
  ah<AuthenticatedRequest>(async (req, res) => {
    const user = req.authUser!;
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      res.status(400).json({ error: 'ID pengajuan tidak valid.' });
      return;
    }

    const existing = await queryOne<Record<string, unknown>>(`${BOOKING_SELECT_BASE} WHERE b.id = ?`, [bookingId]);
    if (!existing) {
      res.status(404).json({ error: 'Pengajuan tidak ditemukan.' });
      return;
    }

    if (user.role !== 'ADMIN' && Number(existing.student_user_id) !== user.id) {
      res.status(403).json({ error: 'Anda tidak berhak membatalkan pengajuan milik mahasiswa lain.' });
      return;
    }

    const currentStatus = String(existing.status) as BookingStatus;
    const settings = await getAppSettings();
    const existingDate = String(existing.booking_date).slice(0, 10);

    if (user.role !== 'ADMIN') {
      const canCancelPending = currentStatus === 'MENUNGGU';
      const canCancelApproved =
        currentStatus === 'DISETUJUI' &&
        settings.allowStudentCancelApproved &&
        existingDate >= formatIsoDateLocal(new Date());

      if (!canCancelPending && !canCancelApproved) {
        res.status(400).json({
          error: 'Pengajuan dengan status ini tidak memenuhi syarat pembatalan.',
        });
        return;
      }
    }

    await withDbTransaction(async () => {
      await execute(
        `UPDATE bookings SET status = 'DIBATALKAN', updated_at = ${sqlNow()} WHERE id = ?`,
        [bookingId],
      );

      if (user.role !== 'ADMIN') {
        await createNotification({
          userId: user.id,
          targetRole: 'MAHASISWA',
          title: 'Pengajuan Dibatalkan',
          message: `Pengajuan ${String(existing.booking_code)} untuk ${String(existing.room_name)} telah Anda batalkan.`,
          type: 'WARNING',
          relatedBookingId: bookingId,
        });
        await createNotification({
          userId: null,
          targetRole: 'ADMIN',
          title: 'Pembatalan Pengajuan Mahasiswa',
          message: `${String(existing.borrower_name)} membatalkan pengajuan ${String(existing.booking_code)} (${String(existing.room_name)}, ${existingDate}).`,
          type: 'WARNING',
          relatedBookingId: bookingId,
        });
      }

      await recordActivityLog({
        userId: user.id,
        userName: user.fullName,
        userRole: user.role,
        action: 'CANCEL_BOOKING',
        entityType: 'BOOKING',
        entityId: bookingId,
        details: `Membatalkan pengajuan ${String(existing.booking_code)}`,
      });
    });

    const updated = await queryOne<Record<string, unknown>>(`${BOOKING_SELECT_BASE} WHERE b.id = ?`, [bookingId]);
    res.json({ booking: mapBookingRow(updated!) });
  }),
);

// ==================================================
// ADMIN-ONLY ROUTES (DILINDUNGI requireAuth + requireAdmin)
// ==================================================

app.get(
  '/api/admin/dashboard',
  requireAuth,
  requireAdmin,
  ah(async (_req, res) => {
    try {
      const now = new Date();
      const todayStr = formatIsoDateLocal(now);
      const currentHm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      const [
        totalStudentsRow,
        totalRoomsRow,
        totalBookingsRow,
        pendingRow,
        approvedRow,
        rejectedRow,
        ongoingRow,
        todayRows,
        recentRows,
      ] = await Promise.all([
        queryOne<{ total: number | string }>(`SELECT COUNT(*) as total FROM students`),
        queryOne<{ total: number | string }>(`SELECT COUNT(*) as total FROM rooms`),
        queryOne<{ total: number | string }>(`SELECT COUNT(*) as total FROM bookings`),
        queryOne<{ total: number | string }>(`SELECT COUNT(*) as total FROM bookings WHERE status = 'MENUNGGU'`),
        queryOne<{ total: number | string }>(`SELECT COUNT(*) as total FROM bookings WHERE status = 'DISETUJUI'`),
        queryOne<{ total: number | string }>(`SELECT COUNT(*) as total FROM bookings WHERE status = 'DITOLAK'`),
        queryOne<{ total: number | string }>(
          `SELECT COUNT(*) as total FROM bookings
           WHERE booking_date = ? AND status = 'DISETUJUI' AND start_time <= ? AND end_time >= ?`,
          [todayStr, currentHm, currentHm],
        ),
        queryAll<Record<string, unknown>>(
          `${BOOKING_SELECT_BASE}
           WHERE b.booking_date = ? AND b.status IN ('DISETUJUI', 'MENUNGGU', 'SELESAI')
           ORDER BY b.start_time ASC`,
          [todayStr],
        ),
        queryAll<Record<string, unknown>>(`${BOOKING_SELECT_BASE} ORDER BY b.created_at DESC, b.id DESC LIMIT 8`),
      ]);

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
        const agg = await queryOne<{
          total: number | string;
          approved: number | string | null;
          pending: number | string | null;
          rejected: number | string | null;
        }>(
          `SELECT
             COUNT(*) as total,
             SUM(CASE WHEN status IN ('DISETUJUI', 'SELESAI') THEN 1 ELSE 0 END) as approved,
             SUM(CASE WHEN status = 'MENUNGGU' THEN 1 ELSE 0 END) as pending,
             SUM(CASE WHEN status = 'DITOLAK' THEN 1 ELSE 0 END) as rejected
           FROM bookings
           WHERE ${sqlYearMonth('booking_date')} = ?`,
          [ym],
        );

        monthlyStats.push({
          month: ym,
          label,
          total: Number(agg?.total ?? 0),
          approved: Number(agg?.approved ?? 0),
          pending: Number(agg?.pending ?? 0),
          rejected: Number(agg?.rejected ?? 0),
        });
      }

      res.json({
        totalStudents: Number(totalStudentsRow?.total ?? 0),
        totalRooms: Number(totalRoomsRow?.total ?? 0),
        totalBookings: Number(totalBookingsRow?.total ?? 0),
        pendingCount: Number(pendingRow?.total ?? 0),
        approvedCount: Number(approvedRow?.total ?? 0),
        rejectedCount: Number(rejectedRow?.total ?? 0),
        ongoingCount: Number(ongoingRow?.total ?? 0),
        todaySchedules: todayRows.map(mapBookingRow),
        recentBookings: recentRows.map(mapBookingRow),
        monthlyStats,
      });
    } catch (error) {
      console.error('Admin dashboard error:', error);
      res.status(500).json({ error: 'Gagal memuat data dashboard admin.' });
    }
  }),
);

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

app.post(
  '/api/admin/rooms',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const parsed = roomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data ruangan tidak valid.' });
      return;
    }

    const data = parsed.data;
    try {
      const roomId = await withDbTransaction(async () => {
        const existing = await queryOne('SELECT id FROM rooms WHERE LOWER(code) = LOWER(?)', [data.code]);
        if (existing) {
          throw new Error('DUPLICATE_CODE');
        }
        const id = await insertReturningId(
          `INSERT INTO rooms (code, name, category, building, floor, capacity, image_url, description, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            data.code.toUpperCase(),
            data.name,
            data.category,
            data.building,
            data.floor,
            data.capacity,
            data.imageUrl,
            data.description,
            data.status,
          ],
        );

        for (const f of data.facilities) {
          await execute(
            `INSERT INTO room_facilities (room_id, facility_id, quantity, condition_note) VALUES (?, ?, ?, ?)`,
            [id, f.facilityId, f.quantity, f.conditionNote],
          );
        }

        await recordActivityLog({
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

      const room = await getRoomById(roomId);
      res.status(201).json({ room });
    } catch (error) {
      if (error instanceof Error && error.message === 'DUPLICATE_CODE') {
        res.status(409).json({ error: 'Kode ruangan sudah digunakan.' });
        return;
      }
      console.error('Create room error:', error);
      res.status(500).json({ error: 'Gagal menambahkan data ruangan.' });
    }
  }),
);

app.put(
  '/api/admin/rooms/:id',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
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
      await withDbTransaction(async () => {
        const existing = await queryOne('SELECT id FROM rooms WHERE id = ?', [id]);
        if (!existing) throw new Error('NOT_FOUND');

        const dup = await queryOne('SELECT id FROM rooms WHERE LOWER(code) = LOWER(?) AND id != ?', [
          data.code,
          id,
        ]);
        if (dup) throw new Error('DUPLICATE_CODE');

        await execute(
          `UPDATE rooms SET
             code = ?, name = ?, category = ?, building = ?, floor = ?,
             capacity = ?, image_url = ?, description = ?, status = ?, updated_at = ${sqlNow()}
           WHERE id = ?`,
          [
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
          ],
        );

        await execute('DELETE FROM room_facilities WHERE room_id = ?', [id]);
        for (const f of data.facilities) {
          await execute(
            `INSERT INTO room_facilities (room_id, facility_id, quantity, condition_note) VALUES (?, ?, ?, ?)`,
            [id, f.facilityId, f.quantity, f.conditionNote],
          );
        }

        await recordActivityLog({
          userId: req.authUser!.id,
          userName: req.authUser!.fullName,
          userRole: 'ADMIN',
          action: 'UPDATE_ROOM',
          entityType: 'ROOM',
          entityId: id,
          details: `Mengubah data ruangan ${data.code.toUpperCase()} - ${data.name}`,
        });
      });

      const room = await getRoomById(id);
      res.json({ room });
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
  }),
);

app.delete(
  '/api/admin/rooms/:id',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await getRoomById(id);
    if (!existing) {
      res.status(404).json({ error: 'Ruangan tidak ditemukan.' });
      return;
    }

    await withDbTransaction(async () => {
      await execute('DELETE FROM rooms WHERE id = ?', [id]);
      await recordActivityLog({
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
  }),
);

app.post(
  '/api/admin/facilities',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const parsed = facilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data fasilitas tidak valid.' });
      return;
    }
    const data = parsed.data;
    try {
      const id = await insertReturningId(
        'INSERT INTO facilities (name, category, unit, description) VALUES (?, ?, ?, ?)',
        [data.name, data.category, data.unit, data.description],
      );
      await recordActivityLog({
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
  }),
);

app.put(
  '/api/admin/facilities/:id',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const id = Number(req.params.id);
    const parsed = facilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data fasilitas tidak valid.' });
      return;
    }
    const data = parsed.data;
    try {
      const result = await execute(
        'UPDATE facilities SET name = ?, category = ?, unit = ?, description = ? WHERE id = ?',
        [data.name, data.category, data.unit, data.description, id],
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: 'Fasilitas tidak ditemukan.' });
        return;
      }
      await recordActivityLog({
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
  }),
);

app.delete(
  '/api/admin/facilities/:id',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne<{ name: string }>('SELECT name FROM facilities WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({ error: 'Fasilitas tidak ditemukan.' });
      return;
    }
    await execute('DELETE FROM facilities WHERE id = ?', [id]);
    await recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'DELETE_FACILITY',
      entityType: 'FACILITY',
      entityId: id,
      details: `Menghapus fasilitas kampus: ${existing.name}`,
    });
    res.json({ ok: true });
  }),
);

// ADMIN BOOKINGS MANAGEMENT
app.get(
  '/api/admin/bookings',
  requireAuth,
  requireAdmin,
  ah(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
    const roomId = typeof req.query.roomId === 'string' && req.query.roomId !== 'ALL' ? Number(req.query.roomId) : null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const date = typeof req.query.date === 'string' ? req.query.date : '';

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (status !== 'ALL') {
      conditions.push('b.status = ?');
      params.push(status);
    }
    if (roomId !== null && Number.isInteger(roomId) && roomId > 0) {
      conditions.push('b.room_id = ?');
      params.push(roomId);
    }
    if (date) {
      conditions.push('b.booking_date = ?');
      params.push(date);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await queryAll<Record<string, unknown>>(
      `${BOOKING_SELECT_BASE}
       ${whereClause}
       ORDER BY b.booking_date DESC, b.start_time ASC, b.id DESC`,
      params,
    );

    const mapped = rows.map(mapBookingRow).filter((b) => {
      if (!search) return true;
      const hay = `${b.bookingCode} ${b.borrowerName} ${b.borrowerNim} ${b.roomName ?? ''} ${b.purpose} ${b.borrowerProdi}`.toLowerCase();
      return hay.includes(search);
    });

    res.json({ bookings: mapped });
  }),
);

app.patch(
  '/api/admin/bookings/:id/status',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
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

    const existing = await queryOne<Record<string, unknown>>(`${BOOKING_SELECT_BASE} WHERE b.id = ?`, [bookingId]);
    if (!existing) {
      res.status(404).json({ error: 'Data pengajuan tidak ditemukan.' });
      return;
    }

    const { status, adminNote } = parsed.data;
    if (status === 'DITOLAK' && (!adminNote || adminNote.trim().length < 3)) {
      res.status(400).json({ error: 'Harap cantumkan alasan penolakan minimal 3 karakter.' });
      return;
    }

    const existingDate = String(existing.booking_date).slice(0, 10);
    const existingStart = String(existing.start_time).slice(0, 5);
    const existingEnd = String(existing.end_time).slice(0, 5);
    const roomId = Number(existing.room_id);

    try {
      const txRes = await withDbTransaction(async () => {
        if (status === 'DISETUJUI') {
          const conflicts = await findApprovedConflicts(
            roomId,
            existingDate,
            existingStart,
            existingEnd,
            bookingId,
          );
          if (conflicts.length > 0) {
            return { conflict: conflicts[0] };
          }
        }

        await execute(
          `UPDATE bookings SET
             status = ?,
             admin_note = ?,
             processed_by = ?,
             processed_at = ?,
             updated_at = ${sqlNow()}
           WHERE id = ?`,
          [
            status,
            adminNote !== undefined ? adminNote : (existing.admin_note as string | null),
            req.authUser!.id,
            new Date().toISOString(),
            bookingId,
          ],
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
          await createNotification({
            userId: Number(existing.student_user_id),
            targetRole: 'MAHASISWA',
            title: titleMap[status],
            message: `Pengajuan ${String(existing.booking_code)} (${String(existing.room_name)}, ${existingDate} ${existingStart}–${existingEnd}) kini berstatus ${BOOKING_STATUS_LABEL[status]}.${adminNote ? ` Catatan: ${adminNote}` : ''}`,
            type: typeMap[status],
            relatedBookingId: bookingId,
          });
        }

        await recordActivityLog({
          userId: req.authUser!.id,
          userName: req.authUser!.fullName,
          userRole: 'ADMIN',
          action: `STATUS_${status}`,
          entityType: 'BOOKING',
          entityId: bookingId,
          details: `Mengubah status ${String(existing.booking_code)} menjadi ${BOOKING_STATUS_LABEL[status]}`,
        });

        const updatedRow = await queryOne<Record<string, unknown>>(`${BOOKING_SELECT_BASE} WHERE b.id = ?`, [
          bookingId,
        ]);
        return { booking: mapBookingRow(updatedRow!) };
      }, roomId);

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
  }),
);

app.delete(
  '/api/admin/bookings/:id',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const bookingId = Number(req.params.id);
    const existing = await queryOne<{ id: number; booking_code: string; letter_file_path: string | null }>(
      'SELECT id, booking_code, letter_file_path FROM bookings WHERE id = ?',
      [bookingId],
    );
    if (!existing) {
      res.status(404).json({ error: 'Data peminjaman tidak ditemukan.' });
      return;
    }

    await withDbTransaction(async () => {
      await execute('DELETE FROM bookings WHERE id = ?', [bookingId]);
      await recordActivityLog({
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
  }),
);

// ADMIN STUDENTS MANAGEMENT
app.get(
  '/api/admin/students',
  requireAuth,
  requireAdmin,
  ah(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const fakultas = typeof req.query.fakultas === 'string' ? req.query.fakultas : 'ALL';
    const prodi = typeof req.query.prodi === 'string' ? req.query.prodi : 'ALL';

    const rows = await queryAll<Record<string, unknown>>(
      `SELECT s.*, u.email, u.full_name, u.is_active
       FROM students s
       JOIN users u ON u.id = s.user_id
       ORDER BY u.full_name ASC`,
    );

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
        isActive: normalizeFlag(r.is_active),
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
  }),
);

app.post(
  '/api/admin/students',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data mahasiswa tidak valid.' });
      return;
    }

    const data = parsed.data;
    const normalizedEmail = data.email.toLowerCase();
    try {
      const created = await withDbTransaction(async () => {
        if (await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [normalizedEmail])) {
          throw new Error('EMAIL_TAKEN');
        }
        if (await queryOne('SELECT id FROM students WHERE TRIM(nim) = ?', [data.nim])) {
          throw new Error('NIM_TAKEN');
        }

        const userId = await insertReturningId(
          `INSERT INTO users (email, password_hash, role, full_name, is_active)
           VALUES (?, ?, 'MAHASISWA', ?, ?)`,
          [normalizedEmail, hashPassword(data.password), data.fullName, sqlBool(true)],
        );

        const studentId = await insertReturningId(
          `INSERT INTO students (user_id, nim, fakultas, prodi, kelas, no_hp, angkatan)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [userId, data.nim, data.fakultas, data.prodi, data.kelas, data.noHp, data.angkatan],
        );

        await recordActivityLog({
          userId: req.authUser!.id,
          userName: req.authUser!.fullName,
          userRole: 'ADMIN',
          action: 'CREATE_STUDENT',
          entityType: 'STUDENT',
          entityId: studentId,
          details: `Menambahkan mahasiswa ${data.fullName} (${data.nim})`,
        });

        return userId;
      });

      const user = await loadUserWithProfile(created);
      res.status(201).json({ user });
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
  }),
);

app.put(
  '/api/admin/students/:userId',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const targetUserId = Number(req.params.userId);
    const schema = z.object({
      fullName: z.preprocess(cleanStr, z.string().min(3).max(120)),
      email: z.preprocess(cleanStr, z.string().email().max(150)),
      nim: z.preprocess(cleanStr, z.string().min(5).max(30)),
      fakultas: z.preprocess(cleanStr, z.string().min(2).max(120)),
      prodi: z.preprocess(cleanStr, z.string().min(2).max(120)),
      kelas: z.preprocess(cleanStr, z.string().min(1).max(40)),
      noHp: z.preprocess(cleanStr, z.string().min(8).max(25)),
      angkatan: z.preprocess(cleanStr, z.string().max(10).default('2024')),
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
      await withDbTransaction(async () => {
        const existing = await queryOne(`SELECT id FROM users WHERE id = ? AND role = 'MAHASISWA'`, [
          targetUserId,
        ]);
        if (!existing) throw new Error('NOT_FOUND');

        if (
          await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?', [
            normalizedEmail,
            targetUserId,
          ])
        ) {
          throw new Error('EMAIL_TAKEN');
        }
        if (await queryOne('SELECT id FROM students WHERE TRIM(nim) = ? AND user_id != ?', [data.nim, targetUserId])) {
          throw new Error('NIM_TAKEN');
        }

        if (data.newPassword) {
          await execute(
            `UPDATE users SET full_name = ?, email = ?, is_active = ?, password_hash = ?, updated_at = ${sqlNow()} WHERE id = ?`,
            [data.fullName, normalizedEmail, sqlBool(data.isActive), hashPassword(data.newPassword), targetUserId],
          );
        } else {
          await execute(
            `UPDATE users SET full_name = ?, email = ?, is_active = ?, updated_at = ${sqlNow()} WHERE id = ?`,
            [data.fullName, normalizedEmail, sqlBool(data.isActive), targetUserId],
          );
        }

        await execute(
          `UPDATE students SET nim = ?, fakultas = ?, prodi = ?, kelas = ?, no_hp = ?, angkatan = ?, updated_at = ${sqlNow()} WHERE user_id = ?`,
          [data.nim, data.fakultas, data.prodi, data.kelas, data.noHp, data.angkatan, targetUserId],
        );

        await recordActivityLog({
          userId: req.authUser!.id,
          userName: req.authUser!.fullName,
          userRole: 'ADMIN',
          action: 'UPDATE_STUDENT',
          entityType: 'STUDENT',
          entityId: targetUserId,
          details: `Memperbarui data mahasiswa ${data.fullName} (${data.nim})`,
        });
      });

      const user = await loadUserWithProfile(targetUserId);
      res.json({ user });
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
  }),
);

app.patch(
  '/api/admin/users/:userId/toggle-active',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const targetUserId = Number(req.params.userId);
    if (targetUserId === req.authUser!.id) {
      res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.' });
      return;
    }
    const row = await queryOne<{ id: number; full_name: string; is_active: number | boolean }>(
      'SELECT id, full_name, is_active FROM users WHERE id = ?',
      [targetUserId],
    );
    if (!row) {
      res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }
    const nextActive = !normalizeFlag(row.is_active);
    await execute(`UPDATE users SET is_active = ?, updated_at = ${sqlNow()} WHERE id = ?`, [
      sqlBool(nextActive),
      targetUserId,
    ]);
    await recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: nextActive ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
      entityType: 'USER',
      entityId: targetUserId,
      details: `${nextActive ? 'Mengaktifkan' : 'Menonaktifkan'} akun ${row.full_name}`,
    });
    res.json({ isActive: nextActive });
  }),
);

app.delete(
  '/api/admin/students/:userId',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const targetUserId = Number(req.params.userId);
    const row = await queryOne<{ id: number; full_name: string }>(
      `SELECT id, full_name FROM users WHERE id = ? AND role = 'MAHASISWA'`,
      [targetUserId],
    );
    if (!row) {
      res.status(404).json({ error: 'Akun mahasiswa tidak ditemukan.' });
      return;
    }
    await withDbTransaction(async () => {
      await execute('DELETE FROM users WHERE id = ?', [targetUserId]);
      await recordActivityLog({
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
  }),
);

// ADMIN ACCOUNT MANAGEMENT (Kelola semua akun pengguna termasuk tambah Admin)
app.get(
  '/api/admin/users',
  requireAuth,
  requireAdmin,
  ah(async (_req, res) => {
    const rows = await queryAll<Record<string, unknown>>(
      `SELECT u.id, u.email, u.role, u.full_name, u.is_active, u.created_at, s.nim, s.fakultas
       FROM users u
       LEFT JOIN students s ON s.user_id = u.id
       ORDER BY u.role ASC, u.full_name ASC`,
    );

    res.json({
      users: rows.map((r) => ({
        id: Number(r.id),
        email: String(r.email),
        role: String(r.role),
        fullName: String(r.full_name),
        isActive: normalizeFlag(r.is_active),
        nim: r.nim ? String(r.nim) : null,
        fakultas: r.fakultas ? String(r.fakultas) : null,
        createdAt: String(r.created_at),
      })),
    });
  }),
);

app.post(
  '/api/admin/users/admin',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const parsed = bootstrapAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data admin tidak valid.' });
      return;
    }
    const { fullName, email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase();
    if (await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [normalizedEmail])) {
      res.status(409).json({ error: 'Email sudah digunakan.' });
      return;
    }
    const newId = await insertReturningId(
      `INSERT INTO users (email, password_hash, role, full_name, is_active) VALUES (?, ?, 'ADMIN', ?, ?)`,
      [normalizedEmail, hashPassword(password), fullName, sqlBool(true)],
    );
    await recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'CREATE_ADMIN',
      entityType: 'USER',
      entityId: newId,
      details: `Menambahkan akun administrator ${fullName} (${normalizedEmail})`,
    });
    res.status(201).json({ ok: true });
  }),
);

// ADMIN REPORTS
app.get(
  '/api/admin/reports',
  requireAuth,
  requireAdmin,
  ah(async (req, res) => {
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

    const rows = await queryAll<Record<string, unknown>>(
      `${BOOKING_SELECT_BASE} ORDER BY b.booking_date DESC, b.start_time ASC`,
    );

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
  }),
);

// ADMIN ANNOUNCEMENTS
app.post(
  '/api/admin/announcements',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const schema = z.object({
      title: z.preprocess(cleanStr, z.string().min(3).max(160)),
      content: z.preprocess(cleanStr, z.string().min(5).max(3000)),
      category: z.enum(['UMUM', 'JADWAL', 'PERATURAN', 'PEMELIHARAAN']).default('UMUM'),
      isPublished: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pengumuman tidak valid.' });
      return;
    }
    const d = parsed.data;
    const id = await insertReturningId(
      `INSERT INTO announcements (title, content, category, is_published, author_id)
       VALUES (?, ?, ?, ?, ?)`,
      [d.title, d.content, d.category, sqlBool(d.isPublished), req.authUser!.id],
    );

    await recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'CREATE_ANNOUNCEMENT',
      entityType: 'ANNOUNCEMENT',
      entityId: id,
      details: `Mempublikasikan pengumuman: ${d.title}`,
    });

    res.status(201).json({ id });
  }),
);

app.put(
  '/api/admin/announcements/:id',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      title: z.preprocess(cleanStr, z.string().min(3).max(160)),
      content: z.preprocess(cleanStr, z.string().min(5).max(3000)),
      category: z.enum(['UMUM', 'JADWAL', 'PERATURAN', 'PEMELIHARAAN']).default('UMUM'),
      isPublished: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pengumuman tidak valid.' });
      return;
    }
    const d = parsed.data;
    const result = await execute(
      `UPDATE announcements SET title = ?, content = ?, category = ?, is_published = ?, updated_at = ${sqlNow()} WHERE id = ?`,
      [d.title, d.content, d.category, sqlBool(d.isPublished), id],
    );
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
      return;
    }
    await recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'UPDATE_ANNOUNCEMENT',
      entityType: 'ANNOUNCEMENT',
      entityId: id,
      details: `Memperbarui pengumuman: ${d.title}`,
    });
    res.json({ ok: true });
  }),
);

app.delete(
  '/api/admin/announcements/:id',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const id = Number(req.params.id);
    const row = await queryOne<{ title: string }>('SELECT title FROM announcements WHERE id = ?', [id]);
    if (!row) {
      res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
      return;
    }
    await execute('DELETE FROM announcements WHERE id = ?', [id]);
    await recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'DELETE_ANNOUNCEMENT',
      entityType: 'ANNOUNCEMENT',
      entityId: id,
      details: `Menghapus pengumuman: ${row.title}`,
    });
    res.json({ ok: true });
  }),
);

// ADMIN SETTINGS & ACTIVITY LOGS
app.get(
  '/api/admin/settings',
  requireAuth,
  requireAdmin,
  ah(async (_req, res) => {
    const settings = await getAppSettings();
    res.json({ settings });
  }),
);

app.put(
  '/api/admin/settings',
  requireAuth,
  requireAdmin,
  ah<AuthenticatedRequest>(async (req, res) => {
    const schema = z.object({
      campusName: z.preprocess(cleanStr, z.string().min(3).max(160)),
      unitName: z.preprocess(cleanStr, z.string().min(3).max(160)),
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
    const updated = await updateAppSettings(parsed.data);
    await recordActivityLog({
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      userRole: 'ADMIN',
      action: 'UPDATE_SETTINGS',
      entityType: 'SETTINGS',
      entityId: 'app',
      details: `Memperbarui pengaturan operasional kampus (${updated.openHour}–${updated.closeHour})`,
    });
    res.json({ settings: updated });
  }),
);

app.get(
  '/api/admin/activity-logs',
  requireAuth,
  requireAdmin,
  ah(async (_req, res) => {
    const rows = await queryAll<Record<string, unknown>>(
      'SELECT * FROM activity_logs ORDER BY id DESC LIMIT 100',
    );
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
  }),
);

// Error handler untuk Multer, JSON, & database error
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: `Gagal unggah berkas: ${err.message}` });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Format payload JSON tidak valid.' });
    return;
  }
  if (err instanceof Error) {
    console.error('Unhandled API error:', err.message);
    res.status(500).json({ error: 'Terjadi kesalahan internal server.' });
    return;
  }
  res.status(500).json({ error: 'Terjadi kesalahan internal server.' });
});

async function startServer() {
  let dbInit: Awaited<ReturnType<typeof initializeDatabase>>;
  try {
    dbInit = await ensureDbReady();
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'Gagal inisialisasi database.');
    process.exit(1);
  }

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
    console.log(
      `[AUTH] SESSION_SECRET dari environment: ${isSessionSecretConfigured() ? 'AKTIF' : 'TIDAK TERSET (fallback memori)'}`,
    );
    if (dbInit.pgConnected) {
      console.log(
        '[DB] Mesin database aktif: POSTGRES (Supabase utama aktif; RLS & proteksi akses anon/authenticated terpasang; SQLite dipertahankan sebagai backup).',
      );
    } else {
      console.log(
        `[DB] Mesin database aktif: ${getActiveDbEngine().toUpperCase()} (mode lokal offline tanpa DATABASE_URL).`,
      );
    }
  });
}

export { app };

if (!process.env.VERCEL) {
  startServer();
}
