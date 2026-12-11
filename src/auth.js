import jwt from 'jsonwebtoken';
import { env } from './config/env.js';

const otps = new Map();
const OTP_TTL_MS = 5 * 60 * 1000;

export function riderIdForPhone(phone) {
  return `rider-${String(phone).replace(/\D/g, '')}`;
}

export function issueToken(riderId) {
  return jwt.sign({ sub: riderId }, env.jwtSecret, { expiresIn: '30d' });
}

export function sendOtp(phone) {
  const code = String(Math.floor(1000 + Math.random() * 9000));
  otps.set(phone, { code, expiresAt: Date.now() + OTP_TTL_MS });
  console.log(`[otp] ${phone}: ${code}`);
  return env.otpDevMode ? { devOtp: code } : {};
}

export function verifyOtp(phone, otp) {
  const saved = otps.get(phone);
  if (!saved || saved.expiresAt < Date.now()) {
    throw Object.assign(new Error('OTP expired. Request a new one.'), { status: 400 });
  }
  if (String(otp) !== saved.code) {
    throw Object.assign(new Error('Invalid OTP.'), { status: 400 });
  }
  otps.delete(phone);
  return riderIdForPhone(phone);
}

async function supabaseUserId(token) {
  const response = await fetch(`${env.supabaseUrl}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: env.supabaseServiceKey,
    },
  });
  if (!response.ok) return null;
  const user = await response.json();
  return user?.id ? `rider-${user.id}` : null;
}

export function requireAuth(req, _res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return next(Object.assign(new Error('Sign in required.'), { status: 401 }));

  try {
    const payload = jwt.verify(token, env.jwtSecret);
    if (payload.sub) {
      req.riderId = payload.sub;
      return next();
    }
  } catch {
    // Not a local token - fall through to Supabase Auth verification.
  }

  if (!env.supabaseUrl || !env.supabaseServiceKey) {
    return next(Object.assign(new Error('Invalid session.'), { status: 401 }));
  }

  supabaseUserId(token)
    .then((id) => {
      if (!id) return next(Object.assign(new Error('Invalid session.'), { status: 401 }));
      req.riderId = id;
      next();
    })
    .catch(() => next(Object.assign(new Error('Invalid session.'), { status: 401 })));
}
