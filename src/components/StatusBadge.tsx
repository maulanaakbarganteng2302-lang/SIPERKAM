import {
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Flag,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import {
  BOOKING_STATUS_LABEL,
  ROOM_STATUS_LABEL,
  type BookingStatus,
  type RoomStatus,
} from '../shared/types.ts';

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  const styles: Record<BookingStatus, { cls: string; Icon: typeof Clock }> = {
    MENUNGGU: {
      cls: 'bg-amber-50 text-amber-800 border-amber-200',
      Icon: Clock,
    },
    DISETUJUI: {
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      Icon: CheckCircle2,
    },
    DITOLAK: {
      cls: 'bg-rose-50 text-rose-800 border-rose-200',
      Icon: XCircle,
    },
    DIBATALKAN: {
      cls: 'bg-slate-100 text-slate-700 border-slate-200',
      Icon: Ban,
    },
    SELESAI: {
      cls: 'bg-sky-50 text-sky-800 border-sky-200',
      Icon: Flag,
    },
  };

  const { cls, Icon } = styles[status] ?? styles.MENUNGGU;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${cls}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{BOOKING_STATUS_LABEL[status]}</span>
    </span>
  );
}

export function RoomStatusBadge({ status }: { status: RoomStatus }) {
  const styles: Record<RoomStatus, { cls: string; Icon: typeof CheckCircle2 }> = {
    TERSEDIA: {
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      Icon: CheckCircle2,
    },
    PEMELIHARAAN: {
      cls: 'bg-amber-50 text-amber-800 border-amber-200',
      Icon: Wrench,
    },
    TIDAK_TERSEDIA: {
      cls: 'bg-rose-50 text-rose-800 border-rose-200',
      Icon: Ban,
    },
  };
  const { cls, Icon } = styles[status] ?? styles.TERSEDIA;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${cls}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{ROOM_STATUS_LABEL[status]}</span>
    </span>
  );
}

export function RoomImage({
  src,
  alt,
  className = 'h-44 w-full object-cover',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#0B1F3A] to-[#1E3A5F] text-white/90 ${className}`}
      >
        <Building2 className="h-8 w-8 mb-2 opacity-80" aria-hidden="true" />
        <span className="text-xs font-medium px-3 text-center line-clamp-1">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
