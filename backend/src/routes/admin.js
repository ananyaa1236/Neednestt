import express from 'express';
import { z } from 'zod';
import prisma from '../utils/prisma.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { serializeNGO, serializeListing, serializeNeed, serializeMatch, serializeBeneficiaryRequest, safeJsonParse } from '../utils/serialize.js';
import { createNotification } from '../utils/notify.js';
import {
  getMatchingConfig,
  syncMatchesForNeed,
  runFullNeedMatchingSweep,
} from '../services/ai/needMatchingEngine.js';

const router = express.Router();

router.use(authenticate, requireRole('ADMIN'));

router.get('/dashboard', async (_req, res) => {
  try {
    const [
      totalUsers,
      totalDonations,
      availableDonations,
      completedDonations,
      flaggedDonations,
      pendingRequests,
      verifiedNgos,
      pendingNgos,
      openReports,
      pendingAiApprovals,
      pendingNeeds,
      suspiciousMatches,
      categoryCounts,
      recentAuditLogs,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.donationListing.count({ where: { status: { not: 'REMOVED' } } }),
      prisma.donationListing.count({
        where: { status: { in: ['AVAILABLE', 'PARTIALLY_CLAIMED'] } },
      }),
      prisma.donationListing.count({ where: { status: 'COMPLETED' } }),
      prisma.donationListing.count({ where: { status: 'FLAGGED' } }),
      prisma.donationRequest.count({
        where: { status: { in: ['PENDING', 'ACCEPTED', 'PICKUP_COORDINATION', 'SCHEDULED'] } },
      }),
      prisma.nGO.count({ where: { verificationStatus: 'VERIFIED' } }),
      prisma.nGO.count({ where: { verificationStatus: 'PENDING' } }),
      prisma.report.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } }),
      prisma.aIApproval.count({ where: { status: 'PENDING' } }),
      prisma.needRequirement.count({ where: { status: 'PENDING_REVIEW' } }),
      prisma.smartMatch.count({ where: { OR: [{ isSuspicious: true }, { status: 'FLAGGED' }] } }),
      prisma.donationListing.groupBy({
        by: ['categorySlug'],
        where: { status: { not: 'REMOVED' } },
        _count: { id: true },
      }),
      prisma.adminAuditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { admin: { select: { id: true, name: true, email: true } } },
      }),
    ]);

    const requestStatusCounts = await prisma.donationRequest.groupBy({
      by: ['status'],
      _count: { id: true },
    });

    return res.json({
      stats: {
        totalUsers,
        totalDonations,
        availableDonations,
        completedDonations,
        flaggedDonations,
        pendingRequests,
        verifiedNgos,
        pendingNgos,
        openReports,
        pendingAiApprovals,
        pendingNeeds,
        suspiciousMatches,
      },
      charts: {
        byCategory: categoryCounts.map((c) => ({ category: c.categorySlug, count: c._count.id })),
        byRequestStatus: requestStatusCounts.map((r) => ({ status: r.status, count: r._count.id })),
      },
      recentAuditLogs: recentAuditLogs.map((log) => ({
        ...log,
        details: safeJsonParse(log.detailsJson, {}),
      })),
    });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    return res.status(500).json({ error: 'Unable to load admin dashboard.' });
  }
});

router.get('/users', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const where = q
      ? { OR: [{ name: { contains: q } }, { email: { contains: q } }] }
      : {};

    const users = await prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        createdAt: true,
        profile: { select: { city: true } },
        ngo: { select: { id: true, name: true, verificationStatus: true } },
        _count: { select: { listings: true, requests: true } },
      },
    });

    return res.json({ users });
  } catch (err) {
    console.error('Admin users error:', err);
    return res.status(500).json({ error: 'Unable to load users.' });
  }
});

router.patch('/users/:id/status', async (req, res) => {
  try {
    const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
    if (req.params.id === req.user.id) {
      return res.status(400).json({ error: 'Administrators cannot deactivate their own account.' });
    }

    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data: {
        isActive,
        tokenVersion: { increment: 1 },
      },
      select: { id: true, email: true, name: true, role: true, isActive: true },
    });

    await prisma.adminAuditLog.create({
      data: {
        adminId: req.user.id,
        action: isActive ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
        targetType: 'USER',
        targetId: updated.id,
        detailsJson: JSON.stringify({ email: updated.email, isActive }),
      },
    });

    return res.json({ user: updated });
  } catch (err) {
    console.error('Toggle user status error:', err);
    return res.status(400).json({ error: 'Unable to update user status.' });
  }
});

