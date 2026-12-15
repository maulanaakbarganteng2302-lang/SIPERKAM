import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthUser, UserRole } from '../src/shared/types.ts';
import { normalizeFlag, queryOne } from './db.ts';

const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
export const SESSION_COOKIE_NAME = 'siperkam_session';

export function isSessionSecretConfigured(): boolean {
  return Boolean(process.env.SESSION_SECRET?.trim());
}

function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length > 0) {
    return crypto.createHash('sha256').update(envSecret).digest('hex');
  }
  return RUNTIME_FALLBACK_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function verifyEnvAdminPasscode(inputPasscode: string): boolean {
  const configured = process.env.ADMIN_PASSCODE?.trim();
  if (!configured) return false;
  const a = Buffer.from(inputPasscode);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

interface TokenPayload {
  uid: number;
  role: UserRole;
  exp: number;
}

export function createAuthToken(userId: number, role: UserRole): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload: TokenPayload = {
    uid: userId,
    role,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 jam
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${header}.${payloadB64}`)
    .digest('base64url');
  return `${header}.${payloadB64}.${signature}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payloadB64, sig] = parts;
  if (!header || !payloadB64 || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${header}.${payloadB64}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.uid !== 'number' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isRequestHttps(req: Request): boolean {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  return req.secure || forwardedProto === 'https';
}

function shouldUseCrossSiteCookie(req: Request): boolean {
  const fetchDest = req.get('sec-fetch-dest')?.toLowerCase();
  const fetchSite = req.get('sec-fetch-site')?.toLowerCase();
  if (fetchDest === 'iframe' || fetchSite === 'cross-site') {
    return true;
  }
  // Di luar Vercel (mis. preview AI Studio di dalam iframe lintas-asal), pertahankan SameSite=None; Partitioned
  return !process.env.VERCEL;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isRequestHttps(req);
  const maxAge = 60 * 60 * 12; // 12 jam
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
  ];
  if (https) {
    if (shouldUseCrossSiteCookie(req)) {
      parts.push('Secure', 'SameSite=None', 'Partitioned');
    } else {
      parts.push('Secure', 'SameSite=Lax');
    }
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isRequestHttps(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (https) {
    if (shouldUseCrossSiteCookie(req)) {
      parts.push('Secure', 'SameSite=None', 'Partitioned');
    } else {
      parts.push('Secure', 'SameSite=Lax');
    }
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function extractToken(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice('Bearer '.length).trim();
    if (t) return { token: t, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: null, source: null };
}

function passesCookieCsrfCheck(req: Request): boolean {
  if (req.get('x-requested-with') === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.get('origin');
  const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0]?.trim().toLowerCase();
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

export async function loadUserWithProfile(userId: number): Promise<AuthUser | null> {
  const userRow = await queryOne<{
    id: number;
    email: string;
    role: UserRole;
    full_name: string;
    is_active: number | boolean;
  }>(`SELECT id, email, role, full_name, is_active FROM users WHERE id = ?`, [userId]);

  if (!userRow) return null;

  let student = null;
  if (userRow.role === 'MAHASISWA') {
    const stRow = await queryOne<{
      id: number;
      user_id: number;
      nim: string;
      fakultas: string;
      prodi: string;
      kelas: string;
      no_hp: string;
      angkatan: string;
    }>(
      `SELECT id, user_id, nim, fakultas, prodi, kelas, no_hp, angkatan FROM students WHERE user_id = ?`,
      [Number(userRow.id)],
    );

    if (stRow) {
      student = {
        id: Number(stRow.id),
        userId: Number(stRow.user_id),
        nim: String(stRow.nim),
        fakultas: String(stRow.fakultas),
        prodi: String(stRow.prodi),
        kelas: String(stRow.kelas),
        noHp: String(stRow.no_hp),
        angkatan: String(stRow.angkatan),
      };
    }
  }

  return {
    id: Number(userRow.id),
    email: String(userRow.email),
    role: userRow.role,
    fullName: String(userRow.full_name),
    isActive: normalizeFlag(userRow.is_active),
    student,
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const { token, source } = extractToken(req);
  if (!token || !source) {
    res.status(401).json({ error: 'Sesi tidak valid. Silakan login kembali.' });
    return;
  }

  if (
    source === 'cookie' &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
    !passesCookieCsrfCheck(req)
  ) {
    res.status(403).json({ error: 'Permintaan lintas origin ditolak demi keamanan sesi.' });
    return;
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi login telah berakhir atau tidak sah.' });
    return;
  }

  try {
    const user = await loadUserWithProfile(payload.uid);
    if (!user) {
      res.status(401).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }
    if (!user.isActive) {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh administrator.' });
      return;
    }

    req.authUser = user;
    next();
  } catch (err) {
    console.error('Auth lookup error:', err);
    res.status(500).json({ error: 'Gagal memverifikasi sesi pengguna.' });
  }
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return;
  }
  if (req.authUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus administrator.' });
    return;
  }
  next();
}
