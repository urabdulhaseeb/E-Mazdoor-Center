import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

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

// Cached Google x509 public certs for zero-credential cryptographic Firebase JWT verification
let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google public keys (${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number.parseInt(maxAgeMatch[1], 10) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  cachedCertsExpiresAt = Date.now() + Math.max(300, maxAgeSec) * 1000;
  return cachedCerts;
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function verifyJwtWithGoogleCerts(token: string): Promise<AuthenticatedUser> {
  const { projectId } = loadFirebaseConfig();
  if (!projectId) {
    throw new Error('Firebase projectId unavailable');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing kid');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Missing sub claim');
  }
  if (payload.aud !== projectId) {
    throw new Error(`JWT aud mismatch (${payload.aud})`);
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error(`JWT iss mismatch (${payload.iss})`);
  }
  // Allow 120s clock skew tolerance
  if (typeof payload.exp === 'number' && payload.exp + 120 < nowSec) {
    throw new Error('JWT expired');
  }

  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Matching Google public cert not found');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const signature = base64UrlDecode(parts[2]);
  if (!verifier.verify(certPem, signature)) {
    throw new Error('JWT cryptographic signature verification failed');
  }

  return {
    uid: payload.sub,
    email: (payload.email || '').toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
  };
}

async function verifyViaIdentityToolkit(token: string): Promise<AuthenticatedUser> {
  const { apiKey } = loadFirebaseConfig();
  if (!apiKey) {
    throw new Error('Firebase web API key unavailable for token lookup');
  }
  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
    }
  );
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
  return {
    uid: u.localId,
    email: (u.email || '').toLowerCase(),
    emailVerified: Boolean(u.emailVerified),
  };
}

export async function verifyBearerToken(token: string): Promise<AuthenticatedUser> {
  // 1. Direct cryptographic RS256 verification against Google's official Firebase public certs
  try {
    return await verifyJwtWithGoogleCerts(token);
  } catch (certErr) {
    // 2. Fallback to firebase-admin verifyIdToken
    try {
      const app = getFirebaseAdminApp();
      const decoded = await getAuth(app).verifyIdToken(token);
      return {
        uid: decoded.uid,
        email: (decoded.email || '').toLowerCase(),
        emailVerified: Boolean(decoded.email_verified),
      };
    } catch (adminErr) {
      // 3. Fallback to Identity Toolkit accounts:lookup
      try {
        return await verifyViaIdentityToolkit(token);
      } catch (lookupErr) {
        console.error(
          'Token verification failed across all verifiers:',
          certErr instanceof Error ? certErr.message : certErr,
          '|',
          adminErr instanceof Error ? adminErr.message : adminErr,
          '|',
          lookupErr instanceof Error ? lookupErr.message : lookupErr
        );
        throw certErr;
      }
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
