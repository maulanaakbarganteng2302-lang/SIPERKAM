import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { BOOKING_STATUS_LABEL, type BookingRecord } from '../shared/types.ts';
import { formatTanggal } from './api.ts';

export interface ReportSummary {
  total: number;
  menunggu: number;
  disetujui: number;
  ditolak: number;
  dibatalkan: number;
  selesai: number;
  totalParticipants: number;
}

export function exportBookingsToPdf(
  bookings: BookingRecord[],
  summary: ReportSummary,
  campusName: string,
  filterInfo: string,
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(11, 31, 58); // Navy Blue
  doc.rect(0, 0, 297, 26, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('SIPERKAM — LAPORAN PEMINJAMAN RUANGAN & FASILITAS KAMPUS', 14, 11);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`${campusName} · Dicetak pada ${new Date().toLocaleString('id-ID')}`, 14, 18);
  if (filterInfo) {
    doc.text(`Filter: ${filterInfo}`, 14, 23);
  }

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(
    `Rekapitulasi: Total ${summary.total} pengajuan | Disetujui: ${summary.disetujui} | Selesai: ${summary.selesai} | Menunggu: ${summary.menunggu} | Ditolak: ${summary.ditolak} | Dibatalkan: ${summary.dibatalkan} | Total Peserta: ${summary.totalParticipants} orang`,
    14,
    34,
  );

  autoTable(doc, {
    startY: 39,
    head: [
      [
        'No',
        'Kode',
        'Tanggal',
        'Waktu',
        'Ruangan',
        'Kategori',
        'Peminjam',
        'NIM',
        'Fakultas / Prodi',
        'Peserta',
        'Keperluan',
        'Status',
      ],
    ],
    body: bookings.map((b, idx) => [
      String(idx + 1),
      b.bookingCode,
      formatTanggal(b.bookingDate),
      `${b.startTime}–${b.endTime}`,
      b.roomName ?? '-',
      b.roomCategory ?? '-',
      b.borrowerName,
      b.borrowerNim,
      `${b.borrowerFakultas} / ${b.borrowerProdi}`,
      String(b.participants),
      b.purpose,
      BOOKING_STATUS_LABEL[b.status],
    ]),
    styles: { fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: [16, 42, 76], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  const filename = `Laporan-SIPERKAM-${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
}

export function exportBookingsToExcel(
  bookings: BookingRecord[],
  summary: ReportSummary,
  campusName: string,
): void {
  const rows = bookings.map((b, idx) => ({
    No: idx + 1,
    'Kode Peminjaman': b.bookingCode,
    Tanggal: b.bookingDate,
    'Jam Mulai': b.startTime,
    'Jam Selesai': b.endTime,
    'Kode Ruangan': b.roomCode ?? '-',
    'Nama Ruangan': b.roomName ?? '-',
    'Jenis Ruangan': b.roomCategory ?? '-',
    'Nama Peminjam': b.borrowerName,
    NIM: b.borrowerNim,
    Fakultas: b.borrowerFakultas,
    'Program Studi': b.borrowerProdi,
    Kelas: b.borrowerKelas,
    'No. HP': b.borrowerPhone,
    Email: b.borrowerEmail,
    'Jumlah Peserta': b.participants,
    Keperluan: b.purpose,
    Status: BOOKING_STATUS_LABEL[b.status],
    'Catatan Admin': b.adminNote ?? '-',
  }));

  const summaryRows = [
    { Keterangan: 'Instansi', Nilai: campusName },
    { Keterangan: 'Tanggal Ekspor', Nilai: new Date().toLocaleString('id-ID') },
    { Keterangan: 'Total Pengajuan', Nilai: summary.total },
    { Keterangan: 'Disetujui', Nilai: summary.disetujui },
    { Keterangan: 'Selesai', Nilai: summary.selesai },
    { Keterangan: 'Menunggu Persetujuan', Nilai: summary.menunggu },
    { Keterangan: 'Ditolak', Nilai: summary.ditolak },
    { Keterangan: 'Dibatalkan', Nilai: summary.dibatalkan },
    { Keterangan: 'Total Peserta Kegiatan', Nilai: summary.totalParticipants },
  ];

  const wb = XLSX.utils.book_new();
  const wsData = XLSX.utils.json_to_sheet(rows);
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);

  XLSX.utils.book_append_sheet(wb, wsData, 'Data Peminjaman');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekapitulasi');

  const filename = `Laporan-SIPERKAM-${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, filename);
}
