import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'siperkam.db');

export const db = new DatabaseSync(DB_PATH);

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

export function withImmediateTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if transaction already aborted
    }
    throw error;
  }
}

export function formatIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getAppSettings(): AppSettings {
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{
    key: string;
    value: string;
  }>;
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

export function updateAppSettings(partial: Partial<AppSettings>): AppSettings {
  const upsert = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `);
  const entries = Object.entries(partial).filter(([, v]) => v !== undefined);
  withImmediateTransaction(() => {
    for (const [k, v] of entries) {
      upsert.run(k, String(v));
    }
  });
  return getAppSettings();
}

export function seedInitialData(): void {
  const roomCountRow = db.prepare('SELECT COUNT(*) as total FROM rooms').get() as { total: number };
  if (roomCountRow.total > 0) return;

  withImmediateTransaction(() => {
    // Pengaturan awal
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
    const insertSetting = db.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)');
    for (const [k, v] of defaultSettings) {
      insertSetting.run(k, v);
    }

    // Master Fasilitas Kampus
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
    const insertFac = db.prepare(
      'INSERT INTO facilities (name, category, unit, description) VALUES (?, ?, ?, ?)',
    );
    const facIds: number[] = [];
    for (const [name, category, unit, desc] of facilitySeeds) {
      const info = insertFac.run(name, category, unit, desc);
      facIds.push(Number(info.lastInsertRowid));
    }

    // Master Ruangan Kampus (mencakup seluruh 6 kategori)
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
      facIndices: Array<[number, number]>; // [index in facIds, quantity]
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

    const insertRoom = db.prepare(`
      INSERT INTO rooms (code, name, category, building, floor, capacity, image_url, description, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertRoomFac = db.prepare(`
      INSERT INTO room_facilities (room_id, facility_id, quantity, condition_note)
      VALUES (?, ?, ?, 'Baik')
    `);

    const roomIds: number[] = [];
    for (const r of roomSeeds) {
      const res = insertRoom.run(
        r.code,
        r.name,
        r.category,
        r.building,
        r.floor,
        r.capacity,
        r.imageUrl,
        r.description,
        r.status,
      );
      const roomId = Number(res.lastInsertRowid);
      roomIds.push(roomId);
      for (const [facIdx, qty] of r.facIndices) {
        const facId = facIds[facIdx];
        if (facId) {
          insertRoomFac.run(roomId, facId, qty);
        }
      }
    }

    // Pengumuman Kampus
    const insertAnnouncement = db.prepare(`
      INSERT INTO announcements (title, content, category, is_published)
      VALUES (?, ?, ?, 1)
    `);
    insertAnnouncement.run(
      'Tata Tertib Peminjaman Ruangan UIN Siber Syekh Nurjati Cirebon',
      'Mahasiswa wajib mengajukan peminjaman maksimal H-3 sebelum kegiatan berlangsung dan menjaga kebersihan serta kelengkapan fasilitas ruangan setelah selesai digunakan.',
      'PERATURAN',
    );
    insertAnnouncement.run(
      'Ketentuan Surat Permohonan Untuk Aula & Auditorium',
      'Peminjaman ruangan berkapasitas di atas 100 peserta (Aula, Auditorium, dan Gedung Student Center) wajib melampirkan surat permohonan resmi yang ditandatangani Pembina/Ketua Ormawa.',
      'UMUM',
    );
    insertAnnouncement.run(
      'Jam Operasional Layanan Peminjaman Kampus',
      'Penggunaan ruangan kampus dilayani setiap hari pukul 07.00 hingga 21.00 WIB. Penggunaan di luar jam operasional memerlukan persetujuan khusus Bagian Umum UINSSC.',
      'JADWAL',
    );
  });
}

