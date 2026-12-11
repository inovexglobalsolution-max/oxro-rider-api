import 'dotenv/config';

const number = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const env = {
  port: number(process.env.PORT, 3000),
  jwtSecret: process.env.JWT_SECRET || 'oxro-development-secret-change-me',
  databaseUrl: process.env.DATABASE_URL || '',
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  otpDevMode: (process.env.OTP_DEV_MODE ?? 'true').toLowerCase() === 'true',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  paymentMode: process.env.OXRO_PAYMENT_MODE || '',
  paymentEnabled: (process.env.OXRO_PAYMENT_ENABLED || 'false').toLowerCase() === 'true',
};

if (!process.env.JWT_SECRET && env.port !== 0) {
  console.warn('[config] JWT_SECRET is not set - using a development secret.');
}
