import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/utils/prisma.js';
import { seedDatabase } from '../prisma/seed.js';
import {
  scorePair,
  parseNeedFromText,
  syncMatchesForNeed,
} from '../src/services/ai/needMatchingEngine.js';

describe('NEEDNEST AI Smart Need Matching System Tests', () => {
  let donor1Token = '';
  let donor2Token = '';
  let verifiedNgoToken = '';
  let pendingNgoToken = '';
  let adminToken = '';

  let donor1Id = '';
  let donor2Id = '';
  let verifiedNgoUserId = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    await seedDatabase({ reset: true });

    const [d1, d2, ngo1, ngoPending, admin] = await Promise.all([
      request(app)
        .post('/api/auth/login')
        .send({ email: 'ananya.donor@neednest.example', password: 'DonorPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'rohan.donor@neednest.example', password: 'DonorPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'care@neednest.example', password: 'NgoPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'harbor@neednest.example', password: 'NgoPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@neednest.example', password: 'AdminPass123!' }),
    ]);

    donor1Token = d1.body.token;
    donor2Token = d2.body.token;
    verifiedNgoToken = ngo1.body.token;
    pendingNgoToken = ngoPending.body.token;
    adminToken = admin.body.token;

    donor1Id = d1.body.user.id;
    donor2Id = d2.body.user.id;
    verifiedNgoUserId = ngo1.body.user.id;
  });

  it('1 & 2 & 3 & 5: scores exact, distant, partial, and incompatible-condition matches accurately', async () => {
    const need = {
      id: 'need-sim',
      requesterId: verifiedNgoUserId,
      categorySlug: 'clothing',
      title: 'Winter Jackets for Children',
      description: 'Warm winter jackets needed urgently in Hisar.',
      quantityRequired: 25,
      quantityCommitted: 0,
      unit: 'pieces',
      conditionPreference: 'Like new',
      locationCity: 'Hisar',
      locationArea: 'Model Town',
      urgency: 'HIGH',
      status: 'ACTIVE',
    };

    const exactLocal = {
      id: 'l-exact',
      donorId: donor1Id,
      categorySlug: 'clothing',
      title: 'Winter Jackets for Kids',
      description: 'Clean warm winter jackets ready for pickup.',
      condition: 'Like new',
      quantityAvailable: 25,
      unit: 'pieces',
      locationCity: 'Hisar',
      locationArea: 'Model Town',
      status: 'AVAILABLE',
    };

    const distantPartial = {
      ...exactLocal,
      id: 'l-dist',
      quantityAvailable: 10,
      locationCity: 'Mumbai',
      locationArea: 'Dadar',
    };

    const incompatibleCond = {
      ...exactLocal,
      id: 'l-cond',
      condition: 'Usable',
    };

    const sExact = await scorePair({ listing: exactLocal, need });
    const sDist = await scorePair({ listing: distantPartial, need });
    const sCond = await scorePair({ listing: incompatibleCond, need });

    expect(sExact.eligible).toBe(true);
    expect(sExact.score).toBeGreaterThanOrEqual(90);

    expect(sDist.eligible).toBe(true);
    expect(sDist.score).toBeLessThan(sExact.score);
    expect(sDist.warnings.some((w) => /Different city/i.test(w))).toBe(true);
    expect(sDist.warnings.some((w) => /Partial quantity/i.test(w))).toBe(true);

    expect(sCond.eligible).toBe(true);
    expect(sCond.conditionIncompatible).toBe(true);
    expect(sCond.isSuspicious).toBe(true);
    expect(sCond.warnings.some((w) => /Incompatible condition/i.test(w))).toBe(true);
  });

  it('7 & 8: excludes expired food, unrelated categories, and already reserved/unavailable items', async () => {
    const foodNeed = {
      id: 'need-food',
      requesterId: verifiedNgoUserId,
      categorySlug: 'food',
      title: 'Dry Wheat Flour Packs',
      description: 'Sealed wheat flour',
      quantityRequired: 10,
      quantityCommitted: 0,
      unit: 'packs',
      conditionPreference: 'Sealed & Unopened',
      locationCity: 'Bengaluru',
      locationArea: 'Indiranagar',
      urgency: 'HIGH',
      status: 'ACTIVE',
    };

    const expiredFood = {
      id: 'l-exp',
      donorId: donor1Id,
      categorySlug: 'food',
      title: 'Wheat Flour',
      description: 'Flour packs',
      condition: 'Sealed & Unopened',
      quantityAvailable: 10,
      unit: 'packs',
      locationCity: 'Bengaluru',
      locationArea: 'Indiranagar',
      status: 'AVAILABLE',
      expiryDate: new Date('2020-01-01'),
    };

    const reservedFood = {
      ...expiredFood,
      id: 'l-res',
      expiryDate: new Date('2028-01-01'),
      quantityAvailable: 0,
      status: 'COMPLETED',
    };

    const wrongCategory = {
      ...reservedFood,
      id: 'l-wrong',
      categorySlug: 'books',
      quantityAvailable: 10,
      status: 'AVAILABLE',
    };

    expect((await scorePair({ listing: expiredFood, need: foodNeed })).eligible).toBe(false);
    expect((await scorePair({ listing: reservedFood, need: foodNeed })).eligible).toBe(false);
    expect((await scorePair({ listing: wrongCategory, need: foodNeed })).eligible).toBe(false);
  });

  it('6 & 9 & 11: blocks unverified NGOs, prevents duplicate needs, and enforces access control on unapproved needs', async () => {
    // 6. Unverified NGO cannot publish need
    const unverifiedRes = await request(app)
      .post('/api/needs')
      .set('Authorization', `Bearer ${pendingNgoToken}`)
      .send({
        categorySlug: 'food',
        title: 'Dry Rice Packs',
        description: 'We need rice packs for our community kitchen.',
        quantityRequired: 10,
        unit: 'packs',
        locationCity: 'Pune',
        locationArea: 'Shivajinagar',
        urgency: 'HIGH',
      });
    expect(unverifiedRes.status).toBe(403);

    // Verified NGO submits need -> starts PENDING_REVIEW
    const createNeedRes = await request(app)
      .post('/api/needs')
      .set('Authorization', `Bearer ${verifiedNgoToken}`)
      .send({
        categorySlug: 'clothing',
        title: 'Hisar Winter Jackets Drive',
        description: 'We urgently need 25 winter jackets for children in Hisar shelters.',
        quantityRequired: 25,
        unit: 'pieces',
        conditionPreference: 'Good',
        locationCity: 'Hisar',
        locationArea: 'Model Town',
        urgency: 'HIGH',
      });
    expect(createNeedRes.status).toBe(201);
    expect(createNeedRes.body.need.status).toBe('PENDING_REVIEW');
    const needId = createNeedRes.body.need.id;

    // 9. Duplicate requirement blocked with 409
    const dupRes = await request(app)
      .post('/api/needs')
      .set('Authorization', `Bearer ${verifiedNgoToken}`)
      .send({
        categorySlug: 'clothing',
        title: 'Hisar Winter Jackets Drive',
        description: 'Duplicate request for winter jackets.',
        quantityRequired: 25,
        unit: 'pieces',
        locationCity: 'Hisar',
        locationArea: 'Model Town',
      });
    expect(dupRes.status).toBe(409);

    // 11. Unauthorized user cannot view PENDING_REVIEW need
    const unauthView = await request(app)
      .get(`/api/needs/${needId}`)
      .set('Authorization', `Bearer ${donor2Token}`);
    expect(unauthView.status).toBe(403);

    // Admin approves need -> becomes ACTIVE
    const approveRes = await request(app)
      .patch(`/api/admin/needs/${needId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'ACTIVE', notes: 'Verified requirement' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.need.status).toBe('ACTIVE');
  });

  it('4 & 12: supports multiple donors partially fulfilling a need and handles concurrent requests atomically', async () => {
    // Create & approve a requirement for 25 blankets
    const needRes = await request(app)
      .post('/api/needs')
      .set('Authorization', `Bearer ${verifiedNgoToken}`)
      .send({
        categorySlug: 'clothing',
        title: 'Warm Blankets for Shelter 25 Units',
        description: 'Clean blankets needed for community shelter.',
        quantityRequired: 25,
        unit: 'pieces',
        conditionPreference: 'Good',
        locationCity: 'Bengaluru',
        locationArea: 'Koramangala',
        urgency: 'HIGH',
      });
    const needId = needRes.body.need.id;

    await request(app)
      .patch(`/api/admin/needs/${needId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'ACTIVE' });

    // Donor 1 creates 15 blankets; Donor 2 creates 10 blankets
    const [l1Res, l2Res] = await Promise.all([
      request(app)
        .post('/api/listings')
        .set('Authorization', `Bearer ${donor1Token}`)
        .send({
          categorySlug: 'clothing',
          title: 'Donor 1 Fleece Blankets Batch',
          description: '15 clean warm fleece blankets ready in Koramangala.',
          condition: 'Good',
          quantityTotal: 15,
          unit: 'pieces',
          locationCity: 'Bengaluru',
          locationArea: 'Koramangala',
        }),
      request(app)
        .post('/api/listings')
        .set('Authorization', `Bearer ${donor2Token}`)
        .send({
          categorySlug: 'clothing',
          title: 'Donor 2 Wool Blankets Batch',
          description: '10 warm wool blankets ready for pickup.',
          condition: 'Good',
          quantityTotal: 10,
          unit: 'pieces',
          locationCity: 'Bengaluru',
          locationArea: 'Indiranagar',
        }),
    ]);

    const listing1Id = l1Res.body.listing.id;
    const listing2Id = l2Res.body.listing.id;

    // Sync matches & verify both appear
    const matches = await syncMatchesForNeed(needId);
    expect(matches.length).toBeGreaterThanOrEqual(2);

    // Donor 1 offers 15 -> pending offer does NOT increment fulfilled or committed yet
    const offer1 = await request(app)
      .post(`/api/needs/${needId}/fulfil`)
      .set('Authorization', `Bearer ${donor1Token}`)
      .send({ listingId: listing1Id, quantityOffered: 15 });
    expect(offer1.status).toBe(201);

    const beforeAccept = await prisma.needRequirement.findUnique({ where: { id: needId } });
    expect(beforeAccept.quantityCommitted).toBe(0);
    expect(beforeAccept.quantityFulfilled).toBe(0);

    // NGO accepts Donor 1 offer -> committed=15, fulfilled=0
    const accept1 = await request(app)
      .patch(`/api/requests/${offer1.body.request.id}/status`)
      .set('Authorization', `Bearer ${verifiedNgoToken}`)
      .send({ status: 'ACCEPTED' });
    expect(accept1.status).toBe(200);

    // Complete Donor 1 handover -> PARTIALLY_FULFILLED (15/25)
    await request(app)
      .patch(`/api/requests/${offer1.body.request.id}/status`)
      .set('Authorization', `Bearer ${donor1Token}`)
      .send({ status: 'COMPLETED' });

    const afterFirst = await prisma.needRequirement.findUnique({ where: { id: needId } });
    expect(afterFirst.quantityFulfilled).toBe(15);
    expect(afterFirst.status).toBe('PARTIALLY_FULFILLED');

    // Donor 2 offers 10 AND concurrently NGO & another requester test listing2's 10 units
    const offer2 = await request(app)
      .post(`/api/needs/${needId}/fulfil`)
      .set('Authorization', `Bearer ${donor2Token}`)
      .send({ listingId: listing2Id, quantityOffered: 10 });
    expect(offer2.status).toBe(201);

    // Another request on listing2 for 10 units
    const rivalReq = await request(app)
      .post('/api/requests')
      .set('Authorization', `Bearer ${donor1Token}`)
      .send({ listingId: listing2Id, quantityRequested: 10 });
    expect(rivalReq.status).toBe(201);

    // Concurrent acceptance of both 10-unit claims on listing2 -> only ONE can succeed (200), the other MUST fail (409)
    const [resA, resB] = await Promise.all([
      request(app)
        .patch(`/api/requests/${offer2.body.request.id}/status`)
        .set('Authorization', `Bearer ${verifiedNgoToken}`)
        .send({ status: 'ACCEPTED' }),
      request(app)
        .patch(`/api/requests/${rivalReq.body.request.id}/status`)
        .set('Authorization', `Bearer ${donor2Token}`)
        .send({ status: 'ACCEPTED' }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 409]);

    // If offer2 succeeded, complete it and verify need reaches FULFILLED (25/25)
    if (resA.status === 200) {
      await request(app)
        .patch(`/api/requests/${offer2.body.request.id}/status`)
        .set('Authorization', `Bearer ${donor2Token}`)
        .send({ status: 'COMPLETED' });

      const finalNeed = await prisma.needRequirement.findUnique({ where: { id: needId } });
      expect(finalNeed.quantityFulfilled).toBe(25);
      expect(finalNeed.status).toBe('FULFILLED');
    }
  });

  it('10: continues working with rule-based fallback when LLM service is unavailable', async () => {
    const parsed = await parseNeedFromText('We urgently need 25 winter jackets for children in Hisar');
    expect(parsed.categorySlug).toBe('clothing');
    expect(parsed.quantityRequired).toBe(25);
    expect(parsed.locationCity).toBe('Hisar');
    expect(parsed.urgency).toBe('HIGH');
    expect(parsed.aiMode).toBe('local-rules');
  });
});
