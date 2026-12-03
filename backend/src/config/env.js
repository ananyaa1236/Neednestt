import crypto from 'crypto';

const KNOWN_WEAK_SECRETS = new Set([
  'neednest-dev-fallback-secret-change-me',
  'neednest-local-dev-secret-change-in-production-982374',
  'replace-with-a-strong-64-char-random-secret',
  'secret',
  'changeme',
]);

let ephemeralJwtSecret = null;
let ephemeralPaymentSecret = null;
let ephemeralWebhookSecret = null;
let warnedJwt = false;

export function isProduction() {
  return process.env.NODE_ENV === 'production';
}

export function getJwtSecret() {
  const configured = (process.env.JWT_SECRET || '').trim();
  const isWeak = !configured || configured.length < 32 || KNOWN_WEAK_SECRETS.has(configured);

  if (isProduction()) {
    if (isWeak) {
      throw new Error(
        'FATAL SECURITY ERROR: JWT_SECRET must be set to a strong, unique random value (at least 32 characters) in production.'
      );
    }
    return configured;
  }

  if (configured && configured.length >= 16 && !KNOWN_WEAK_SECRETS.has(configured)) {
    return configured;
  }

  if (!ephemeralJwtSecret) {
    ephemeralJwtSecret = crypto.randomBytes(48).toString('hex');
    if (!warnedJwt && process.env.NODE_ENV !== 'test') {
      warnedJwt = true;
      console.warn(
        '[SECURITY] JWT_SECRET missing or weak in development; generated ephemeral session secret for this process.'
      );
    }
  }
  return ephemeralJwtSecret;
}

export function getAllowedOrigins() {
  return (process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getRazorpayConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  const webhookSecretEnv = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '';
  const liveConfigured = Boolean(keyId && keySecret);

  if (liveConfigured) {
    return {
      liveConfigured: true,
      sandboxAllowed: false,
      keyId,
      keySecret,
      webhookSecret: webhookSecretEnv || keySecret,
    };
  }

  if (!ephemeralPaymentSecret) {
    ephemeralPaymentSecret = crypto.randomBytes(32).toString('hex');
  }
  if (!ephemeralWebhookSecret) {
    ephemeralWebhookSecret = crypto.randomBytes(32).toString('hex');
  }

  return {
    liveConfigured: false,
    sandboxAllowed: !isProduction(),
    keyId: 'rzp_test_neednest_sandbox',
    keySecret: ephemeralPaymentSecret,
    webhookSecret: webhookSecretEnv || ephemeralWebhookSecret,
  };
}

export function validateStartupEnv() {
  if (isProduction()) {
    // Triggers fatal error if JWT_SECRET is absent or weak
    getJwtSecret();

    const dbUrl = (process.env.DATABASE_URL || '').trim();
    if (!dbUrl) {
      throw new Error('FATAL SECURITY ERROR: DATABASE_URL must be configured in production.');
    }

    const origins = getAllowedOrigins();
    if (origins.length === 0 || origins.some((o) => o === '*')) {
      throw new Error(
        'FATAL SECURITY ERROR: FRONTEND_URL must specify explicit trusted origin(s) in production.'
      );
    }
  } else {
    getJwtSecret();
  }
}
