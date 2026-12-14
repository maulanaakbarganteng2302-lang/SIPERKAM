import {
  Activity,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Megaphone,
  Plus,
  Printer,
  Save,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import {
  apiFetch,
  downloadProtectedFile,
  formatTanggal,
  formatTimestamp,
} from '../lib/api.ts';
import {
  exportBookingsToExcel,
  exportBookingsToPdf,
  type ReportSummary,
} from '../lib/exportReport.ts';
import {
  BOOKING_STATUS_LABEL,
  FAKULTAS_LIST,
  PRODI_BY_FAKULTAS,
  ROOM_CATEGORIES,
  type ActivityLogRecord,
  type AdminDashboardStats,
  type AnnouncementRecord,
  type AppSettings,
  type AuthUser,
  type BookingRecord,
  type BookingStatus,
  type RoomRecord,
  type StudentRecord,
} from '../shared/types.ts';
import { BookingFormView } from './SharedViews.tsx';
import { BookingStatusBadge } from './StatusBadge.tsx';

// ==================================================
// 1. DASHBOARD ADMIN + GRAFIK BULANAN
// ==================================================

export function AdminDashboardView({
  onGoToBookings,
}: {
  onGoToBookings: () => void;
}) {
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<AdminDashboardStats>('/api/admin/dashboard')
      .then(setStats)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !stats) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  const maxMonthly = Math.max(1, ...stats.monthlyStats.map((m) => m.total));

  const kpis = [
    { label: 'Mahasiswa Terdaftar', value: stats.totalStudents, Icon: Users, accent: 'text-[#0B1F3A]' },
    { label: 'Total Ruangan', value: stats.totalRooms, Icon: Building2, accent: 'text-[#0B1F3A]' },
    { label: 'Total Pengajuan', value: stats.totalBookings, Icon: ClipboardList, accent: 'text-[#0B1F3A]' },
    { label: 'Menunggu Persetujuan', value: stats.pendingCount, Icon: Clock, accent: 'text-amber-700' },
    { label: 'Pengajuan Disetujui', value: stats.approvedCount, Icon: CheckCircle2, accent: 'text-emerald-700' },
    { label: 'Pengajuan Ditolak', value: stats.rejectedCount, Icon: XCircle, accent: 'text-rose-700' },
    { label: 'Sedang Berlangsung', value: stats.ongoingCount, Icon: Activity, accent: 'text-sky-700' },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-gradient-to-r from-[#07162B] via-[#0E2748] to-[#1B3D6D] text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold tracking-tight">Ringkasan Operasional SIPERKAM</h3>
          <p className="text-xs sm:text-sm text-slate-200 mt-1">
            Pantau statistik pengajuan mahasiswa, jadwal ruangan hari ini, dan tren peminjaman bulanan.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToBookings}
          className="rounded-lg bg-white text-[#0B1F3A] px-4 py-2 text-xs font-bold hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          Kelola Pengajuan ({stats.pendingCount} Menunggu)
        </button>
      </div>

      {/* 7 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-7 gap-3.5">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 leading-snug">{k.label}</span>
              <k.Icon className={`h-4 w-4 shrink-0 ${k.accent}`} aria-hidden="true" />
            </div>
            <p className={`mt-3 text-2xl font-bold font-mono tabular-nums ${k.accent}`}>
              {k.value}
            </p>
          </div>
        ))}
      </div>

      {/* Grafik Statistik Peminjaman Berdasarkan Bulan + Jadwal Hari Ini */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
            <div>
              <h4 className="text-base font-bold text-[#0B1F3A] flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#0E2748]" />
                <span>Statistik Peminjaman Berdasarkan Bulan</span>
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">Rekapitulasi 6 bulan terakhir (total vs disetujui/selesai)</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#0B1F3A]" />
                <span>Disetujui / Selesai</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-amber-400" />
                <span>Menunggu</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-rose-400" />
                <span>Ditolak</span>
              </span>
            </div>
          </div>

          <div className="h-60 flex items-end justify-between gap-3 sm:gap-5 pt-6 border-b border-slate-200 pb-2 px-2">
            {stats.monthlyStats.map((m) => {
              const approvedPct = Math.round((m.approved / maxMonthly) * 100);
              const pendingPct = Math.round((m.pending / maxMonthly) * 100);
              const rejectedPct = Math.round((m.rejected / maxMonthly) * 100);

              return (
                <div key={m.month} className="flex-1 flex flex-col items-center h-full justify-end group">
                  <span className="text-xs font-mono tabular-nums font-bold text-[#0B1F3A] mb-1.5">
                    {m.total}
                  </span>
                  <div className="w-full max-w-[44px] flex-1 flex flex-col justify-end gap-0.5">
                    {m.rejected > 0 && (
                      <div
                        style={{ height: `${Math.max(6, rejectedPct)}%` }}
                        className="w-full bg-rose-400 rounded-t-sm transition-all"
                        title={`Ditolak: ${m.rejected}`}
                      />
                    )}
                    {m.pending > 0 && (
                      <div
                        style={{ height: `${Math.max(6, pendingPct)}%` }}
                        className="w-full bg-amber-400 transition-all"
                        title={`Menunggu: ${m.pending}`}
                      />
                    )}
                    {m.approved > 0 && (
                      <div
                        style={{ height: `${Math.max(8, approvedPct)}%` }}
                        className="w-full bg-[#0B1F3A] rounded-b-sm transition-all"
                        title={`Disetujui/Selesai: ${m.approved}`}
                      />
                    )}
                    {m.total === 0 && <div className="w-full h-1 bg-slate-200 rounded" />}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3 sm:gap-5 px-2 pt-2">
            {stats.monthlyStats.map((m) => (
              <div key={m.month} className="flex-1 text-center text-xs font-medium text-slate-600">
                {m.label}
              </div>
            ))}
          </div>
        </div>

        {/* Jadwal Peminjaman Hari Ini */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h4 className="text-base font-bold text-[#0B1F3A] flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#0E2748]" />
              <span>Jadwal Hari Ini</span>
            </h4>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {stats.todaySchedules.length} agenda
            </span>
          </div>

          <div className="mt-4 space-y-3 flex-1 overflow-y-auto max-h-64">
            {stats.todaySchedules.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-10">
                Tidak ada jadwal peminjaman ruangan untuk hari ini.
              </p>
            ) : (
              stats.todaySchedules.map((b) => (
                <div key={b.id} className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-xs font-bold text-[#0B1F3A]">
                      {b.startTime} – {b.endTime}
                    </span>
                    <BookingStatusBadge status={b.status} />
                  </div>
                  <p className="text-sm font-semibold text-slate-900 line-clamp-1">{b.purpose}</p>
                  <p className="text-xs text-slate-500">
                    {b.roomName} · {b.borrowerName}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Pengajuan Terbaru */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h4 className="text-base font-bold text-[#0B1F3A]">Pengajuan Peminjaman Terbaru</h4>
          <button
            type="button"
            onClick={onGoToBookings}
            className="text-xs font-semibold text-[#0E2748] hover:underline"
          >
            Lihat Semua
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Kode</th>
                <th className="py-3 px-4">Peminjam</th>
                <th className="py-3 px-4">Ruangan</th>
                <th className="py-3 px-4">Tanggal &amp; Jam</th>
                <th className="py-3 px-4">Keperluan</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {stats.recentBookings.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold text-[#0B1F3A]">
                    {b.bookingCode}
                  </td>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900 text-xs sm:text-sm">{b.borrowerName}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">{b.borrowerNim}</p>
                  </td>
                  <td className="py-3 px-4 text-xs sm:text-sm">{b.roomName}</td>
                  <td className="py-3 px-4 text-xs font-mono tabular-nums whitespace-nowrap">
                    {formatTanggal(b.bookingDate)} · {b.startTime}–{b.endTime}
                  </td>
                  <td className="py-3 px-4 text-xs sm:text-sm max-w-xs truncate">{b.purpose}</td>
                  <td className="py-3 px-4">
                    <BookingStatusBadge status={b.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ==================================================
// 2. PENGAJUAN & RIWAYAT PEMINJAMAN (ADMIN FULL CONTROL)
// ==================================================

export function AdminBookingsView({
  user,
  mode,
  onToast,
}: {
  user: AuthUser;
  mode: 'bookings' | 'history';
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState(mode === 'history' ? 'ALL' : 'MENUNGGU');
  const [roomFilter, setRoomFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const [detailBooking, setDetailBooking] = useState<BookingRecord | null>(null);
  const [editingBooking, setEditingBooking] = useState<BookingRecord | null>(null);
  const [creatingBooking, setCreatingBooking] = useState(false);

  const [statusNote, setStatusNote] = useState('');
  const [processingId, setProcessingId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, rRes] = await Promise.all([
        apiFetch<{ bookings: BookingRecord[] }>(
          `/api/admin/bookings?status=${statusFilter}&roomId=${roomFilter}&search=${encodeURIComponent(search)}`,
        ),
        apiFetch<{ rooms: RoomRecord[] }>('/api/rooms'),
      ]);
      setBookings(bRes.bookings);
      setRooms(rRes.rooms);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memuat daftar peminjaman.', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, roomFilter, search, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleStatusChange = async (
    bookingId: number,
    nextStatus: BookingStatus,
    note?: string,
  ) => {
    setProcessingId(bookingId);
    try {
      await apiFetch(`/api/admin/bookings/${bookingId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, adminNote: note ?? statusNote }),
      });
      onToast(`Status peminjaman diubah menjadi ${BOOKING_STATUS_LABEL[nextStatus]}.`, 'success');
      setDetailBooking(null);
      setStatusNote('');
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengubah status.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleDelete = async (booking: BookingRecord) => {
    try {
      await apiFetch(`/api/admin/bookings/${booking.id}`, { method: 'DELETE' });
      onToast(`Pengajuan ${booking.bookingCode} berhasil dihapus.`, 'success');
      if (detailBooking?.id === booking.id) setDetailBooking(null);
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menghapus pengajuan.', 'error');
    }
  };

  if (creatingBooking || editingBooking) {
    return (
      <BookingFormView
        user={user}
        initialBooking={editingBooking}
        onSuccess={() => {
          setCreatingBooking(false);
          setEditingBooking(null);
          loadData();
        }}
        onCancel={() => {
          setCreatingBooking(false);
          setEditingBooking(null);
        }}
        onToast={onToast}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold text-[#0B1F3A]">
            {mode === 'history' ? 'Riwayat Seluruh Peminjaman' : 'Kelola Pengajuan Peminjaman'}
          </h3>
          <p className="text-sm text-slate-600 mt-0.5">
            Admin memiliki akses penuh untuk memeriksa, menyetujui, menolak, mengedit data, mengubah status, atau menghapus pengajuan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreatingBooking(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865] whitespace-nowrap shrink-0 self-start"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Peminjaman</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode, nama, NIM, keperluan..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">Semua Status</option>
          {(['MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN', 'SELESAI'] as BookingStatus[]).map(
            (st) => (
              <option key={st} value={st}>
                {BOOKING_STATUS_LABEL[st]}
              </option>
            ),
          )}
        </select>
        <select
          value={roomFilter}
          onChange={(e) => setRoomFilter(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">Semua Ruangan</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>

      {/* Tabel Data Peminjaman */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="h-48 animate-pulse" />
        ) : bookings.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            Tidak ada data peminjaman yang sesuai filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Kode</th>
                  <th className="py-3 px-4">Peminjam</th>
                  <th className="py-3 px-4">Ruangan</th>
                  <th className="py-3 px-4">Jadwal</th>
                  <th className="py-3 px-4">Keperluan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold text-[#0B1F3A] whitespace-nowrap">
                      {b.bookingCode}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{b.borrowerName}</p>
                      <p className="text-xs text-slate-500">
                        NIM {b.borrowerNim} · {b.borrowerProdi}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-800">{b.roomName}</p>
                      <p className="text-xs text-slate-500 tabular-nums">{b.participants} peserta</p>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                      <p className="font-semibold text-slate-800">{formatTanggal(b.bookingDate)}</p>
                      <p className="text-slate-500">
                        {b.startTime} – {b.endTime}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs max-w-xs">
                      <p className="font-medium text-slate-800 line-clamp-1">{b.purpose}</p>
                      {b.letterOriginalName && (
                        <button
                          type="button"
                          onClick={() =>
                            b.letterFilePath &&
                            downloadProtectedFile(b.letterFilePath, b.letterOriginalName)
                          }
                          className="text-[11px] font-semibold text-[#0E2748] hover:underline mt-0.5 inline-flex items-center gap-1"
                        >
                          <Download className="h-3 w-3" />
                          <span>Unduh Surat</span>
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <BookingStatusBadge status={b.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailBooking(b);
                            setStatusNote(b.adminNote ?? '');
                          }}
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Proses</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingBooking(b)}
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-100 inline-flex items-center gap-1"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(b)}
                          className="rounded-md border border-rose-200 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                          aria-label="Hapus pengajuan"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Detail & Persetujuan Admin */}
      {detailBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="text-xs font-mono font-semibold text-[#0E2748]">
                  {detailBooking.bookingCode}
                </p>
                <h4 className="text-lg font-bold text-[#0B1F3A] mt-0.5">
                  Detail &amp; Persetujuan Peminjaman
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setDetailBooking(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="rounded-lg border border-slate-200 p-3.5 space-y-1.5">
                <p className="font-bold text-[#0B1F3A]">Identitas Peminjam</p>
                <p>Nama: <strong>{detailBooking.borrowerName}</strong></p>
                <p>NIM: <span className="font-mono">{detailBooking.borrowerNim}</span></p>
                <p>Fakultas: {detailBooking.borrowerFakultas}</p>
                <p>Prodi / Kelas: {detailBooking.borrowerProdi} ({detailBooking.borrowerKelas})</p>
                <p>Kontak: {detailBooking.borrowerPhone} · {detailBooking.borrowerEmail}</p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3.5 space-y-1.5">
                <p className="font-bold text-[#0B1F3A]">Jadwal &amp; Ruangan</p>
                <p>Ruangan: <strong>{detailBooking.roomName}</strong></p>
                <p>Tanggal: <span className="font-mono">{formatTanggal(detailBooking.bookingDate)}</span></p>
                <p>Waktu: <span className="font-mono">{detailBooking.startTime} – {detailBooking.endTime} WIB</span></p>
                <p>Jumlah Peserta: <span className="font-mono">{detailBooking.participants} orang</span></p>
                <div className="pt-1">
                  <BookingStatusBadge status={detailBooking.status} />
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5 text-xs space-y-2">
              <p className="font-bold text-[#0B1F3A]">Keperluan &amp; Deskripsi Kegiatan</p>
              <p className="font-semibold text-slate-800">{detailBooking.purpose}</p>
              <p className="text-slate-600 leading-relaxed">{detailBooking.description}</p>
              {detailBooking.letterFilePath && (
                <button
                  type="button"
                  onClick={() =>
                    downloadProtectedFile(
                      detailBooking.letterFilePath!,
                      detailBooking.letterOriginalName,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh Surat Permohonan ({detailBooking.letterOriginalName})</span>
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Catatan Admin / Alasan Penolakan (wajib jika ditolak)
              </label>
              <textarea
                rows={2}
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
                placeholder="Tuliskan catatan persetujuan atau alasan penolakan..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  const target = detailBooking;
                  setDetailBooking(null);
                  setEditingBooking(target);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Edit Data Lengkap</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={processingId === detailBooking.id}
                  onClick={() => handleStatusChange(detailBooking.id, 'DITOLAK')}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                >
                  Tolak
                </button>
                <button
                  type="button"
                  disabled={processingId === detailBooking.id}
                  onClick={() => handleStatusChange(detailBooking.id, 'SELESAI')}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                >
                  Tandai Selesai
                </button>
                <button
                  type="button"
                  disabled={processingId === detailBooking.id}
                  onClick={() => handleStatusChange(detailBooking.id, 'DISETUJUI')}
                  className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865]"
                >
                  Setujui Pengajuan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==================================================
// 3. MANAJEMEN DATA MAHASISWA & AKUN PENGGUNA
// ==================================================

export function AdminStudentsView({
  onToast,
}: {
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [tab, setTab] = useState<'students' | 'users'>('students');
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [allUsers, setAllUsers] = useState<
    Array<{
      id: number;
      email: string;
      role: string;
      fullName: string;
      isActive: boolean;
      nim: string | null;
      fakultas: string | null;
      createdAt: string;
    }>
  >([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [fakultasFilter, setFakultasFilter] = useState('ALL');
  const [prodiFilter, setProdiFilter] = useState('ALL');

  const [showStudentModal, setShowStudentModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [sName, setSName] = useState('');
  const [sNim, setSNim] = useState('');
  const [sFakultas, setSFakultas] = useState(FAKULTAS_LIST[0]);
  const [sProdi, setSProdi] = useState(PRODI_BY_FAKULTAS[FAKULTAS_LIST[0]][0]);
  const [sKelas, setSKelas] = useState('');
  const [sAngkatan, setSAngkatan] = useState('2024');
  const [sPhone, setSPhone] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sPassword, setSPassword] = useState('');
  const [sActive, setSActive] = useState(true);

  const [showAdminModal, setShowAdminModal] = useState(false);
  const [aName, setAName] = useState('');
  const [aEmail, setAEmail] = useState('');
  const [aPassword, setAPassword] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, uRes] = await Promise.all([
        apiFetch<{ students: StudentRecord[] }>(
          `/api/admin/students?search=${encodeURIComponent(search)}&fakultas=${encodeURIComponent(fakultasFilter)}&prodi=${encodeURIComponent(prodiFilter)}`,
        ),
        apiFetch<{ users: typeof allUsers }>('/api/admin/users'),
      ]);
      setStudents(sRes.students);
      setAllUsers(uRes.users);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memuat data mahasiswa.', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, fakultasFilter, prodiFilter, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateStudent = () => {
    setEditingStudent(null);
    setSName('');
    setSNim('');
    setSFakultas(FAKULTAS_LIST[0]);
    setSProdi(PRODI_BY_FAKULTAS[FAKULTAS_LIST[0]][0]);
    setSKelas('');
    setSAngkatan('2024');
    setSPhone('');
    setSEmail('');
    setSPassword('');
    setSActive(true);
    setShowStudentModal(true);
  };

  const openEditStudent = (st: StudentRecord) => {
    setEditingStudent(st);
    setSName(st.fullName);
    setSNim(st.nim);
    setSFakultas(st.fakultas);
    setSProdi(st.prodi);
    setSKelas(st.kelas);
    setSAngkatan(st.angkatan ?? '2024');
    setSPhone(st.noHp);
    setSEmail(st.email);
    setSPassword('');
    setSActive(st.isActive);
    setShowStudentModal(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingStudent) {
        const payload: Record<string, unknown> = {
          fullName: sName,
          email: sEmail,
          nim: sNim,
          fakultas: sFakultas,
          prodi: sProdi,
          kelas: sKelas,
          noHp: sPhone,
          angkatan: sAngkatan,
          isActive: sActive,
        };
        if (sPassword.trim()) payload.newPassword = sPassword;
        await apiFetch(`/api/admin/students/${editingStudent.userId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('Data mahasiswa berhasil diperbarui.', 'success');
      } else {
        await apiFetch('/api/admin/students', {
          method: 'POST',
          body: JSON.stringify({
            fullName: sName,
            email: sEmail,
            nim: sNim,
            fakultas: sFakultas,
            prodi: sProdi,
            kelas: sKelas,
            noHp: sPhone,
            angkatan: sAngkatan,
            password: sPassword,
          }),
        });
        onToast('Mahasiswa baru berhasil ditambahkan.', 'success');
      }
      setShowStudentModal(false);
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyimpan data mahasiswa.', 'error');
    }
  };

  const handleToggleActive = async (userId: number) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/toggle-active`, { method: 'PATCH' });
      onToast('Status keaktifan akun diperbarui.', 'success');
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengubah status akun.', 'error');
    }
  };

  const handleDeleteStudent = async (st: StudentRecord) => {
    try {
      await apiFetch(`/api/admin/students/${st.userId}`, { method: 'DELETE' });
      onToast(`Akun mahasiswa ${st.fullName} dihapus.`, 'success');
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menghapus akun mahasiswa.', 'error');
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/users/admin', {
        method: 'POST',
        body: JSON.stringify({ fullName: aName, email: aEmail, password: aPassword }),
      });
      onToast('Akun administrator baru berhasil ditambahkan.', 'success');
      setShowAdminModal(false);
      setAName('');
      setAEmail('');
      setAPassword('');
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menambah admin.', 'error');
    }
  };

  const prodiOptions =
    fakultasFilter === 'ALL'
      ? Object.values(PRODI_BY_FAKULTAS).flat()
      : PRODI_BY_FAKULTAS[fakultasFilter] ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold text-[#0B1F3A]">Manajemen Data Mahasiswa &amp; Pengguna</h3>
          <p className="text-sm text-slate-600 mt-0.5">
            Kelola identitas mahasiswa terdaftar, aktivasi akun, serta hak akses pengguna sistem.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('students')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                tab === 'students' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
              }`}
            >
              Data Mahasiswa
            </button>
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                tab === 'users' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
              }`}
            >
              Semua Akun Pengguna
            </button>
          </div>
          {tab === 'students' ? (
            <button
              type="button"
              onClick={openCreateStudent}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163865] whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-4 w-4" />
              <span>Tambah Mahasiswa</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowAdminModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163865] whitespace-nowrap shrink-0"
            >
              <Shield className="h-4 w-4" />
              <span>Tambah Admin</span>
            </button>
          )}
        </div>
      </div>

      {tab === 'students' ? (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau NIM mahasiswa..."
                className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <select
              value={fakultasFilter}
              onChange={(e) => {
                setFakultasFilter(e.target.value);
                setProdiFilter('ALL');
              }}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              <option value="ALL">Semua Fakultas</option>
              {FAKULTAS_LIST.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
            <select
              value={prodiFilter}
              onChange={(e) => setProdiFilter(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              <option value="ALL">Semua Program Studi</option>
              {prodiOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loading ? (
              <div className="h-44 animate-pulse" />
            ) : students.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">
                Tidak ada data mahasiswa ditemukan.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">NIM</th>
                      <th className="py-3 px-4">Nama &amp; Email</th>
                      <th className="py-3 px-4">Fakultas / Prodi</th>
                      <th className="py-3 px-4">Kelas / HP</th>
                      <th className="py-3 px-4">Status Akun</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {students.map((st) => (
                      <tr key={st.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono tabular-nums text-xs font-bold text-[#0B1F3A]">
                          {st.nim}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{st.fullName}</p>
                          <p className="text-xs text-slate-500">{st.email}</p>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <p className="font-medium text-slate-800">{st.fakultas}</p>
                          <p className="text-slate-500">{st.prodi}</p>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <p className="font-medium text-slate-800">{st.kelas}</p>
                          <p className="text-slate-500 font-mono tabular-nums">{st.noHp}</p>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${
                              st.isActive
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}
                          >
                            {st.isActive ? (
                              <UserCheck className="h-3.5 w-3.5" />
                            ) : (
                              <UserX className="h-3.5 w-3.5" />
                            )}
                            <span>{st.isActive ? 'Aktif' : 'Nonaktif'}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditStudent(st)}
                              className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-100"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(st.userId)}
                              className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              {st.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStudent(st)}
                              className="rounded-md border border-rose-200 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                              aria-label="Hapus mahasiswa"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Nama Lengkap</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {allUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4 font-semibold text-slate-900">{u.fullName}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">{u.email}</td>
                    <td className="py-3 px-4 font-mono text-xs font-bold text-[#0B1F3A]">{u.role}</td>
                    <td className="py-3 px-4 text-xs">
                      {u.isActive ? 'Aktif' : 'Nonaktif'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(u.id)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {u.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Tambah/Edit Mahasiswa */}
      {showStudentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <form
            onSubmit={handleSaveStudent}
            className="bg-white rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-lg font-bold text-[#0B1F3A]">
                {editingStudent ? 'Edit Data Mahasiswa' : 'Tambah Mahasiswa Baru'}
              </h4>
              <button type="button" onClick={() => setShowStudentModal(false)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
                <input type="text" required value={sName} onChange={(e) => setSName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NIM</label>
                <input type="text" required value={sNim} onChange={(e) => setSNim(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fakultas</label>
                <select
                  value={sFakultas}
                  onChange={(e) => {
                    const nf = e.target.value;
                    setSFakultas(nf);
                    setSProdi((PRODI_BY_FAKULTAS[nf] ?? [])[0] ?? '');
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {FAKULTAS_LIST.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Program Studi</label>
                <select value={sProdi} onChange={(e) => setSProdi(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                  {(PRODI_BY_FAKULTAS[sFakultas] ?? [sProdi]).map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
                <input type="text" required value={sKelas} onChange={(e) => setSKelas(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Angkatan</label>
                <input type="text" required value={sAngkatan} onChange={(e) => setSAngkatan(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor HP</label>
                <input type="text" required value={sPhone} onChange={(e) => setSPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                <input type="email" required value={sEmail} onChange={(e) => setSEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {editingStudent ? 'Kata Sandi Baru (kosongkan jika tidak diubah)' : 'Kata Sandi'}
                </label>
                <input
                  type="password"
                  required={!editingStudent}
                  minLength={6}
                  value={sPassword}
                  onChange={(e) => setSPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            {editingStudent && (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={sActive} onChange={(e) => setSActive(e.target.checked)} />
                <span>Akun Mahasiswa Aktif</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setShowStudentModal(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">Batal</button>
              <button type="submit" className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865]">Simpan Data</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tambah Admin */}
      {showAdminModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <form onSubmit={handleCreateAdmin} className="bg-white rounded-xl max-w-md w-full border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-bold text-[#0B1F3A]">Tambah Akun Administrator</h4>
              <button type="button" onClick={() => setShowAdminModal(false)}><X className="h-4 w-4 text-slate-500" /></button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
              <input type="text" required value={aName} onChange={(e) => setAName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Administrator</label>
              <input type="email" required value={aEmail} onChange={(e) => setAEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kata Sandi</label>
              <input type="password" required minLength={6} value={aPassword} onChange={(e) => setAPassword(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdminModal(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
              <button type="submit" className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white">Simpan Admin</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ==================================================
// 4. MANAJEMEN LAPORAN (PDF, EXCEL, CETAK)
// ==================================================

export function AdminReportsView({
  campusName,
  onToast,
}: {
  campusName: string;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [summary, setSummary] = useState<ReportSummary>({
    total: 0,
    menunggu: 0,
    disetujui: 0,
    ditolak: 0,
    dibatalkan: 0,
    selesai: 0,
    totalParticipants: 0,
  });

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [roomId, setRoomId] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  const [fakultas, setFakultas] = useState('ALL');
  const [prodi, setProdi] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');

  useEffect(() => {
    apiFetch<{ rooms: RoomRecord[] }>('/api/rooms').then((res) => setRooms(res.rooms));
  }, []);

  const loadReport = useCallback(async () => {
    const params = new URLSearchParams({
      dateFrom,
      dateTo,
      month,
      year,
      roomId,
      category,
      fakultas,
      prodi,
      status,
      search,
    });
    try {
      const res = await apiFetch<{ bookings: BookingRecord[]; summary: ReportSummary }>(
        `/api/admin/reports?${params.toString()}`,
      );
      setBookings(res.bookings);
      setSummary(res.summary);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memuat laporan.', 'error');
    }
  }, [dateFrom, dateTo, month, year, roomId, category, fakultas, prodi, status, search, onToast]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const filterLabel = [
    dateFrom && `Dari ${dateFrom}`,
    dateTo && `Sampai ${dateTo}`,
    month && `Bulan ${month}`,
    year && `Tahun ${year}`,
    category !== 'ALL' && category,
    fakultas !== 'ALL' && fakultas,
    status !== 'ALL' && BOOKING_STATUS_LABEL[status as BookingStatus],
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h3 className="text-xl font-bold text-[#0B1F3A]">Laporan Peminjaman Ruangan</h3>
          <p className="text-sm text-slate-600 mt-0.5">
            Filter data berdasarkan periode, ruangan, fakultas, atau status, lalu unduh sebagai PDF, Excel, atau cetak.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportBookingsToPdf(bookings, summary, campusName, filterLabel)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163865] whitespace-nowrap"
          >
            <FileText className="h-4 w-4" />
            <span>Unduh PDF</span>
          </button>
          <button
            type="button"
            onClick={() => exportBookingsToExcel(bookings, summary, campusName)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Unduh Excel</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-4 w-4" />
            <span>Cetak Laporan</span>
          </button>
        </div>
      </div>

      {/* Filter Laporan */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 no-print">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal Mulai</label>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono" />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal Akhir</label>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono" />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Bulan</label>
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white">
            <option value="">Semua Bulan</option>
            {['01','02','03','04','05','06','07','08','09','10','11','12'].map((m) => (
              <option key={m} value={m}>Bulan {m}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tahun</label>
          <input type="number" placeholder="2026" value={year} onChange={(e) => setYear(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono" />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Pencarian</label>
          <input type="text" placeholder="Nama / NIM / Kode..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs" />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nama Ruangan</label>
          <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white">
            <option value="ALL">Semua Ruangan</option>
            {rooms.map((r) => (<option key={r.id} value={r.id}>{r.name}</option>))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Jenis Ruangan</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white">
            <option value="ALL">Semua Jenis</option>
            {ROOM_CATEGORIES.map((c) => (<option key={c} value={c}>{c}</option>))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Fakultas</label>
          <select value={fakultas} onChange={(e) => { setFakultas(e.target.value); setProdi('ALL'); }} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white">
            <option value="ALL">Semua Fakultas</option>
            {FAKULTAS_LIST.map((f) => (<option key={f} value={f}>{f}</option>))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Program Studi</label>
          <select value={prodi} onChange={(e) => setProdi(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white">
            <option value="ALL">Semua Prodi</option>
            {(fakultas === 'ALL' ? Object.values(PRODI_BY_FAKULTAS).flat() : PRODI_BY_FAKULTAS[fakultas] ?? []).map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Status Peminjaman</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white">
            <option value="ALL">Semua Status</option>
            {(['MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN', 'SELESAI'] as BookingStatus[]).map((st) => (
              <option key={st} value={st}>{BOOKING_STATUS_LABEL[st]}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Rekapitulasi */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'Total Data', val: summary.total },
          { label: 'Disetujui', val: summary.disetujui },
          { label: 'Selesai', val: summary.selesai },
          { label: 'Menunggu', val: summary.menunggu },
          { label: 'Ditolak', val: summary.ditolak },
          { label: 'Dibatalkan', val: summary.dibatalkan },
          { label: 'Total Peserta', val: summary.totalParticipants },
        ].map((item) => (
          <div key={item.label} className="bg-white border border-slate-200 rounded-xl p-3.5">
            <p className="text-[11px] text-slate-500 font-medium">{item.label}</p>
            <p className="text-xl font-bold font-mono tabular-nums text-[#0B1F3A] mt-1">{item.val}</p>
          </div>
        ))}
      </div>

      {/* Tabel Laporan */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Kode</th>
                <th className="py-3 px-4">Tanggal &amp; Jam</th>
                <th className="py-3 px-4">Ruangan</th>
                <th className="py-3 px-4">Peminjam</th>
                <th className="py-3 px-4">Fakultas / Prodi</th>
                <th className="py-3 px-4">Peserta</th>
                <th className="py-3 px-4">Keperluan</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {bookings.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Tidak ada data laporan sesuai filter yang dipilih.
                  </td>
                </tr>
              ) : (
                bookings.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold">{b.bookingCode}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                      {formatTanggal(b.bookingDate)} · {b.startTime}–{b.endTime}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{b.roomName}</p>
                      <p className="text-xs text-slate-500">{b.roomCategory}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{b.borrowerName}</p>
                      <p className="text-xs text-slate-500 font-mono">{b.borrowerNim}</p>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p>{b.borrowerFakultas}</p>
                      <p className="text-slate-500">{b.borrowerProdi}</p>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">{b.participants}</td>
                    <td className="py-3 px-4 text-xs max-w-xs">{b.purpose}</td>
                    <td className="py-3 px-4"><BookingStatusBadge status={b.status} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ==================================================
// 5. PENGUMUMAN & PENGATURAN + LOG AKTIVITAS
// ==================================================

export function AdminAnnouncementsView({
  onToast,
}: {
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [list, setList] = useState<AnnouncementRecord[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<AnnouncementRecord | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<AnnouncementRecord['category']>('UMUM');
  const [isPublished, setIsPublished] = useState(true);

  const loadList = useCallback(async () => {
    const res = await apiFetch<{ announcements: AnnouncementRecord[] }>('/api/announcements');
    setList(res.announcements);
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setContent('');
    setCategory('UMUM');
    setIsPublished(true);
    setShowModal(true);
  };

  const openEdit = (item: AnnouncementRecord) => {
    setEditing(item);
    setTitle(item.title);
    setContent(item.content);
    setCategory(item.category);
    setIsPublished(item.isPublished);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = { title, content, category, isPublished };
      if (editing) {
        await apiFetch(`/api/admin/announcements/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('Pengumuman berhasil diperbarui.', 'success');
      } else {
        await apiFetch('/api/admin/announcements', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('Pengumuman baru berhasil diterbitkan.', 'success');
      }
      setShowModal(false);
      await loadList();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyimpan pengumuman.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    await apiFetch(`/api/admin/announcements/${id}`, { method: 'DELETE' });
    onToast('Pengumuman dihapus.', 'success');
    await loadList();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-[#0B1F3A]">Informasi &amp; Pengumuman Kampus</h3>
          <p className="text-sm text-slate-600 mt-0.5">
            Kelola informasi tata tertib, jadwal pemeliharaan, dan pengumuman layanan peminjaman ruangan.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865] self-start"
        >
          <Plus className="h-4 w-4" />
          <span>Buat Pengumuman</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {list.map((a) => (
          <div key={a.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold text-[#0E2748]">{a.category}</span>
                <span>{a.isPublished ? 'Dipublikasikan' : 'Draf'} · {formatTimestamp(a.createdAt)}</span>
              </div>
              <h4 className="text-base font-bold text-[#0B1F3A] mt-1.5">{a.title}</h4>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">{a.content}</p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => openEdit(a)} className="text-xs font-semibold text-[#0B1F3A] hover:underline">Edit</button>
              <button type="button" onClick={() => handleDelete(a.id)} className="text-xs font-semibold text-rose-600 hover:underline">Hapus</button>
            </div>
          </div>
        ))}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <form onSubmit={handleSave} className="bg-white rounded-xl max-w-lg w-full border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-bold text-[#0B1F3A]">{editing ? 'Edit Pengumuman' : 'Buat Pengumuman Baru'}</h4>
              <button type="button" onClick={() => setShowModal(false)}><X className="h-4 w-4 text-slate-500" /></button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Judul Pengumuman</label>
              <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
              <select value={category} onChange={(e) => setCategory(e.target.value as AnnouncementRecord['category'])} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                <option value="UMUM">UMUM</option>
                <option value="JADWAL">JADWAL</option>
                <option value="PERATURAN">PERATURAN</option>
                <option value="PEMELIHARAAN">PEMELIHARAAN</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Isi Pengumuman</label>
              <textarea rows={4} required value={content} onChange={(e) => setContent(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} />
              <span>Tampilkan pengumuman kepada mahasiswa</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold">Batal</button>
              <button type="submit" className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white">Simpan</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function AdminSettingsView({
  onSettingsUpdated,
  onToast,
}: {
  onSettingsUpdated: (s: AppSettings) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ settings: AppSettings }>('/api/admin/settings'),
      apiFetch<{ logs: ActivityLogRecord[] }>('/api/admin/activity-logs'),
    ]).then(([sRes, lRes]) => {
      setSettings(sRes.settings);
      setLogs(lRes.logs);
    });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: AppSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      onSettingsUpdated(res.settings);
      onToast('Pengaturan aplikasi berhasil disimpan.', 'success');
      const lRes = await apiFetch<{ logs: ActivityLogRecord[] }>('/api/admin/activity-logs');
      setLogs(lRes.logs);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-bold text-[#0B1F3A]">Pengaturan Aplikasi &amp; Log Aktivitas</h3>
        <p className="text-sm text-slate-600 mt-0.5">
          Konfigurasi identitas kampus, jam operasional peminjaman, kebijakan pembatalan, dan jejak audit sistem.
        </p>
      </div>

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h4 className="text-base font-bold text-[#0B1F3A] border-b border-slate-100 pb-2">
          Parameter Operasional Kampus
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Kampus / Institusi</label>
            <input type="text" required value={settings.campusName} onChange={(e) => setSettings({ ...settings, campusName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Unit Pengelola Sarana</label>
            <input type="text" required value={settings.unitName} onChange={(e) => setSettings({ ...settings, unitName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Buka Layanan</label>
            <input type="time" required value={settings.openHour} onChange={(e) => setSettings({ ...settings, openHour: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Tutup Layanan</label>
            <input type="time" required value={settings.closeHour} onChange={(e) => setSettings({ ...settings, closeHour: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Maksimal Hari Pengajuan ke Depan</label>
            <input type="number" min={1} max={365} value={settings.maxAdvanceDays} onChange={(e) => setSettings({ ...settings, maxAdvanceDays: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Batas Kapasitas Wajib Surat (Orang)</label>
            <input type="number" min={10} max={1000} value={settings.largeRoomThreshold} onChange={(e) => setSettings({ ...settings, largeRoomThreshold: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
        </div>

        <div className="space-y-2 pt-2">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={settings.allowStudentCancelApproved}
              onChange={(e) => setSettings({ ...settings, allowStudentCancelApproved: e.target.checked })}
            />
            <span>Izinkan mahasiswa membatalkan pengajuan berstatus Disetujui sebelum hari kegiatan</span>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={settings.requireLetterForLargeRoom}
              onChange={(e) => setSettings({ ...settings, requireLetterForLargeRoom: e.target.checked })}
            />
            <span>Wajibkan unggah surat permohonan untuk ruangan berkapasitas besar</span>
          </label>
        </div>

        <div className="flex justify-end pt-2">
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865]">
            <Save className="h-4 w-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
          </button>
        </div>
      </form>

      {/* Log Aktivitas Sistem */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h4 className="text-base font-bold text-[#0B1F3A]">Log Aktivitas Penting Sistem</h4>
          <span className="text-xs text-slate-500 tabular-nums">{logs.length} entri terbaru</span>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Waktu</th>
                <th className="py-2.5 px-4">Pengguna</th>
                <th className="py-2.5 px-4">Aksi</th>
                <th className="py-2.5 px-4">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {formatTimestamp(l.createdAt)}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="font-semibold text-slate-800">{l.userName}</span> ·{' '}
                    <span className="font-mono text-[11px] text-slate-500">{l.userRole}</span>
                  </td>
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#0B1F3A]">{l.action}</td>
                  <td className="py-2.5 px-4 text-slate-600">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
