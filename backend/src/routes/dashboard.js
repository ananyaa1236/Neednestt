import express from 'express';
import prisma from '../utils/prisma.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { serializeListing, serializeNGO, serializeNeed, serializeMatch, safeJsonParse } from '../utils/serialize.js';
import { computeSmartMatches } from '../services/ai/agents.js';

const router = express.Router();

router.get('/user', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;

    const [
      myListings,
      incomingRequests,
      outgoingRequests,
      savedRows,
      notifications,
      donorNeedMatches,
      activeNeeds,
      myNeeds,
      payments,
      upiDonations,
    ] = await Promise.all([
      prisma.donationListing.findMany({
        where: { donorId: userId, status: { not: 'REMOVED' } },
        orderBy: { createdAt: 'desc' },
        include: {
          category: true,
          images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
          donor: { include: { profile: true } },
          _count: { select: { requests: true } },
        },
      }),
      prisma.donationRequest.findMany({
        where: {
          OR: [
            { listing: { donorId: userId }, initiatedBy: 'REQUESTER' },
            { requesterId: userId, initiatedBy: 'DONOR' },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        include: {
          listing: { include: { images: true, category: true } },
          requester: { select: { id: true, name: true, role: true } },
          ngo: { select: { id: true, name: true, verificationStatus: true } },
          need: { select: { id: true, title: true, unit: true, urgency: true } },
          pickup: true,
        },
      }),
      prisma.donationRequest.findMany({
        where: {
          OR: [
            { requesterId: userId, initiatedBy: 'REQUESTER' },
            { listing: { donorId: userId }, initiatedBy: 'DONOR' },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        include: {
          listing: { include: { images: true, category: true, donor: { select: { id: true, name: true } } } },
          need: { select: { id: true, title: true, unit: true, urgency: true } },
          pickup: true,
        },
      }),
      prisma.savedListing.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        include: {
          listing: {
            include: {
              category: true,
              images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
              donor: { include: { profile: true } },
            },
          },
        },
      }),
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      prisma.smartMatch.findMany({
        where: {
          status: 'SUGGESTED',
          listing: { donorId: userId, status: { in: ['AVAILABLE', 'PARTIALLY_CLAIMED'] } },
          need: { status: { in: ['APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'] } },
        },
        orderBy: { score: 'desc' },
        take: 12,
        include: {
          need: { include: { ngo: true, requester: { include: { profile: true } } } },
          listing: { include: { category: true, images: true, donor: { include: { profile: true } } } },
        },
      }),
      prisma.needRequirement.findMany({
        where: {
          status: { in: ['APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'] },
          requesterId: { not: userId },
        },
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: { ngo: true, requester: { include: { profile: true } } },
      }),
      prisma.needRequirement.findMany({
        where: { requesterId: userId },
        orderBy: { createdAt: 'desc' },
        include: { ngo: true },
      }),
      prisma.paymentTransaction.findMany({
        where: { donorId: userId },
        orderBy: { createdAt: 'desc' },
        include: { ngo: { select: { id: true, name: true } } },
      }),
      prisma.uPIDonation.findMany({
        where: { donorId: userId },
        orderBy: { createdAt: 'desc' },
        include: { verifiedBy: { select: { id: true, name: true } } },
      }),
    ]);

    const savedSet = new Set(savedRows.map((s) => s.listingId));
    const completedDonations = myListings.filter((l) => l.status === 'COMPLETED');
    const completedHandovers = incomingRequests.filter((r) => r.status === 'COMPLETED');
    const totalItemsShared = completedHandovers.reduce((sum, r) => sum + r.quantityRequested, 0);

    return res.json({
      stats: {
        totalListings: myListings.length,
        activeListings: myListings.filter((l) => ['AVAILABLE', 'PARTIALLY_CLAIMED'].includes(l.status)).length,
        incomingPending: incomingRequests.filter((r) => r.status === 'PENDING').length,
        outgoingActive: outgoingRequests.filter((r) =>
          ['PENDING', 'ACCEPTED', 'PICKUP_COORDINATION', 'SCHEDULED'].includes(r.status)
        ).length,
        completedCount: completedDonations.length + completedHandovers.length,
        savedCount: savedRows.length,
        totalItemsShared,
      },
      myListings: myListings.map((l) => serializeListing(l, req.user, savedSet)),
      incomingRequests,
      outgoingRequests,
      savedListings: savedRows
        .filter((s) => s.listing && s.listing.status !== 'REMOVED')
        .map((s) => serializeListing(s.listing, req.user, savedSet)),
      notifications,
      matchedNeedsForMyListings: donorNeedMatches.map((m) => serializeMatch(m, req.user)),
      activeRequirements: activeNeeds.map((n) => serializeNeed(n, req.user)),
      myNeeds: myNeeds.map((n) => serializeNeed(n, req.user)),
      payments,
      upiDonations,
    });
  } catch (err) {
    console.error('User dashboard error:', err);
    return res.status(500).json({ error: 'Unable to load user dashboard.' });
  }
});