router.patch('/users/:id/role', async (req, res) => {
  try {
    const { role } = z.object({ role: z.enum(['DONOR', 'NGO', 'BENEFICIARY', 'ADMIN']) }).parse(req.body);
    if (req.params.id === req.user.id && role !== 'ADMIN') {
      return res.status(400).json({ error: 'Administrators cannot remove their own ADMIN role.' });
    }
    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data: {
        role,
        tokenVersion: { increment: 1 },
      },
      select: { id: true, email: true, name: true, role: true, isActive: true },
    });
    await prisma.adminAuditLog.create({
      data: {
        adminId: req.user.id,
        action: `UPDATE_ROLE_${role}`,
        targetType: 'USER',
        targetId: updated.id,
        detailsJson: JSON.stringify({ email: updated.email, role }),
      },
    });
    return res.json({ user: updated });
  } catch (err) {
    console.error('Update user role error:', err);
    return res.status(400).json({ error: 'Unable to update user role.' });
  }
});

router.get('/ngos/pending', async (_req, res) => {
  try {
    const ngos = await prisma.nGO.findMany({
      orderBy: [{ verificationStatus: 'asc' }, { createdAt: 'desc' }],
      include: {
        verifications: { orderBy: { createdAt: 'desc' } },
        user: { select: { id: true, name: true, email: true } },
      },
    });
    return res.json({
      ngos: ngos.map((n) => serializeNGO(n)),
      pending: ngos.filter((n) => n.verificationStatus === 'PENDING').map((n) => serializeNGO(n)),
    });
  } catch (err) {
    console.error('Pending NGOs error:', err);
    return res.status(500).json({ error: 'Unable to load NGO applications.' });
  }
});

const verifyNgoSchema = z.object({
  decision: z.enum(['VERIFIED', 'REJECTED']),
  notes: z.string().trim().max(500).optional(),
});

router.patch('/ngos/:id/verify', async (req, res) => {
  try {
    const parsed = verifyNgoSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid decision.' });
    }

    const ngo = await prisma.nGO.findUnique({ where: { id: req.params.id } });
    if (!ngo) {
      return res.status(404).json({ error: 'NGO not found.' });
    }

    const { decision, notes } = parsed.data;

    const updated = await prisma.$transaction(async (tx) => {
      const nextNgo = await tx.nGO.update({
        where: { id: ngo.id },
        data: { verificationStatus: decision },
      });

      await tx.nGOVerification.updateMany({
        where: { ngoId: ngo.id, status: 'PENDING' },
        data: {
          status: decision,
          reviewedById: req.user.id,
          reviewedAt: new Date(),
          ...(notes ? { notes } : {}),
        },
      });

      // Also resolve any pending AIApproval linked to this NGO
      const pendingApprovals = await tx.aIApproval.findMany({
        where: { targetType: 'NGO_VERIFICATION', targetId: ngo.id, status: 'PENDING' },
      });
      for (const ap of pendingApprovals) {
        await tx.aIApproval.update({
          where: { id: ap.id },
          data: {
            status: decision === 'VERIFIED' ? 'APPROVED' : 'REJECTED',
            reviewerId: req.user.id,
            reviewerNotes: notes || `Admin ${decision.toLowerCase()} NGO.`,
            decidedAt: new Date(),
          },
        });
        await tx.aIExecutionLog.update({
          where: { id: ap.logId },
          data: { status: decision === 'VERIFIED' ? 'APPROVED' : 'REJECTED' },
        });
      }

      await tx.adminAuditLog.create({
        data: {
          adminId: req.user.id,
          action: decision === 'VERIFIED' ? 'VERIFY_NGO' : 'REJECT_NGO',
          targetType: 'NGO',
          targetId: ngo.id,
          detailsJson: JSON.stringify({ ngoName: ngo.name, decision, notes }),
        },
      });

      return nextNgo;
    });

    await createNotification({
      userId: ngo.userId,
      type: 'VERIFICATION',
      title: decision === 'VERIFIED' ? 'NGO Verification Approved' : 'NGO Verification Update',
      message:
        decision === 'VERIFIED'
          ? `${ngo.name} is now verified and displays the Verified badge in the NGO Directory.`
          : `${ngo.name} verification was declined. ${notes || 'Please review your documents and contact support.'}`,
      link: '/ngo/dashboard',
    });

    return res.json({ ngo: serializeNGO(updated) });
  } catch (err) {
    console.error('Verify NGO error:', err);
    return res.status(500).json({ error: 'Unable to update NGO verification.' });
  }
});

