import {
  Building2,
  CalendarCheck2,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Megaphone,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiFetch, formatTimestamp, setAuthToken } from '../lib/api.ts';
import {
  FAKULTAS_LIST,
  PRODI_BY_FAKULTAS,
  type AnnouncementRecord,
  type AppSettings,
  type AuthUser,
} from '../shared/types.ts';

interface AuthStatusResponse {
  hasAdmin: boolean;
  hasEnvPasscode: boolean;
  settings: AppSettings;
  announcements: AnnouncementRecord[];
}

export function AuthPortal({
  onSuccess,
}: {
  onSuccess: (user: AuthUser) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'bootstrap'>('login');
  const [roleTab, setRoleTab] = useState<'MAHASISWA' | 'ADMIN'>('MAHASISWA');
  const [statusData, setStatusData] = useState<AuthStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // Form Registrasi Mahasiswa
  const [regName, setRegName] = useState('');
  const [regNim, setRegNim] = useState('');
  const [regFakultas, setRegFakultas] = useState(FAKULTAS_LIST[0]);
  const [regProdi, setRegProdi] = useState(PRODI_BY_FAKULTAS[FAKULTAS_LIST[0]][0]);
  const [regKelas, setRegKelas] = useState('');
  const [regNoHp, setRegNoHp] = useState('');
  const [regAngkatan, setRegAngkatan] = useState('2024');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Form Aktivasi Admin Pertama
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<AuthStatusResponse>('/api/auth/status')
      .then((res) => {
        setStatusData(res);
      })
      .catch(() => {
        setStatusData(null);
      })
      .finally(() => setLoadingStatus(false));
  }, []);

  const handleFakultasChange = (nextFak: string) => {
    setRegFakultas(nextFak);
    const list = PRODI_BY_FAKULTAS[nextFak] ?? [];
    setRegProdi(list[0] ?? '');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          password,
          roleHint: roleTab,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: regName,
          nim: regNim,
          fakultas: regFakultas,
          prodi: regProdi,
          kelas: regKelas,
          noHp: regNoHp,
          angkatan: regAngkatan,
          email: regEmail,
          password: regPassword,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registrasi gagal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({
          fullName: adminName,
          email: adminEmail,
          password: adminPassword,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Aktivasi admin gagal.');
    } finally {
      setSubmitting(false);
    }
  };

  const campusName = statusData?.settings.campusName ?? 'UIN Siber Syekh Nurjati Cirebon';
  const unitName = statusData?.settings.unitName ?? 'Bagian Umum & Sarana Prasarana UINSSC';
  const needsAdminClaim = !loadingStatus && statusData && !statusData.hasAdmin;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-slate-100 flex flex-col lg:flex-row">
      {/* Panel Kiri: Identitas Navy Elegan & Informasi Kampus */}
      <div className="lg:w-[46%] bg-gradient-to-br from-[#07162B] via-[#0E2748] to-[#1A3B68] text-white p-8 sm:p-12 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
              <Building2 className="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">SIPERKAM</h1>
              <p className="text-xs text-slate-300">{campusName}</p>
            </div>
          </div>

          <div className="mt-10 max-w-lg">
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight text-balance">
              Sistem Informasi Peminjaman Ruangan &amp; Fasilitas Kampus
            </h2>
            <p className="mt-4 text-sm sm:text-base text-slate-200/90 leading-relaxed">
              Platform terpadu bagi mahasiswa untuk memeriksa jadwal ketersediaan ruangan, mengajukan peminjaman fasilitas kampus, dan memantau persetujuan secara transparan dan real-time.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
            <div className="rounded-lg border border-white/15 bg-white/[0.06] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <CalendarCheck2 className="h-4 w-4 text-sky-300 shrink-0" aria-hidden="true" />
                <span>Pengecekan Anti-Bentrok</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                Validasi ketersediaan ruang dan jam operasional otomatis pada database transaksi.
              </p>
            </div>
            <div className="rounded-lg border border-white/15 bg-white/[0.06] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldCheck className="h-4 w-4 text-sky-300 shrink-0" aria-hidden="true" />
                <span>Verifikasi Terstruktur</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                Notifikasi otomatis, surat permohonan digital, dan arsip laporan PDF maupun Excel.
              </p>
            </div>
          </div>

          {statusData && statusData.announcements.length > 0 && (
            <div className="mt-8 max-w-lg border-t border-white/15 pt-6">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-sky-200 mb-3">
                <Megaphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Pengumuman Layanan Kampus</span>
              </div>
              <div className="space-y-3">
                {statusData.announcements.slice(0, 2).map((a) => (
                  <div key={a.id} className="rounded-lg bg-white/[0.06] border border-white/10 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-white">{a.title}</p>
                      <span className="text-[11px] text-slate-300 whitespace-nowrap shrink-0">
                        {formatTimestamp(a.createdAt).split(',')[0]}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-300 line-clamp-2 leading-relaxed">
                      {a.content}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-10 pt-6 border-t border-white/15 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <span>{unitName}</span>
          <span className="tabular-nums">
            Jam Layanan: {statusData?.settings.openHour ?? '07:00'} – {statusData?.settings.closeHour ?? '21:00'} WIB
          </span>
        </div>
      </div>

      {/* Panel Kanan: Form Autentikasi */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-sm">
          {needsAdminClaim && mode !== 'bootstrap' && (
            <div className="mb-6 rounded-lg border border-sky-200 bg-sky-50/70 p-4">
              <div className="flex items-start gap-3">
                <KeyRound className="h-5 w-5 text-[#0E2748] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs text-slate-700 leading-relaxed">
                  <p className="font-semibold text-[#0B1F3A]">Pengaturan Awal Administrator</p>
                  <p className="mt-1">
                    Belum ada akun admin terdaftar pada database. Silakan buat akun administrator pertama terlebih dahulu.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setMode('bootstrap');
                    }}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-md bg-[#0E2748] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#163865] transition-colors whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Aktivasi Akun Admin Pertama</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Switcher Mode Utama */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setMode('login');
              }}
              className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'login'
                  ? 'bg-white text-[#0B1F3A] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Masuk Sistem
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setMode('register');
              }}
              className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'register'
                  ? 'bg-white text-[#0B1F3A] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daftar Mahasiswa
            </button>
            {needsAdminClaim && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setMode('bootstrap');
                }}
                className={`flex-1 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'bootstrap'
                    ? 'bg-white text-[#0B1F3A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Aktivasi Admin
              </button>
            )}
          </div>

          {errorMsg && (
            <div className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h3 className="text-lg font-bold text-[#0B1F3A]">Masuk ke SIPERKAM</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Pilih jenis akun dan masukkan kredensial yang terdaftar.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRoleTab('MAHASISWA')}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    roleTab === 'MAHASISWA'
                      ? 'border-[#0E2748] bg-[#0E2748] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Login Mahasiswa
                </button>
                <button
                  type="button"
                  onClick={() => setRoleTab('ADMIN')}
                  className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    roleTab === 'ADMIN'
                      ? 'border-[#0E2748] bg-[#0E2748] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Login Admin
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {roleTab === 'MAHASISWA' ? 'Email Kampus atau NIM' : 'Email Administrator'}
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={
                      roleTab === 'MAHASISWA'
                        ? 'contoh: 2308101001 atau nama@uinssc.ac.id'
                        : 'admin@uinssc.ac.id'
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-[#0E2748] focus:outline-none focus:ring-2 focus:ring-[#0E2748]/15"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-[#0E2748] focus:outline-none focus:ring-2 focus:ring-[#0E2748]/15"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-gradient-to-r from-[#0B1F3A] to-[#1A3B68] py-2.5 px-4 text-sm font-semibold text-white hover:from-[#102A4C] hover:to-[#224B82] transition-all disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {submitting ? 'Memverifikasi...' : `Masuk sebagai ${roleTab === 'ADMIN' ? 'Admin' : 'Mahasiswa'}`}
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <h3 className="text-lg font-bold text-[#0B1F3A]">Registrasi Akun Mahasiswa</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Identitas Anda akan terisi otomatis saat mengajukan peminjaman ruangan.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Nama sesuai KTM"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E2748] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">NIM</label>
                  <input
                    type="text"
                    required
                    value={regNim}
                    onChange={(e) => setRegNim(e.target.value)}
                    placeholder="2024101001"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-[#0E2748] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fakultas</label>
                  <select
                    value={regFakultas}
                    onChange={(e) => handleFakultasChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E2748] focus:outline-none"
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
                    value={regProdi}
                    onChange={(e) => setRegProdi(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0E2748] focus:outline-none"
                  >
                    {(PRODI_BY_FAKULTAS[regFakultas] ?? []).map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
                  <input
                    type="text"
                    required
                    value={regKelas}
                    onChange={(e) => setRegKelas(e.target.value)}
                    placeholder="TI-2A"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E2748] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Angkatan</label>
                  <input
                    type="text"
                    required
                    value={regAngkatan}
                    onChange={(e) => setRegAngkatan(e.target.value)}
                    placeholder="2024"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-[#0E2748] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">No. HP</label>
                  <input
                    type="text"
                    required
                    value={regNoHp}
                    onChange={(e) => setRegNoHp(e.target.value)}
                    placeholder="0812..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-[#0E2748] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="nama@mail.uinssc.ac.id"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E2748] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kata Sandi</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0E2748] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#0B1F3A] to-[#1A3B68] py-2.5 px-4 text-sm font-semibold text-white hover:from-[#102A4C] hover:to-[#224B82] transition-all disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>{submitting ? 'Mendaftarkan...' : 'Buat Akun Mahasiswa'}</span>
              </button>
            </form>
          )}

          {mode === 'bootstrap' && (
            <form onSubmit={handleBootstrapAdmin} className="space-y-4">
              <div>
                <h3 className="text-lg font-bold text-[#0B1F3A]">Aktivasi Akun Admin Pertama</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Pengaturan ini hanya muncul satu kali sebelum administrator utama terdaftar.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Lengkap Administrator
                </label>
                <input
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="Drs. Ahmad Hidayat / Staf Sarpras"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#0E2748] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Administrator
                </label>
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@kampus.ac.id"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#0E2748] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kata Sandi Administrator
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#0E2748] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#0B1F3A] to-[#1A3B68] py-2.5 px-4 text-sm font-semibold text-white hover:from-[#102A4C] hover:to-[#224B82] transition-all disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>{submitting ? 'Mengaktifkan...' : 'Aktifkan & Masuk sebagai Admin'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