router.get('/ngo', authenticate, requireRole('NGO', 'ADMIN'), async (req, res) => {
  try {
    const ngo = await prisma.nGO.findUnique({
      where: { userId: req.user.id },
      include: { verifications: { orderBy: { createdAt: 'desc' } } },
    });

    if (!ngo) {
      return res.status(404).json({ error: 'No NGO profile is linked to this account.' });
    }

    const [ngoRequests, availableListings, ngoNeeds, incomingNeedMatches] = await Promise.all([
      prisma.donationRequest.findMany({
        where: { OR: [{ ngoId: ngo.id }, { requesterId: req.user.id }] },
        orderBy: { updatedAt: 'desc' },
        include: {
          listing: {
            include: {
              category: true,
              images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
              donor: { select: { id: true, name: true, role: true } },
            },
          },
          need: { select: { id: true, title: true, quantityRequired: true, quantityCommitted: true, quantityFulfilled: true, unit: true } },
          pickup: true,
        },
      }),
      prisma.donationListing.findMany({
        where: {
          status: { in: ['AVAILABLE', 'PARTIALLY_CLAIMED'] },
          donorId: { not: req.user.id },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: {
          category: true,
          images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
          donor: { include: { profile: true } },
        },
      }),
      prisma.needRequirement.findMany({
        where: { requesterId: req.user.id },
        orderBy: { createdAt: 'desc' },
        include: { ngo: true },
      }),
      prisma.smartMatch.findMany({
        where: {
          status: 'SUGGESTED',
          need: { requesterId: req.user.id, status: { in: ['APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'] } },
        },
        orderBy: { score: 'desc' },
        take: 15,
        include: {
          need: { include: { ngo: true } },
          listing: { include: { category: true, images: true, donor: { include: { profile: true } } } },
        },
      }),
    ]);

    const acceptedCategories = safeJsonParse(ngo.acceptedCategories, []);
    const areasServed = safeJsonParse(ngo.areasServed, []);
    const matches = computeSmartMatches({
      listings: availableListings,
      preferredCategories: acceptedCategories,
      city: ngo.city,
      areasServed,
    });

    const completedCollections = ngoRequests.filter((r) => r.status === 'COMPLETED');
    const itemsCollected = completedCollections.reduce((sum, r) => sum + r.quantityRequested, 0);

    return res.json({
      ngo: serializeNGO(ngo, {
        totalRequests: ngoRequests.length,
        activeCollections: ngoRequests.filter((r) =>
          ['ACCEPTED', 'PICKUP_COORDINATION', 'SCHEDULED'].includes(r.status)
        ).length,
        completedCollections: completedCollections.length,
        itemsCollected,
      }),
      matchingDonations: matches.slice(0, 8).map((m) => ({
        ...m,
        listing: serializeListing(m.listing, req.user),
      })),
      requests: ngoRequests,
      ngoNeeds: ngoNeeds.map((n) => serializeNeed(n, req.user)),
      incomingNeedMatches: incomingNeedMatches.map((m) => serializeMatch(m, req.user)),
    });
  } catch (err) {
    console.error('NGO dashboard error:', err);
    return res.status(500).json({ error: 'Unable to load NGO dashboard.' });
  }
});

export default router;
