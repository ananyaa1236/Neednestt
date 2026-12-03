import express from 'express';
import { z } from 'zod';
import prisma from '../utils/prisma.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { uploadDocuments, withValidatedDocuments, cleanupFiles, collectUploadedFiles } from '../middleware/upload.js';
import { serializeBeneficiaryRequest, serializeListing } from '../utils/serialize.js';
import { createNotification, notifyAdmins } from '../utils/notify.js';
import { resolveCoordinates, haversineDistanceKm } from '../utils/geo.js';

const router = express.Router();

const BENEFICIARY_CATEGORIES = [
  'food',
  'clothing',
  'medical',
  'financial',
  'books',
  'winter',
  'pet-food',
  'emergency',
  'shelter',
];

const createBeneficiarySchema = z.object({
  categorySlug: z.enum(BENEFICIARY_CATEGORIES),
  title: z.string().trim().min(3, 'Required item is required').max(160),
  quantity: z.coerce.number().int().min(1).max(1000).default(1),
  unit: z.string().trim().min(1).max(40).default('items'),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(2500),
  locationCity: z.string().trim().min(2, 'City is required').max(100),
  locationArea: z.string().trim().min(2, 'Locality is required').max(150),
  latitude: z.coerce.number().optional().nullable(),
  longitude: z.coerce.number().optional().nullable(),
  urgency: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
});

function handleDocUpload(req, res, next) {
  if (req.is('multipart/form-data')) {
    withValidatedDocuments(
      uploadDocuments.fields([
        { name: 'document', maxCount: 1 },
        { name: 'image', maxCount: 1 },
      ])
    )(req, res, next);
  } else {
    next();
  }
}

router.post('/requests', authenticate, handleDocUpload, async (req, res) => {
  try {
    const parsed = createBeneficiarySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid assistance request.' });
    }
    const data = parsed.data;

    // AI Duplicate Beneficiary Request Detection (advisory + blocks exact duplicate)
    const existing = await prisma.beneficiaryRequest.findMany({
      where: {
        beneficiaryId: req.user.id,
        status: { in: ['PENDING_VERIFICATION', 'VERIFIED', 'APPROVED', 'NGO_ASSIGNED', 'IN_PROGRESS'] },
      },
      select: { id: true, title: true, categorySlug: true },
    });

    const normTitle = data.title.trim().toLowerCase();
    const duplicate = existing.find(
      (r) => r.title.trim().toLowerCase() === normTitle && r.categorySlug === data.categorySlug
    );
    if (duplicate) {
      cleanupFiles(collectUploadedFiles(req));
      return res.status(409).json({
        error: 'Duplicate request detected: you already have an active assistance request with this item name.',
      });
    }

    const docFile = req.files?.document?.[0];
    const imgFile = req.files?.image?.[0];
    const coords = resolveCoordinates(data.locationCity, data.latitude, data.longitude);

    const created = await prisma.$transaction(async (tx) => {
      const requestRow = await tx.beneficiaryRequest.create({
        data: {
          beneficiaryId: req.user.id,
          categorySlug: data.categorySlug,
          title: data.title,
          quantity: data.quantity,
          unit: data.unit,
          description: data.description,
          locationCity: data.locationCity,
          locationArea: data.locationArea,
          latitude: coords?.lat ?? null,
          longitude: coords?.lng ?? null,
          urgency: data.urgency,
          supportingDocUrl: docFile ? `/api/files/documents/${docFile.filename}` : null,
          imageUrl: imgFile ? `/api/files/documents/${imgFile.filename}` : null,
          status: 'PENDING_VERIFICATION',
          isDemo: false,
        },
        include: {
          beneficiary: { include: { profile: true } },
          assignedNgo: true,
        },
      });

      const log = await tx.aIExecutionLog.create({
        data: {
          agentName: 'AdminMonitoringAgent',
          tier: 'RED',
          actionType: 'BENEFICIARY_REQUEST_DUPLICATE_CHECK',
          userId: req.user.id,
          inputSummary: `Beneficiary request: "${requestRow.title}" (${requestRow.categorySlug})`,
          outputJson: JSON.stringify({
            duplicateDetected: false,
            requiresHumanReview: true,
          }),
          reasoningSummary:
            'AI checked for duplicate beneficiary requests; human administrator must verify eligibility and approve.',
          confidence: 0.9,
          status: 'AWAITING_APPROVAL',
        },
      });

      await tx.aIApproval.create({
        data: {
          logId: log.id,
          targetType: 'BENEFICIARY_VERIFICATION',
          targetId: requestRow.id,
          riskTier: 'RED',
          summary: `Verify beneficiary request "${requestRow.title}" (${requestRow.categorySlug})`,
          status: 'PENDING',
        },
      });

      return requestRow;
    });

    await notifyAdmins({
      type: 'VERIFICATION',
      title: 'New Beneficiary Assistance Request',
      message: `A beneficiary submitted a ${data.urgency} request for "${created.title}" in ${created.locationCity}.`,
      link: '/admin',
    });

    return res.status(201).json({
      request: serializeBeneficiaryRequest(created, req.user),
      message: 'Assistance request submitted and marked Pending Verification for human review.',
    });
  } catch (err) {
    console.error('Create beneficiary request error:', err);
    return res.status(500).json({ error: 'Unable to submit assistance request.' });
  }
});

