import { CheckCircle2, X, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import {
  AdminAnnouncementsView,
  AdminBookingsView,
  AdminDashboardView,
  AdminReportsView,
  AdminSettingsView,
  AdminStudentsView,
} from './components/AdminViews.tsx';
import { AppShell, type ActiveMenuKey } from './components/AppShell.tsx';
import { AuthPortal } from './components/AuthPortal.tsx';
import {
  AvailabilityScheduleView,
  BookingFormView,
  CalendarView,
  NotificationsView,
  ProfileView,
  RoomCatalogView,
} from './components/SharedViews.tsx';
import { StudentBookingsView, StudentDashboardView } from './components/StudentViews.tsx';
import { apiFetch, clearAuthToken, setAuthToken } from './lib/api.ts';
import type {
  AppSettings,
  AuthUser,
  NotificationRecord,
  RoomRecord,
} from './shared/types.ts';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);
  const [activeMenu, setActiveMenu] = useState<ActiveMenuKey>('dashboard');
  const [campusName, setCampusName] = useState('UIN Siber Syekh Nurjati Cirebon');
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Pre-fill data saat mahasiswa klik "Ajukan Peminjaman" dari daftar ruangan / jadwal
  const [bookingPreset, setBookingPreset] = useState<{
    roomId?: number;
    date?: string;
    startTime?: string;
    endTime?: string;
  }>({});

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ user: AuthUser; token?: string }>('/api/auth/me')
      .then((res) => {
        if (!active) return;
        if (res.token) setAuthToken(res.token);
        setUser(res.user);
      })
      .catch(() => {
        if (!active) return;
        clearAuthToken();
      })
      .finally(() => {
        if (active) setRestoringSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshMetadata = useCallback(async () => {
    if (!user) return;
    try {
      const [nRes, sRes] = await Promise.all([
        apiFetch<{ notifications: NotificationRecord[] }>('/api/notifications'),
        apiFetch<{ settings: AppSettings }>('/api/settings/public'),
      ]);
      setUnreadNotifications(nRes.notifications.filter((n) => !n.isRead).length);
      setCampusName(sRes.settings.campusName);
    } catch {
      // Ignore silent refresh failure
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshMetadata();
    }
  }, [user, refreshMetadata]);

  const handleAuthSuccess = (loggedInUser: AuthUser) => {
    setUser(loggedInUser);
    setActiveMenu('dashboard');
    setBookingPreset({});
  };

  const handleLogout = () => {
    void apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    clearAuthToken();
    setUser(null);
    setUnreadNotifications(0);
    setActiveMenu('dashboard');
  };

  if (restoringSession) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="h-9 w-9 mx-auto rounded-full border-2 border-[#0E2748] border-t-transparent animate-spin" />
          <p className="text-xs font-semibold text-[#0B1F3A]">Memuat sesi SIPERKAM...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthPortal onSuccess={handleAuthSuccess} />;
  }

  const isAdmin = user.role === 'ADMIN';

  const handleQuickBookFromRoom = (room: RoomRecord) => {
    setBookingPreset({ roomId: room.id });
    setActiveMenu('apply');
  };

  const handleQuickBookFromSlot = (
    roomId: number,
    date: string,
    startTime: string,
    endTime: string,
  ) => {
    setBookingPreset({ roomId, date, startTime, endTime });
    setActiveMenu('apply');
  };

  const renderContent = () => {
    if (isAdmin) {
      switch (activeMenu) {
        case 'dashboard':
          return <AdminDashboardView onGoToBookings={() => setActiveMenu('bookings')} />;
        case 'rooms':
          return <RoomCatalogView isAdmin onToast={showToast} />;
        case 'students':
          return <AdminStudentsView onToast={showToast} />;
        case 'bookings':
          return <AdminBookingsView user={user} mode="bookings" onToast={showToast} />;
        case 'schedules':
          return <AvailabilityScheduleView isAdmin />;
        case 'calendar':
          return <CalendarView isAdmin />;
        case 'history':
          return <AdminBookingsView user={user} mode="history" onToast={showToast} />;
        case 'reports':
          return <AdminReportsView campusName={campusName} onToast={showToast} />;
        case 'announcements':
          return <AdminAnnouncementsView onToast={showToast} />;
        case 'notifications':
          return <NotificationsView onChanged={refreshMetadata} onToast={showToast} />;
        case 'settings':
          return (
            <AdminSettingsView
              onSettingsUpdated={(s) => setCampusName(s.campusName)}
              onToast={showToast}
            />
          );
        default:
          return <AdminDashboardView onGoToBookings={() => setActiveMenu('bookings')} />;
      }
    }

    // PORTAL MAHASISWA
    switch (activeMenu) {
      case 'dashboard':
        return (
          <StudentDashboardView
            user={user}
            onNewBooking={() => {
              setBookingPreset({});
              setActiveMenu('apply');
            }}
            onGoToRooms={() => setActiveMenu('rooms')}
            onGoToMyBookings={() => setActiveMenu('my-bookings')}
          />
        );
      case 'rooms':
        return (
          <RoomCatalogView
            isAdmin={false}
            onQuickBookRoom={handleQuickBookFromRoom}
            onToast={showToast}
          />
        );
      case 'availability':
        return (
          <AvailabilityScheduleView
            isAdmin={false}
            onSelectSlotForBooking={handleQuickBookFromSlot}
          />
        );
      case 'apply':
        return (
          <BookingFormView
            user={user}
            preselectedRoomId={bookingPreset.roomId}
            preselectedDate={bookingPreset.date}
            preselectedStart={bookingPreset.startTime}
            preselectedEnd={bookingPreset.endTime}
            onSuccess={() => {
              setBookingPreset({});
              refreshMetadata();
              setActiveMenu('my-bookings');
            }}
            onToast={showToast}
          />
        );
      case 'my-bookings':
        return (
          <StudentBookingsView
            user={user}
            mode="active"
            onNewBooking={() => {
              setBookingPreset({});
              setActiveMenu('apply');
            }}
            onToast={showToast}
          />
        );
      case 'history':
        return (
          <StudentBookingsView
            user={user}
            mode="history"
            onNewBooking={() => {
              setBookingPreset({});
              setActiveMenu('apply');
            }}
            onToast={showToast}
          />
        );
      case 'notifications':
        return <NotificationsView onChanged={refreshMetadata} onToast={showToast} />;
      case 'profile':
        return (
          <ProfileView
            user={user}
            onUserUpdated={(updated) => setUser(updated)}
            onToast={showToast}
          />
        );
      default:
        return (
          <StudentDashboardView
            user={user}
            onNewBooking={() => setActiveMenu('apply')}
            onGoToRooms={() => setActiveMenu('rooms')}
            onGoToMyBookings={() => setActiveMenu('my-bookings')}
          />
        );
    }
  };

  return (
    <>
      <AppShell
        user={user}
        activeMenu={activeMenu}
        onSelectMenu={(k) => {
          if (k === 'apply') setBookingPreset({});
          setActiveMenu(k);
        }}
        unreadNotifications={unreadNotifications}
        campusName={campusName}
        onLogout={handleLogout}
      >
        {renderContent()}
      </AppShell>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-3 shadow-lg flex items-center gap-3 text-xs font-semibold no-print ${
            toast.type === 'success'
              ? 'bg-[#0B1F3A] border-[#1A3B68] text-white'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : (
            <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
