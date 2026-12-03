import express from 'express';
import { z } from 'zod';
import prisma from '../utils/prisma.js';
import { authenticate, optionalAuth } from '../middleware/auth.js';
import { serializeNeed, serializeMatch } from '../utils/serialize.js';
import { createNotification, notifyAdmins } from '../utils/notify.js';
import {
  parseNeedFromText,
  analyzeNeedSubmission,
  syncMatchesForNeed,
  runFullNeedMatchingSweep,
} from '../services/ai/needMatchingEngine.js';

const router = express.Router();

const createNeedSchema = z.object({
  categorySlug: z.enum(['food', 'clothing', 'books', 'furniture', 'essentials']),
  title: z.string().trim().min(3, 'Item name must be at least 3 characters').max(150),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(2500),
  quantityRequired: z.coerce.number().int().min(1).max(10000),
  unit: z.string().trim().min(1).max(40).default('items'),
  conditionPreference: z
    .enum(['Any', 'Like new', 'Good', 'Usable', 'Sealed & Unopened', 'Fresh Produce'])
    .default('Any'),
  locationCity: z.string().trim().min(2, 'City is required').max(100),
  locationArea: z.string().trim().min(2, 'Pickup locality is required').max(150),
  urgency: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  requiredByDate: z.string().optional().nullable(),
  referenceImageUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => !v || /^https?:\/\//i.test(v) || v.startsWith('/uploads/') || v.startsWith('/api/placeholder-image/'),
      'Reference image URL must be http(s) or a valid local upload path.'
    )
    .optional()
    .nullable(),
  additionalNotes: z.string().trim().max(1000).optional().nullable(),
});

// List active/approved needs (plus owner's own needs when mine=true)
router.get('/needs', optionalAuth, async (req, res) => {
  try {
    const { q = '', category = '', city = '', urgency = '', mine = '', status = '' } = req.query;

    const where = {};
    if (mine === 'true') {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required to view your requirements.' });
      }
      where.requesterId = req.user.id;
    } else if (status && req.user?.role === 'ADMIN') {
      where.status = String(status);
    } else {
      where.status = { in: ['APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'] };
    }

    if (category) where.categorySlug = String(category);
    if (urgency) where.urgency = String(urgency);
    if (city && String(city).trim()) {
      const c = String(city).trim();
      where.OR = [{ locationCity: { contains: c } }, { locationArea: { contains: c } }];
    }
    if (q && String(q).trim()) {
      const term = String(q).trim();
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { title: { contains: term } },
            { description: { contains: term } },
            { locationCity: { contains: term } },
          ],
        },
      ];
    }

    const needs = await prisma.needRequirement.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      include: {
        ngo: true,
        requester: { include: { profile: true } },
      },
    });

    return res.json({
      needs: needs.map((n) => serializeNeed(n, req.user)),
    });
  } catch (err) {
    console.error('List needs error:', err);
    return res.status(500).json({ error: 'Unable to fetch need requirements.' });
  }
});