router.get('/requests', authenticate, async (req, res) => {
  try {
    let where = {};
    if (req.user.role === 'ADMIN') {
      where = {};
    } else if (req.user.role === 'NGO') {
      if (req.user.ngo?.verificationStatus !== 'VERIFIED') {
        return res.status(403).json({ error: 'Only verified NGOs can view beneficiary assistance requests.' });
      }
      where = {
        OR: [
          { assignedNgoId: req.user.ngo.id },
          { status: { in: ['APPROVED', 'VERIFIED'] } },
        ],
      };
    } else {
      where = { beneficiaryId: req.user.id };
    }

    const rows = await prisma.beneficiaryRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        beneficiary: { include: { profile: true } },
        assignedNgo: true,
      },
    });

    return res.json({
      requests: rows.map((r) => serializeBeneficiaryRequest(r, req.user)),
    });
  } catch (err) {
    console.error('List beneficiary requests error:', err);
    return res.status(500).json({ error: 'Unable to load beneficiary requests.' });
  }
});

// Verified NGO accepts or advances an approved beneficiary request
router.post('/requests/:id/ngo-accept', authenticate, requireRole('NGO', 'ADMIN'), async (req, res) => {
  try {
    const ngo = req.user.ngo;
    if (req.user.role === 'NGO' && (!ngo || ngo.verificationStatus !== 'VERIFIED')) {
      return res.status(403).json({ error: 'Only verified NGOs can accept beneficiary requests.' });
    }

    const row = await prisma.beneficiaryRequest.findUnique({ where: { id: req.params.id } });
    if (!row) return res.status(404).json({ error: 'Beneficiary request not found.' });

    const nextStatus = req.body.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'NGO_ASSIGNED';

    if (row.assignedNgoId && req.user.role !== 'ADMIN' && row.assignedNgoId !== ngo?.id) {
      return res.status(409).json({ error: 'This beneficiary request is already assigned to another NGO.' });
    }
    if (nextStatus === 'IN_PROGRESS' && req.user.role !== 'ADMIN' && row.assignedNgoId !== ngo?.id) {
      return res.status(403).json({ error: 'Only the assigned NGO can move this request to IN_PROGRESS.' });
    }
    if (nextStatus === 'NGO_ASSIGNED' && !['VERIFIED', 'APPROVED'].includes(row.status)) {
      return res.status(400).json({ error: 'Request must be verified/approved before NGO assignment.' });
    }

    const updated = await prisma.beneficiaryRequest.update({
      where: { id: row.id },
      data: {
        status: nextStatus,
        ...(ngo ? { assignedNgoId: ngo.id } : {}),
      },
      include: {
        beneficiary: { include: { profile: true } },
        assignedNgo: true,
      },
    });

    await createNotification({
      userId: row.beneficiaryId,
      type: 'STATUS',
      title: nextStatus === 'IN_PROGRESS' ? 'Assistance In Progress' : 'Verified NGO Assigned',
      message: `${ngo?.name || 'An NGO'} updated your request "${row.title}" to ${nextStatus.replace('_', ' ')}.`,
      link: '/beneficiary/dashboard',
    });

    return res.json({ request: serializeBeneficiaryRequest(updated, req.user) });
  } catch (err) {
    console.error('NGO accept beneficiary error:', err);
    return res.status(500).json({ error: 'Unable to update beneficiary request.' });
  }
});

