import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { User, type UserRole } from '../models/User.ts';

export const SESSION_COOKIE_NAME = 'vts_session';

let cachedFallbackSecret: string | null = null;

function getJwtSecret(): string {
  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }

  if (cachedFallbackSecret) {
    return cachedFallbackSecret;
  }

  const candidateDirs = [
    path.resolve(process.cwd(), '.data'),
    path.resolve('/tmp', 'vts-data'),
  ];

  for (const secretDir of candidateDirs) {
    const secretPath = path.join(secretDir, '.jwt_secret');
    try {
      if (fs.existsSync(secretPath)) {
        const stored = fs.readFileSync(secretPath, 'utf8').trim();
        if (stored.length >= 32) {
          cachedFallbackSecret = stored;
          return cachedFallbackSecret;
        }
      }
      fs.mkdirSync(secretDir, { recursive: true });
      const generated = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(secretPath, generated, { mode: 0o600 });
      cachedFallbackSecret = generated;
      return cachedFallbackSecret;
    } catch {
      // Try next writable directory
    }
  }

  cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
  return cachedFallbackSecret;
}

export function hashDigest(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message: string;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const existing = hits.get(key);

    if (!existing || now > existing.resetAt) {
      hits.set(key, { count: 1, resetAt: now + options.windowMs });
      if (hits.size > 1000) {
        for (const [k, v] of hits.entries()) {
          if (now > v.resetAt) hits.delete(k);
        }
      }
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > options.maxRequests) {
      res.status(429).json({ error: options.message });
      return;
    }

    next();
  };
}

export interface AuthUserPayload {
  id: string;
  name: string;
  email?: string;
  mobile?: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUserPayload;
}

export function signAuthToken(user: { _id: unknown; role: UserRole }): string {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
    },
    getJwtSecret(),
    { expiresIn: '12h' }
  );
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0]?.trim().toLowerCase() === 'https';
  }
  return process.env.NODE_ENV === 'production';
}

export function setAuthCookie(req: Request, res: Response, token: string): void {
  const secure = isSecureRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
  });
}

export function clearAuthCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
  });
}

function extractCookieToken(req: Request): string | null {
  const rawCookie = req.headers.cookie;
  if (!rawCookie) return null;

  for (const part of rawCookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const value = part.slice(idx + 1).trim();
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

function extractAuthToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return extractCookieToken(req);
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractAuthToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    const decoded = jwt.verify(token, getJwtSecret()) as {
      sub?: string;
      role?: string;
      iat?: number;
    };
    if (!decoded?.sub) {
      res.status(401).json({ error: 'Invalid token payload.' });
      return;
    }

    const user = await User.findById(decoded.sub)
      .select('name email mobile role isActive passwordChangedAt')
      .lean();
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Account is inactive or no longer exists.' });
      return;
    }

    if (user.passwordChangedAt && decoded.iat) {
      const tokenIssuedMs = decoded.iat * 1000;
      const changedMs = new Date(user.passwordChangedAt).getTime();
      if (tokenIssuedMs + 1000 < changedMs) {
        res.status(401).json({
          error: 'Password was recently changed. Please sign in again.',
        });
        return;
      }
    }

    req.authUser = {
      id: String(user._id),
      name: user.name,
      email: user.email,
      mobile: user.mobile,
      role: user.role,
    };

    next();
  } catch {
    res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
  }
}

export function requireRole(allowedRole: UserRole) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role !== allowedRole) {
      res.status(403).json({
        error: `Access denied. Only the ${allowedRole} account can access this resource.`,
      });
      return;
    }
    next();
  };
}
