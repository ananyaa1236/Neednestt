import express from 'express';
import { z } from 'zod';
import prisma from '../utils/prisma.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { createNotification, notifyAdmins } from '../utils/notify.js';

const router = express.Router();

router.post('/', authenticate, async (req, res) => {
  try {
    const parsed = z
      .object({
        againstType: z.enum(['LISTING', 'NGO', 'USER', 'PAYMENT', 'OTHER']).default('OTHER'),
        targetId: z.string().max(120).optional().nullable(),
        subject: z.string().trim().min(3).max(160),
        description: z.string().trim().min(10).max(2000),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid complaint.' });
    }

    const complaint = await prisma.complaint.create({
      data: {
        userId: req.user.id,
        againstType: parsed.data.againstType,
        targetId: parsed.data.targetId || null,
        subject: parsed.data.subject,
        description: parsed.data.description,
      },
    });

    await notifyAdmins({
      type: 'SYSTEM',
      title: `New Complaint: ${complaint.subject}`,
      message: `${req.user.name} submitted a complaint (${complaint.againstType}).`,
      link: '/admin',
    });

    return res.status(201).json({ complaint });
  } catch (err) {
    console.error('Create complaint error:', err);
    return res.status(500).json({ error: 'Unable to submit complaint.' });
  }
});

router.get('/my', authenticate, async (req, res) => {
  try {
    const complaints = await prisma.complaint.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ complaints });
  } catch (err) {
    console.error('My complaints error:', err);
    return res.status(500).json({ error: 'Unable to load complaints.' });
  }
});

router.get('/admin', authenticate, requireRole('ADMIN'), async (_req, res) => {
  try {
    const complaints = await prisma.complaint.findMany({
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { id: true, name: true, email: true, role: true } } },
    });
    return res.json({ complaints });
  } catch (err) {
    console.error('Admin complaints error:', err);
    return res.status(500).json({ error: 'Unable to load complaints.' });
  }
});

router.patch('/:id', authenticate, requireRole('ADMIN'), async (req, res) => {
  try {
    const parsed = z
      .object({
        status: z.enum(['IN_REVIEW', 'RESOLVED', 'DISMISSED']),
        adminNotes: z.string().trim().max(500).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid complaint status.' });
    }

    const updated = await prisma.complaint.update({
      where: { id: req.params.id },
      data: {
        status: parsed.data.status,
        adminNotes: parsed.data.adminNotes || null,
        resolvedById: req.user.id,
        resolvedAt: new Date(),
      },
    });

    if (updated.userId) {
      await createNotification({
        userId: updated.userId,
        type: 'SYSTEM',
        title: `Complaint Update: ${updated.status}`,
        message: `Your complaint "${updated.subject}" was updated to ${updated.status}.`,
        link: '/support',
      });
    }

    return res.json({ complaint: updated });
  } catch (err) {
    console.error('Update complaint error:', err);
    return res.status(400).json({ error: 'Unable to update complaint.' });
  }
});

export default router;
