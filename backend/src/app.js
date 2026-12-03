import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import { getAllowedOrigins, isProduction } from './config/env.js';
import { UPLOADS_DIR } from './middleware/upload.js';
import authRoutes from './routes/auth.js';
import listingRoutes from './routes/listings.js';
import requestRoutes from './routes/requests.js';
import ngoRoutes from './routes/ngos.js';
import adminRoutes from './routes/admin.js';
import aiRoutes from './routes/ai.js';
import notificationRoutes from './routes/notifications.js';
import dashboardRoutes from './routes/dashboard.js';
import publicRoutes from './routes/public.js';
import needsRoutes from './routes/needs.js';
import beneficiaryRoutes from './routes/beneficiary.js';
import ngoOpsRoutes from './routes/ngoOps.js';
import paymentRoutes from './routes/payments.js';
import complaintRoutes from './routes/complaints.js';
import fileRoutes from './routes/files.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
        frameSrc: ["'self'", 'https://www.google.com', 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
      },
    },
  })
);

app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  next();
});

function isLocalhostOrigin(origin) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(origin);
}

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }
      const allowedOrigins = getAllowedOrigins();
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      if (!isProduction() && isLocalhostOrigin(origin)) {
        return callback(null, true);
      }
      const corsErr = new Error('CORS policy rejected this origin.');
      corsErr.status = 403;
      return callback(corsErr);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Razorpay-Signature'],
  })
);

// Allow larger payload specifically for AI image base64 classification while keeping global cap tight (1mb)
app.use('/api/ai/classify', express.json({ limit: '4mb' }));
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      if (req.originalUrl && req.originalUrl.startsWith('/api/payments/webhook')) {
        req.rawBody = buf.toString('utf8');
      }
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again shortly.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a few minutes.' },
});

const sensitiveActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Rate limit reached for sensitive action. Please try again shortly.' },
});

if (process.env.NODE_ENV !== 'test') {
  app.use('/api', apiLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);
  app.use('/api/payments', sensitiveActionLimiter);
  app.use('/api/ai', sensitiveActionLimiter);
  app.use('/api/complaints', sensitiveActionLimiter);
  app.use('/api/support', sensitiveActionLimiter);
} else {
  // Allow targeted integration tests to exercise rate limits explicitly via header opt-in
  const testAuthLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 5,
    skip: (req) => req.headers['x-enable-test-rate-limit'] !== 'true',
    keyGenerator: (req) => String(req.headers['x-test-client-id'] || req.ip || 'test'),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please wait a few minutes.' },
  });
  app.use('/api/auth/login', testAuthLimiter);
}

app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    dotfiles: 'deny',
    index: false,
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
    },
  })
);

const CATEGORY_PALETTE = {
  food: { bg: '#E8EEE5', accent: '#E58B4A', tag: 'FOOD & GROCERIES' },
  clothing: { bg: '#F1E6DB', accent: '#164B3E', tag: 'CLOTHING & WEAR' },
  books: { bg: '#E8E9DF', accent: '#164B3E', tag: 'BOOKS & LEARNING' },
  furniture: { bg: '#EFE8DF', accent: '#E58B4A', tag: 'FURNITURE & HOME' },
  essentials: { bg: '#DCECE3', accent: '#164B3E', tag: 'ESSENTIALS' },
  medical: { bg: '#F7E7E7', accent: '#B84A4A', tag: 'MEDICAL SUPPLIES' },
  'pet-food': { bg: '#EFE8DF', accent: '#164B3E', tag: 'PET FOOD' },
  'animal-welfare': { bg: '#E8EEE5', accent: '#164B3E', tag: 'ANIMAL WELFARE' },
  winter: { bg: '#E5EEF3', accent: '#164B3E', tag: 'WINTER ESSENTIALS' },
  emergency: { bg: '#FCE8D8', accent: '#D96B27', tag: 'EMERGENCY RELIEF' },
};

function escapeXml(str) {
  return String(str).replace(/[<>&"'`]/g, '');
}

app.get('/api/placeholder-image/:category', (req, res) => {
  const cat = CATEGORY_PALETTE[req.params.category] || CATEGORY_PALETTE.essentials;
  const safeLabel = escapeXml(String(req.query.label || cat.tag).slice(0, 28));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">
    <rect width="640" height="420" fill="${cat.bg}" />
    <circle cx="510" cy="110" r="88" fill="${cat.accent}" opacity="0.16" />
    <circle cx="130" cy="340" r="110" fill="#164B3E" opacity="0.08" />
    <rect x="64" y="64" width="512" height="292" rx="18" fill="#FFFEFA" stroke="#E4E2D8" stroke-width="2" />
    <rect x="96" y="102" width="144" height="28" rx="14" fill="#DCECE3" />
    <text x="168" y="121" text-anchor="middle" font-family="Georgia, serif" font-size="11" font-weight="bold" fill="#164B3E" letter-spacing="1.4">${cat.tag}</text>
    <rect x="255" y="164" width="130" height="96" rx="12" fill="${cat.accent}" opacity="0.18" />
    <path d="M285 202 L320 176 L355 202 L355 244 L285 244 Z" fill="${cat.accent}" opacity="0.85" />
    <text x="320" y="302" text-anchor="middle" font-family="Georgia, serif" font-size="22" fill="#0E332B">${safeLabel}</text>
    <text x="320" y="330" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#626C62">NEEDNEST Community Redistribution</text>
  </svg>`;

  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(svg);
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'neednest-api', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/listings', listingRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/ngos', ngoRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/beneficiaries', beneficiaryRoutes);
app.use('/api/ngo', ngoOpsRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api', needsRoutes);
app.use('/api', publicRoutes);

// Serve built React app in production when frontend/dist exists
const frontendDist = path.resolve(__dirname, '../../frontend/dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON payload.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload too large.' });
  }
  const status = Number(err?.status || err?.statusCode || 500);
  if (status < 500) {
    return res.status(status).json({ error: err.message || 'Request rejected.' });
  }
  console.error('Unhandled API error:', err);
  return res.status(500).json({
    error: isProduction() ? 'An unexpected server error occurred.' : err?.message || 'An unexpected server error occurred.',
  });
});

export default app;
