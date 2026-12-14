export type UserRole = 'ADMIN' | 'MAHASISWA';

export type RoomCategory =
  | 'Ruang Kelas'
  | 'Aula'
  | 'Auditorium'
  | 'Ruang Rapat'
  | 'Laboratorium'
  | 'Gedung Serbaguna';

export type RoomStatus = 'TERSEDIA' | 'PEMELIHARAAN' | 'TIDAK_TERSEDIA';

export type BookingStatus =
  | 'MENUNGGU'
  | 'DISETUJUI'
  | 'DITOLAK'
  | 'DIBATALKAN'
  | 'SELESAI';

export const ROOM_CATEGORIES: RoomCategory[] = [
  'Ruang Kelas',
  'Aula',
  'Auditorium',
  'Ruang Rapat',
  'Laboratorium',
  'Gedung Serbaguna',
];

export const FAKULTAS_LIST: string[] = [
  'Fakultas Ilmu Tarbiyah dan Keguruan (FITK)',
  'Fakultas Syariah (FS)',
  'Fakultas Ekonomi dan Bisnis Islam (FEBI)',
  'Fakultas Ushuluddin dan Adab (FUA)',
  'Fakultas Dakwah dan Komunikasi Islam (FDKI)',
  'Pascasarjana (S2 & S3)',
];

export const PRODI_BY_FAKULTAS: Record<string, string[]> = {
  'Fakultas Ilmu Tarbiyah dan Keguruan (FITK)': [
    'Pendidikan Agama Islam (PAI)',
    'Pendidikan Bahasa Arab (PBA)',
    'Tadris Bahasa Inggris',
    'Tadris Bahasa Indonesia',
    'Tadris Matematika',
    'Tadris Biologi',
    'Tadris Ilmu Pengetahuan Sosial (IPS)',
    'Pendidikan Guru Madrasah Ibtidaiyah (PGMI)',
    'Pendidikan Islam Anak Usia Dini (PIAUD)',
    'Manajemen Pendidikan Islam (MPI)',
    'Informatika',
    'Matematika',
    'PJJ Pendidikan Agama Islam (PJJ PAI)',
    'PJJ Pendidikan Guru Madrasah Ibtidaiyah (PJJ PGMI)',
    'PJJ Pendidikan Bahasa Arab (PJJ PBA)',
  ],
  'Fakultas Syariah (FS)': [
    'Hukum Keluarga Islam (Ahwal Syakhshiyyah)',
    'Hukum Ekonomi Syariah (Muamalah)',
    'Hukum Tata Negara (Siyasah Syar\'iyyah)',
    'Ilmu Falak',
    'PJJ Hukum Keluarga Islam',
  ],
  'Fakultas Ekonomi dan Bisnis Islam (FEBI)': [
    'Ekonomi Syariah',
    'Perbankan Syariah',
    'Akuntansi Syariah',
    'Pariwisata Syariah',
    'Bioteknologi',
  ],
  'Fakultas Ushuluddin dan Adab (FUA)': [
    'Ilmu Al-Qur\'an dan Tafsir (IAT)',
    'Ilmu Hadis',
    'Aqidah dan Filsafat Islam (AFI)',
    'Bahasa dan Sastra Arab (BSA)',
    'Sejarah Peradaban Islam (SPI)',
    'Tasawuf dan Psikoterapi',
    'PJJ Sejarah Peradaban Islam',
  ],
  'Fakultas Dakwah dan Komunikasi Islam (FDKI)': [
    'Komunikasi dan Penyiaran Islam (KPI)',
    'Bimbingan dan Konseling Islam (BKI)',
    'Pengembangan Masyarakat Islam (PMI)',
  ],
  'Pascasarjana (S2 & S3)': [
    'S2 Pendidikan Agama Islam (PAI)',
    'S2 Manajemen Pendidikan Islam (MPI)',
    'S2 Hukum Keluarga Islam (HKI)',
    'S2 Ekonomi Syariah',
    'S2 Sejarah Peradaban Islam (SPI)',
    'S2 Pengembangan Masyarakat Islam (PMI)',
    'S2 PJJ Pendidikan Agama Islam (PJJ PAI)',
    'S3 Pendidikan Agama Islam (PAI)',
    'S3 Hukum Keluarga Islam (HKI)',
    'S3 Ekonomi Syariah',
  ],
};

