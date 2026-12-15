import {
  Bell,
  Building2,
  Calendar,
  CalendarClock,
  ClipboardList,
  DoorOpen,
  FileBarChart2,
  FilePlus2,
  History,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Settings,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import type { AuthUser } from '../shared/types.ts';

export type AdminMenuKey =
  | 'dashboard'
  | 'rooms'
  | 'students'
  | 'bookings'
  | 'schedules'
  | 'calendar'
  | 'history'
  | 'reports'
  | 'announcements'
  | 'notifications'
  | 'settings';

export type StudentMenuKey =
  | 'dashboard'
  | 'rooms'
  | 'availability'
  | 'apply'
  | 'my-bookings'
  | 'history'
  | 'notifications'
  | 'profile';

export type ActiveMenuKey = AdminMenuKey | StudentMenuKey;

interface NavItem {
  key: ActiveMenuKey;
  label: string;
  Icon: typeof LayoutDashboard;
  badge?: number;
}

export function AppShell({
  user,
  activeMenu,
  onSelectMenu,
  unreadNotifications,
  campusName,
  onLogout,
  children,
}: {
  user: AuthUser;
  activeMenu: ActiveMenuKey;
  onSelectMenu: (key: ActiveMenuKey) => void;
  unreadNotifications: number;
  campusName: string;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const adminNav: NavItem[] = [
    { key: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { key: 'rooms', label: 'Data Ruangan', Icon: DoorOpen },
    { key: 'students', label: 'Data Mahasiswa', Icon: Users },
    { key: 'bookings', label: 'Pengajuan Peminjaman', Icon: ClipboardList },
    { key: 'schedules', label: 'Jadwal Peminjaman', Icon: CalendarClock },
    { key: 'calendar', label: 'Kalender', Icon: Calendar },
    { key: 'history', label: 'Riwayat Peminjaman', Icon: History },
    { key: 'reports', label: 'Laporan', Icon: FileBarChart2 },
    { key: 'announcements', label: 'Pengumuman', Icon: Megaphone },
    {
      key: 'notifications',
      label: 'Notifikasi',
      Icon: Bell,
      badge: unreadNotifications > 0 ? unreadNotifications : undefined,
    },
    { key: 'settings', label: 'Pengaturan', Icon: Settings },
  ];

  const studentNav: NavItem[] = [
    { key: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { key: 'rooms', label: 'Daftar Ruangan', Icon: DoorOpen },
    { key: 'availability', label: 'Jadwal Ketersediaan', Icon: CalendarClock },
    { key: 'apply', label: 'Ajukan Peminjaman', Icon: FilePlus2 },
    { key: 'my-bookings', label: 'Pengajuan Saya', Icon: ClipboardList },
    { key: 'history', label: 'Riwayat Peminjaman', Icon: History },
    {
      key: 'notifications',
      label: 'Notifikasi',
      Icon: Bell,
      badge: unreadNotifications > 0 ? unreadNotifications : undefined,
    },
    { key: 'profile', label: 'Profil Saya', Icon: UserCircle2 },
  ];

  const items = user.role === 'ADMIN' ? adminNav : studentNav;
  const activeItem = items.find((i) => i.key === activeMenu) ?? items[0];

  const handleNavClick = (key: ActiveMenuKey) => {
    onSelectMenu(key);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#07162B] via-[#0B1F3A] to-[#102A4C] text-white">
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
            <Building2 className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-base font-bold tracking-tight text-white leading-none">SIPERKAM</p>
            <p className="text-[11px] text-slate-300 mt-1 truncate">{campusName}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-slate-300 hover:bg-white/10 hover:text-white"
          aria-label="Tutup menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="px-4 pt-4 pb-2">
        <p className="px-2 text-[11px] font-medium text-slate-400">
          {user.role === 'ADMIN' ? 'Panel Administrator' : 'Portal Mahasiswa'}
        </p>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-1">
        {items.map((item) => {
          const isActive = item.key === activeMenu;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleNavClick(item.key)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                isActive
                  ? 'bg-white text-[#0B1F3A] shadow-sm font-semibold'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <item.Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#0B1F3A]' : 'text-slate-300'}`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span
                  className={`text-[11px] font-mono tabular-nums font-semibold px-1.5 py-0.5 rounded ${
                    isActive
                      ? 'bg-[#0B1F3A] text-white'
                      : 'bg-sky-400/20 text-sky-200 border border-sky-300/30'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10">
        <div className="px-3 py-2.5 rounded-lg bg-white/[0.05] mb-2">
          <p className="text-xs font-semibold text-white truncate">{user.fullName}</p>
          <p className="text-[11px] text-slate-300 truncate mt-0.5">
            {user.role === 'ADMIN'
              ? `Admin · ${user.email}`
              : `NIM ${user.student?.nim ?? '-'} · ${user.student?.prodi ?? ''}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-rose-200 hover:bg-rose-500/20 hover:text-white transition-colors"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Drawer Mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full shadow-xl z-10">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Konten Utama */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 shrink-0"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>SIPERKAM</span>
                <span aria-hidden="true">/</span>
                <span className="truncate">{user.role === 'ADMIN' ? 'Admin' : 'Mahasiswa'}</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-[#0B1F3A] truncate">
                {activeItem.label}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleNavClick('notifications')}
              className="relative inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              aria-label="Buka notifikasi"
            >
              <Bell className="h-4 w-4 text-[#0E2748]" aria-hidden="true" />
              <span className="hidden sm:inline">Notifikasi</span>
              {unreadNotifications > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-semibold bg-[#0B1F3A] text-white px-1.5 py-0.2 rounded">
                  {unreadNotifications}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
