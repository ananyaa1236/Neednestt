import { describe, it, expect, beforeAll } from 'vitest';
import crypto from 'crypto';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/utils/prisma.js';
import { seedDatabase } from '../prisma/seed.js';
import { getRazorpayConfig } from '../src/config/env.js';

describe('NEEDNEST Full-Platform Integration Tests (4 Roles, Food Rescue, Razorpay, Admin)', () => {
  let donorToken = '';
  let verifiedNgoToken = '';
  let pendingNgoToken = '';
  let beneficiaryToken = '';
  let adminToken = '';

  let donorId = '';
  let verifiedNgoId = '';
  let createdBeneficiaryReqId = '';
  let createdVolunteerId = '';
  let createdPaymentId = '';
  let createdComplaintId = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    await seedDatabase({ reset: true });

    const [d, ngoVerified, ngoPending, ben, admin] = await Promise.all([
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
    donorId = d.body.user.id;
    verifiedNgoToken = ngoVerified.body.token;
    verifiedNgoId = ngoVerified.body.user.ngo.id;
    pendingNgoToken = ngoPending.body.token;
    beneficiaryToken = ben.body.token;
    adminToken = admin.body.token;
  });

  it('allows registering a new BENEFICIARY account and loading /api/beneficiaries/dashboard', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Meera Devi',
      email: 'meera.beneficiary@neednest.example',
      password: 'Password123!',
      role: 'BENEFICIARY',
      city: 'Bengaluru',
      phone: '9800012345',
    });

    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe('BENEFICIARY');

    const dash = await request(app)
      .get('/api/beneficiaries/dashboard')
      .set('Authorization', `Bearer ${reg.body.token}`);
    expect(dash.status).toBe(200);
    expect(Array.isArray(dash.body.requests)).toBe(true);
  });

  it('supports Beneficiary request lifecycle: submit -> duplicate block -> Admin verify & assign NGO -> confirm receipt + feedback', async () => {
    const createRes = await request(app)
      .post('/api/beneficiaries/requests')
      .set('Authorization', `Bearer ${beneficiaryToken}`)
      .send({
        categorySlug: 'winter',
        title: 'Thermal Winter Blankets for Family',
        quantity: 4,
        unit: 'blankets',
        description: 'We need four clean warm blankets for children and elderly family members.',
        locationCity: 'Bengaluru',
        locationArea: 'Indiranagar',
        urgency: 'HIGH',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.request.status).toBe('PENDING_VERIFICATION');
    createdBeneficiaryReqId = createRes.body.request.id;

    // Duplicate check rejects exact repeat open request
    const dupRes = await request(app)
      .post('/api/beneficiaries/requests')
      .set('Authorization', `Bearer ${beneficiaryToken}`)
      .send({
        categorySlug: 'winter',
        title: 'Thermal Winter Blankets for Family',
        quantity: 4,
        unit: 'blankets',
        description: 'We need four clean warm blankets for children and elderly family members.',
        locationCity: 'Bengaluru',
        locationArea: 'Indiranagar',
        urgency: 'HIGH',
      });
    expect(dupRes.status).toBe(409);

    // Unverified NGO is blocked from accepting beneficiary request
    const unverifiedAccept = await request(app)
      .post(`/api/beneficiaries/requests/${createdBeneficiaryReqId}/ngo-accept`)
      .set('Authorization', `Bearer ${pendingNgoToken}`)
      .send({ status: 'NGO_ASSIGNED' });
    expect(unverifiedAccept.status).toBe(403);

    // Admin verifies & approves, then assigns Verified NGO
    const approveRes = await request(app)
      .patch(`/api/admin/beneficiary-requests/${createdBeneficiaryReqId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.request.status).toBe('APPROVED');

    const assignRes = await request(app)
      .patch(`/api/admin/beneficiary-requests/${createdBeneficiaryReqId}/assign-ngo`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ngoId: verifiedNgoId });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.request.status).toBe('NGO_ASSIGNED');

    // Beneficiary confirms receipt & leaves rating
    const confirmRes = await request(app)
      .patch(`/api/beneficiaries/requests/${createdBeneficiaryReqId}/confirm`)
      .set('Authorization', `Bearer ${beneficiaryToken}`)
      .send({ feedback: 'Blankets delivered promptly in great condition.', rating: 5 });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.request.status).toBe('FULFILLED');
    expect(confirmRes.body.request.rating).toBe(5);
  });

  it('enforces verified-NGO-only acceptance on donations & supports NGO docs, volunteers, food rescue warnings, and distribution proof', async () => {
    // Create a food rescue donation expiring in 12 hours
    const futureExpiry = new Date(Date.now() + 36 * 3600 * 1000).toISOString();
    const foodRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        categorySlug: 'food',
        title: 'Sealed Wholegrain Nutrition Packs (25 Packs)',
        description: 'Factory-sealed wholegrain nutrition packs stored dry with 36 hours best-before.',
        condition: 'Sealed & Unopened',
        quantityTotal: 25,
        unit: 'packs',
        locationCity: 'Bengaluru',
        locationArea: 'Koramangala',
        urgency: 'HIGH',
        foodSubcategory: 'Dry Staples / Packaged',
        estimatedMeals: 25,
        dietaryType: 'VEG',
        expiryDate: futureExpiry,
        packagingStatus: 'Factory sealed',
        storageConditions: 'Store in cool dry cupboard',
        foodSafetyConfirmed: true,
      });

    expect(foodRes.status).toBe(201);
    const foodListingId = foodRes.body.listing.id;

    // Unverified NGO blocked from requesting listing
    const unverifiedReq = await request(app)
      .post('/api/requests')
      .set('Authorization', `Bearer ${pendingNgoToken}`)
      .send({
        listingId: foodListingId,
        quantityRequested: 5,
        message: 'Attempting claim as pending NGO',
      });
    expect(unverifiedReq.status).toBe(403);

    // Food rescue warnings endpoint lists urgent food listing
    const warnRes = await request(app).get('/api/listings/food-rescue/warnings');
    expect(warnRes.status).toBe(200);
    expect(warnRes.body.urgentFoodDonations.some((f) => f.id === foodListingId)).toBe(true);

    // Pending NGO uploads verification document
    const docRes = await request(app)
      .post('/api/ngo/documents')
      .set('Authorization', `Bearer ${pendingNgoToken}`)
      .send({
        documentType: '80G Registration Certificate',
        documentRef: 'REG-KA-2026-991',
      });
    expect(docRes.status).toBe(201);

    // Verified NGO manages volunteers & logs a distribution
    const volRes = await request(app)
      .post('/api/ngo/volunteers')
      .set('Authorization', `Bearer ${verifiedNgoToken}`)
      .send({ name: 'Karthik Rao', phone: '9845011223', area: 'Koramangala', vehicleType: 'Pickup Van' });
    expect(volRes.status).toBe(201);
    createdVolunteerId = volRes.body.volunteer.id;

    const toggleVol = await request(app)
      .patch(`/api/ngo/volunteers/${createdVolunteerId}`)
      .set('Authorization', `Bearer ${verifiedNgoToken}`)
      .send({ isAvailable: false });
    expect(toggleVol.status).toBe(200);
    expect(toggleVol.body.volunteer.isAvailable).toBe(false);

    const distRes = await request(app)
      .post('/api/ngo/distributions')
      .set('Authorization', `Bearer ${verifiedNgoToken}`)
      .send({
        listingId: foodListingId,
        volunteerId: createdVolunteerId,
        mealsServed: 25,
        beneficiariesHelped: 25,
        quantityDistributed: 25,
        notes: 'Distributed hot meals at Koramangala community camp.',
      });
    expect(distRes.status).toBe(201);

    const analyticsRes = await request(app).get('/api/public/analytics');
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.totals.totalMealsRescued).toBeGreaterThanOrEqual(25);
    expect(analyticsRes.body.totals.totalBeneficiariesHelped).toBeGreaterThanOrEqual(25);
  });

  it('completes Razorpay sandbox payment, rejects invalid signature, generates receipt, and supports Admin refund', async () => {
    const orderRes = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        amount: 500,
        method: 'UPI',
        purpose: 'Emergency Medical Aid',
        ngoId: verifiedNgoId,
      });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.order.id).toMatch(/^order_test_/);

    // Invalid signature fails verification cleanly
    const badVerify = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        razorpay_order_id: orderRes.body.order.id,
        razorpay_payment_id: 'pay_test_invalid',
        razorpay_signature: 'invalid_sig',
      });
    expect(badVerify.status).toBe(400);

    // Create a second order and verify using real HMAC-SHA256 signature
    const order2 = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ amount: 750, method: 'CARD', purpose: 'Food Rescue Fuel', ngoId: verifiedNgoId });
    expect(order2.status).toBe(201);

    const payId = 'pay_test_valid_001';
    const sig = crypto
      .createHmac('sha256', getRazorpayConfig().keySecret)
      .update(`${order2.body.order.id}|${payId}`)
      .digest('hex');

    const verifyRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        razorpay_order_id: order2.body.order.id,
        razorpay_payment_id: payId,
        razorpay_signature: sig,
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.transaction.status).toBe('PAID');
    expect(verifyRes.body.transaction.receiptNumber).toMatch(/^NN-RCPT-/);
    createdPaymentId = verifyRes.body.transaction.id;

    // Receipt fetch & Admin refund
    const receiptRes = await request(app)
      .get(`/api/payments/${createdPaymentId}/receipt`)
      .set('Authorization', `Bearer ${donorToken}`);
    expect(receiptRes.status).toBe(200);

    const refundRes = await request(app)
      .post(`/api/payments/${createdPaymentId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Integration test refund verification' });
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.transaction.status).toBe('REFUNDED');
  });

  it('supports complaints workflow, admin user role update, and CSV exports', async () => {
    const compRes = await request(app)
      .post('/api/complaints')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        againstType: 'NGO',
        targetId: verifiedNgoId,
        subject: 'Delayed pickup callback',
        description: 'The pickup driver arrived two hours after the confirmed evening window.',
      });
    expect(compRes.status).toBe(201);
    createdComplaintId = compRes.body.complaint.id;

    const resolveComp = await request(app)
      .patch(`/api/complaints/${createdComplaintId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'RESOLVED', adminNotes: 'Spoke with NGO coordinator and closed.' });
    expect(resolveComp.status).toBe(200);
    expect(resolveComp.body.complaint.status).toBe('RESOLVED');

    // Role update test (toggle donor -> BENEFICIARY and restore back to DONOR)
    const toBen = await request(app)
      .patch(`/api/admin/users/${donorId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'BENEFICIARY' });
    expect(toBen.status).toBe(200);
    expect(toBen.body.user.role).toBe('BENEFICIARY');

    const backDonor = await request(app)
      .patch(`/api/admin/users/${donorId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'DONOR' });
    expect(backDonor.status).toBe(200);
    expect(backDonor.body.user.role).toBe('DONOR');

    // CSV export
    const csvRes = await request(app)
      .get('/api/admin/export/donations')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Sealed Wholegrain Nutrition Packs');
  });
});