// Beneficiary confirms receipt and submits feedback
router.patch('/requests/:id/confirm', authenticate, async (req, res) => {
  try {
    const parsed = z
      .object({
        feedback: z.string().trim().max(1000).optional(),
        rating: z.coerce.number().int().min(1).max(5).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid confirmation feedback.' });
    }

    const row = await prisma.beneficiaryRequest.findUnique({
      where: { id: req.params.id },
      include: { assignedNgo: true },
    });
    if (!row) return res.status(404).json({ error: 'Beneficiary request not found.' });
    if (row.beneficiaryId !== req.user.id && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Only the requesting beneficiary can confirm receipt.' });
    }
    if (!['NGO_ASSIGNED', 'IN_PROGRESS', 'APPROVED', 'VERIFIED'].includes(row.status)) {
      return res.status(400).json({ error: 'Request is not in a confirmable stage.' });
    }

    const updated = await prisma.beneficiaryRequest.update({
      where: { id: row.id },
      data: {
        status: 'FULFILLED',
        beneficiaryConfirmedAt: new Date(),
        beneficiaryFeedback: parsed.data.feedback || 'Assistance received safely.',
        rating: parsed.data.rating || 5,
      },
      include: {
        beneficiary: { include: { profile: true } },
        assignedNgo: true,
      },
    });

    if (row.assignedNgo?.userId) {
      await createNotification({
        userId: row.assignedNgo.userId,
        type: 'STATUS',
        title: 'Beneficiary Confirmed Delivery',
        message: `Receipt confirmed for "${row.title}".`,
        link: '/ngo/dashboard',
      });
    }

    return res.json({ request: serializeBeneficiaryRequest(updated, req.user) });
  } catch (err) {
    console.error('Confirm beneficiary receipt error:', err);
    return res.status(500).json({ error: 'Unable to confirm receipt.' });
  }
});

router.get('/dashboard', authenticate, async (req, res) => {
  try {
    const [requests, availableListings, verifiedNgos, notifications] = await Promise.all([
      prisma.beneficiaryRequest.findMany({
        where: { beneficiaryId: req.user.id },
        orderBy: { createdAt: 'desc' },
        include: {
          beneficiary: { include: { profile: true } },
          assignedNgo: true,
        },
      }),
      prisma.donationListing.findMany({
        where: { status: { in: ['AVAILABLE', 'PARTIALLY_CLAIMED'] }, quantityAvailable: { gt: 0 } },
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: {
          category: true,
          images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
          donor: { include: { profile: true } },
        },
      }),
      prisma.nGO.findMany({
        where: { verificationStatus: 'VERIFIED' },
        take: 10,
      }),
      prisma.notification.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
    ]);

    const userCity = req.user.profile?.city || '';
    const refCoords = resolveCoordinates(userCity);
    const matchingDonations = availableListings
      .map((l) => {
        const lCoords = resolveCoordinates(l.locationCity, l.latitude, l.longitude);
        const distanceKm =
          refCoords && lCoords ? haversineDistanceKm(refCoords.lat, refCoords.lng, lCoords.lat, lCoords.lng) : null;
        return { ...serializeListing(l, req.user), distanceKm };
      })
      .slice(0, 8);

    return res.json({
      stats: {
        totalRequests: requests.length,
        pendingCount: requests.filter((r) => r.status === 'PENDING_VERIFICATION').length,
        activeCount: requests.filter((r) => ['VERIFIED', 'APPROVED', 'NGO_ASSIGNED', 'IN_PROGRESS'].includes(r.status)).length,
        fulfilledCount: requests.filter((r) => r.status === 'FULFILLED').length,
      },
      requests: requests.map((r) => serializeBeneficiaryRequest(r, req.user)),
      matchingDonations,
      nearbyVerifiedNgos: verifiedNgos.map((n) => ({
        id: n.id,
        name: n.name,
        city: n.city,
        isVerified: true,
      })),
      notifications,
    });
  } catch (err) {
    console.error('Beneficiary dashboard error:', err);
    return res.status(500).json({ error: 'Unable to load beneficiary dashboard.' });
  }
});

export default router;