router.get('/listings', async (_req, res) => {
  try {
    const listings = await prisma.donationListing.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        category: true,
        images: true,
        donor: { include: { profile: true } },
        _count: { select: { requests: true } },
      },
    });
    return res.json({
      listings: listings.map((l) => serializeListing(l, { role: 'ADMIN' })),
    });
  } catch (err) {
    console.error('Admin listings error:', err);
    return res.status(500).json({ error: 'Unable to load listings.' });
  }
});

const moderateListingSchema = z.object({
  status: z.enum(['AVAILABLE', 'FLAGGED', 'REMOVED']),
  reason: z.string().trim().max(400).optional(),
});

router.patch('/listings/:id/moderate', async (req, res) => {
  try {
    const parsed = moderateListingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid moderation status.' });
    }

    const listing = await prisma.donationListing.findUnique({ where: { id: req.params.id } });
    if (!listing) {
      return res.status(404).json({ error: 'Listing not found.' });
    }

    const { status, reason } = parsed.data;

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.donationListing.update({
        where: { id: listing.id },
        data: {
          status,
          ...(status === 'AVAILABLE' ? { highRiskFood: false } : {}),
          ...(status === 'REMOVED' ? { quantityAvailable: 0 } : {}),
        },
        include: { category: true, images: true, donor: { include: { profile: true } } },
      });

      const pendingApprovals = await tx.aIApproval.findMany({
        where: {
          targetId: listing.id,
          targetType: { in: ['HIGH_RISK_FOOD', 'FLAGGED_LISTING', 'DUPLICATE_SPAM'] },
          status: 'PENDING',
        },
      });
      for (const ap of pendingApprovals) {
        await tx.aIApproval.update({
          where: { id: ap.id },
          data: {
            status: status === 'AVAILABLE' ? 'APPROVED' : 'REJECTED',
            reviewerId: req.user.id,
            reviewerNotes: reason || `Listing moderated to ${status}.`,
            decidedAt: new Date(),
          },
        });
        await tx.aIExecutionLog.update({
          where: { id: ap.logId },
          data: { status: status === 'AVAILABLE' ? 'APPROVED' : 'REJECTED' },
        });
      }

      await tx.adminAuditLog.create({
        data: {
          adminId: req.user.id,
          action: `MODERATE_LISTING_${status}`,
          targetType: 'LISTING',
          targetId: listing.id,
          detailsJson: JSON.stringify({ title: listing.title, status, reason }),
        },
      });

      return next;
    });

    await createNotification({
      userId: listing.donorId,
      type: 'SYSTEM',
      title: `Listing status updated: ${status}`,
      message: reason || `Your listing "${listing.title}" status was updated by an administrator to ${status}.`,
      link: `/donations/${listing.id}`,
    });

    return res.json({ listing: serializeListing(updated, req.user) });
  } catch (err) {
    console.error('Moderate listing error:', err);
    return res.status(500).json({ error: 'Unable to moderate listing.' });
  }
});

router.get('/requests', async (_req, res) => {
  try {
    const requests = await prisma.donationRequest.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: {
        listing: { select: { id: true, title: true, categorySlug: true, locationCity: true } },
        requester: { select: { id: true, name: true, email: true, role: true } },
        ngo: { select: { id: true, name: true, verificationStatus: true } },
        pickup: true,
      },
    });
    return res.json({ requests });
  } catch (err) {
    console.error('Admin requests error:', err);
    return res.status(500).json({ error: 'Unable to load requests.' });
  }
});

