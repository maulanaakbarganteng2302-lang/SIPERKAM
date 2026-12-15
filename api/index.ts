import type { IncomingMessage, ServerResponse } from 'node:http';
import { app, ensureDbReady } from '../server.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    await ensureDbReady();
  } catch (err) {
    console.error('[Vercel API] Gagal inisialisasi database:', err instanceof Error ? err.message : String(err));
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'Koneksi database server belum siap. Periksa konfigurasi DATABASE_URL pada environment deployment.',
        }),
      );
    }
    return;
  }

  return new Promise<void>((resolve) => {
    res.once('finish', () => resolve());
    res.once('close', () => resolve());
    app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  });
}
