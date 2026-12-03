import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import prisma from '../utils/prisma.js';
import { getJwtSecret } from '../config/env.js';

const JWT_ISSUER = 'neednest-api';
const JWT_AUDIENCE = 'neednest-web';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN?.trim() || '24h';

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email,
      tv: user.tokenVersion ?? 0,
      jti: crypto.randomUUID(),
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: JWT_EXPIRES_IN,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, getJwtSecret(), {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
}

export function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token && token.length <= 2048) {
      return token;
    }
  }
  return null;
}

export async function authenticate(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const payload = verifyAccessToken(token);
    if (!payload?.sub) {
      return res.status(401).json({ error: 'Invalid authentication token.' });
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        profile: true,
        ngo: true,
      },
    });

    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Your session is invalid or your account is inactive.' });
    }

    if (Number(payload.tv ?? 0) !== Number(user.tokenVersion ?? 0)) {
      return res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
    }

    req.user = user;
    req.authPayload = payload;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export async function optionalAuth(req, _res, next) {
  try {
    const token = extractToken(req);
    if (!token) return next();
    const payload = verifyAccessToken(token);
    if (!payload?.sub) return next();

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { profile: true, ngo: true },
    });
    if (user && user.isActive && Number(payload.tv ?? 0) === Number(user.tokenVersion ?? 0)) {
      req.user = user;
      req.authPayload = payload;
    }
  } catch {
    // Ignore invalid optional token
  }
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${roles.join(' or ')}.`,
      });
    }
    next();
  };
}