router.get('/reports', async (_req, res) => {
  try {
    const [reports, supportMessages] = await Promise.all([
      prisma.report.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          reporter: { select: { id: true, name: true, email: true } },
          listing: { select: { id: true, title: true, status: true } },
          reviewedBy: { select: { id: true, name: true } },
        },
      }),
      prisma.supportMessage.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);
    return res.json({ reports, supportMessages });
  } catch (err) {
    console.error('Admin reports error:', err);
    return res.status(500).json({ error: 'Unable to load reports.' });
  }
});

router.patch('/reports/:id', async (req, res) => {
  try {
    const { status, resolutionNotes } = z
      .object({
        status: z.enum(['UNDER_REVIEW', 'RESOLVED', 'DISMISSED']),
        resolutionNotes: z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    const updated = await prisma.report.update({
      where: { id: req.params.id },
      data: {
        status,
        resolutionNotes: resolutionNotes || null,
        reviewedById: req.user.id,
      },
    });

    await prisma.adminAuditLog.create({
      data: {
        adminId: req.user.id,
        action: `REPORT_${status}`,
        targetType: 'REPORT',
        targetId: updated.id,
        detailsJson: JSON.stringify({ status, resolutionNotes }),
      },
    });

    return res.json({ report: updated });
  } catch (err) {
    console.error('Resolve report error:', err);
    return res.status(400).json({ error: 'Unable to update report.' });
  }
});

router.get('/audit-logs', async (_req, res) => {
  try {
    const logs = await prisma.adminAuditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { admin: { select: { id: true, name: true, email: true } } },
    });
    return res.json({
      logs: logs.map((l) => ({ ...l, details: safeJsonParse(l.detailsJson, {}) })),
    });
  } catch (err) {
    console.error('Audit logs error:', err);
    return res.status(500).json({ error: 'Unable to load audit logs.' });
  }
});

// Admin Need Requirements Review & Verification
router.get('/needs', async (_req, res) => {
  try {
    const needs = await prisma.needRequirement.findMany({
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: {
        ngo: true,
        requester: { include: { profile: true } },
      },
    });
    return res.json({
      needs: needs.map((n) => serializeNeed(n, { role: 'ADMIN' })),
    });
  } catch (err) {
    console.error('Admin needs error:', err);
    return res.status(500).json({ error: 'Unable to load need requirements.' });
  }
});