export function getRoomById(roomId: number): RoomRecord | null {
  const row = db
    .prepare(
      `SELECT id, code, name, category, building, floor, capacity, image_url, description, status, created_at, updated_at
       FROM rooms WHERE id = ?`,
    )
    .get(roomId) as
    | {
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
      }
    | undefined;

  if (!row) return null;

  const facilities = db
    .prepare(
      `SELECT f.id, f.name, f.category, f.unit, f.description, rf.quantity, rf.condition_note
       FROM room_facilities rf
       JOIN facilities f ON f.id = rf.facility_id
       WHERE rf.room_id = ?
       ORDER BY f.name ASC`,
    )
    .all(roomId) as Array<{
    id: number;
    name: string;
    category: string;
    unit: string;
    description: string;
    quantity: number;
    condition_note: string;
  }>;

  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    building: row.building,
    floor: row.floor,
    capacity: row.capacity,
    imageUrl: row.image_url,
    description: row.description,
    status: row.status,
    facilities: facilities.map((f) => ({
      id: f.id,
      name: f.name,
      category: f.category,
      unit: f.unit,
      description: f.description,
      quantity: f.quantity,
      conditionNote: f.condition_note,
    })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listAllRooms(filters?: {
  search?: string;
  category?: string;
  status?: string;
}): RoomRecord[] {
  const roomsRows = db
    .prepare(
      `SELECT id, code, name, category, building, floor, capacity, image_url, description, status, created_at, updated_at
       FROM rooms
       ORDER BY category ASC, name ASC`,
    )
    .all() as Array<{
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
  }>;

  const rfRows = db
    .prepare(
      `SELECT rf.room_id, f.id, f.name, f.category, f.unit, f.description, rf.quantity, rf.condition_note
       FROM room_facilities rf
       JOIN facilities f ON f.id = rf.facility_id
       ORDER BY f.name ASC`,
    )
    .all() as Array<{
    room_id: number;
    id: number;
    name: string;
    category: string;
    unit: string;
    description: string;
    quantity: number;
    condition_note: string;
  }>;

  const facByRoom = new Map<number, FacilityItem[]>();
  for (const row of rfRows) {
    const arr = facByRoom.get(row.room_id) ?? [];
    arr.push({
      id: row.id,
      name: row.name,
      category: row.category,
      unit: row.unit,
      description: row.description,
      quantity: row.quantity,
      conditionNote: row.condition_note,
    });
    facByRoom.set(row.room_id, arr);
  }

  const searchLower = filters?.search?.trim().toLowerCase() ?? '';
  return roomsRows
    .map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      category: r.category,
      building: r.building,
      floor: r.floor,
      capacity: r.capacity,
      imageUrl: r.image_url,
      description: r.description,
      status: r.status,
      facilities: facByRoom.get(r.id) ?? [],
      createdAt: r.created_at,
      updatedAt: r.updated_at,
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
    bookingDate: String(r.booking_date),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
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

export function findApprovedConflicts(
  roomId: number,
  bookingDate: string,
  startTime: string,
  endTime: string,
  excludeBookingId?: number,
): BookingRecord[] {
  const rows = db
    .prepare(
      `${BOOKING_SELECT_BASE}
       WHERE b.room_id = ?
         AND b.booking_date = ?
         AND b.status = 'DISETUJUI'
         AND (? IS NULL OR b.id != ?)
         AND (b.start_time < ? AND b.end_time > ?)
       ORDER BY b.start_time ASC`,
    )
    .all(
      roomId,
      bookingDate,
      excludeBookingId ?? null,
      excludeBookingId ?? null,
      endTime,
      startTime,
    ) as Array<Record<string, unknown>>;

  return rows.map(mapBookingRow);
}

export function getRoomAvailability(
  roomId: number,
  date: string,
  startTime?: string,
  endTime?: string,
  excludeBookingId?: number,
): AvailabilityResult | null {
  const room = getRoomById(roomId);
  if (!room) return null;

  const settings = getAppSettings();
  const occupiedRows = db
    .prepare(
      `SELECT id, booking_code, start_time, end_time, purpose, borrower_name, status
       FROM bookings
       WHERE room_id = ?
         AND booking_date = ?
         AND status = 'DISETUJUI'
         AND (? IS NULL OR id != ?)
       ORDER BY start_time ASC`,
    )
    .all(roomId, date, excludeBookingId ?? null, excludeBookingId ?? null) as Array<{
    id: number;
    booking_code: string;
    start_time: string;
    end_time: string;
    purpose: string;
    borrower_name: string;
    status: BookingStatus;
  }>;

  const occupiedSlots = occupiedRows.map((row) => ({
    id: row.id,
    bookingCode: row.booking_code,
    startTime: row.start_time,
    endTime: row.end_time,
    purpose: row.purpose,
    borrowerName: row.borrower_name,
    status: row.status,
  }));

  // Hitung slot waktu yang masih kosong antara openHour dan closeHour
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
    conflictingBookings = findApprovedConflicts(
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

export function createNotification(params: {
  userId?: number | null;
  targetRole?: UserRole | null;
  title: string;
  message: string;
  type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  relatedBookingId?: number | null;
}): void {
  db.prepare(
    `INSERT INTO notifications (user_id, target_role, title, message, type, related_booking_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    params.userId ?? null,
    params.targetRole ?? null,
    params.title,
    params.message,
    params.type ?? 'INFO',
    params.relatedBookingId ?? null,
  );
}

export function recordActivityLog(params: {
  userId?: number | null;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details: string;
}): void {
  db.prepare(
    `INSERT INTO activity_logs (user_id, user_name, user_role, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    params.userId ?? null,
    params.userName,
    params.userRole,
    params.action,
    params.entityType,
    params.entityId !== undefined && params.entityId !== null ? String(params.entityId) : null,
    params.details,
  );
}

export function listPublishedAnnouncements(): AnnouncementRecord[] {
  const rows = db
    .prepare(
      `SELECT a.*, u.full_name AS author_name
       FROM announcements a
       LEFT JOIN users u ON u.id = a.author_id
       WHERE a.is_published = 1
       ORDER BY a.created_at DESC`,
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: Number(r.id),
    title: String(r.title),
    content: String(r.content),
    category: String(r.category) as AnnouncementRecord['category'],
    isPublished: Number(r.is_published) === 1,
    authorName: r.author_name ? String(r.author_name) : 'Administrator',
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}