// Natural language parser for "Post a Need"
router.post('/needs/parse', authenticate, async (req, res) => {
  try {
    const schema = z.object({ prompt: z.string().trim().min(3).max(600) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please enter a short description of what you need.' });
    }
    const structured = await parseNeedFromText(parsed.data.prompt);
    return res.json(structured);
  } catch (err) {
    console.error('Parse need error:', err);
    return res.status(500).json({ error: 'Unable to parse requirement right now.' });
  }
});

// Get single need + matches
router.get('/needs/:id', optionalAuth, async (req, res) => {
  try {
    const need = await prisma.needRequirement.findUnique({
      where: { id: req.params.id },
      include: {
        ngo: true,
        requester: { include: { profile: true } },
        requests: {
          orderBy: { createdAt: 'desc' },
          include: {
            listing: { select: { id: true, title: true, unit: true, donorId: true } },
            requester: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!need) {
      return res.status(404).json({ error: 'Need requirement not found.' });
    }

    const isOwnerOrAdmin =
      req.user && (req.user.id === need.requesterId || req.user.role === 'ADMIN');

    if (['PENDING_REVIEW', 'REJECTED'].includes(need.status) && !isOwnerOrAdmin) {
      return res.status(403).json({
        error: 'You are not authorized to view unapproved or private requirement records.',
      });
    }

    const matches = await prisma.smartMatch.findMany({
      where: {
        needId: need.id,
        status: isOwnerOrAdmin ? { not: 'DISMISSED' } : 'SUGGESTED',
      },
      orderBy: { score: 'desc' },
      include: {
        listing: {
          include: {
            category: true,
            images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
            donor: { include: { profile: true } },
          },
        },
      },
    });

    return res.json({
      need: serializeNeed(need, req.user),
      matches: matches.map((m) => serializeMatch(m, req.user)),
      contributions: isOwnerOrAdmin
        ? need.requests
        : need.requests
            .filter((r) => ['ACCEPTED', 'PICKUP_COORDINATION', 'SCHEDULED', 'COMPLETED'].includes(r.status))
            .map((r) => ({
              id: r.id,
              status: r.status,
              quantityRequested: r.quantityRequested,
              createdAt: r.createdAt,
            })),
    });
  } catch (err) {
    console.error('Get need error:', err);
    return res.status(500).json({ error: 'Unable to load requirement details.' });
  }
});

// Create a need requirement (Verified NGOs & eligible recipient accounts; always starts PENDING_REVIEW)
router.post('/needs', authenticate, async (req, res) => {
  try {
    if (req.user.role === 'NGO') {
      if (!req.user.ngo || req.user.ngo.verificationStatus !== 'VERIFIED') {
        return res.status(403).json({
          error:
            'Only verified NGOs can publish organisation need requests. Your NGO verification is currently pending administrator approval.',
        });
      }
    }

    const parsed = createNeedSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid requirement data.' });
    }
    const data = parsed.data;

    const category = await prisma.category.findUnique({ where: { slug: data.categorySlug } });
    if (!category) {
      return res.status(400).json({ error: 'Invalid category.' });
    }

    if (data.requiredByDate) {
      const reqDate = new Date(data.requiredByDate);
      if (Number.isNaN(reqDate.getTime())) {
        return res.status(400).json({ error: 'Invalid required-by date.' });
      }
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      if (reqDate < todayStart) {
        return res.status(400).json({ error: 'Required-by date cannot be in the past.' });
      }
    }

    const analysis = await analyzeNeedSubmission({
      title: data.title,
      description: data.description,
      categorySlug: data.categorySlug,
      requesterId: req.user.id,
    });

    if (analysis.isDuplicate) {
      return res.status(409).json({
        error: 'Duplicate requirement detected: you already have an active or pending request with this title.',
      });
    }

    const created = await prisma.$transaction(async (tx) => {
      const need = await tx.needRequirement.create({
        data: {
          requesterId: req.user.id,
          ngoId: req.user.ngo?.id || null,
          categoryId: category.id,
          categorySlug: category.slug,
          title: data.title,
          description: data.description,
          quantityRequired: data.quantityRequired,
          unit: data.unit,
          conditionPreference: data.conditionPreference,
          locationCity: data.locationCity,
          locationArea: data.locationArea,
          urgency: data.urgency,
          requiredByDate: data.requiredByDate ? new Date(data.requiredByDate) : null,
          referenceImageUrl: data.referenceImageUrl || null,
          additionalNotes: data.additionalNotes || null,
          status: 'PENDING_REVIEW',
          isDemo: false,
        },
        include: {
          ngo: true,
          requester: { include: { profile: true } },
        },
      });

      const log = await tx.aIExecutionLog.create({
        data: {
          agentName: 'AdminMonitoringAgent',
          tier: 'YELLOW',
          actionType: 'NEED_SUBMISSION_REVIEW',
          userId: req.user.id,
          ngoId: req.user.ngo?.id || null,
          inputSummary: `New requirement: "${need.title}" (${need.quantityRequired} ${need.unit} in ${need.locationCity})`,
          outputJson: JSON.stringify({
            suggestions: analysis.suggestions,
            requiresHumanApproval: true,
          }),
          reasoningSummary:
            'Requirement submitted for human administrator review before public publishing and smart matching.',
          confidence: 0.9,
          status: 'AWAITING_APPROVAL',
        },
      });

      await tx.aIApproval.create({
        data: {
          logId: log.id,
          targetType: 'NEED_VERIFICATION',
          targetId: need.id,
          riskTier: 'YELLOW',
          summary: `Review need requirement "${need.title}" from ${req.user.ngo ? req.user.ngo.name : req.user.name}`,
          status: 'PENDING',
        },
      });

      return need;
    });

    await notifyAdmins({
      type: 'VERIFICATION',
      title: 'New Need Requirement Pending Review',
      message: `${req.user.ngo ? req.user.ngo.name : req.user.name} submitted a need for "${created.title}".`,
      link: '/admin',
    });

    return res.status(201).json({
      need: serializeNeed(created, req.user),
      suggestions: analysis.suggestions,
      message: 'Requirement submitted for human review. It will appear in Smart Matches once approved.',
    });
  } catch (err) {
    console.error('Create need error:', err);
    return res.status(500).json({ error: 'Unable to submit need requirement.' });
  }
});

// Donor pledges/offers an existing listing to fulfil a specific NeedRequirement
router.post('/needs/:id/fulfil', authenticate, async (req, res) => {
  try {
    const schema = z.object({
      listingId: z.string().uuid('Valid listingId is required'),
      quantityOffered: z.coerce.number().int().min(1).max(10000),
      message: z.string().trim().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid donation offer.' });
    }

    const { listingId, quantityOffered, message } = parsed.data;

    const txResult = await prisma.$transaction(async (tx) => {
      const [need, listing] = await Promise.all([
        tx.needRequirement.findUnique({ where: { id: req.params.id }, include: { ngo: true } }),
        tx.donationListing.findUnique({ where: { id: listingId } }),
      ]);

      if (!need) return { error: 'Need requirement not found.', status: 404 };
      if (!listing) return { error: 'Donation listing not found.', status: 404 };

      if (listing.donorId !== req.user.id && req.user.role !== 'ADMIN') {
        return { error: 'You can only offer your own donation listing.', status: 403 };
      }
      if (need.requesterId === req.user.id) {
        return { error: 'You cannot fulfil your own need requirement.', status: 400 };
      }
      if (!['APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'].includes(need.status)) {
        return { error: 'This requirement is not currently active.', status: 400 };
      }
      if (listing.categorySlug !== need.categorySlug) {
        return { error: 'Listing category does not match requirement category.', status: 400 };
      }
      if (!['AVAILABLE', 'PARTIALLY_CLAIMED'].includes(listing.status) || listing.quantityAvailable < quantityOffered) {
        return { error: `Only ${listing.quantityAvailable} ${listing.unit} available on this listing.`, status: 409 };
      }

      const remainingNeed = Math.max(0, need.quantityRequired - need.quantityCommitted);
      if (remainingNeed <= 0) {
        return { error: 'This requirement already has enough committed donations.', status: 409 };
      }

      if (listing.categorySlug === 'food' && listing.expiryDate) {
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        if (new Date(listing.expiryDate) < todayStart) {
          return { error: 'Expired food cannot be offered.', status: 400 };
        }
      }

      const duplicate = await tx.donationRequest.findFirst({
        where: {
          listingId: listing.id,
          needId: need.id,
          status: { in: ['PENDING', 'ACCEPTED', 'PICKUP_COORDINATION', 'SCHEDULED'] },
        },
      });
      if (duplicate) {
        return { error: 'There is already an active offer linking this donation and requirement.', status: 409 };
      }

      const createdRequest = await tx.donationRequest.create({
        data: {
          listingId: listing.id,
          needId: need.id,
          requesterId: need.requesterId,
          ngoId: need.ngoId,
          initiatedBy: 'DONOR',
          quantityRequested: quantityOffered,
          message:
            message ||
            `Offered ${quantityOffered} ${listing.unit} of "${listing.title}" toward "${need.title}".`,
          status: 'PENDING',
        },
        include: {
          listing: { include: { images: true, category: true } },
          need: { include: { ngo: true } },
          requester: { select: { id: true, name: true, role: true } },
          ngo: { select: { id: true, name: true, verificationStatus: true } },
        },
      });

      await tx.smartMatch.updateMany({
        where: { needId: need.id, listingId: listing.id },
        data: { status: 'CONVERTED' },
      });

      return { request: createdRequest, need };
    });

    if (txResult.error) {
      return res.status(txResult.status).json({ error: txResult.error });
    }

    await createNotification({
      userId: txResult.need.requesterId,
      type: 'REQUEST',
      title: 'Donor matched your requirement!',
      message: `${req.user.name} offered ${quantityOffered} units toward "${txResult.need.title}". Review and accept to reserve.`,
      link: `/requests/${txResult.request.id}`,
    });

    return res.status(201).json({ request: txResult.request });
  } catch (err) {
    console.error('Fulfil need error:', err);
    return res.status(500).json({ error: 'Unable to submit donation offer.' });
  }
});

// Smart Matches discovery endpoint
router.get('/matches', optionalAuth, async (req, res) => {
  try {
    const { mode = 'all', category = '', city = '', urgency = '', minScore = '0' } = req.query;

    const where = {
      status: { in: ['SUGGESTED', 'CONVERTED'] },
      score: { gte: parseInt(String(minScore), 10) || 0 },
    };

    if (mode === 'donor') {
      if (!req.user) {
        return res.status(401).json({ error: 'Sign in to view matches for your donations.' });
      }
      where.listing = { donorId: req.user.id };
    } else if (mode === 'ngo') {
      if (!req.user) {
        return res.status(401).json({ error: 'Sign in to view matches for your NGO requirements.' });
      }
      where.need = { requesterId: req.user.id };
    }

    if (category) {
      where.need = { ...(where.need || {}), categorySlug: String(category) };
    }
    if (urgency) {
      where.need = { ...(where.need || {}), urgency: String(urgency) };
    }
    if (city && String(city).trim()) {
      where.need = { ...(where.need || {}), locationCity: { contains: String(city).trim() } };
    }

    const matches = await prisma.smartMatch.findMany({
      where,
      orderBy: [{ score: 'desc' }, { updatedAt: 'desc' }],
      take: 40,
      include: {
        need: {
          include: {
            ngo: true,
            requester: { include: { profile: true } },
          },
        },
        listing: {
          include: {
            category: true,
            images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
            donor: { include: { profile: true } },
          },
        },
      },
    });

    return res.json({
      matches: matches.map((m) => serializeMatch(m, req.user)),
    });
  } catch (err) {
    console.error('Get smart matches error:', err);
    return res.status(500).json({ error: 'Unable to fetch smart matches.' });
  }
});

// Run matching sweep on demand
router.post('/matches/sweep', authenticate, async (req, res) => {
  try {
    const result = await runFullNeedMatchingSweep({ userId: req.user.id, useLLM: true });
    return res.json(result);
  } catch (err) {
    console.error('Match sweep error:', err);
    return res.status(500).json({ error: 'Unable to refresh smart matches.' });
  }
});

// Feedback on a match (HELPFUL / NOT_RELEVANT)
router.post('/matches/:id/feedback', authenticate, async (req, res) => {
  try {
    const schema = z.object({
      feedback: z.enum(['HELPFUL', 'NOT_RELEVANT']),
      notes: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Feedback must be HELPFUL or NOT_RELEVANT.' });
    }

    const match = await prisma.smartMatch.findUnique({
      where: { id: req.params.id },
      include: { need: true, listing: true },
    });
    if (!match) {
      return res.status(404).json({ error: 'Match record not found.' });
    }

    const isInvolved =
      match.need.requesterId === req.user.id ||
      match.listing.donorId === req.user.id ||
      req.user.role === 'ADMIN';
    if (!isInvolved) {
      return res.status(403).json({ error: 'Only the donor, requirement owner, or admin can submit feedback on this match.' });
    }

    const updated = await prisma.smartMatch.update({
      where: { id: match.id },
      data: {
        feedback: parsed.data.feedback,
        feedbackNotes: parsed.data.notes || null,
        feedbackById: req.user.id,
        ...(parsed.data.feedback === 'NOT_RELEVANT' &&
        (match.need.requesterId === req.user.id || match.listing.donorId === req.user.id)
          ? { status: 'DISMISSED' }
          : {}),
      },
      include: {
        need: { include: { ngo: true } },
        listing: { include: { category: true, images: true, donor: { include: { profile: true } } } },
      },
    });

    return res.json({ match: serializeMatch(updated, req.user) });
  } catch (err) {
    console.error('Match feedback error:', err);
    return res.status(500).json({ error: 'Unable to record match feedback.' });
  }
});

export default router;
