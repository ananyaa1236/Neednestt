import express from 'express';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import prisma from '../utils/prisma.js';
import { authenticate, optionalAuth, requireRole } from '../middleware/auth.js';
import { createNotification, notifyAdmins } from '../utils/notify.js';
import { getRazorpayConfig, isProduction } from '../config/env.js';

const router = express.Router();

export const UPI_CONFIG = Object.freeze({
  receiverName: 'Varun',
  receiverUpiId: 'va.run@ptyes',
  paymentMethod: 'Google Pay / UPI',
  currency: 'INR',
  paymentType: 'Direct UPI Payment',
  referenceQrPath: '/payment/neednest-upi-qr.jpg',
});

export function buildUpiPaymentUri(amount) {
  const num = Number(amount);
  const formatted = Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `upi://pay?pa=${UPI_CONFIG.receiverUpiId}&pn=${encodeURIComponent(
    UPI_CONFIG.receiverName
  )}&am=${formatted}&cu=${UPI_CONFIG.currency}&tn=NEEDNEST%20Donation`;
}

const upiSubmitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skip: () => process.env.NODE_ENV === 'test',
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many payment submissions. Please wait before submitting again.' },
});

function timingSafeEqualHex(a, b) {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return false;
  if (!/^[a-f0-9]+$/i.test(a) || !/^[a-f0-9]+$/i.test(b)) return false;
  const bufA = Buffer.from(a.toLowerCase(), 'hex');
  const bufB = Buffer.from(b.toLowerCase(), 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeTransaction(tx) {
  if (!tx) return null;
  const { razorpaySignature: _omit, ...rest } = tx;
  return rest;
}

router.get('/config', (_req, res) => {
  const cfg = getRazorpayConfig();
  return res.json({
    liveConfigured: cfg.liveConfigured,
    keyId: cfg.keyId,
    mode: cfg.liveConfigured ? 'razorpay-test-or-live' : 'razorpay-sandbox-test-mode',
  });
});

router.post('/create-order', optionalAuth, async (req, res) => {
  try {
    const parsed = z
      .object({
        amount: z.coerce.number().min(10, 'Minimum donation amount is ₹10').max(1000000),
        method: z.enum(['UPI', 'CARD', 'NETBANKING', 'RAZORPAY_TEST']).default('UPI'),
        purpose: z.string().trim().min(2).max(120).default('General Welfare'),
        ngoId: z.string().uuid().optional().nullable(),
        donorName: z.string().trim().min(2).max(120).optional(),
        donorEmail: z.string().trim().email().optional(),
        notes: z.string().trim().max(400).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment request.' });
    }
    const data = parsed.data;
    const cfg = getRazorpayConfig();

    const donorName = req.user?.name || data.donorName || 'Community Supporter';
    const donorEmail = req.user?.email || data.donorEmail;
    if (!donorEmail) {
      return res.status(400).json({ error: 'Donor email is required for digital receipt generation.' });
    }

    if (data.ngoId) {
      const targetNgo = await prisma.nGO.findUnique({ where: { id: data.ngoId } });
      if (!targetNgo || targetNgo.verificationStatus !== 'VERIFIED') {
        return res.status(400).json({ error: 'Monetary donations can only target verified NGOs.' });
      }
    }

    if (isProduction() && !cfg.liveConfigured) {
      return res.status(503).json({
        error: 'Payment gateway is not configured for production transactions.',
      });
    }

    let orderId = `order_test_${crypto.randomBytes(6).toString('hex')}`;
    let provider = 'razorpay-sandbox';

    if (cfg.liveConfigured) {
      try {
        const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${auth}`,
          },
          body: JSON.stringify({
            amount: Math.round(data.amount * 100),
            currency: 'INR',
            receipt: `NN-${Date.now()}`,
            notes: { purpose: data.purpose, method: data.method },
          }),
        });
        if (rzpRes.ok) {
          const orderData = await rzpRes.json();
          orderId = orderData.id;
          provider = 'razorpay';
        }
      } catch (err) {
        console.warn('Razorpay API fallback to sandbox order:', err.message);
      }
    }

    const receiptNumber = `NN-RCPT-${Date.now().toString().slice(-6)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const transaction = await prisma.paymentTransaction.create({
      data: {
        donorId: req.user?.id || null,
        donorName,
        donorEmail,
        ngoId: data.ngoId || null,
        amount: data.amount,
        currency: 'INR',
        method: data.method,
        purpose: data.purpose,
        provider,
        razorpayOrderId: orderId,
        receiptNumber,
        status: 'CREATED',
        notes: data.notes || null,
      },
    });

    return res.status(201).json({
      transaction,
      order: {
        id: orderId,
        amountPaise: Math.round(data.amount * 100),
        currency: 'INR',
        keyId: cfg.keyId,
        provider,
      },
    });
  } catch (err) {
    console.error('Create payment order error:', err);
    return res.status(500).json({ error: 'Unable to initialize payment order.' });
  }
});

router.post('/verify', optionalAuth, async (req, res) => {
  try {
    const parsed = z
      .object({
        razorpay_order_id: z.string().min(3),
        razorpay_payment_id: z.string().min(3).optional(),
        razorpay_signature: z.string().optional(),
        simulateTestSuccess: z.boolean().optional(),
        simulateTestFailure: z.boolean().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid payment verification payload.' });
    }

    const txRecord = await prisma.paymentTransaction.findUnique({
      where: { razorpayOrderId: parsed.data.razorpay_order_id },
      include: { ngo: { select: { id: true, name: true, userId: true } } },
    });
    if (!txRecord) {
      return res.status(404).json({ error: 'Payment order not found.' });
    }
    if (txRecord.status === 'PAID' || txRecord.status === 'REFUNDED') {
      return res.status(400).json({ error: 'This payment order has already been finalized.' });
    }

    const cfg = getRazorpayConfig();

    if (parsed.data.simulateTestFailure || parsed.data.simulateTestSuccess) {
      if (!cfg.sandboxAllowed || txRecord.provider !== 'razorpay-sandbox') {
        return res.status(403).json({ error: 'Sandbox payment simulation is disabled.' });
      }
    }

    if (parsed.data.simulateTestFailure) {
      const failed = await prisma.paymentTransaction.update({
        where: { id: txRecord.id },
        data: { status: 'FAILED' },
      });
      if (txRecord.donorId) {
        await createNotification({
          userId: txRecord.donorId,
          type: 'PAYMENT',
          title: 'Donation Payment Failed',
          message: `Payment of ₹${txRecord.amount} for ${txRecord.purpose} did not complete.`,
          link: '/dashboard',
        });
      }
      return res.status(400).json({ error: 'Payment failed in test simulation.', transaction: sanitizeTransaction(failed) });
    }

    let paymentId = parsed.data.razorpay_payment_id || `pay_test_${crypto.randomBytes(6).toString('hex')}`;
    let signature = parsed.data.razorpay_signature || '';

    if (cfg.sandboxAllowed && txRecord.provider === 'razorpay-sandbox' && parsed.data.simulateTestSuccess) {
      signature = crypto
        .createHmac('sha256', cfg.keySecret)
        .update(`${txRecord.razorpayOrderId}|${paymentId}`)
        .digest('hex');
    }

    const expectedSig = crypto
      .createHmac('sha256', cfg.keySecret)
      .update(`${txRecord.razorpayOrderId}|${paymentId}`)
      .digest('hex');

    if (!timingSafeEqualHex(signature, expectedSig)) {
      await prisma.paymentTransaction.update({
        where: { id: txRecord.id },
        data: { status: 'FAILED' },
      });
      return res.status(400).json({ error: 'Payment signature verification failed.' });
    }

    const paid = await prisma.paymentTransaction.update({
      where: { id: txRecord.id },
      data: {
        status: 'PAID',
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
      },
      include: { ngo: { select: { id: true, name: true, userId: true } } },
    });

    if (paid.donorId) {
      await createNotification({
        userId: paid.donorId,
        type: 'PAYMENT',
        title: 'Donation Receipt Issued',
        message: `Thank you for donating ₹${paid.amount} (${paid.purpose}). Receipt: ${paid.receiptNumber}.`,
        link: '/dashboard',
      });
    }
    if (paid.ngo?.userId) {
      await createNotification({
        userId: paid.ngo.userId,
        type: 'PAYMENT',
        title: 'Monetary Donation Received',
        message: `${paid.donorName} contributed ₹${paid.amount} toward ${paid.purpose}.`,
        link: '/ngo/dashboard',
      });
    }

    return res.json({ verified: true, transaction: sanitizeTransaction(paid) });
  } catch (err) {
    console.error('Verify payment error:', err);
    return res.status(500).json({ error: 'Payment verification error.' });
  }
});

// Razorpay Webhook with HMAC verification
router.post('/webhook', async (req, res) => {
  try {
    if (isProduction() && !process.env.RAZORPAY_WEBHOOK_SECRET?.trim()) {
      return res.status(503).json({ error: 'Webhook verification secret not configured.' });
    }
    const cfg = getRazorpayConfig();
    const sig = String(req.headers['x-razorpay-signature'] || '');
    const payloadString = req.rawBody || JSON.stringify(req.body || {});
    const expected = crypto.createHmac('sha256', cfg.webhookSecret).update(payloadString).digest('hex');

    if (!timingSafeEqualHex(sig, expected)) {
      return res.status(400).json({ error: 'Invalid webhook signature.' });
    }

    const event = req.body?.event;
    const entity = req.body?.payload?.payment?.entity;
    if (entity?.order_id) {
      const status = event === 'payment.failed' ? 'FAILED' : event === 'payment.captured' ? 'PAID' : null;
      if (status) {
        await prisma.paymentTransaction.updateMany({
          where: { razorpayOrderId: entity.order_id },
          data: { status, ...(entity.id ? { razorpayPaymentId: entity.id } : {}) },
        });
      }
    }

    return res.json({ received: true });
  } catch (err) {
    console.error('Payment webhook error:', err);
    return res.status(500).json({ error: 'Webhook processing error.' });
  }
});

router.get('/my', authenticate, async (req, res) => {
  try {
    const transactions = await prisma.paymentTransaction.findMany({
      where: { donorId: req.user.id },
      orderBy: { createdAt: 'desc' },
      include: { ngo: { select: { id: true, name: true } } },
    });
    return res.json({ transactions: transactions.map(sanitizeTransaction) });
  } catch (err) {
    console.error('My payments error:', err);
    return res.status(500).json({ error: 'Unable to load transaction history.' });
  }
});

router.get('/:id/receipt', authenticate, async (req, res) => {
  try {
    const tx = await prisma.paymentTransaction.findUnique({
      where: { id: req.params.id },
      include: { ngo: { select: { id: true, name: true, registrationNumber: true, city: true } } },
    });
    if (!tx) return res.status(404).json({ error: 'Receipt not found.' });
    if (tx.donorId !== req.user.id && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Not authorized to view this receipt.' });
    }
    return res.json({ receipt: sanitizeTransaction(tx) });
  } catch (err) {
    console.error('Get receipt error:', err);
    return res.status(500).json({ error: 'Unable to load receipt.' });
  }
});

router.post('/:id/refund', authenticate, requireRole('ADMIN'), async (req, res) => {
  try {
    const txRow = await prisma.paymentTransaction.findUnique({ where: { id: req.params.id } });
    if (!txRow) return res.status(404).json({ error: 'Payment not found.' });
    if (txRow.status !== 'PAID') {
      return res.status(400).json({ error: 'Only paid transactions can be refunded.' });
    }
    const reason = String(req.body.reason || 'Refunded by administrator').slice(0, 300);

    const updated = await prisma.paymentTransaction.update({
      where: { id: txRow.id },
      data: {
        status: 'REFUNDED',
        refundReason: reason,
        refundedAt: new Date(),
      },
    });

    await prisma.adminAuditLog.create({
      data: {
        adminId: req.user.id,
        action: 'REFUND_PAYMENT',
        targetType: 'PAYMENT',
        targetId: txRow.id,
        detailsJson: JSON.stringify({ amount: txRow.amount, reason }),
      },
    });

    if (txRow.donorId) {
      await createNotification({
        userId: txRow.donorId,
        type: 'PAYMENT',
        title: 'Donation Refund Processed',
        message: `Your payment of ₹${txRow.amount} (${txRow.receiptNumber}) was marked Refunded.`,
        link: '/dashboard',
      });
    }

    return res.json({ transaction: updated });
  } catch (err) {
    console.error('Refund payment error:', err);
    return res.status(500).json({ error: 'Unable to process refund.' });
  }
});

// ============================================================
// DIRECT UPI DONATION PORTAL (Varun · va.run@ptyes · INR)
// ============================================================

router.get('/upi/config', (_req, res) => {
  return res.json({ ...UPI_CONFIG });
});

const submitUpiSchema = z.object({
  amount: z.coerce
    .number()
    .finite('Donation amount must be a valid number.')
    .min(1, 'Minimum UPI donation amount is ₹1.')
    .max(500000, 'Maximum single UPI donation amount is ₹5,00,000.'),
  donorName: z.string().trim().min(2, 'Donor name must be at least 2 characters.').max(120),
  transactionRef: z
    .string()
    .trim()
    .min(6, 'UPI transaction reference must be at least 6 characters.')
    .max(60, 'UPI transaction reference must be at most 60 characters.')
    .regex(
      /^[A-Za-z0-9._-]+$/,
      'UPI transaction reference may only contain letters, numbers, dots, dashes, or underscores.'
    ),
  donationMessage: z.string().trim().max(500).optional().nullable(),
});

router.post('/upi/submit', authenticate, upiSubmitLimiter, async (req, res) => {
  try {
    const parsed = submitUpiSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid UPI donation submission.',
      });
    }

    const amountRounded = Math.round(parsed.data.amount * 100) / 100;
    if (!Number.isFinite(amountRounded) || amountRounded < 1) {
      return res.status(400).json({ error: 'Invalid donation amount.' });
    }

    const normalizedRef = parsed.data.transactionRef.trim().toUpperCase();

    const duplicate = await prisma.uPIDonation.findUnique({
      where: { transactionRef: normalizedRef },
    });
    if (duplicate) {
      return res.status(409).json({
        error: 'This UPI transaction reference has already been submitted.',
      });
    }

    const upiUri = buildUpiPaymentUri(amountRounded);

    // Server always enforces confirmed receiver va.run@ptyes and PENDING_VERIFICATION status
    const created = await prisma.uPIDonation.create({
      data: {
        donorId: req.user.id,
        donorName: parsed.data.donorName,
        amount: amountRounded,
        currency: UPI_CONFIG.currency,
        receiverName: UPI_CONFIG.receiverName,
        receiverUpiId: UPI_CONFIG.receiverUpiId,
        paymentMethod: UPI_CONFIG.paymentMethod,
        paymentType: UPI_CONFIG.paymentType,
        upiUri,
        transactionRef: normalizedRef,
        paymentStatus: 'PENDING_VERIFICATION',
        donationMessage: parsed.data.donationMessage || null,
      },
    });

    await notifyAdmins({
      type: 'PAYMENT',
      title: 'New UPI donation pending verification',
      message: `${created.donorName} submitted ₹${created.amount} INR (Ref: ${created.transactionRef}) for manual account verification.`,
      link: '/admin',
    });

    return res.status(201).json({
      donation: created,
      message:
        'Payment reference recorded as Pending Verification. An administrator will verify the actual credit in the receiving account.',
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      return res.status(409).json({
        error: 'This UPI transaction reference has already been submitted.',
      });
    }
    console.error('Submit UPI donation error:', err);
    return res.status(500).json({ error: 'Unable to submit UPI donation reference.' });
  }
});

router.get('/upi/my', authenticate, async (req, res) => {
  try {
    const donations = await prisma.uPIDonation.findMany({
      where: { donorId: req.user.id },
      orderBy: { createdAt: 'desc' },
    });

    const summary = {
      totalVerifiedAmount: donations
        .filter((d) => d.paymentStatus === 'VERIFIED')
        .reduce((sum, d) => sum + d.amount, 0),
      verifiedCount: donations.filter((d) => d.paymentStatus === 'VERIFIED').length,
      pendingCount: donations.filter((d) => d.paymentStatus === 'PENDING_VERIFICATION').length,
      rejectedCount: donations.filter((d) => d.paymentStatus === 'REJECTED').length,
    };

    return res.json({ donations, summary });
  } catch (err) {
    console.error('My UPI donations error:', err);
    return res.status(500).json({ error: 'Unable to load your UPI donation history.' });
  }
});

router.get('/upi/:id/receipt', authenticate, async (req, res) => {
  try {
    const donation = await prisma.uPIDonation.findUnique({
      where: { id: req.params.id },
      include: {
        verifiedBy: { select: { id: true, name: true } },
      },
    });

    if (!donation) {
      return res.status(404).json({ error: 'UPI donation record not found.' });
    }
    if (donation.donorId !== req.user.id && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'You can only view receipts for your own donations.' });
    }
    if (donation.paymentStatus !== 'VERIFIED') {
      return res.status(400).json({
        error: 'Official donation receipt is only available after administrator verification.',
      });
    }

    return res.json({ receipt: donation });
  } catch (err) {
    console.error('Get UPI receipt error:', err);
    return res.status(500).json({ error: 'Unable to load UPI donation receipt.' });
  }
});

// Explicitly block donors from altering their own payment status
router.patch('/upi/:id/status', authenticate, (_req, res) => {
  return res.status(403).json({
    error: 'Donors cannot modify payment verification status. Only administrators may verify payments.',
  });
});

router.get('/upi/admin', authenticate, requireRole('ADMIN'), async (req, res) => {
  try {
    const { status = 'ALL', startDate = '', endDate = '', q = '' } = req.query;
    const where = {};

    if (status && status !== 'ALL') {
      where.paymentStatus = String(status);
    }

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) {
        const s = new Date(String(startDate));
        if (!Number.isNaN(s.getTime())) where.createdAt.gte = s;
      }
      if (endDate) {
        const e = new Date(String(endDate));
        if (!Number.isNaN(e.getTime())) {
          e.setHours(23, 59, 59, 999);
          where.createdAt.lte = e;
        }
      }
    }

    if (q && String(q).trim()) {
      const term = String(q).trim();
      where.OR = [
        { donorName: { contains: term } },
        { transactionRef: { contains: term.toUpperCase() } },
        { donationMessage: { contains: term } },
      ];
    }

    const [donations, allForTotals] = await Promise.all([
      prisma.uPIDonation.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          donor: { select: { id: true, name: true, email: true } },
          verifiedBy: { select: { id: true, name: true } },
        },
      }),
      prisma.uPIDonation.findMany({
        select: { amount: true, paymentStatus: true },
      }),
    ]);

    const summary = {
      totalVerifiedAmount: allForTotals
        .filter((d) => d.paymentStatus === 'VERIFIED')
        .reduce((sum, d) => sum + d.amount, 0),
      totalVerifiedCount: allForTotals.filter((d) => d.paymentStatus === 'VERIFIED').length,
      pendingCount: allForTotals.filter((d) => d.paymentStatus === 'PENDING_VERIFICATION').length,
      rejectedCount: allForTotals.filter((d) => d.paymentStatus === 'REJECTED').length,
      totalCount: allForTotals.length,
    };

    return res.json({ donations, summary });
  } catch (err) {
    console.error('Admin UPI donations error:', err);
    return res.status(500).json({ error: 'Unable to load UPI payment records.' });
  }
});

const verifyUpiSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  adminVerificationRef: z.string().trim().max(120).optional().nullable(),
  rejectionReason: z.string().trim().max(300).optional().nullable(),
});

router.patch('/upi/admin/:id/verify', authenticate, requireRole('ADMIN'), async (req, res) => {
  try {
    const parsed = verifyUpiSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid verification input.' });
    }

    const { decision, adminVerificationRef, rejectionReason } = parsed.data;

    if (decision === 'VERIFIED' && (!adminVerificationRef || adminVerificationRef.trim().length < 3)) {
      return res.status(400).json({
        error: 'Enter an admin verification reference (bank/UPI statement note) after confirming receipt of funds.',
      });
    }
    if (decision === 'REJECTED' && (!rejectionReason || rejectionReason.trim().length < 3)) {
      return res.status(400).json({
        error: 'Provide a clear reason when rejecting an invalid payment claim.',
      });
    }

    const existing = await prisma.uPIDonation.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'UPI donation record not found.' });
    }
    if (existing.paymentStatus !== 'PENDING_VERIFICATION') {
      return res.status(400).json({
        error: `This payment claim has already been finalized as ${existing.paymentStatus}.`,
      });
    }

    const receiptNumber =
      decision === 'VERIFIED'
        ? `NN-UPI-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
        : null;

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.uPIDonation.update({
        where: { id: existing.id },
        data: {
          paymentStatus: decision,
          verifiedAt: new Date(),
          verifiedById: req.user.id,
          adminVerificationRef: adminVerificationRef?.trim() || null,
          rejectionReason: decision === 'REJECTED' ? rejectionReason?.trim() : null,
          ...(receiptNumber ? { receiptNumber } : {}),
        },
        include: {
          donor: { select: { id: true, name: true, email: true } },
          verifiedBy: { select: { id: true, name: true } },
        },
      });

      await tx.adminAuditLog.create({
        data: {
          adminId: req.user.id,
          action: decision === 'VERIFIED' ? 'VERIFY_UPI_DONATION' : 'REJECT_UPI_DONATION',
          targetType: 'UPI_DONATION',
          targetId: existing.id,
          detailsJson: JSON.stringify({
            amount: existing.amount,
            transactionRef: existing.transactionRef,
            receiverUpiId: existing.receiverUpiId,
            adminVerificationRef: adminVerificationRef?.trim() || null,
            rejectionReason: rejectionReason?.trim() || null,
            receiptNumber,
          }),
        },
      });

      return next;
    });

    await createNotification({
      userId: existing.donorId,
      type: 'PAYMENT',
      title: decision === 'VERIFIED' ? 'UPI Donation Verified' : 'UPI Payment Claim Rejected',
      message:
        decision === 'VERIFIED'
          ? `Your ₹${existing.amount} UPI donation (Ref: ${existing.transactionRef}) has been verified. Receipt ${receiptNumber} is ready in your dashboard.`
          : `Your ₹${existing.amount} UPI claim (Ref: ${existing.transactionRef}) could not be verified: ${rejectionReason}`,
      link: '/dashboard',
    });

    return res.json({ donation: updated });
  } catch (err) {
    console.error('Verify UPI donation error:', err);
    return res.status(500).json({ error: 'Unable to update UPI payment verification.' });
  }
});

export default router;
