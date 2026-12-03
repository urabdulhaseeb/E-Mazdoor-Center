import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'abdulhaseeb0825@gmail.com').toLowerCase();

interface FirebaseAppletConfig {
  projectId?: string;
  apiKey?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

function loadFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const result: FirebaseAppletConfig = {};
  if (process.env.FIREBASE_PROJECT_ID) {
    result.projectId = process.env.FIREBASE_PROJECT_ID;
  }
  try {
    const candidates = [
      path.resolve(import.meta.dirname, '../firebase-applet-config.json'),
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ];
    for (const cfgPath of candidates) {
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
        if (!result.projectId && cfg.projectId && cfg.projectId !== 'remixed-project-id') {
          result.projectId = cfg.projectId;
        }
        if (cfg.apiKey) {
          result.apiKey = cfg.apiKey;
        }
        break;
      }
    }
  } catch {
    // ignore
  }
  cachedConfig = result;
  return result;
}

let adminAppInitialized = false;

export function getFirebaseAdminApp() {
  if (!adminAppInitialized) {
    const { projectId } = loadFirebaseConfig();
    if (!getApps().length) {
      initializeApp(projectId ? { projectId } : {});
    }
    adminAppInitialized = true;
  }
  return getApp();
}

async function verifyViaIdentityToolkit(token: string): Promise<AuthenticatedUser> {
  const { apiKey } = loadFirebaseConfig();
  if (!apiKey) {
    throw new Error('Firebase web API key unavailable for token lookup');
  }
  const resp = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: token }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Identity Toolkit rejected token (${resp.status}): ${errText.slice(0, 160)}`);
  }
  const data = (await resp.json()) as {
    users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean }>;
  };
  const u = data.users?.[0];
  if (!u?.localId || u.disabled) {
    throw new Error('User account missing or disabled');
  }
  const email = (u.email || '').toLowerCase();
  const emailVerified = Boolean(u.emailVerified);
  return {
    uid: u.localId,
    email,
    emailVerified,
    isAdmin: email === ADMIN_EMAIL && emailVerified,
  };
}

export async function verifyBearerToken(token: string): Promise<AuthenticatedUser> {
  try {
    const app = getFirebaseAdminApp();
    const decoded = await getAuth(app).verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    const emailVerified = Boolean(decoded.email_verified);
    return {
      uid: decoded.uid,
      email,
      emailVerified,
      isAdmin: email === ADMIN_EMAIL && emailVerified,
    };
  } catch (adminErr) {
    // Authoritative server-side fallback via Firebase Identity Toolkit (no IAM required, immune to local cert/clock skew)
    try {
      return await verifyViaIdentityToolkit(token);
    } catch (lookupErr) {
      console.error(
        'Both verifyIdToken and accounts:lookup failed:',
        adminErr instanceof Error ? adminErr.message : adminErr,
        '|',
        lookupErr instanceof Error ? lookupErr.message : lookupErr
      );
      throw adminErr;
    }
  }
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authentication required',
      messageUr: 'براہ کرم پہلے لاگ ان کریں۔',
    });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({
      error: 'Missing bearer token',
      messageUr: 'لاگ ان ٹوکن موجود نہیں ہے۔',
    });
    return;
  }
  try {
    req.user = await verifyBearerToken(token);
    next();
  } catch (err) {
    console.error('Token verification failed:', err instanceof Error ? err.message : err);
    res.status(401).json({
      error: 'Invalid or expired session token',
      messageUr: 'آپ کا سیشن ختم ہو گیا ہے، براہ کرم دوبارہ لاگ ان کریں۔',
    });
  }
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user?.isAdmin) {
    res.status(403).json({
      error: 'Admin access required',
      messageUr: 'یہ صفحہ صرف ایڈمن کے لیے ہے۔',
    });
    return;
  }
  next();
}

// Per-user sliding window rate limiter for AI agent endpoints
interface RateEntry {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateEntry>();

export function rateLimitByUser(maxRequests = 45, windowMs = 60_000) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const key = req.user?.uid || req.ip || 'anon';
    const now = Date.now();
    const entry = rateBuckets.get(key) || { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((ts) => now - ts < windowMs);
    if (entry.timestamps.length >= maxRequests) {
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait a moment.',
        messageUr: 'بہت زیادہ درخواستیں ہو گئیں، براہ کرم چند سیکنڈ بعد دوبارہ کوشش کریں۔',
      });
      return;
    }
    entry.timestamps.push(now);
    rateBuckets.set(key, entry);
    next();
  };
}