export const ROOM_STATUS_LABEL: Record<RoomStatus, string> = {
  TERSEDIA: 'Tersedia',
  PEMELIHARAAN: 'Pemeliharaan',
  TIDAK_TERSEDIA: 'Tidak Tersedia',
};

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  MENUNGGU: 'Menunggu Persetujuan',
  DISETUJUI: 'Disetujui',
  DITOLAK: 'Ditolak',
  DIBATALKAN: 'Dibatalkan',
  SELESAI: 'Selesai',
};

export interface AuthUser {
  id: number;
  email: string;
  role: UserRole;
  fullName: string;
  isActive: boolean;
  student?: StudentProfile | null;
}

export interface StudentProfile {
  id: number;
  userId: number;
  nim: string;
  fakultas: string;
  prodi: string;
  kelas: string;
  noHp: string;
  angkatan?: string;
}

export interface StudentRecord extends StudentProfile {
  email: string;
  fullName: string;
  isActive: boolean;
  createdAt: string;
}

export interface FacilityItem {
  id: number;
  name: string;
  category: string;
  unit: string;
  description: string;
  quantity?: number;
  conditionNote?: string;
}

export interface RoomRecord {
  id: number;
  code: string;
  name: string;
  category: RoomCategory;
  building: string;
  floor: string;
  capacity: number;
  imageUrl: string;
  description: string;
  status: RoomStatus;
  facilities: FacilityItem[];
  createdAt: string;
  updatedAt: string;
}

export interface BookingRecord {
  id: number;
  bookingCode: string;
  roomId: number;
  roomCode?: string;
  roomName?: string;
  roomCategory?: RoomCategory;
  roomBuilding?: string;
  roomCapacity?: number;
  studentUserId: number | null;
  borrowerName: string;
  borrowerNim: string;
  borrowerFakultas: string;
  borrowerProdi: string;
  borrowerKelas: string;
  borrowerPhone: string;
  borrowerEmail: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  participants: number;
  purpose: string;
  description: string;
  letterFilePath: string | null;
  letterOriginalName: string | null;
  status: BookingStatus;
  adminNote: string | null;
  processedByName?: string | null;
  processedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: number;
  userId: number | null;
  targetRole: UserRole | null;
  title: string;
  message: string;
  type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  relatedBookingId: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface AnnouncementRecord {
  id: number;
  title: string;
  content: string;
  category: 'UMUM' | 'JADWAL' | 'PERATURAN' | 'PEMELIHARAAN';
  isPublished: boolean;
  authorName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLogRecord {
  id: number;
  userId: number | null;
  userName: string;
  userRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string;
  createdAt: string;
}

export interface AppSettings {
  campusName: string;
  unitName: string;
  openHour: string;
  closeHour: string;
  maxAdvanceDays: number;
  allowStudentCancelApproved: boolean;
  requireLetterForLargeRoom: boolean;
  largeRoomThreshold: number;
}

export interface AvailabilityResult {
  room: RoomRecord;
  date: string;
  isRoomOperational: boolean;
  hasConflict: boolean;
  conflictingBookings: BookingRecord[];
  occupiedSlots: Array<{
    id: number;
    bookingCode: string;
    startTime: string;
    endTime: string;
    purpose: string;
    borrowerName: string;
    status: BookingStatus;
  }>;
  freeSlots: Array<{
    startTime: string;
    endTime: string;
  }>;
}

export interface AdminDashboardStats {
  totalStudents: number;
  totalRooms: number;
  totalBookings: number;
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  ongoingCount: number;
  todaySchedules: BookingRecord[];
  recentBookings: BookingRecord[];
  monthlyStats: Array<{
    month: string;
    label: string;
    total: number;
    approved: number;
    pending: number;
    rejected: number;
  }>;
}

export interface StudentDashboardStats {
  totalMyBookings: number;
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  completedCount: number;
  availableRoomsCount: number;
  recentMyBookings: BookingRecord[];
  announcements: AnnouncementRecord[];
}
