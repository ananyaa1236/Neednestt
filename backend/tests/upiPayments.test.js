import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/utils/prisma.js';
import { seedDatabase } from '../prisma/seed.js';

describe('NEEDNEST Direct UPI Donation Portal Tests (va.run@ptyes)', () => {
  let donorToken = '';
  let donor2Token = '';
  let adminToken = '';
  let donation50Id = '';
  let donation500Id = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await seedDatabase({ reset: true });

    const [d1, d2, admin] = await Promise.all([
      request(app)
        .post('/api/auth/login')
        .send({ email: 'ananya.donor@neednest.example', password: 'DonorPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'rohan.donor@neednest.example', password: 'DonorPass123!' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@neednest.example', password: 'AdminPass123!' }),
    ]);

    donorToken = d1.body.token;
    donor2Token = d2.body.token;
    adminToken = admin.body.token;
  });

  it('returns confirmed receiver config with exact UPI ID va.run@ptyes and Varun', async () => {
    const res = await request(app).get('/api/payments/upi/config');
    expect(res.status).toBe(200);
    expect(res.body.receiverName).toBe('Varun');
    expect(res.body.receiverUpiId).toBe('va.run@ptyes');
    expect(res.body.currency).toBe('INR');
  });

  it('accepts ₹50, ₹100, ₹500, and custom amounts with PENDING_VERIFICATION status and exact UPI URI', async () => {
    const res50 = await request(app)
      .post('/api/payments/upi/submit')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        amount: 50,
        donorName: 'Ananya Test',
        transactionRef: 'TESTUTR500001',
        donationMessage: 'Meal packet help',
      });
    expect(res50.status).toBe(201);
    expect(res50.body.donation.amount).toBe(50);
    expect(res50.body.donation.receiverUpiId).toBe('va.run@ptyes');
    expect(res50.body.donation.paymentStatus).toBe('PENDING_VERIFICATION');
    expect(res50.body.donation.upiUri).toBe(
      'upi://pay?pa=va.run@ptyes&pn=Varun&am=50&cu=INR&tn=NEEDNEST%20Donation'
    );
    donation50Id = res50.body.donation.id;

    const res100 = await request(app)
      .post('/api/payments/upi/submit')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        amount: 100,
        donorName: 'Ananya Test',
        transactionRef: 'TESTUTR100001',
      });
    expect(res100.status).toBe(201);
    expect(res100.body.donation.upiUri).toContain('am=100&cu=INR');

    const res500 = await request(app)
      .post('/api/payments/upi/submit')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        amount: 500,
        donorName: 'Ananya Test',
        transactionRef: 'TESTUTR500500',
        // Attempting to spoof status or receiver UPI ID must be ignored server-side
        paymentStatus: 'VERIFIED',
        receiverUpiId: 'spoof@upi',
      });
    expect(res500.status).toBe(201);
    expect(res500.body.donation.paymentStatus).toBe('PENDING_VERIFICATION');
    expect(res500.body.donation.receiverUpiId).toBe('va.run@ptyes');
    donation500Id = res500.body.donation.id;

    const resCustom = await request(app)
      .post('/api/payments/upi/submit')
      .set('Authorization', `Bearer ${donor2Token}`)
      .send({
        amount: 755.5,
        donorName: 'Rohan Test',
        transactionRef: 'TESTUTRCUST755',
      });
    expect(resCustom.status).toBe(201);
    expect(resCustom.body.donation.amount).toBe(755.5);
    expect(resCustom.body.donation.upiUri).toBe(
      'upi://pay?pa=va.run@ptyes&pn=Varun&am=755.5&cu=INR&tn=NEEDNEST%20Donation'
    );
  });

  it('rejects invalid amounts, missing transaction references, and duplicate transaction references', async () => {
    const invalidAmt = await request(app)
      .post('/api/payments/upi/submit')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        amount: -25,
        donorName: 'Ananya Test',
        transactionRef: 'VALIDREF999',
      });
    expect(invalidAmt.status).toBe(400);

    const zeroAmt = await request(app)
      .post('/api/payments/upi/submit')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        amount: 0,
        donorName: 'Ananya Test',
        transactionRef: 'VALIDREF998',
      });
    expect(zeroAmt.status).toBe(400);

    const missingRef = await request(app)
      .post('/api/payments/upi/submit')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        amount: 100,
        donorName: 'Ananya Test',
        transactionRef: '',
      });
    expect(missingRef.status).toBe(400);

    const dupRef = await request(app)
      .post('/api/payments/upi/submit')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        amount: 50,
        donorName: 'Ananya Test',
        transactionRef: 'testutr500001', // case-insensitive duplicate
      });
    expect(dupRef.status).toBe(409);
  });

  it('blocks unauthorized payment verification and prevents donors from changing their payment status', async () => {
    const donorAdminVerify = await request(app)
      .patch(`/api/payments/upi/admin/${donation50Id}/verify`)
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ decision: 'VERIFIED', adminVerificationRef: 'FAKE-REF' });
    expect(donorAdminVerify.status).toBe(403);

    const donorSelfStatus = await request(app)
      .patch(`/api/payments/upi/${donation50Id}/status`)
      .set('Authorization', `Bearer ${donorToken}`)
      .send({ paymentStatus: 'VERIFIED' });
    expect(donorSelfStatus.status).toBe(403);

    const unauthAdminList = await request(app).get('/api/payments/upi/admin');
    expect(unauthAdminList.status).toBe(401);

    // Donor cannot get a receipt while PENDING_VERIFICATION
    const pendingReceipt = await request(app)
      .get(`/api/payments/upi/${donation50Id}/receipt`)
      .set('Authorization', `Bearer ${donorToken}`);
    expect(pendingReceipt.status).toBe(400);
  });

  it('allows Admin to verify and reject payments, creates audit trail, and isolates donor history', async () => {
    // Admin verifies ₹50 donation
    const verifyRes = await request(app)
      .patch(`/api/payments/upi/admin/${donation50Id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'VERIFIED',
        adminVerificationRef: 'GPAY-STMT-2026-5001',
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.donation.paymentStatus).toBe('VERIFIED');
    expect(verifyRes.body.donation.receiptNumber).toMatch(/^NN-UPI-/);
    expect(verifyRes.body.donation.adminVerificationRef).toBe('GPAY-STMT-2026-5001');

    // Admin rejects ₹500 test claim
    const rejectRes = await request(app)
      .patch(`/api/payments/upi/admin/${donation500Id}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'REJECTED',
        rejectionReason: 'UTR not found in receiving account statement.',
      });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.donation.paymentStatus).toBe('REJECTED');

    // Audit log recorded
    const auditCount = await prisma.adminAuditLog.count({
      where: {
        targetId: donation50Id,
        action: 'VERIFY_UPI_DONATION',
      },
    });
    expect(auditCount).toBe(1);

    // Donor 1 now gets verified receipt for ₹50
    const receiptRes = await request(app)
      .get(`/api/payments/upi/${donation50Id}/receipt`)
      .set('Authorization', `Bearer ${donorToken}`);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.receipt.transactionRef).toBe('TESTUTR500001');

    // Donor 2 cannot view Donor 1's receipt
    const crossReceipt = await request(app)
      .get(`/api/payments/upi/${donation50Id}/receipt`)
      .set('Authorization', `Bearer ${donor2Token}`);
    expect(crossReceipt.status).toBe(403);

    // Donor 2 donation history contains ONLY Donor 2's records
    const donor2History = await request(app)
      .get('/api/payments/upi/my')
      .set('Authorization', `Bearer ${donor2Token}`);
    expect(donor2History.status).toBe(200);
    expect(donor2History.body.donations.every((d) => d.transactionRef === 'TESTUTRCUST755')).toBe(true);

    // Admin list & filter
    const adminVerifiedList = await request(app)
      .get('/api/payments/upi/admin?status=VERIFIED')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminVerifiedList.status).toBe(200);
    expect(adminVerifiedList.body.summary.totalVerifiedAmount).toBeGreaterThanOrEqual(550);
  });
});
