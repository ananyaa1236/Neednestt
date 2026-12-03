import express from 'express';
import path from 'path';
import fs from 'fs';
import prisma from '../utils/prisma.js';
import { authenticate } from '../middleware/auth.js';
import { PRIVATE_DOCS_DIR } from '../middleware/upload.js';

const router = express.Router();

const SAFE_FILENAME_RE = /^[a-f0-9-]{36}\.(pdf|jpg|jpeg|png|webp)$/i;

router.get('/documents/:filename', authenticate, async (req, res) => {
  try {
    const filename = path.basename(String(req.params.filename || ''));
    if (!SAFE_FILENAME_RE.test(filename)) {
      return res.status(400).json({ error: 'Invalid document filename.' });
    }

    const resolvedPath = path.resolve(PRIVATE_DOCS_DIR, filename);
    if (!resolvedPath.startsWith(PRIVATE_DOCS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const docPath = `/api/files/documents/${filename}`;
    const legacyPath = `/uploads/${filename}`;

    let authorized = req.user.role === 'ADMIN';

    if (!authorized) {
      const [ngoVer, benReq] = await Promise.all([
        prisma.nGOVerification.findFirst({
          where: { documentUrl: { in: [docPath, legacyPath] } },
          include: { ngo: { select: { userId: true } } },
        }),
        prisma.beneficiaryRequest.findFirst({
          where: {
            OR: [
              { supportingDocUrl: { in: [docPath, legacyPath] } },
              { imageUrl: { in: [docPath, legacyPath] } },
            ],
          },
          select: { beneficiaryId: true, assignedNgoId: true },
        }),
      ]);

      if (ngoVer && ngoVer.ngo?.userId === req.user.id) {
        authorized = true;
      }
      if (benReq) {
        if (benReq.beneficiaryId === req.user.id) {
          authorized = true;
        }
        if (req.user.ngo && benReq.assignedNgoId && req.user.ngo.id === benReq.assignedNgoId) {
          authorized = true;
        }
      }
    }

    if (!authorized) {
      return res.status(403).json({ error: 'Not authorized to access this protected document.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    return res.sendFile(resolvedPath);
  } catch (err) {
    console.error('Protected file access error:', err);
    return res.status(500).json({ error: 'Unable to retrieve document.' });
  }
});

export default router;
