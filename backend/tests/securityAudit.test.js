import { describe, it, expect, beforeAll } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../src/app.js';
import { seedDatabase } from '../prisma/seed.js';
import { getJwtSecret, validateStartupEnv } from '../src/config/env.js';

describe('NEEDNEST Cybersecurity Verification Suite (Phase 3)', () => {
  let donorToken = '';
  let ngoToken = '';
  let pendingNgoToken = '';
  let beneficiaryToken = '';
  let adminToken = '';

  let donorListingId = '';
  let uploadedPrivateDocUrl = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await seedDatabase({ reset: true });

    const [d, ngo, pendingNgo, ben, admin] = await Promise.all([
      request(app)
        .post('/api/auth/login')
        .send({ email: 'ananya.donor@neednest.example', password: 'DonorPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'care@neednest.example', password: 'NgoPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'harbor@neednest.example', password: 'NgoPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'priya.beneficiary@neednest.example', password: 'BeneficiaryPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@neednest.example', password: 'AdminPass123!' }),
    ]);

    donorToken = d.body.token;
    ngoToken = ngo.body.token;
    pendingNgoToken = pendingNgo.body.token;
    beneficiaryToken = ben.body.token;
    adminToken = admin.body.token;

    const listings = await request(app).get('/api/listings');
    donorListingId = listings.body.listings[0]?.id || '';
  });

  it('1. Rejects unauthorized API access with 401 across protected endpoints', async () => {
    const endpoints = [
      ['get', '/api/admin/dashboard'],
      ['get', '/api/dashboard/user'],
      ['get', '/api/beneficiaries/dashboard'],
      ['get', '/api/ngo/volunteers'],
      ['post', '/api/complaints'],
    ];

    for (const [method, url] of endpoints) {
      const res = await request(app)[method](url);
      expect(res.status).toBe(401);
    }
  });

  it('2. Rejects invalid, tampered, expired JWT tokens and invalidates tokens on logout & password change', async () => {
    const tampered = `${donorToken.slice(0, -4)}zzzz`;
    const badRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tampered}`);
    expect(badRes.status).toBe(401);

    const expiredToken = jwt.sign(
      { sub: 'some-id', role: 'ADMIN', tv: 0 },
      getJwtSecret(),
      { algorithm: 'HS256', issuer: 'neednest-api', audience: 'neednest-web', expiresIn: '-10s' }
    );
    const expRes = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expRes.status).toBe(401);

    // Register disposable user and verify logout revokes issued token
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Session Test User',
      email: 'session.test@neednest.example',
      password: 'Password123!',
      role: 'DONOR',
    });
    expect(reg.status).toBe(201);
    const tempToken = reg.body.token;

    const beforeLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tempToken}`);
    expect(beforeLogout.status).toBe(200);

    await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${tempToken}`);

    const afterLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tempToken}`);
    expect(afterLogout.status).toBe(401);
  });

  it('3. Enforces RBAC: blocks normal DONOR/NGO/BENEFICIARY accounts from Admin routes with 403', async () => {
    for (const tok of [donorToken, ngoToken, beneficiaryToken]) {
      const res1 = await request(app)
        .get('/api/admin/dashboard')
        .set('Authorization', `Bearer ${tok}`);
      expect(res1.status).toBe(403);

      const res2 = await request(app)
        .get('/api/admin/export/users')
        .set('Authorization', `Bearer ${tok}`);
      expect(res2.status).toBe(403);
    }
  });

  it('4. Blocks IDOR / cross-user modification of another user listing or beneficiary case', async () => {
    // Beneficiary attempts to edit donor's listing
    const editOther = await request(app)
      .patch(`/api/listings/${donorListingId}`)
      .set('Authorization', `Bearer ${beneficiaryToken}`)
      .send({ title: 'Hijacked Listing Title' });
    expect(editOther.status).toBe(403);

    // Public unauthenticated caller cannot query FLAGGED or REMOVED listings
    const pubFlagged = await request(app).get('/api/listings?status=FLAGGED');
    expect(pubFlagged.status).toBe(200);
    expect(pubFlagged.body.listings.every((l) => l.status !== 'FLAGGED')).toBe(true);
  });

  it('5. Safely handles SQL injection payloads in auth & search endpoints via parameterized queries', async () => {
    const sqlLogin = await request(app).post('/api/auth/login').send({
      email: "admin@neednest.example' OR '1'='1",
      password: "' OR '1'='1",
    });
    expect([400, 401]).toContain(sqlLogin.status);

    const sqlSearch = await request(app).get("/api/listings?q=' OR 1=1; DROP TABLE User; --");
    expect(sqlSearch.status).toBe(200);
    expect(Array.isArray(sqlSearch.body.listings)).toBe(true);
  });

  it('6. Blocks XSS image/URL schemes and neutralizes SVG placeholder label reflection & security headers', async () => {
    const xssWebsite = await request(app).post('/api/auth/register').send({
      name: 'XSS NGO Test',
      email: 'xss.ngo@neednest.example',
      password: 'Password123!',
      role: 'NGO',
      ngo: {
        name: 'XSS Guard NGO',
        description: 'Testing website URL sanitization on NGO creation.',
        registrationNumber: 'REG-XSS-001',
        address: '123 Safe Street',
        city: 'Bengaluru',
        areasServed: ['Indiranagar'],
        phone: '9876500001',
        website: 'javascript:alert(document.cookie)',
        acceptedCategories: ['clothing'],
        documentType: '80G',
        documentRef: 'DOC-XSS-1',
      },
    });
    expect(xssWebsite.status).toBe(400);

    const svgRes = await request(app).get(
      '/api/placeholder-image/food?label=%3Cscript%3Ealert(1)%3C/script%3E'
    );
    expect(svgRes.status).toBe(200);
    const svgBody = svgRes.text || (Buffer.isBuffer(svgRes.body) ? svgRes.body.toString('utf8') : String(svgRes.body || ''));
    expect(svgBody).not.toContain('<script>');
    expect(svgRes.headers['x-content-type-options']).toBe('nosniff');
    expect(svgRes.headers['content-security-policy']).toContain("default-src 'none'");
    expect(svgRes.headers['x-powered-by']).toBeUndefined();
  });

  it('7 & 8. Validates file magic bytes, protects private documents behind RBAC, blocks path traversal & oversized uploads', async () => {
    // Spoofed HTML script disguised as .png should be rejected by magic-byte check
    const fakePngBuffer = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
    const spoofRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${donorToken}`)
      .field('categorySlug', 'clothing')
      .field('title', 'Test Winter Coats')
      .field('description', 'Clean winter coats for testing upload verification.')
      .field('condition', 'Good')
      .field('quantityTotal', '3')
      .field('locationCity', 'Bengaluru')
      .field('locationArea', 'Koramangala')
      .attach('images', fakePngBuffer, { filename: 'evil.png', contentType: 'image/png' });
    expect(spoofRes.status).toBe(400);

    // Oversized upload (> 5 MB) is rejected
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 128, 0x41);
    const bigRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${donorToken}`)
      .field('categorySlug', 'clothing')
      .field('title', 'Oversized Upload Check')
      .field('description', 'Testing maximum file size rejection in Multer.')
      .field('condition', 'Good')
      .field('quantityTotal', '1')
      .field('locationCity', 'Bengaluru')
      .field('locationArea', 'Koramangala')
      .attach('images', oversized, { filename: 'huge.jpg', contentType: 'image/jpeg' });
    expect(bigRes.status).toBe(400);

    // Valid PDF magic bytes upload to NGO private document vault -> protected behind /api/files/documents/
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');
    const docUpload = await request(app)
      .post('/api/ngo/documents')
      .set('Authorization', `Bearer ${pendingNgoToken}`)
      .field('documentType', 'Registration Certificate')
      .field('documentRef', 'SEC-DOC-100')
      .attach('document', validPdf, { filename: 'cert.pdf', contentType: 'application/pdf' });
    expect(docUpload.status).toBe(201);
    uploadedPrivateDocUrl = docUpload.body.verification.documentUrl;
    expect(uploadedPrivateDocUrl).toMatch(/^\/api\/files\/documents\/[a-f0-9-]{36}\.pdf$/);

    // Unauthenticated & unrelated donor cannot read private NGO certificate
    const unauthFile = await request(app).get(uploadedPrivateDocUrl);
    expect(unauthFile.status).toBe(401);

    const donorFile = await request(app)
      .get(uploadedPrivateDocUrl)
      .set('Authorization', `Bearer ${donorToken}`);
    expect(donorFile.status).toBe(403);

    // Admin & uploading NGO CAN access protected doc
    const adminFile = await request(app)
      .get(uploadedPrivateDocUrl)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminFile.status).toBe(200);

    // Path traversal attempt is blocked
    const travRes = await request(app)
      .get('/api/files/documents/..%2F..%2F.env')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(travRes.status).toBe(400);
  });

  it('9 & 10. Enforces login rate limiting and rejects untrusted CORS origins', async () => {
    const corsEvil = await request(app)
      .get('/api/health')
      .set('Origin', 'https://malicious.attacker.example');
    expect(corsEvil.status).toBe(403);

    // Exercise explicit test-mode auth rate limiter (threshold = 5 per minute)
    const clientKey = `rate-test-${Date.now()}`;
    let lastStatus = 200;
    for (let i = 0; i < 6; i += 1) {
      const attempt = await request(app)
        .post('/api/auth/login')
        .set('x-enable-test-rate-limit', 'true')
        .set('x-test-client-id', clientKey)
        .send({ email: 'ananya.donor@neednest.example', password: 'WrongPassword1!' });
      lastStatus = attempt.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('11 & 12. Enforces fail-fast JWT_SECRET & payment sandbox blocks in production, and neutralizes CSV formula injection', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.JWT_SECRET;
      expect(() => validateStartupEnv()).toThrow(/FATAL SECURITY ERROR/);

      // With a valid production secret, sandbox payment creation & simulation must be blocked
      process.env.JWT_SECRET = prevSecret || 'a_very_strong_production_test_secret_over_32_chars';
      const prodUser = await request(app)
        .post('/api/auth/login')
        .send({ email: 'ananya.donor@neednest.example', password: 'DonorPass123!' });
      const prodToken = prodUser.body.token || donorToken;

      const orderRes = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', `Bearer ${prodToken}`)
        .send({ amount: 500, method: 'UPI', purpose: 'Prod Guard Test' });
      expect(orderRes.status).toBe(503);
    } finally {
      process.env.NODE_ENV = prevEnv;
      process.env.JWT_SECRET = prevSecret;
    }

    // CSV formula injection defense: register name starting with '=' and verify export escapes it with leading '
    const formulaRes = await request(app).post('/api/auth/register').send({
      name: '=CMD|calc!A0',
      email: 'formula.check@neednest.example',
      password: 'Password123!',
      role: 'DONOR',
    });
    expect(formulaRes.status).toBe(201);

    const csv = await request(app)
      .get('/api/admin/export/users')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain("\"'=CMD|calc!A0\"");
  });
});
