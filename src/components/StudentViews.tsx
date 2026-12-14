import {
  Ban,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  Megaphone,
  X,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, downloadProtectedFile, formatTanggal, formatTimestamp } from '../lib/api.ts';
import {
  BOOKING_STATUS_LABEL,
  type AppSettings,
  type AuthUser,
  type BookingRecord,
  type BookingStatus,
  type StudentDashboardStats,
} from '../shared/types.ts';
import { BookingFormView } from './SharedViews.tsx';
import { BookingStatusBadge } from './StatusBadge.tsx';

export function StudentDashboardView({
  user,
  onNewBooking,
  onGoToRooms,
  onGoToMyBookings,
}: {
  user: AuthUser;
  onNewBooking: () => void;
  onGoToRooms: () => void;
  onGoToMyBookings: () => void;
}) {
  const [stats, setStats] = useState<StudentDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<StudentDashboardStats>('/api/student/dashboard')
      .then(setStats)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !stats) {
    return (
      <div className="space-y-6">
        <div className="h-32 rounded-xl bg-white border border-slate-200 animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const kpis = [
    { label: 'Total Pengajuan Saya', value: stats.totalMyBookings, Icon: ClipboardList, accent: 'text-[#0B1F3A]' },
    { label: 'Menunggu Persetujuan', value: stats.pendingCount, Icon: Clock, accent: 'text-amber-700' },
    { label: 'Pengajuan Disetujui', value: stats.approvedCount, Icon: CheckCircle2, accent: 'text-emerald-700' },
    { label: 'Pengajuan Ditolak', value: stats.rejectedCount, Icon: XCircle, accent: 'text-rose-700' },
    { label: 'Ruangan Tersedia', value: stats.availableRoomsCount, Icon: Building2, accent: 'text-sky-700' },
  ];

  return (
    <div className="space-y-6">
      {/* Banner Sambutan Mahasiswa */}
      <div className="rounded-xl bg-gradient-to-r from-[#07162B] via-[#0E2748] to-[#1B3D6D] text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl sm:text-2xl font-bold tracking-tight">
            Selamat datang, {user.fullName}
          </h3>
          <p className="text-xs sm:text-sm text-slate-200 mt-1">
            NIM {user.student?.nim ?? '-'} · {user.student?.fakultas ?? '-'} · {user.student?.prodi ?? '-'} ({user.student?.kelas ?? '-'})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onGoToRooms}
            className="rounded-lg border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 whitespace-nowrap"
          >
            Lihat Daftar Ruangan
          </button>
          <button
            type="button"
            onClick={onNewBooking}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-bold text-[#0B1F3A] hover:bg-slate-100 whitespace-nowrap"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>Ajukan Peminjaman Baru</span>
          </button>
        </div>
      </div>

      {/* Ringkasan KPI Mahasiswa */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">{k.label}</span>
              <k.Icon className={`h-4 w-4 shrink-0 ${k.accent}`} />
            </div>
            <p className={`mt-2.5 text-2xl font-bold font-mono tabular-nums ${k.accent}`}>
              {k.value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Pengajuan Terbaru Mahasiswa */}
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h4 className="text-base font-bold text-[#0B1F3A]">Pengajuan &amp; Riwayat Terbaru Anda</h4>
            <button
              type="button"
              onClick={onGoToMyBookings}
              className="text-xs font-semibold text-[#0E2748] hover:underline"
            >
              Lihat Semua
            </button>
          </div>
          {stats.recentMyBookings.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-700">Anda belum pernah mengajukan peminjaman ruangan.</p>
              <button
                type="button"
                onClick={onNewBooking}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865]"
              >
                <FilePlus2 className="h-4 w-4" />
                <span>Ajukan Peminjaman Pertama</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Kode</th>
                    <th className="py-3 px-4">Ruangan</th>
                    <th className="py-3 px-4">Jadwal</th>
                    <th className="py-3 px-4">Keperluan</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {stats.recentMyBookings.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold text-[#0B1F3A]">
                        {b.bookingCode}
                      </td>
                      <td className="py-3 px-4 text-xs sm:text-sm font-medium">{b.roomName}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                        {formatTanggal(b.bookingDate)} · {b.startTime}–{b.endTime}
                      </td>
                      <td className="py-3 px-4 text-xs max-w-xs truncate">{b.purpose}</td>
                      <td className="py-3 px-4">
                        <BookingStatusBadge status={b.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pengumuman Kampus */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h4 className="text-base font-bold text-[#0B1F3A] flex items-center gap-2 border-b border-slate-100 pb-3">
            <Megaphone className="h-4 w-4 text-[#0E2748]" />
            <span>Pengumuman Kampus</span>
          </h4>
          {stats.announcements.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">Belum ada pengumuman aktif.</p>
          ) : (
            <div className="space-y-3">
              {stats.announcements.map((a) => (
                <div key={a.id} className="rounded-lg border border-slate-200 p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-semibold text-[#0E2748]">{a.category}</span>
                    <span>{formatTimestamp(a.createdAt).split(',')[0]}</span>
                  </div>
                  <p className="text-xs font-bold text-[#0B1F3A]">{a.title}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{a.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function StudentBookingsView({
  user,
  mode,
  onNewBooking,
  onToast,
}: {
  user: AuthUser;
  mode: 'active' | 'history';
  onNewBooking: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const [detailBooking, setDetailBooking] = useState<BookingRecord | null>(null);
  const [editingBooking, setEditingBooking] = useState<BookingRecord | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, sRes] = await Promise.all([
        apiFetch<{ bookings: BookingRecord[] }>(`/api/bookings/mine?status=${statusFilter}`),
        apiFetch<{ settings: AppSettings }>('/api/settings/public'),
      ]);
      setBookings(bRes.bookings);
      setSettings(sRes.settings);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memuat pengajuan Anda.', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const displayed =
    mode === 'active'
      ? bookings.filter((b) => b.status === 'MENUNGGU' || b.status === 'DISETUJUI')
      : bookings;

  const canStudentCancel = (b: BookingRecord): boolean => {
    if (b.status === 'MENUNGGU') return true;
    if (
      b.status === 'DISETUJUI' &&
      settings?.allowStudentCancelApproved &&
      b.bookingDate >= new Date().toISOString().slice(0, 10)
    ) {
      return true;
    }
    return false;
  };

  const handleCancel = async (b: BookingRecord) => {
    try {
      await apiFetch(`/api/bookings/${b.id}/cancel`, { method: 'POST' });
      onToast(`Pengajuan ${b.bookingCode} berhasil dibatalkan.`, 'success');
      if (detailBooking?.id === b.id) setDetailBooking(null);
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal membatalkan pengajuan.', 'error');
    }
  };

  if (editingBooking) {
    return (
      <BookingFormView
        user={user}
        initialBooking={editingBooking}
        onSuccess={() => {
          setEditingBooking(null);
          loadData();
        }}
        onCancel={() => setEditingBooking(null)}
        onToast={onToast}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold text-[#0B1F3A]">
            {mode === 'active' ? 'Pengajuan Peminjaman Saya' : 'Riwayat Peminjaman Saya'}
          </h3>
          <p className="text-sm text-slate-600 mt-0.5">
            {mode === 'active'
              ? 'Pantau status verifikasi, ubah pengajuan yang masih Menunggu Persetujuan, atau batalkan sesuai ketentuan.'
              : 'Seluruh catatan riwayat pengajuan peminjaman ruangan yang pernah Anda kirimkan.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {mode === 'history' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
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
          )}
          <button
            type="button"
            onClick={onNewBooking}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865] whitespace-nowrap"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>Ajukan Peminjaman</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="h-44 animate-pulse" />
        ) : displayed.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-600">Tidak ada data pengajuan pada tampilan ini.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Kode</th>
                  <th className="py-3 px-4">Ruangan</th>
                  <th className="py-3 px-4">Jadwal</th>
                  <th className="py-3 px-4">Keperluan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {displayed.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold text-[#0B1F3A]">
                      {b.bookingCode}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{b.roomName}</p>
                      <p className="text-xs text-slate-500 tabular-nums">{b.participants} peserta</p>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                      <p className="font-semibold">{formatTanggal(b.bookingDate)}</p>
                      <p className="text-slate-500">{b.startTime} – {b.endTime}</p>
                    </td>
                    <td className="py-3 px-4 text-xs max-w-xs">
                      <p className="font-medium text-slate-800 line-clamp-1">{b.purpose}</p>
                      {b.adminNote && (
                        <p className="text-slate-500 line-clamp-1 mt-0.5">Catatan: {b.adminNote}</p>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <BookingStatusBadge status={b.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailBooking(b)}
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Detail</span>
                        </button>
                        {b.status === 'MENUNGGU' && (
                          <button
                            type="button"
                            onClick={() => setEditingBooking(b)}
                            className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-100 inline-flex items-center gap-1"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                        )}
                        {canStudentCancel(b) && (
                          <button
                            type="button"
                            onClick={() => handleCancel(b)}
                            className="rounded-md border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Batalkan</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Detail Pengajuan Mahasiswa */}
      {detailBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white rounded-xl max-w-xl w-full border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-xs font-mono font-semibold text-[#0E2748]">
                  {detailBooking.bookingCode}
                </p>
                <h4 className="text-lg font-bold text-[#0B1F3A] mt-0.5">
                  Detail Pengajuan Peminjaman
                </h4>
              </div>
              <button type="button" onClick={() => setDetailBooking(null)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Status Saat Ini</span>
                <BookingStatusBadge status={detailBooking.status} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Ruangan</span>
                <span className="font-semibold text-slate-900">{detailBooking.roomName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Tanggal &amp; Jam</span>
                <span className="font-mono font-semibold">
                  {formatTanggal(detailBooking.bookingDate)} · {detailBooking.startTime}–{detailBooking.endTime} WIB
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Jumlah Peserta</span>
                <span className="font-mono">{detailBooking.participants} orang</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5 text-xs space-y-1.5">
              <p className="font-bold text-[#0B1F3A]">{detailBooking.purpose}</p>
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
                  className="mt-2 inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-[#0B1F3A]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh Surat Permohonan ({detailBooking.letterOriginalName})</span>
                </button>
              )}
            </div>

            {detailBooking.adminNote && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <p className="font-bold text-[#0B1F3A]">Catatan Administrator</p>
                <p className="text-slate-700 mt-1">{detailBooking.adminNote}</p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              {detailBooking.status === 'MENUNGGU' && (
                <button
                  type="button"
                  onClick={() => {
                    const t = detailBooking;
                    setDetailBooking(null);
                    setEditingBooking(t);
                  }}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-[#0B1F3A]"
                >
                  Edit Pengajuan
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailBooking(null)}
                className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
