import {
  AlertTriangle,
  Bell,
  Building2,
  Calendar as CalendarIcon,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Eye,
  FileUp,
  Layers,
  MapPin,
  Plus,
  Save,
  Search,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import {
  apiFetch,
  formatTanggal,
  formatTimestamp,
  getAuthToken,
} from '../lib/api.ts';
import {
  BOOKING_STATUS_LABEL,
  FAKULTAS_LIST,
  PRODI_BY_FAKULTAS,
  ROOM_CATEGORIES,
  type AppSettings,
  type AuthUser,
  type AvailabilityResult,
  type BookingRecord,
  type BookingStatus,
  type FacilityItem,
  type NotificationRecord,
  type RoomCategory,
  type RoomRecord,
  type RoomStatus,
} from '../shared/types.ts';
import { BookingStatusBadge, RoomImage, RoomStatusBadge } from './StatusBadge.tsx';

const PRESET_ROOM_IMAGES: Array<{ label: string; url: string }> = [
  { label: 'Foto Auditorium', url: '/src/assets/images/room_auditorium_1797238346679.jpg' },
  { label: 'Foto Aula & Serbaguna', url: '/src/assets/images/room_aula_1797238346457.jpg' },
  { label: 'Foto Ruang Rapat', url: '/src/assets/images/room_rapat_1797238345905.jpg' },
  { label: 'Foto Laboratorium', url: '/src/assets/images/room_lab_1797238348400.jpg' },
  { label: 'Foto Ruang Kelas', url: '/src/assets/images/room_kelas_1797238347895.jpg' },
];

// ==================================================
// 1. MANAJEMEN & DAFTAR RUANGAN (+ MASTER FASILITAS)
// ==================================================

export function RoomCatalogView({
  isAdmin,
  onQuickBookRoom,
  onToast,
}: {
  isAdmin: boolean;
  onQuickBookRoom?: (room: RoomRecord) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [tab, setTab] = useState<'rooms' | 'facilities'>('rooms');
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [facilities, setFacilities] = useState<FacilityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [detailRoom, setDetailRoom] = useState<RoomRecord | null>(null);
  const [editingRoom, setEditingRoom] = useState<RoomRecord | null>(null);
  const [showRoomModal, setShowRoomModal] = useState(false);

  // Room Form State
  const [rCode, setRCode] = useState('');
  const [rName, setRName] = useState('');
  const [rCategory, setRCategory] = useState<RoomCategory>('Ruang Kelas');
  const [rBuilding, setRBuilding] = useState('');
  const [rFloor, setRFloor] = useState('Lantai 1');
  const [rCapacity, setRCapacity] = useState(40);
  const [rStatus, setRStatus] = useState<RoomStatus>('TERSEDIA');
  const [rImage, setRImage] = useState(PRESET_ROOM_IMAGES[4].url);
  const [rDesc, setRDesc] = useState('');
  const [rSelectedFacs, setRSelectedFacs] = useState<
    Array<{ facilityId: number; quantity: number; conditionNote: string }>
  >([]);
  const [savingRoom, setSavingRoom] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);

  // Facility Form State
  const [editingFac, setEditingFac] = useState<FacilityItem | null>(null);
  const [showFacModal, setShowFacModal] = useState(false);
  const [fName, setFName] = useState('');
  const [fCat, setFCat] = useState('Audiovisual');
  const [fUnit, setFUnit] = useState('Unit');
  const [fDesc, setFDesc] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rRes, fRes] = await Promise.all([
        apiFetch<{ rooms: RoomRecord[] }>('/api/rooms'),
        apiFetch<{ facilities: FacilityItem[] }>('/api/facilities'),
      ]);
      setRooms(rRes.rooms);
      setFacilities(fRes.facilities);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memuat data ruangan.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredRooms = rooms.filter((r) => {
    if (categoryFilter !== 'ALL' && r.category !== categoryFilter) return false;
    if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${r.code} ${r.name} ${r.building} ${r.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const openCreateRoom = () => {
    setEditingRoom(null);
    setRCode('');
    setRName('');
    setRCategory('Ruang Kelas');
    setRBuilding('');
    setRFloor('Lantai 1');
    setRCapacity(40);
    setRStatus('TERSEDIA');
    setRImage(PRESET_ROOM_IMAGES[4].url);
    setRDesc('');
    setRSelectedFacs([]);
    setShowRoomModal(true);
  };

  const openEditRoom = (room: RoomRecord) => {
    setEditingRoom(room);
    setRCode(room.code);
    setRName(room.name);
    setRCategory(room.category);
    setRBuilding(room.building);
    setRFloor(room.floor);
    setRCapacity(room.capacity);
    setRStatus(room.status);
    setRImage(room.imageUrl);
    setRDesc(room.description);
    setRSelectedFacs(
      room.facilities.map((f) => ({
        facilityId: f.id,
        quantity: f.quantity ?? 1,
        conditionNote: f.conditionNote ?? 'Baik',
      })),
    );
    setShowRoomModal(true);
  };

  const toggleFacilitySelection = (facId: number) => {
    setRSelectedFacs((prev) => {
      const exists = prev.find((x) => x.facilityId === facId);
      if (exists) return prev.filter((x) => x.facilityId !== facId);
      return [...prev, { facilityId: facId, quantity: 1, conditionNote: 'Baik' }];
    });
  };

  const handleRoomImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const token = getAuthToken();
      const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/admin/upload-room-image', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: fd,
      });
      const json = (await res.json()) as { imageUrl?: string; error?: string };
      if (!res.ok || !json.imageUrl) {
        throw new Error(json.error || 'Gagal mengunggah gambar.');
      }
      setRImage(json.imageUrl);
      onToast('Foto ruangan berhasil diunggah.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal unggah foto.', 'error');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRoom(true);
    try {
      const payload = {
        code: rCode,
        name: rName,
        category: rCategory,
        building: rBuilding,
        floor: rFloor,
        capacity: Number(rCapacity),
        status: rStatus,
        imageUrl: rImage,
        description: rDesc,
        facilities: rSelectedFacs,
      };
      if (editingRoom) {
        await apiFetch(`/api/admin/rooms/${editingRoom.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('Data ruangan berhasil diperbarui.', 'success');
      } else {
        await apiFetch('/api/admin/rooms', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('Ruangan baru berhasil ditambahkan.', 'success');
      }
      setShowRoomModal(false);
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyimpan ruangan.', 'error');
    } finally {
      setSavingRoom(false);
    }
  };

  const handleDeleteRoom = async (room: RoomRecord) => {
    try {
      await apiFetch(`/api/admin/rooms/${room.id}`, { method: 'DELETE' });
      onToast(`Ruangan ${room.name} dihapus.`, 'success');
      if (detailRoom?.id === room.id) setDetailRoom(null);
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menghapus ruangan.', 'error');
    }
  };

  const openCreateFac = () => {
    setEditingFac(null);
    setFName('');
    setFCat('Audiovisual');
    setFUnit('Unit');
    setFDesc('');
    setShowFacModal(true);
  };

  const openEditFac = (fac: FacilityItem) => {
    setEditingFac(fac);
    setFName(fac.name);
    setFCat(fac.category);
    setFUnit(fac.unit);
    setFDesc(fac.description);
    setShowFacModal(true);
  };

  const handleSaveFac = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = { name: fName, category: fCat, unit: fUnit, description: fDesc };
      if (editingFac) {
        await apiFetch(`/api/admin/facilities/${editingFac.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('Fasilitas diperbarui.', 'success');
      } else {
        await apiFetch('/api/admin/facilities', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('Fasilitas kampus ditambahkan.', 'success');
      }
      setShowFacModal(false);
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyimpan fasilitas.', 'error');
    }
  };

  const handleDeleteFac = async (fac: FacilityItem) => {
    try {
      await apiFetch(`/api/admin/facilities/${fac.id}`, { method: 'DELETE' });
      onToast(`Fasilitas ${fac.name} dihapus.`, 'success');
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menghapus fasilitas.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold text-[#0B1F3A]">
            {isAdmin ? 'Manajemen Ruangan & Fasilitas Kampus' : 'Daftar Ruangan & Fasilitas Kampus'}
          </h3>
          <p className="text-sm text-slate-600 mt-0.5">
            {isAdmin
              ? 'Kelola data ruangan, kapasitas maksimal, kelengkapan fasilitas, dan status operasional.'
              : 'Telusuri kapasitas, lokasi gedung, dan fasilitas setiap ruangan sebelum mengajukan peminjaman.'}
          </p>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setTab('rooms')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'rooms' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Data Ruangan
              </button>
              <button
                type="button"
                onClick={() => setTab('facilities')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'facilities' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Master Fasilitas
              </button>
            </div>
            {tab === 'rooms' ? (
              <button
                type="button"
                onClick={openCreateRoom}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tambah Ruangan</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={openCreateFac}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tambah Fasilitas</span>
              </button>
            )}
          </div>
        )}
      </div>

      {tab === 'rooms' ? (
        <>
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kode, nama ruangan, atau gedung..."
                className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-[#0E2748] focus:outline-none"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-[#0E2748] focus:outline-none"
            >
              <option value="ALL">Semua Kategori Ruangan</option>
              {ROOM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-[#0E2748] focus:outline-none"
            >
              <option value="ALL">Semua Status</option>
              <option value="TERSEDIA">Tersedia</option>
              <option value="PEMELIHARAAN">Pemeliharaan</option>
              <option value="TIDAK_TERSEDIA">Tidak Tersedia</option>
            </select>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-80 rounded-xl border border-slate-200 bg-white animate-pulse" />
              ))}
            </div>
          ) : filteredRooms.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <Building2 className="h-10 w-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-800">Tidak ada ruangan yang sesuai filter</p>
              <p className="text-xs text-slate-500 mt-1">Ubah kata kunci pencarian atau kategori ruangan.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredRooms.map((room) => (
                <div
                  key={room.id}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="relative">
                    <RoomImage src={room.imageUrl} alt={room.name} className="h-44 w-full object-cover" />
                  </div>
                  <div className="p-5 flex-1 flex flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
                          <span className="font-mono tabular-nums text-[#0E2748] font-semibold">
                            {room.code}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{room.category}</span>
                        </div>
                        <h4 className="text-base font-bold text-[#0B1F3A] mt-1 line-clamp-1">
                          {room.name}
                        </h4>
                      </div>
                      <RoomStatusBadge status={room.status} />
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        <span>
                          {room.building}, {room.floor}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        <span>Maks. {room.capacity} orang</span>
                      </span>
                    </div>

                    <p className="mt-3 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {room.description}
                    </p>

                    <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">Fasilitas: </span>
                      {room.facilities.length > 0
                        ? room.facilities.slice(0, 3).map((f) => f.name).join(' · ') +
                          (room.facilities.length > 3 ? ` (+${room.facilities.length - 3})` : '')
                        : 'Belum ada fasilitas terdaftar'}
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setDetailRoom(room)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Detail</span>
                      </button>

                      {isAdmin ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditRoom(room)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#0E2748] hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRoom(room)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      ) : (
                        onQuickBookRoom && (
                          <button
                            type="button"
                            disabled={room.status !== 'TERSEDIA'}
                            onClick={() => onQuickBookRoom(room)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163865] disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <span>Ajukan Peminjaman</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        /* Tab Master Fasilitas (Admin) */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Nama Fasilitas</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Satuan</th>
                  <th className="py-3 px-4">Keterangan</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {facilities.map((fac) => (
                  <tr key={fac.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-semibold text-[#0B1F3A]">{fac.name}</td>
                    <td className="py-3 px-4 text-slate-600">{fac.category}</td>
                    <td className="py-3 px-4 text-slate-600">{fac.unit}</td>
                    <td className="py-3 px-4 text-xs text-slate-500 max-w-md">{fac.description || '-'}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditFac(fac)}
                          className="text-xs font-semibold text-[#0E2748] hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteFac(fac)}
                          className="text-xs font-semibold text-rose-600 hover:underline"
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Detail Ruangan */}
      {detailRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl">
            <div className="relative">
              <RoomImage src={detailRoom.imageUrl} alt={detailRoom.name} className="h-56 w-full object-cover" />
              <button
                type="button"
                onClick={() => setDetailRoom(null)}
                className="absolute top-3 right-3 rounded-lg bg-white/90 p-2 text-slate-800 hover:bg-white shadow-sm"
                aria-label="Tutup detail ruangan"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
                    <span className="font-mono font-semibold text-[#0E2748]">{detailRoom.code}</span>
                    <span>·</span>
                    <span>{detailRoom.category}</span>
                    <span>·</span>
                    <span>{detailRoom.building} ({detailRoom.floor})</span>
                  </div>
                  <h4 className="text-xl font-bold text-[#0B1F3A] mt-1">{detailRoom.name}</h4>
                </div>
                <RoomStatusBadge status={detailRoom.status} />
              </div>

              <div className="grid grid-cols-2 gap-4 py-3 border-y border-slate-100 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Kapasitas Maksimal</p>
                  <p className="font-bold text-[#0B1F3A] tabular-nums mt-0.5">
                    {detailRoom.capacity} Orang
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Lokasi Gedung</p>
                  <p className="font-semibold text-slate-800 mt-0.5">
                    {detailRoom.building} · {detailRoom.floor}
                  </p>
                </div>
              </div>

              <div>
                <h5 className="text-xs font-semibold text-slate-700 mb-1.5">Deskripsi Ruangan</h5>
                <p className="text-sm text-slate-600 leading-relaxed">{detailRoom.description}</p>
              </div>

              <div>
                <h5 className="text-xs font-semibold text-slate-700 mb-2">
                  Kelengkapan Fasilitas ({detailRoom.facilities.length})
                </h5>
                {detailRoom.facilities.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada fasilitas terdaftar pada ruangan ini.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {detailRoom.facilities.map((f) => (
                      <div
                        key={f.id}
                        className="rounded-lg border border-slate-200 px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-800">{f.name}</p>
                          <p className="text-slate-500">{f.category} · Kondisi {f.conditionNote ?? 'Baik'}</p>
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-[#0B1F3A] whitespace-nowrap">
                          {f.quantity ?? 1} {f.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDetailRoom(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Tutup
                </button>
                {!isAdmin && onQuickBookRoom && detailRoom.status === 'TERSEDIA' && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailRoom;
                      setDetailRoom(null);
                      onQuickBookRoom(target);
                    }}
                    className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865]"
                  >
                    Ajukan Peminjaman Ruangan Ini
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah/Edit Ruangan (Admin) */}
      {showRoomModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <form
            onSubmit={handleSaveRoom}
            className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-lg font-bold text-[#0B1F3A]">
                {editingRoom ? 'Edit Data Ruangan' : 'Tambah Ruangan Baru'}
              </h4>
              <button
                type="button"
                onClick={() => setShowRoomModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Ruangan</label>
                <input
                  type="text"
                  required
                  value={rCode}
                  onChange={(e) => setRCode(e.target.value)}
                  placeholder="AUD-01"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase focus:border-[#0E2748] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Ruangan</label>
                <input
                  type="text"
                  required
                  value={rName}
                  onChange={(e) => setRName(e.target.value)}
                  placeholder="Auditorium Utama"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E2748] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori Ruangan</label>
                <select
                  value={rCategory}
                  onChange={(e) => setRCategory(e.target.value as RoomCategory)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E2748] focus:outline-none"
                >
                  {ROOM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Gedung / Lokasi</label>
                <input
                  type="text"
                  required
                  value={rBuilding}
                  onChange={(e) => setRBuilding(e.target.value)}
                  placeholder="Gedung Rektorat"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E2748] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lantai</label>
                <input
                  type="text"
                  required
                  value={rFloor}
                  onChange={(e) => setRFloor(e.target.value)}
                  placeholder="Lantai 2"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E2748] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kapasitas Maksimal (Orang)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={rCapacity}
                  onChange={(e) => setRCapacity(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-[#0E2748] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status Ketersediaan</label>
                <select
                  value={rStatus}
                  onChange={(e) => setRStatus(e.target.value as RoomStatus)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E2748] focus:outline-none"
                >
                  <option value="TERSEDIA">Tersedia</option>
                  <option value="PEMELIHARAAN">Pemeliharaan</option>
                  <option value="TIDAK_TERSEDIA">Tidak Tersedia</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Foto Ruangan</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={PRESET_ROOM_IMAGES.some((p) => p.url === rImage) ? rImage : 'CUSTOM'}
                  onChange={(e) => {
                    if (e.target.value !== 'CUSTOM') setRImage(e.target.value);
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {PRESET_ROOM_IMAGES.map((p) => (
                    <option key={p.url} value={p.url}>
                      {p.label}
                    </option>
                  ))}
                  {!PRESET_ROOM_IMAGES.some((p) => p.url === rImage) && (
                    <option value="CUSTOM">Foto Unggahan Kustom</option>
                  )}
                </select>
                <label className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <FileUp className="h-4 w-4" />
                  <span>{uploadingImg ? 'Mengunggah...' : 'Unggah Foto Baru'}</span>
                  <input type="file" accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={handleRoomImageUpload} />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi Ruangan</label>
              <textarea
                rows={3}
                required
                value={rDesc}
                onChange={(e) => setRDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E2748] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Fasilitas Tersedia di Ruangan
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1">
                {facilities.map((fac) => {
                  const selected = rSelectedFacs.find((x) => x.facilityId === fac.id);
                  return (
                    <div
                      key={fac.id}
                      className={`rounded-lg border p-2.5 text-xs flex items-center justify-between gap-2 ${
                        selected ? 'border-[#0B1F3A] bg-sky-50/40' : 'border-slate-200'
                      }`}
                    >
                      <label className="flex items-center gap-2 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={Boolean(selected)}
                          onChange={() => toggleFacilitySelection(fac.id)}
                          className="rounded border-slate-300 text-[#0B1F3A]"
                        />
                        <span className="font-medium text-slate-800 truncate">{fac.name}</span>
                      </label>
                      {selected && (
                        <input
                          type="number"
                          min={1}
                          value={selected.quantity}
                          onChange={(e) => {
                            const qty = Math.max(1, Number(e.target.value));
                            setRSelectedFacs((prev) =>
                              prev.map((x) => (x.facilityId === fac.id ? { ...x, quantity: qty } : x)),
                            );
                          }}
                          className="w-16 rounded border border-slate-300 px-2 py-1 text-right font-mono tabular-nums"
                          title="Jumlah unit"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowRoomModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingRoom}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingRoom ? 'Menyimpan...' : 'Simpan Ruangan'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tambah/Edit Fasilitas (Admin) */}
      {showFacModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <form
            onSubmit={handleSaveFac}
            className="bg-white rounded-xl max-w-md w-full border border-slate-200 shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-bold text-[#0B1F3A]">
                {editingFac ? 'Edit Fasilitas' : 'Tambah Fasilitas Kampus'}
              </h4>
              <button type="button" onClick={() => setShowFacModal(false)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Fasilitas</label>
              <input
                type="text"
                required
                value={fName}
                onChange={(e) => setFName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
                <input
                  type="text"
                  required
                  value={fCat}
                  onChange={(e) => setFCat(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Satuan</label>
                <input
                  type="text"
                  required
                  value={fUnit}
                  onChange={(e) => setFUnit(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
              <textarea
                rows={2}
                value={fDesc}
                onChange={(e) => setFDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowFacModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163865]"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ==================================================
// 2. CEK JADWAL OTOMATIS & KETERSEDIAAN RUANGAN
// ==================================================

export function AvailabilityScheduleView({
  isAdmin,
  onSelectSlotForBooking,
}: {
  isAdmin: boolean;
  onSelectSlotForBooking?: (roomId: number, date: string, startTime: string, endTime: string) => void;
}) {
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<number>(0);
  const [date, setDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [availability, setAvailability] = useState<AvailabilityResult | null>(null);
  const [allDayBookings, setAllDayBookings] = useState<BookingRecord[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ rooms: RoomRecord[] }>('/api/rooms').then((res) => {
      setRooms(res.rooms);
      if (res.rooms.length > 0) {
        setSelectedRoomId(res.rooms[0].id);
      }
    });
  }, []);

  useEffect(() => {
    if (!selectedRoomId || !date) return;
    setLoading(true);
    apiFetch<AvailabilityResult>(`/api/availability?roomId=${selectedRoomId}&date=${date}`)
      .then(setAvailability)
      .catch(() => setAvailability(null))
      .finally(() => setLoading(false));

    if (isAdmin) {
      apiFetch<{ bookings: BookingRecord[] }>(`/api/admin/bookings?date=${date}`)
        .then((res) => setAllDayBookings(res.bookings))
        .catch(() => setAllDayBookings([]));
    }
  }, [selectedRoomId, date, isAdmin]);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-bold text-[#0B1F3A]">
          {isAdmin ? 'Jadwal Peminjaman Seluruh Ruangan' : 'Cek Jadwal & Ketersediaan Ruangan'}
        </h3>
        <p className="text-sm text-slate-600 mt-0.5">
          Periksa slot waktu terpakai dan slot kosong yang tersedia secara langsung dari database.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Pilih Ruangan</label>
          <select
            value={selectedRoomId}
            onChange={(e) => setSelectedRoomId(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-[#0E2748] focus:outline-none"
          >
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                [{r.code}] {r.name} — Maks {r.capacity} org ({r.category})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tanggal Penggunaan</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-mono tabular-nums focus:border-[#0E2748] focus:outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="h-44 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : (
        availability && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Slot Terpakai */}
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h4 className="text-base font-bold text-[#0B1F3A]">Jadwal Sudah Disetujui</h4>
                  <p className="text-xs text-slate-500">
                    {availability.room.name} · {formatTanggal(date)}
                  </p>
                </div>
                <RoomStatusBadge status={availability.room.status} />
              </div>

              {availability.occupiedSlots.length === 0 ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-800 flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Belum ada jadwal yang disetujui pada tanggal ini. Seluruh jam operasional tersedia.</span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {availability.occupiedSlots.map((slot) => (
                    <div
                      key={slot.id}
                      className="rounded-lg border border-slate-200 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0B1F3A] truncate">{slot.purpose}</p>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                          {slot.bookingCode} · Peminjam: {slot.borrowerName}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-xs font-semibold bg-slate-100 text-slate-800 px-2.5 py-1 rounded whitespace-nowrap shrink-0">
                        {slot.startTime} – {slot.endTime}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Slot Kosong Tersedia */}
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h4 className="text-base font-bold text-[#0B1F3A]">Slot Waktu Masih Kosong</h4>
              <p className="text-xs text-slate-500 mb-4">
                Rentang waktu yang dapat diajukan tanpa bentrok jadwal.
              </p>

              {!availability.isRoomOperational ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 flex items-center gap-2.5">
                  <Wrench className="h-4 w-4 shrink-0" />
                  <span>Ruangan sedang dalam pemeliharaan / tidak tersedia untuk pengajuan baru.</span>
                </div>
              ) : availability.freeSlots.length === 0 ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                  Seluruh jam operasional pada tanggal ini telah penuh terpakai.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {availability.freeSlots.map((slot, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-emerald-700 shrink-0" />
                        <span className="font-mono tabular-nums text-sm font-bold text-emerald-900">
                          {slot.startTime} – {slot.endTime} WIB
                        </span>
                      </div>
                      {onSelectSlotForBooking && (
                        <button
                          type="button"
                          onClick={() =>
                            onSelectSlotForBooking(
                              availability.room.id,
                              date,
                              slot.startTime,
                              slot.endTime,
                            )
                          }
                          className="rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163865] whitespace-nowrap shrink-0"
                        >
                          Gunakan Jadwal Ini
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* Ringkasan Jadwal Seluruh Ruangan Pada Tanggal Ini (Admin) */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h4 className="text-base font-bold text-[#0B1F3A]">
              Rekap Jadwal Semua Ruangan · {formatTanggal(date)}
            </h4>
            <span className="text-xs text-slate-500 tabular-nums">{allDayBookings.length} jadwal</span>
          </div>
          {allDayBookings.length === 0 ? (
            <p className="p-6 text-sm text-slate-500 text-center">
              Tidak ada jadwal peminjaman pada tanggal {formatTanggal(date)}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Waktu</th>
                    <th className="py-3 px-4">Ruangan</th>
                    <th className="py-3 px-4">Kegiatan</th>
                    <th className="py-3 px-4">Peminjam</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {allDayBookings.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold whitespace-nowrap">
                        {b.startTime} – {b.endTime}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#0B1F3A]">{b.roomName}</td>
                      <td className="py-3 px-4">{b.purpose}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {b.borrowerName} ({b.borrowerNim})
                      </td>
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
      )}
    </div>
  );
}

// ==================================================
// 3. KALENDER PEMINJAMAN INTERAKTIF
// ==================================================

export function CalendarView({ isAdmin }: { isAdmin: boolean }) {
  const now = new Date();
  const [yearMonth, setYearMonth] = useState(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
  );
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [roomFilter, setRoomFilter] = useState('ALL');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [selectedDay, setSelectedDay] = useState<string>(now.toISOString().slice(0, 10));

  useEffect(() => {
    apiFetch<{ rooms: RoomRecord[] }>('/api/rooms').then((res) => setRooms(res.rooms));
  }, []);

  useEffect(() => {
    apiFetch<{ bookings: BookingRecord[] }>(
      `/api/calendar?month=${yearMonth}&roomId=${roomFilter}`,
    ).then((res) => setBookings(res.bookings));
  }, [yearMonth, roomFilter]);

  const [yr, mo] = yearMonth.split('-').map(Number);
  const firstDayOfMonth = new Date(yr, mo - 1, 1);
  const daysInMonth = new Date(yr, mo, 0).getDate();
  const startWeekday = (firstDayOfMonth.getDay() + 6) % 7; // Senin = 0

  const monthNames = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];

  const shiftMonth = (delta: number) => {
    const d = new Date(yr, mo - 1 + delta, 1);
    setYearMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const dayBookings = bookings.filter((b) => b.bookingDate === selectedDay);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold text-[#0B1F3A]">Kalender Peminjaman Ruangan</h3>
          <p className="text-sm text-slate-600 mt-0.5">
            Klik tanggal pada kalender untuk meninjau daftar agenda ruangan yang terjadwal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
          >
            <option value="ALL">Semua Ruangan</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-2 hover:bg-slate-50 text-slate-700"
              aria-label="Bulan sebelumnya"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-3 text-xs font-bold text-[#0B1F3A] min-w-[130px] text-center">
              {monthNames[mo - 1]} {yr}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-2 hover:bg-slate-50 text-slate-700"
              aria-label="Bulan berikutnya"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-slate-500 pb-2">
            {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: startWeekday }).map((_, i) => (
              <div key={`empty-${i}`} className="h-20 sm:h-24 rounded-lg bg-slate-50/50" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const dayNum = idx + 1;
              const iso = `${yearMonth}-${String(dayNum).padStart(2, '0')}`;
              const items = bookings.filter((b) => b.bookingDate === iso);
              const isSelected = selectedDay === iso;

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedDay(iso)}
                  className={`h-20 sm:h-24 rounded-lg border p-1.5 text-left flex flex-col transition-colors ${
                    isSelected
                      ? 'border-[#0B1F3A] bg-sky-50/60 ring-1 ring-[#0B1F3A]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs font-mono tabular-nums font-semibold ${
                        isSelected ? 'text-[#0B1F3A]' : 'text-slate-700'
                      }`}
                    >
                      {dayNum}
                    </span>
                    {items.length > 0 && (
                      <span className="text-[10px] font-mono tabular-nums font-bold px-1.5 rounded bg-[#0B1F3A] text-white">
                        {items.length}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 space-y-0.5 overflow-hidden w-full">
                    {items.slice(0, 2).map((b) => (
                      <div
                        key={b.id}
                        className={`text-[10px] px-1 py-0.5 rounded truncate ${
                          b.status === 'DISETUJUI'
                            ? 'bg-emerald-100 text-emerald-900'
                            : b.status === 'MENUNGGU'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-sky-100 text-sky-900'
                        }`}
                      >
                        {b.startTime} {b.roomCode}
                      </div>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Panel Detail Tanggal Terpilih */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <CalendarIcon className="h-4 w-4 text-[#0B1F3A]" />
            <h4 className="text-base font-bold text-[#0B1F3A]">
              Agenda · {formatTanggal(selectedDay)}
            </h4>
          </div>

          <div className="mt-4 space-y-3 flex-1">
            {dayBookings.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                Tidak ada jadwal ruangan yang tercatat pada tanggal ini.
              </p>
            ) : (
              dayBookings.map((b) => (
                <div key={b.id} className="rounded-lg border border-slate-200 p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-mono tabular-nums font-semibold text-[#0E2748]">
                        {b.startTime} – {b.endTime} WIB
                      </p>
                      <p className="text-sm font-bold text-slate-900 mt-0.5">{b.purpose}</p>
                    </div>
                    <BookingStatusBadge status={b.status} />
                  </div>
                  <div className="text-xs text-slate-600 space-y-0.5">
                    <p>Ruangan: {b.roomName}</p>
                    <p>
                      Peminjam: {b.borrowerName} ({b.borrowerProdi})
                    </p>
                    {isAdmin && <p>Kontak: {b.borrowerPhone}</p>}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ==================================================
// 4. FORMULIR PENGAJUAN / EDIT PEMINJAMAN (AUTO-FILL & CEK BENTROK REAL-TIME)
// ==================================================

export function BookingFormView({
  user,
  initialBooking,
  preselectedRoomId,
  preselectedDate,
  preselectedStart,
  preselectedEnd,
  onSuccess,
  onCancel,
  onToast,
}: {
  user: AuthUser;
  initialBooking?: BookingRecord | null;
  preselectedRoomId?: number;
  preselectedDate?: string;
  preselectedStart?: string;
  preselectedEnd?: string;
  onSuccess: () => void;
  onCancel?: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const isAdmin = user.role === 'ADMIN';
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);

  // Identitas Peminjam (otomatis terisi dari profil mahasiswa bila bukan edit/admin)
  const [borrowerName, setBorrowerName] = useState(
    initialBooking?.borrowerName ?? (user.role === 'MAHASISWA' ? user.fullName : ''),
  );
  const [borrowerNim, setBorrowerNim] = useState(
    initialBooking?.borrowerNim ?? user.student?.nim ?? '',
  );
  const [borrowerFakultas, setBorrowerFakultas] = useState(
    initialBooking?.borrowerFakultas ?? user.student?.fakultas ?? FAKULTAS_LIST[0],
  );
  const [borrowerProdi, setBorrowerProdi] = useState(
    initialBooking?.borrowerProdi ??
      user.student?.prodi ??
      PRODI_BY_FAKULTAS[FAKULTAS_LIST[0]][0],
  );
  const [borrowerKelas, setBorrowerKelas] = useState(
    initialBooking?.borrowerKelas ?? user.student?.kelas ?? '',
  );
  const [borrowerPhone, setBorrowerPhone] = useState(
    initialBooking?.borrowerPhone ?? user.student?.noHp ?? '',
  );
  const [borrowerEmail, setBorrowerEmail] = useState(
    initialBooking?.borrowerEmail ?? (user.role === 'MAHASISWA' ? user.email : ''),
  );

  // Data Peminjaman
  const [roomCategory, setRoomCategory] = useState<string>(
    initialBooking?.roomCategory ?? 'ALL',
  );
  const [roomId, setRoomId] = useState<number>(
    initialBooking?.roomId ?? preselectedRoomId ?? 0,
  );
  const [bookingDate, setBookingDate] = useState<string>(
    initialBooking?.bookingDate ?? preselectedDate ?? new Date().toISOString().slice(0, 10),
  );
  const [startTime, setStartTime] = useState<string>(
    initialBooking?.startTime ?? preselectedStart ?? '08:00',
  );
  const [endTime, setEndTime] = useState<string>(
    initialBooking?.endTime ?? preselectedEnd ?? '10:00',
  );
  const [participants, setParticipants] = useState<number>(initialBooking?.participants ?? 30);
  const [purpose, setPurpose] = useState<string>(initialBooking?.purpose ?? '');
  const [description, setDescription] = useState<string>(initialBooking?.description ?? '');
  const [letterFile, setLetterFile] = useState<File | null>(null);

  // Kolom Khusus Admin
  const [adminStatus, setAdminStatus] = useState<BookingStatus>(
    initialBooking?.status ?? 'DISETUJUI',
  );
  const [adminNote, setAdminNote] = useState<string>(initialBooking?.adminNote ?? '');

  const [availability, setAvailability] = useState<AvailabilityResult | null>(null);
  const [checkingAvail, setCheckingAvail] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ rooms: RoomRecord[] }>('/api/rooms'),
      apiFetch<{ settings: AppSettings }>('/api/settings/public'),
    ]).then(([rRes, sRes]) => {
      setRooms(rRes.rooms);
      setSettings(sRes.settings);
      if (!initialBooking && !preselectedRoomId && rRes.rooms.length > 0) {
        const firstAvailable = rRes.rooms.find((r) => r.status === 'TERSEDIA') ?? rRes.rooms[0];
        setRoomId(firstAvailable.id);
      }
    });
  }, [initialBooking, preselectedRoomId]);

  const filteredRooms = rooms.filter((r) =>
    roomCategory === 'ALL' ? true : r.category === roomCategory,
  );

  useEffect(() => {
    if (!roomId || !bookingDate || !startTime || !endTime) return;
    setCheckingAvail(true);
    const excludeParam = initialBooking ? `&excludeBookingId=${initialBooking.id}` : '';
    apiFetch<AvailabilityResult>(
      `/api/availability?roomId=${roomId}&date=${bookingDate}&startTime=${startTime}&endTime=${endTime}${excludeParam}`,
    )
      .then(setAvailability)
      .catch(() => setAvailability(null))
      .finally(() => setCheckingAvail(false));
  }, [roomId, bookingDate, startTime, endTime, initialBooking]);

  const selectedRoom = rooms.find((r) => r.id === roomId);
  const overCapacity = selectedRoom ? participants > selectedRoom.capacity : false;
  const requiresLetter = Boolean(
    !isAdmin &&
      settings?.requireLetterForLargeRoom &&
      selectedRoom &&
      selectedRoom.capacity >= (settings?.largeRoomThreshold ?? 100) &&
      !letterFile &&
      !initialBooking?.letterOriginalName,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const fd = new FormData();
      fd.append('roomId', String(roomId));
      fd.append('borrowerName', borrowerName);
      fd.append('borrowerNim', borrowerNim);
      fd.append('borrowerFakultas', borrowerFakultas);
      fd.append('borrowerProdi', borrowerProdi);
      fd.append('borrowerKelas', borrowerKelas);
      fd.append('borrowerPhone', borrowerPhone);
      fd.append('borrowerEmail', borrowerEmail);
      fd.append('bookingDate', bookingDate);
      fd.append('startTime', startTime);
      fd.append('endTime', endTime);
      fd.append('participants', String(participants));
      fd.append('purpose', purpose);
      fd.append('description', description);
      if (letterFile) {
        fd.append('letterFile', letterFile);
      }
      if (isAdmin) {
        fd.append('status', adminStatus);
        fd.append('adminNote', adminNote);
      }

      const token = getAuthToken();
      const url = initialBooking ? `/api/bookings/${initialBooking.id}` : '/api/bookings';
      const method = initialBooking ? 'PUT' : 'POST';
      const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers,
        body: fd,
      });

      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan pengajuan peminjaman.');
      }

      onToast(
        initialBooking
          ? 'Data pengajuan peminjaman berhasil diperbarui.'
          : 'Pengajuan peminjaman berhasil disimpan.',
        'success',
      );
      onSuccess();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan.';
      setErrorMsg(msg);
      onToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-[#0B1F3A]">
            {initialBooking
              ? `Edit Pengajuan · ${initialBooking.bookingCode}`
              : isAdmin
                ? 'Tambah Jadwal Peminjaman Ruangan'
                : 'Formulir Pengajuan Peminjaman Ruangan'}
          </h3>
          <p className="text-sm text-slate-600 mt-0.5">
            {isAdmin
              ? 'Admin dapat membuat atau menyunting seluruh rincian pengajuan secara penuh.'
              : 'Identitas Anda terisi otomatis dari profil. Sistem memeriksa bentrok jadwal secara otomatis.'}
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 self-start"
          >
            Kembali
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 space-y-6">
          {/* Bagian 1: Identitas Peminjam */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <h4 className="text-base font-bold text-[#0B1F3A] pb-2 border-b border-slate-100">
              Identitas Peminjam
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  value={borrowerName}
                  onChange={(e) => setBorrowerName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NIM *</label>
                <input
                  type="text"
                  required
                  value={borrowerNim}
                  onChange={(e) => setBorrowerNim(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fakultas *</label>
                <select
                  value={borrowerFakultas}
                  onChange={(e) => {
                    const nf = e.target.value;
                    setBorrowerFakultas(nf);
                    setBorrowerProdi((PRODI_BY_FAKULTAS[nf] ?? [])[0] ?? '');
                  }}
                  className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {FAKULTAS_LIST.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Program Studi *</label>
                <select
                  value={borrowerProdi}
                  onChange={(e) => setBorrowerProdi(e.target.value)}
                  className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {(PRODI_BY_FAKULTAS[borrowerFakultas] ?? [borrowerProdi]).map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas *</label>
                <input
                  type="text"
                  required
                  value={borrowerKelas}
                  onChange={(e) => setBorrowerKelas(e.target.value)}
                  placeholder="Contoh: SI-4A"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor HP / WhatsApp *</label>
                <input
                  type="tel"
                  inputMode="tel"
                  required
                  value={borrowerPhone}
                  onChange={(e) => setBorrowerPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="sm:col-span-2 min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Aktif *</label>
                <input
                  type="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  required
                  value={borrowerEmail}
                  onChange={(e) => setBorrowerEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Bagian 2: Data Ruangan & Kegiatan */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <h4 className="text-base font-bold text-[#0B1F3A] pb-2 border-b border-slate-100">
              Data Peminjaman &amp; Kegiatan
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Ruangan *</label>
                <select
                  value={roomCategory}
                  onChange={(e) => {
                    const cat = e.target.value;
                    setRoomCategory(cat);
                    const match = rooms.find((r) => (cat === 'ALL' ? true : r.category === cat));
                    if (match) setRoomId(match.id);
                  }}
                  className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="ALL">Semua Jenis Ruangan</option>
                  {ROOM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Ruangan *</label>
                <select
                  required
                  value={roomId}
                  onChange={(e) => setRoomId(Number(e.target.value))}
                  className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {filteredRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} (Maks {r.capacity} org){r.status !== 'TERSEDIA' ? ` — [${r.status}]` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Peminjaman *</label>
                <input
                  type="date"
                  required
                  value={bookingDate}
                  onChange={(e) => setBookingDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Mulai *</label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Selesai *</label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Jumlah Peserta (Orang) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={participants}
                  onChange={(e) => setParticipants(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                />
                {overCapacity && selectedRoom && (
                  <p className="text-xs text-rose-600 mt-1">
                    Melebihi kapasitas ruangan ({selectedRoom.capacity} orang).
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Keperluan Peminjaman *
                </label>
                <input
                  type="text"
                  required
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="Seminar / Rapat / Praktikum / Lomba"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Deskripsi Kegiatan *
                </label>
                <textarea
                  rows={3}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Jelaskan agenda, penanggung jawab, serta kebutuhan perlengkapan tambahan..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Upload Surat Permohonan {requiresLetter ? '*' : '(Opsional: PDF, JPG, PNG, DOCX maks 5 MB)'}
                </label>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.docx"
                  onChange={(e) => setLetterFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#0B1F3A] hover:file:bg-slate-100"
                />
                {initialBooking?.letterOriginalName && (
                  <p className="text-xs text-slate-500 mt-1">
                    Lampiran tersimpan saat ini: {initialBooking.letterOriginalName}
                  </p>
                )}
                {requiresLetter && (
                  <p className="text-xs text-amber-700 mt-1">
                    Ruangan kapasitas ≥ {settings?.largeRoomThreshold ?? 100} orang wajib melampirkan surat permohonan.
                  </p>
                )}
              </div>

              {isAdmin && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Status Peminjaman
                    </label>
                    <select
                      value={adminStatus}
                      onChange={(e) => setAdminStatus(e.target.value as BookingStatus)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      {(['MENUNGGU', 'DISETUJUI', 'DITOLAK', 'DIBATALKAN', 'SELESAI'] as BookingStatus[]).map(
                        (st) => (
                          <option key={st} value={st}>
                            {BOOKING_STATUS_LABEL[st]}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Catatan Admin
                    </label>
                    <input
                      type="text"
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      placeholder="Catatan persetujuan / alasan penolakan"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end gap-3">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
              )}
              <button
                type="submit"
                disabled={submitting || (!isAdmin && Boolean(availability?.hasConflict || overCapacity))}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#0B1F3A] to-[#1A3B68] px-5 py-2.5 text-sm font-semibold text-white hover:from-[#102A4C] hover:to-[#224B82] disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>
                  {submitting
                    ? 'Memproses...'
                    : initialBooking
                      ? 'Simpan Perubahan'
                      : isAdmin
                        ? 'Simpan Jadwal Peminjaman'
                        : 'Kirim Pengajuan Peminjaman'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Panel Kanan: Pemeriksaan Jadwal Otomatis */}
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 sticky top-20">
            <h4 className="text-base font-bold text-[#0B1F3A]">Pengecekan Jadwal Otomatis</h4>
            {selectedRoom && (
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs space-y-1">
                <p className="font-bold text-[#0B1F3A]">{selectedRoom.name}</p>
                <p className="text-slate-600">
                  {selectedRoom.building} · Kapasitas {selectedRoom.capacity} orang
                </p>
              </div>
            )}

            {checkingAvail ? (
              <p className="text-xs text-slate-500">Memeriksa ketersediaan pada database...</p>
            ) : availability ? (
              <div className="space-y-3">
                {!availability.isRoomOperational ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 font-medium">
                    Ruangan ini sedang tidak tersedia ({availability.room.status}).
                  </div>
                ) : startTime >= endTime ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 font-medium">
                    Jam selesai harus lebih akhir daripada jam mulai.
                  </div>
                ) : availability.conflictingBookings.length > 0 ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 space-y-1.5">
                    <p className="font-bold">Jadwal Bentrok Ditemukan!</p>
                    {availability.conflictingBookings.map((cb) => (
                      <p key={cb.id}>
                        Sudah disetujui untuk <strong>{cb.purpose}</strong> ({cb.startTime}–{cb.endTime}).
                      </p>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800 flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>
                      Jadwal <strong>{startTime}–{endTime}</strong> pada{' '}
                      <strong>{formatTanggal(bookingDate)}</strong> tersedia dan tidak bentrok.
                    </span>
                  </div>
                )}

                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-1.5">
                    Slot Kosong Pada Tanggal Tersebut:
                  </p>
                  {availability.freeSlots.length === 0 ? (
                    <p className="text-xs text-slate-500">Tidak ada slot kosong tersisa.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {availability.freeSlots.map((fs, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setStartTime(fs.startTime);
                            setEndTime(fs.endTime);
                          }}
                          className="w-full text-left rounded border border-slate-200 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-700 hover:bg-slate-50 flex items-center justify-between"
                        >
                          <span>
                            {fs.startTime} – {fs.endTime} WIB
                          </span>
                          <span className="font-sans text-[11px] font-semibold text-[#0E2748]">
                            Pilih
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </form>
  );
}

// ==================================================
// 5. NOTIFIKASI & PROFIL SAYA
// ==================================================

export function NotificationsView({
  onChanged,
  onToast,
}: {
  onChanged: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [list, setList] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadNotifs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ notifications: NotificationRecord[] }>('/api/notifications');
      setList(res.notifications);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifs();
  }, [loadNotifs]);

  const markOne = async (id: number) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      await loadNotifs();
      onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memperbarui notifikasi.', 'error');
    }
  };

  const markAll = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      await loadNotifs();
      onChanged();
      onToast('Semua notifikasi ditandai sudah dibaca.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menandai notifikasi.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-[#0B1F3A]">Pusat Notifikasi</h3>
          <p className="text-sm text-slate-600 mt-0.5">
            Pemberitahuan pembaruan pengajuan, persetujuan, dan aktivitas sistem.
          </p>
        </div>
        <button
          type="button"
          onClick={markAll}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 self-start"
        >
          <CheckCheck className="h-4 w-4" />
          <span>Tandai Semua Dibaca</span>
        </button>
      </div>

      {loading ? (
        <div className="h-44 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : list.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Bell className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-700">Belum ada notifikasi</p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {list.map((n) => (
            <div
              key={n.id}
              className={`p-4 sm:p-5 flex items-start justify-between gap-4 ${
                n.isRead ? 'bg-white' : 'bg-sky-50/40'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold text-[#0B1F3A]">{n.title}</h4>
                  {!n.isRead && (
                    <span className="text-[11px] font-semibold text-[#0E2748] bg-sky-100 px-2 py-0.5 rounded">
                      Baru
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                <p className="text-xs text-slate-400 mt-1.5 font-mono tabular-nums">
                  {formatTimestamp(n.createdAt)}
                </p>
              </div>
              {!n.isRead && (
                <button
                  type="button"
                  onClick={() => markOne(n.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Dibaca</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProfileView({
  user,
  onUserUpdated,
  onToast,
}: {
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [fullName, setFullName] = useState(user.fullName);
  const [fakultas, setFakultas] = useState(user.student?.fakultas ?? FAKULTAS_LIST[0]);
  const [prodi, setProdi] = useState(
    user.student?.prodi ?? PRODI_BY_FAKULTAS[FAKULTAS_LIST[0]][0],
  );
  const [kelas, setKelas] = useState(user.student?.kelas ?? '');
  const [noHp, setNoHp] = useState(user.student?.noHp ?? '');
  const [angkatan, setAngkatan] = useState(user.student?.angkatan ?? '2024');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        fullName,
        ...(user.role === 'MAHASISWA'
          ? { fakultas, prodi, kelas, noHp, angkatan }
          : {}),
      };
      if (newPassword.trim()) {
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword;
      }
      const res = await apiFetch<{ user: AuthUser }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      onUserUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      onToast('Profil akun berhasil diperbarui.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memperbarui profil.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h3 className="text-xl font-bold text-[#0B1F3A]">Profil Saya</h3>
        <p className="text-sm text-slate-600 mt-0.5">
          Perbarui informasi pribadi yang diizinkan atau ganti kata sandi akun Anda.
        </p>
      </div>

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email Akun</label>
            <input
              type="text"
              disabled
              value={user.email}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Peran Akses</label>
            <input
              type="text"
              disabled
              value={user.role}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500 font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {user.role === 'MAHASISWA' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">NIM (Tetap)</label>
              <input
                type="text"
                disabled
                value={user.student?.nim ?? '-'}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Angkatan</label>
              <input
                type="text"
                value={angkatan}
                onChange={(e) => setAngkatan(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Fakultas</label>
              <select
                value={fakultas}
                onChange={(e) => {
                  const nf = e.target.value;
                  setFakultas(nf);
                  setProdi((PRODI_BY_FAKULTAS[nf] ?? [])[0] ?? '');
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {FAKULTAS_LIST.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Program Studi</label>
              <select
                value={prodi}
                onChange={(e) => setProdi(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {(PRODI_BY_FAKULTAS[fakultas] ?? [prodi]).map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
              <input
                type="text"
                required
                value={kelas}
                onChange={(e) => setKelas(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor HP</label>
              <input
                type="text"
                required
                value={noHp}
                onChange={(e) => setNoHp(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 space-y-3">
          <p className="text-xs font-bold text-[#0B1F3A]">Ubah Kata Sandi (Opsional)</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kata Sandi Saat Ini</label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kata Sandi Baru</label>
              <input
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#163865] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Perubahan Profil'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
