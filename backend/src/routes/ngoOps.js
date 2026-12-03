import express from 'express';
import { z } from 'zod';
import prisma from '../utils/prisma.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { uploadDocuments, uploadImages, withValidatedDocuments, withValidatedImages } from '../middleware/upload.js';
import { createNotification, notifyAdmins } from '../utils/notify.js';

const router = express.Router();
router.use(authenticate, requireRole('NGO', 'ADMIN'));

async function getUserNgo(req) {
  return prisma.nGO.findUnique({ where: { userId: req.user.id } });
}

// Upload NGO verification registration certificate / document
router.post('/documents', withValidatedDocuments(uploadDocuments.single('document')), async (req, res) => {
  try {
    const ngo = await getUserNgo(req);
    if (!ngo) return res.status(404).json({ error: 'No NGO profile linked to this account.' });

    const parsed = z
      .object({
        documentType: z.string().trim().min(2).max(120),
        documentRef: z.string().trim().min(2).max(160),
        notes: z.string().trim().max(400).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document metadata.' });
    }

    const docUrl = req.file ? `/api/files/documents/${req.file.filename}` : null;
    const verification = await prisma.nGOVerification.create({
      data: {
        ngoId: ngo.id,
        documentType: parsed.data.documentType,
        documentRef: parsed.data.documentRef,
        documentUrl: docUrl,
        notes: parsed.data.notes || null,
        status: 'PENDING',
      },
    });

    await notifyAdmins({
      type: 'VERIFICATION',
      title: 'NGO Uploaded Verification Certificate',
      message: `${ngo.name} uploaded ${parsed.data.documentType} (${parsed.data.documentRef}).`,
      link: '/admin',
    });

    return res.status(201).json({ verification });
  } catch (err) {
    console.error('Upload NGO document error:', err);
    return res.status(500).json({ error: 'Unable to upload verification document.' });
  }
});

// Volunteers CRUD
router.get('/volunteers', async (req, res) => {
  try {
    const ngo = await getUserNgo(req);
    if (!ngo) return res.status(404).json({ error: 'No NGO profile linked.' });
    const volunteers = await prisma.volunteer.findMany({
      where: { ngoId: ngo.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ volunteers });
  } catch (err) {
    console.error('List volunteers error:', err);
    return res.status(500).json({ error: 'Unable to load volunteers.' });
  }
});

router.post('/volunteers', async (req, res) => {
  try {
    const ngo = await getUserNgo(req);
    if (!ngo) return res.status(404).json({ error: 'No NGO profile linked.' });

    const parsed = z
      .object({
        name: z.string().trim().min(2).max(120),
        phone: z.string().trim().min(5).max(40),
        email: z.string().trim().email().optional().or(z.literal('')),
        area: z.string().trim().max(120).optional(),
        vehicleType: z.string().trim().max(80).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid volunteer details.' });
    }

    const volunteer = await prisma.volunteer.create({
      data: {
        ngoId: ngo.id,
        name: parsed.data.name,
        phone: parsed.data.phone,
        email: parsed.data.email || null,
        area: parsed.data.area || null,
        vehicleType: parsed.data.vehicleType || null,
      },
    });

    return res.status(201).json({ volunteer });
  } catch (err) {
    console.error('Create volunteer error:', err);
    return res.status(500).json({ error: 'Unable to add volunteer.' });
  }
});

router.patch('/volunteers/:id', async (req, res) => {
  try {
    const ngo = await getUserNgo(req);
    if (!ngo) return res.status(404).json({ error: 'No NGO profile linked.' });
    const existing = await prisma.volunteer.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.ngoId !== ngo.id) {
      return res.status(404).json({ error: 'Volunteer not found.' });
    }
    const isAvailable = Boolean(req.body.isAvailable);
    const updated = await prisma.volunteer.update({
      where: { id: existing.id },
      data: { isAvailable },
    });
    return res.json({ volunteer: updated });
  } catch (err) {
    console.error('Update volunteer error:', err);
    return res.status(500).json({ error: 'Unable to update volunteer.' });
  }
});

router.delete('/volunteers/:id', async (req, res) => {
  try {
    const ngo = await getUserNgo(req);
    if (!ngo) return res.status(404).json({ error: 'No NGO profile linked.' });
    const existing = await prisma.volunteer.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.ngoId !== ngo.id) {
      return res.status(404).json({ error: 'Volunteer not found.' });
    }
    await prisma.volunteer.delete({ where: { id: existing.id } });
    return res.json({ message: 'Volunteer removed.' });
  } catch (err) {
    console.error('Delete volunteer error:', err);
    return res.status(500).json({ error: 'Unable to delete volunteer.' });
  }
});

// Distribution & Delivery Proof Upload
router.post('/distributions', (req, res, next) => {
  if (req.is('multipart/form-data')) {
    withValidatedImages(uploadImages.single('proof'))(req, res, next);
  } else {
    next();
  }
}, async (req, res) => {
  try {
    const ngo = await getUserNgo(req);
    if (!ngo) return res.status(404).json({ error: 'No NGO profile linked.' });
    if (ngo.verificationStatus !== 'VERIFIED' && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Only verified NGOs can record distributions.' });
    }

    const parsed = z
      .object({
        listingId: z.string().uuid().optional().nullable(),
        requestId: z.string().uuid().optional().nullable(),
        beneficiaryRequestId: z.string().uuid().optional().nullable(),
        volunteerId: z.string().uuid().optional().nullable(),
        mealsServed: z.coerce.number().int().min(0).max(100000).default(0),
        beneficiariesHelped: z.coerce.number().int().min(1).max(100000).default(1),
        quantityDistributed: z.coerce.number().int().min(1).max(100000).default(1),
        notes: z.string().trim().max(800).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid distribution payload.' });
    }
    const data = parsed.data;
    const proofImageUrl = req.file ? `/uploads/${req.file.filename}` : null;

    if (data.volunteerId) {
      const vol = await prisma.volunteer.findUnique({ where: { id: data.volunteerId } });
      if (!vol || (vol.ngoId !== ngo.id && req.user.role !== 'ADMIN')) {
        return res.status(403).json({ error: 'Selected volunteer does not belong to your organisation.' });
      }
    }
    if (data.requestId) {
      const reqCheck = await prisma.donationRequest.findUnique({ where: { id: data.requestId } });
      if (!reqCheck || (reqCheck.ngoId !== ngo.id && reqCheck.requesterId !== req.user.id && req.user.role !== 'ADMIN')) {
        return res.status(403).json({ error: 'Not authorized to record distribution for this request.' });
      }
    }
    if (data.beneficiaryRequestId) {
      const benCheck = await prisma.beneficiaryRequest.findUnique({ where: { id: data.beneficiaryRequestId } });
      if (!benCheck) {
        return res.status(404).json({ error: 'Beneficiary request not found.' });
      }
      if (benCheck.assignedNgoId && benCheck.assignedNgoId !== ngo.id && req.user.role !== 'ADMIN') {
        return res.status(403).json({ error: 'Beneficiary request is assigned to another organisation.' });
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const record = await tx.distributionRecord.create({
        data: {
          ngoId: ngo.id,
          listingId: data.listingId || null,
          requestId: data.requestId || null,
          beneficiaryRequestId: data.beneficiaryRequestId || null,
          volunteerId: data.volunteerId || null,
          mealsServed: data.mealsServed,
          beneficiariesHelped: data.beneficiariesHelped,
          quantityDistributed: data.quantityDistributed,
          proofImageUrl,
          notes: data.notes || null,
        },
        include: {
          listing: true,
          volunteer: true,
          beneficiaryRequest: true,
        },
      });

      let notifyDonorId = null;
      let notifyBeneficiaryId = null;

      if (data.requestId) {
        const reqRow = await tx.donationRequest.findUnique({
          where: { id: data.requestId },
          include: { listing: true },
        });
        if (reqRow && reqRow.status !== 'COMPLETED') {
          notifyDonorId = reqRow.listing.donorId;
          await tx.donationRequest.update({
            where: { id: reqRow.id },
            data: { status: 'COMPLETED' },
          });
          if (reqRow.needId) {
            const need = await tx.needRequirement.findUnique({ where: { id: reqRow.needId } });
            if (need) {
              const newFulfilled = (need.quantityFulfilled || 0) + reqRow.quantityRequested;
              await tx.needRequirement.update({
                where: { id: need.id },
                data: {
                  quantityFulfilled: newFulfilled,
                  status: newFulfilled >= need.quantityRequired ? 'FULFILLED' : 'PARTIALLY_FULFILLED',
                },
              });
            }
          }
        }
      }

      if (data.beneficiaryRequestId) {
        const ben = await tx.beneficiaryRequest.findUnique({ where: { id: data.beneficiaryRequestId } });
        if (ben) {
          notifyBeneficiaryId = ben.beneficiaryId;
          await tx.beneficiaryRequest.update({
            where: { id: ben.id },
            data: { status: 'IN_PROGRESS', assignedNgoId: ngo.id },
          });
        }
      }

      return { record, notifyDonorId, notifyBeneficiaryId };
    });

    if (result.notifyDonorId) {
      await createNotification({
        userId: result.notifyDonorId,
        type: 'STATUS',
        title: 'Donation Delivered & Proof Uploaded',
        message: `${ngo.name} recorded community distribution (${data.beneficiariesHelped} people helped).`,
        link: '/dashboard',
      });
    }
    if (result.notifyBeneficiaryId) {
      await createNotification({
        userId: result.notifyBeneficiaryId,
        type: 'STATUS',
        title: 'Aid Delivered — Confirm Receipt',
        message: `${ngo.name} logged delivery for your request. Please confirm receipt in your dashboard.`,
        link: '/beneficiary/dashboard',
      });
    }

    return res.status(201).json({ distribution: result.record });
  } catch (err) {
    console.error('Create distribution error:', err);
    return res.status(500).json({ error: 'Unable to record distribution.' });
  }
});

// NGO monthly analytics & distributions list
router.get('/analytics', async (req, res) => {
  try {
    const ngo = await getUserNgo(req);
    if (!ngo) return res.status(404).json({ error: 'No NGO profile linked.' });

    const [distributions, volunteers, beneficiaryAssigned] = await Promise.all([
      prisma.distributionRecord.findMany({
        where: { ngoId: ngo.id },
        orderBy: { distributedAt: 'desc' },
        include: {
          listing: { select: { id: true, title: true, categorySlug: true } },
          volunteer: { select: { id: true, name: true } },
          beneficiaryRequest: { select: { id: true, title: true, beneficiaryFeedback: true, rating: true } },
        },
      }),
      prisma.volunteer.findMany({ where: { ngoId: ngo.id } }),
      prisma.beneficiaryRequest.findMany({
        where: { assignedNgoId: ngo.id },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const totalMealsServed = distributions.reduce((s, d) => s + (d.mealsServed || 0), 0);
    const totalBeneficiariesHelped = distributions.reduce((s, d) => s + (d.beneficiariesHelped || 0), 0);

    // Group by YYYY-MM
    const monthlyMap = {};
    for (const d of distributions) {
      const key = new Date(d.distributedAt).toISOString().slice(0, 7);
      if (!monthlyMap[key]) {
        monthlyMap[key] = { month: key, distributions: 0, mealsServed: 0, beneficiariesHelped: 0 };
      }
      monthlyMap[key].distributions += 1;
      monthlyMap[key].mealsServed += d.mealsServed || 0;
      monthlyMap[key].beneficiariesHelped += d.beneficiariesHelped || 0;
    }

    return res.json({
      totals: {
        distributionsCount: distributions.length,
        totalMealsServed,
        totalBeneficiariesHelped,
        volunteersCount: volunteers.length,
        assignedBeneficiariesCount: beneficiaryAssigned.length,
      },
      monthly: Object.values(monthlyMap).sort((a, b) => a.month.localeCompare(b.month)),
      distributions,
    });
  } catch (err) {
    console.error('NGO analytics error:', err);
    return res.status(500).json({ error: 'Unable to load NGO analytics.' });
  }
});

export default router;