router.patch('/needs/:id/verify', async (req, res) => {
  try {
    const parsed = z
      .object({
        decision: z.enum(['ACTIVE', 'REJECTED']),
        notes: z.string().trim().max(500).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Decision must be ACTIVE or REJECTED.' });
    }

    const need = await prisma.needRequirement.findUnique({ where: { id: req.params.id } });
    if (!need) {
      return res.status(404).json({ error: 'Need requirement not found.' });
    }

    const { decision, notes } = parsed.data;

    const updated = await prisma.$transaction(async (tx) => {
      const nextNeed = await tx.needRequirement.update({
        where: { id: need.id },
        data: {
          status: decision,
          reviewedById: req.user.id,
          reviewedAt: new Date(),
          ...(decision === 'REJECTED' ? { rejectionReason: notes || 'Declined by administrator' } : {}),
        },
        include: { ngo: true, requester: { include: { profile: true } } },
      });

      const pendingApprovals = await tx.aIApproval.findMany({
        where: { targetType: 'NEED_VERIFICATION', targetId: need.id, status: 'PENDING' },
      });
      for (const ap of pendingApprovals) {
        await tx.aIApproval.update({
          where: { id: ap.id },
          data: {
            status: decision === 'ACTIVE' ? 'APPROVED' : 'REJECTED',
            reviewerId: req.user.id,
            reviewerNotes: notes || `Admin marked need ${decision}.`,
            decidedAt: new Date(),
          },
        });
        await tx.aIExecutionLog.update({
          where: { id: ap.logId },
          data: { status: decision === 'ACTIVE' ? 'APPROVED' : 'REJECTED' },
        });
      }

      await tx.adminAuditLog.create({
        data: {
          adminId: req.user.id,
          action: decision === 'ACTIVE' ? 'APPROVE_NEED' : 'REJECT_NEED',
          targetType: 'NEED_REQUIREMENT',
          targetId: need.id,
          detailsJson: JSON.stringify({ title: need.title, decision, notes }),
        },
      });

      return nextNeed;
    });

    if (decision === 'ACTIVE') {
      await syncMatchesForNeed(updated.id).catch(() => {});
    }

    await createNotification({
      userId: need.requesterId,
      type: 'VERIFICATION',
      title: decision === 'ACTIVE' ? 'Need Requirement Approved' : 'Need Requirement Declined',
      message:
        decision === 'ACTIVE'
          ? `"${need.title}" is now active and matched with available community donations.`
          : `"${need.title}" was not approved. ${notes || ''}`,
      link: '/smart-matches',
    });

    return res.json({ need: serializeNeed(updated, req.user) });
  } catch (err) {
    console.error('Verify need error:', err);
    return res.status(500).json({ error: 'Unable to verify need requirement.' });
  }
});

// Admin AI Match Monitoring & Weights Config
router.get('/matches', async (req, res) => {
  try {
    const suspiciousOnly = req.query.suspiciousOnly === 'true';
    const [matches, config] = await Promise.all([
      prisma.smartMatch.findMany({
        where: suspiciousOnly ? { OR: [{ isSuspicious: true }, { status: 'FLAGGED' }] } : {},
        orderBy: [{ isSuspicious: 'desc' }, { score: 'desc' }],
        take: 100,
        include: {
          need: { include: { ngo: true, requester: { include: { profile: true } } } },
          listing: { include: { category: true, images: true, donor: { include: { profile: true } } } },
        },
      }),
      getMatchingConfig(),
    ]);

    return res.json({
      matches: matches.map((m) => serializeMatch(m, { role: 'ADMIN' })),
      config,
    });
  } catch (err) {
    console.error('Admin matches error:', err);
    return res.status(500).json({ error: 'Unable to load AI match monitoring data.' });
  }
});

router.patch('/matches/:id/moderate', async (req, res) => {
  try {
    const parsed = z
      .object({
        status: z.enum(['SUGGESTED', 'FLAGGED', 'DISMISSED']),
        adminNotes: z.string().trim().max(500).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid match moderation status.' });
    }

    const updated = await prisma.smartMatch.update({
      where: { id: req.params.id },
      data: {
        status: parsed.data.status,
        adminNotes: parsed.data.adminNotes || null,
        reviewedById: req.user.id,
        reviewedAt: new Date(),
        ...(parsed.data.status === 'SUGGESTED' ? { isSuspicious: false } : {}),
      },
      include: {
        need: { include: { ngo: true } },
        listing: { include: { category: true, images: true, donor: { include: { profile: true } } } },
      },
    });

    await prisma.adminAuditLog.create({
      data: {
        adminId: req.user.id,
        action: `MODERATE_MATCH_${parsed.data.status}`,
        targetType: 'SMART_MATCH',
        targetId: updated.id,
        detailsJson: JSON.stringify({ status: parsed.data.status, notes: parsed.data.adminNotes }),
      },
    });

    return res.json({ match: serializeMatch(updated, { role: 'ADMIN' }) });
  } catch (err) {
    console.error('Moderate match error:', err);
    return res.status(400).json({ error: 'Unable to update match status.' });
  }
});

router.patch('/matching-config', async (req, res) => {
  try {
    const schema = z.object({
      categoryWeight: z.coerce.number().int().min(0).max(100),
      semanticWeight: z.coerce.number().int().min(0).max(100),
      locationWeight: z.coerce.number().int().min(0).max(100),
      quantityWeight: z.coerce.number().int().min(0).max(100),
      conditionWeight: z.coerce.number().int().min(0).max(100),
      urgencyWeight: z.coerce.number().int().min(0).max(100),
      minMatchThreshold: z.coerce.number().int().min(0).max(95),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid matching weight configuration.' });
    }

    const config = await prisma.matchingConfig.upsert({
      where: { id: 'default' },
      create: { id: 'default', ...parsed.data, updatedById: req.user.id },
      update: { ...parsed.data, updatedById: req.user.id },
    });

    await prisma.adminAuditLog.create({
      data: {
        adminId: req.user.id,
        action: 'UPDATE_MATCHING_CONFIG',
        targetType: 'MATCHING_CONFIG',
        targetId: 'default',
        detailsJson: JSON.stringify(parsed.data),
      },
    });

    const sweep = await runFullNeedMatchingSweep({ userId: req.user.id });
    return res.json({ config, sweep });
  } catch (err) {
    console.error('Update matching config error:', err);
    return res.status(500).json({ error: 'Unable to update matching weights.' });
  }
});

// Admin Beneficiary Management
router.get('/beneficiary-requests', async (_req, res) => {
  try {
    const rows = await prisma.beneficiaryRequest.findMany({
      orderBy: [{ createdAt: 'desc' }],
      include: {
        beneficiary: { include: { profile: true } },
        assignedNgo: true,
      },
    });
    return res.json({
      requests: rows.map((r) => serializeBeneficiaryRequest(r, { role: 'ADMIN' })),
    });
  } catch (err) {
    console.error('Admin beneficiary requests error:', err);
    return res.status(500).json({ error: 'Unable to load beneficiary requests.' });
  }
});

router.patch('/beneficiary-requests/:id/verify', async (req, res) => {
  try {
    const parsed = z
      .object({
        decision: z.enum(['VERIFIED', 'APPROVED', 'REJECTED']),
        notes: z.string().trim().max(500).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid decision.' });
    }

    const row = await prisma.beneficiaryRequest.findUnique({ where: { id: req.params.id } });
    if (!row) return res.status(404).json({ error: 'Beneficiary request not found.' });

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.beneficiaryRequest.update({
        where: { id: row.id },
        data: {
          status: parsed.data.decision,
          verifiedById: req.user.id,
          verifiedAt: new Date(),
          ...(parsed.data.decision === 'REJECTED'
            ? { rejectionReason: parsed.data.notes || 'Rejected by administrator.' }
            : {}),
        },
        include: { beneficiary: { include: { profile: true } }, assignedNgo: true },
      });

      await tx.aIApproval.updateMany({
        where: { targetType: 'BENEFICIARY_VERIFICATION', targetId: row.id, status: 'PENDING' },
        data: {
          status: parsed.data.decision === 'REJECTED' ? 'REJECTED' : 'APPROVED',
          reviewerId: req.user.id,
          reviewerNotes: parsed.data.notes || null,
          decidedAt: new Date(),
        },
      });

      await tx.adminAuditLog.create({
        data: {
          adminId: req.user.id,
          action: `BENEFICIARY_${parsed.data.decision}`,
          targetType: 'BENEFICIARY_REQUEST',
          targetId: row.id,
          detailsJson: JSON.stringify({ title: row.title, decision: parsed.data.decision }),
        },
      });
      return next;
    });

    await createNotification({
      userId: row.beneficiaryId,
      type: 'VERIFICATION',
      title: `Assistance Request ${parsed.data.decision}`,
      message: `Your request "${row.title}" was marked ${parsed.data.decision}.`,
      link: '/beneficiary/dashboard',
    });

    return res.json({ request: serializeBeneficiaryRequest(updated, { role: 'ADMIN' }) });
  } catch (err) {
    console.error('Verify beneficiary request error:', err);
    return res.status(500).json({ error: 'Unable to update beneficiary request.' });
  }
});

router.patch('/beneficiary-requests/:id/assign-ngo', async (req, res) => {
  try {
    const { ngoId } = z.object({ ngoId: z.string().uuid() }).parse(req.body);
    const [row, ngo] = await Promise.all([
      prisma.beneficiaryRequest.findUnique({ where: { id: req.params.id } }),
      prisma.nGO.findUnique({ where: { id: ngoId } }),
    ]);
    if (!row) return res.status(404).json({ error: 'Beneficiary request not found.' });
    if (!ngo || ngo.verificationStatus !== 'VERIFIED') {
      return res.status(400).json({ error: 'Only verified NGOs can be assigned.' });
    }

    const updated = await prisma.beneficiaryRequest.update({
      where: { id: row.id },
      data: { assignedNgoId: ngo.id, status: 'NGO_ASSIGNED' },
      include: { beneficiary: { include: { profile: true } }, assignedNgo: true },
    });

    await Promise.all([
      createNotification({
        userId: row.beneficiaryId,
        type: 'STATUS',
        title: 'Verified NGO Assigned',
        message: `${ngo.name} has been assigned to assist with "${row.title}".`,
        link: '/beneficiary/dashboard',
      }),
      createNotification({
        userId: ngo.userId,
        type: 'REQUEST',
        title: 'New Beneficiary Assignment',
        message: `Admin assigned "${row.title}" in ${row.locationCity} to ${ngo.name}.`,
        link: '/ngo/dashboard',
      }),
    ]);

    return res.json({ request: serializeBeneficiaryRequest(updated, { role: 'ADMIN' }) });
  } catch (err) {
    console.error('Assign NGO error:', err);
    return res.status(400).json({ error: 'Unable to assign NGO.' });
  }
});

// Admin Payments & Distributions Overview
router.get('/payments', async (_req, res) => {
  try {
    const transactions = await prisma.paymentTransaction.findMany({
      orderBy: { createdAt: 'desc' },
      include: { ngo: { select: { id: true, name: true } } },
    });
    const totalPaid = transactions
      .filter((t) => t.status === 'PAID')
      .reduce((s, t) => s + t.amount, 0);
    const totalRefunded = transactions
      .filter((t) => t.status === 'REFUNDED')
      .reduce((s, t) => s + t.amount, 0);

    return res.json({
      transactions,
      summary: { totalPaid, totalRefunded, count: transactions.length },
    });
  } catch (err) {
    console.error('Admin payments error:', err);
    return res.status(500).json({ error: 'Unable to load payments.' });
  }
});

router.get('/distributions', async (_req, res) => {
  try {
    const distributions = await prisma.distributionRecord.findMany({
      orderBy: { distributedAt: 'desc' },
      include: {
        ngo: { select: { id: true, name: true } },
        listing: { select: { id: true, title: true, categorySlug: true } },
        volunteer: { select: { id: true, name: true } },
      },
    });
    return res.json({ distributions });
  } catch (err) {
    console.error('Admin distributions error:', err);
    return res.status(500).json({ error: 'Unable to load distributions.' });
  }
});

// CSV Export for Admin Reports
router.get('/export/:type', async (req, res) => {
  try {
    const type = String(req.params.type);
    const csvCell = (val) => {
      const s = String(val ?? '');
      // Defend against spreadsheet CSV formula injection (=, +, -, @, tab, CR)
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    let rows = [];
    if (type === 'donations') {
      const items = await prisma.donationListing.findMany({ orderBy: { createdAt: 'desc' } });
      rows = [
        ['ID', 'Title', 'Category', 'Status', 'City', 'Area', 'QtyAvailable', 'QtyTotal', 'CreatedAt'],
        ...items.map((i) => [
          i.id, i.title, i.categorySlug, i.status, i.locationCity, i.locationArea,
          i.quantityAvailable, i.quantityTotal, i.createdAt.toISOString(),
        ]),
      ];
    } else if (type === 'payments') {
      const items = await prisma.paymentTransaction.findMany({ orderBy: { createdAt: 'desc' } });
      rows = [
        ['Receipt', 'Donor', 'Email', 'Amount', 'Currency', 'Method', 'Purpose', 'Status', 'CreatedAt'],
        ...items.map((p) => [
          p.receiptNumber, p.donorName, p.donorEmail, p.amount, p.currency, p.method, p.purpose, p.status, p.createdAt.toISOString(),
        ]),
      ];
    } else if (type === 'beneficiaries') {
      const items = await prisma.beneficiaryRequest.findMany({ orderBy: { createdAt: 'desc' } });
      rows = [
        ['ID', 'Title', 'Category', 'Quantity', 'City', 'Urgency', 'Status', 'CreatedAt'],
        ...items.map((b) => [
          b.id, b.title, b.categorySlug, b.quantity, b.locationCity, b.urgency, b.status, b.createdAt.toISOString(),
        ]),
      ];
    } else {
      const items = await prisma.user.findMany({ orderBy: { createdAt: 'desc' } });
      rows = [
        ['ID', 'Name', 'Email', 'Role', 'Active', 'CreatedAt'],
        ...items.map((u) => [u.id, u.name, u.email, u.role, u.isActive, u.createdAt.toISOString()]),
      ];
    }

    const csv = rows.map((r) => r.map(csvCell).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="neednest-${type}-export.csv"`);
    return res.send(csv);
  } catch (err) {
    console.error('Export CSV error:', err);
    return res.status(500).json({ error: 'Unable to generate CSV export.' });
  }
});

export default router;
