import express from 'express';
import { z } from 'zod';
import prisma from '../utils/prisma.js';
import { authenticate, optionalAuth } from '../middleware/auth.js';
import { uploadImages, withValidatedImages } from '../middleware/upload.js';
import { serializeListing } from '../utils/serialize.js';
import { createNotification, notifyAdmins } from '../utils/notify.js';
import { syncMatchesForListing } from '../services/ai/needMatchingEngine.js';
import { resolveCoordinates, haversineDistanceKm } from '../utils/geo.js';

const router = express.Router();

const HIGH_RISK_KEYWORDS = [
  'raw meat',
  'raw chicken',
  'raw fish',
  'seafood',
  'unpasteurized',
  'leftover cooked',
  'opened milk',
  'spoiled',
  'expired',
  'mold',
  'reheated',
];

export function evaluateFoodSafety({
  title = '',
  description = '',
  expiryDate,
  storageConditions = '',
  packagingStatus = '',
}) {
  const flags = [];
  const reminders = [
    'Automated checks assist with screening only and never certify food as safe.',
    'Both donor and recipient should visually inspect packaging and freshness before handover.',
  ];

  if (!expiryDate) {
    return {
      blocked: true,
      reason: 'Expiry or best-before date is required for food donations.',
      highRisk: true,
      flags: ['Missing expiry date'],
      reminders,
    };
  }

  const expiry = new Date(expiryDate);
  if (Number.isNaN(expiry.getTime())) {
    return {
      blocked: true,
      reason: 'Invalid expiry date format.',
      highRisk: true,
      flags: ['Invalid expiry date'],
      reminders,
    };
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (expiry < todayStart) {
    return {
      blocked: true,
      reason: 'Expired food cannot be listed on NEEDNEST.',
      highRisk: true,
      flags: ['Expired food item'],
      reminders,
    };
  }

  const msPerDay = 1000 * 60 * 60 * 24;
  const daysRemaining = Math.ceil((expiry.getTime() - todayStart.getTime()) / msPerDay);

  let highRisk = false;
  if (daysRemaining <= 1) {
    highRisk = true;
    flags.push(`Very short shelf-life (${daysRemaining} day(s) remaining) — prioritized for manual safety review.`);
  } else if (daysRemaining <= 3) {
    reminders.push(`Urgent Food Rescue: expires within ${daysRemaining} days — assign priority pickup.`);
  }

  if (!storageConditions || storageConditions.trim().length < 4) {
    highRisk = true;
    flags.push('Storage conditions are minimal or missing.');
  }

  if (
    packagingStatus &&
    /open|unsealed|home-packed|loose/i.test(packagingStatus)
  ) {
    highRisk = true;
    flags.push('Unsealed or loose food packaging requires additional moderator verification.');
  }

  const combinedText = `${title} ${description} ${storageConditions} ${packagingStatus}`.toLowerCase();
  for (const kw of HIGH_RISK_KEYWORDS) {
    if (combinedText.includes(kw)) {
      highRisk = true;
      flags.push(`Flagged keyword "${kw}" — requires manual human review.`);
    }
  }

  if (daysRemaining <= 7) {
    reminders.push('Coordinate same-day or next-day pickup because shelf life is under 7 days.');
  }
  reminders.push('Store according to label instructions until pickup handover.');

  return {
    blocked: false,
    highRisk,
    daysRemaining,
    flags,
    reminders,
  };
}

const ALL_CATEGORY_SLUGS = [
  'food',
  'clothing',
  'books',
  'furniture',
  'essentials',
  'medical',
  'pet-food',
  'animal-welfare',
  'winter',
  'emergency',
];

const createListingSchema = z.object({
  categorySlug: z.enum(ALL_CATEGORY_SLUGS),
  title: z.string().trim().min(3, 'Item title must be at least 3 characters').max(150),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(3000),
  condition: z.string().trim().min(2).max(60),
  quantityTotal: z.coerce.number().int().min(1).max(10000),
  unit: z.string().trim().min(1).max(40).default('items'),
  locationCity: z.string().trim().min(2, 'City is required').max(100),
  locationArea: z.string().trim().min(2, 'Locality / area is required').max(150),
  latitude: z.coerce.number().optional().nullable(),
  longitude: z.coerce.number().optional().nullable(),
  pickupNotes: z.string().trim().max(600).optional().nullable(),
  availabilityDate: z.string().optional().nullable(),
  pickupTimeWindow: z.string().trim().max(120).optional().nullable(),
  contactPhone: z.string().trim().max(40).optional().nullable(),
  urgency: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  foodSafetyConfirmed: z.preprocess(
    (val) => val === true || val === 'true' || val === '1',
    z.boolean().optional()
  ),
  foodSubcategory: z.string().trim().max(80).optional().nullable(),
  estimatedMeals: z.coerce.number().int().min(0).max(50000).optional().nullable(),
  dietaryType: z.string().trim().max(30).optional().nullable(),
  preparedAt: z.string().optional().nullable(),
  expiryDate: z.string().optional().nullable(),
  storageConditions: z.string().trim().max(300).optional().nullable(),
  packagingStatus: z.string().trim().max(200).optional().nullable(),
  pickupAddress: z.string().trim().max(300).optional().nullable(),
  specialInstructions: z.string().trim().max(600).optional().nullable(),
  metadata: z.union([z.record(z.any()), z.string()]).optional().nullable(),
  imageUrls: z.union([z.array(z.string()), z.string()]).optional(),
});

router.get('/categories', async (_req, res) => {
  try {
    const categories = await prisma.category.findMany({ orderBy: { sortOrder: 'asc' } });
    return res.json({ categories });
  } catch (err) {
    console.error('Categories fetch error:', err);
    return res.status(500).json({ error: 'Unable to load categories.' });
  }
});

router.get('/food-rescue/warnings', optionalAuth, async (_req, res) => {
  try {
    const now = new Date();
    const soon = new Date(now.getTime() + 72 * 60 * 60 * 1000);
    const items = await prisma.donationListing.findMany({
      where: {
        categorySlug: 'food',
        status: { in: ['AVAILABLE', 'PARTIALLY_CLAIMED'] },
        quantityAvailable: { gt: 0 },
        expiryDate: { gte: now, lte: soon },
      },
      orderBy: { expiryDate: 'asc' },
      include: {
        category: true,
        images: true,
        donor: { include: { profile: true } },
      },
    });
    return res.json({
      urgentFoodDonations: items.map((l) => serializeListing(l)),
    });
  } catch (err) {
    console.error('Food warnings error:', err);
    return res.status(500).json({ error: 'Unable to fetch urgent food warnings.' });
  }
});

router.get('/', optionalAuth, async (req, res) => {
  try {
    const {
      q = '',
      category = '',
      city = '',
      condition = '',
      status = '',
      mine = '',
      saved = '',
      group = '', // 'food' | 'non-food'
      sort = 'newest',
      page = '1',
      limit = '12',
    } = req.query;

    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const take = Math.min(50, Math.max(1, parseInt(String(limit), 10) || 12));
    const skip = (pageNum - 1) * take;

    const where = {};

    if (mine === 'true') {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required to view your listings.' });
      }
      where.donorId = req.user.id;
      if (!status) {
        where.status = { not: 'REMOVED' };
      }
    } else if (saved === 'true') {
      if (!req.user) {
        return res.status(401).json({ error: 'Authentication required to view saved listings.' });
      }
      where.savedBy = { some: { userId: req.user.id } };
      where.status = { not: 'REMOVED' };
    } else {
      if (req.user?.role === 'ADMIN' && status) {
        where.status = String(status);
      } else if (status && ['AVAILABLE', 'PARTIALLY_CLAIMED', 'COMPLETED'].includes(String(status))) {
        where.status = String(status);
      } else {
        where.status = { in: ['AVAILABLE', 'PARTIALLY_CLAIMED'] };
      }
    }

    if (category) {
      where.categorySlug = String(category);
    } else if (group === 'food') {
      where.categorySlug = 'food';
    } else if (group === 'non-food') {
      where.categorySlug = { not: 'food' };
    }

    if (city) {
      where.OR = [
        { locationCity: { contains: String(city) } },
        { locationArea: { contains: String(city) } },
      ];
    }

    if (condition) {
      where.condition = String(condition);
    }

    if (q && String(q).trim()) {
      const term = String(q).trim();
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { title: { contains: term } },
            { description: { contains: term } },
            { locationArea: { contains: term } },
            { locationCity: { contains: term } },
          ],
        },
      ];
    }

    const orderBy =
      sort === 'oldest'
        ? { createdAt: 'asc' }
        : sort === 'quantity'
        ? { quantityAvailable: 'desc' }
        : sort === 'category'
        ? [{ categorySlug: 'asc' }, { createdAt: 'desc' }]
        : sort === 'nearest'
        ? [{ locationCity: 'asc' }, { locationArea: 'asc' }, { createdAt: 'desc' }]
        : { createdAt: 'desc' };

    const [total, listings] = await Promise.all([
      prisma.donationListing.count({ where }),
      prisma.donationListing.findMany({
        where,
        orderBy,
        skip,
        take,
        include: {
          category: true,
          images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
          donor: { include: { profile: true } },
          _count: { select: { requests: true } },
        },
      }),
    ]);

    let savedSet = null;
    if (req.user) {
      const savedRows = await prisma.savedListing.findMany({
        where: { userId: req.user.id },
        select: { listingId: true },
      });
      savedSet = new Set(savedRows.map((s) => s.listingId));
    }

    const serialized = listings.map((item) => serializeListing(item, req.user, savedSet));

    // Optional distance annotation & filtering
    const refCoords = resolveCoordinates(
      String(city || req.user?.profile?.city || ''),
      req.query.lat ? Number(req.query.lat) : null,
      req.query.lng ? Number(req.query.lng) : null
    );
    const maxKm = req.query.maxDistanceKm ? Number(req.query.maxDistanceKm) : null;

    const withDistance = serialized.map((item) => {
      const itemCoords = resolveCoordinates(item.locationCity, item.latitude, item.longitude);
      const distanceKm =
        refCoords && itemCoords
          ? haversineDistanceKm(refCoords.lat, refCoords.lng, itemCoords.lat, itemCoords.lng)
          : null;
      return { ...item, distanceKm };
    });

    const filteredByDistance =
      maxKm && refCoords
        ? withDistance.filter((item) => item.distanceKm === null || item.distanceKm <= maxKm)
        : withDistance;

    return res.json({
      listings: filteredByDistance,
      pagination: {
        page: pageNum,
        limit: take,
        total,
        totalPages: Math.max(1, Math.ceil(total / take)),
      },
    });
  } catch (err) {
    console.error('List listings error:', err);
    return res.status(500).json({ error: 'Unable to fetch donation listings.' });
  }
});

router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const listing = await prisma.donationListing.findUnique({
      where: { id: req.params.id },
      include: {
        category: true,
        images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
        donor: { include: { profile: true } },
        _count: { select: { requests: true } },
      },
    });

    if (!listing) {
      return res.status(404).json({ error: 'Donation listing not found.' });
    }

    let isSaved = false;
    let myRequest = null;
    let hasApprovedConnection = false;

    if (req.user) {
      const [savedRow, reqRow] = await Promise.all([
        prisma.savedListing.findUnique({
          where: { userId_listingId: { userId: req.user.id, listingId: listing.id } },
        }),
        prisma.donationRequest.findFirst({
          where: {
            listingId: listing.id,
            requesterId: req.user.id,
            status: { notIn: ['CANCELLED', 'REJECTED'] },
          },
          include: { pickup: true },
          orderBy: { createdAt: 'desc' },
        }),
      ]);
      isSaved = Boolean(savedRow);
      myRequest = reqRow;
      if (
        myRequest &&
        ['ACCEPTED', 'PICKUP_COORDINATION', 'SCHEDULED', 'COMPLETED'].includes(myRequest.status)
      ) {
        hasApprovedConnection = true;
      }
    }

    const savedSet = isSaved ? new Set([listing.id]) : new Set();

    return res.json({
      listing: serializeListing(listing, req.user, savedSet, hasApprovedConnection),
      myRequest,
    });
  } catch (err) {
    console.error('Get listing error:', err);
    return res.status(500).json({ error: 'Unable to fetch listing details.' });
  }
});

function handleMultipartOrJson(req, res, next) {
  if (req.is('multipart/form-data')) {
    withValidatedImages(uploadImages.array('images', 5))(req, res, next);
  } else {
    next();
  }
}

router.post('/', authenticate, handleMultipartOrJson, async (req, res) => {
  try {
    const parsed = createListingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid listing data.',
        issues: parsed.error.issues,
      });
    }

    const data = parsed.data;
    const category = await prisma.category.findUnique({ where: { slug: data.categorySlug } });
    if (!category) {
      return res.status(400).json({ error: 'Invalid donation category.' });
    }

    let foodCheck = null;
    let parsedExpiry = null;

    if (data.categorySlug === 'food') {
      if (!data.foodSafetyConfirmed) {
        return res.status(400).json({
          error: 'You must confirm that the food is safe, unspoiled, and properly stored before listing.',
        });
      }
      foodCheck = evaluateFoodSafety({
        title: data.title,
        description: data.description,
        expiryDate: data.expiryDate,
        storageConditions: data.storageConditions || '',
        packagingStatus: data.packagingStatus || '',
      });
      if (foodCheck.blocked) {
        return res.status(400).json({ error: foodCheck.reason, foodCheck });
      }
      parsedExpiry = new Date(data.expiryDate);
    }

    const metadataString =
      typeof data.metadata === 'string'
        ? data.metadata
        : data.metadata
        ? JSON.stringify(data.metadata)
        : null;

    const uploadedFiles = Array.isArray(req.files) ? req.files : [];
    const uploadedImages = uploadedFiles.map((file, idx) => ({
      url: `/uploads/${file.filename}`,
      altText: data.title,
      isPrimary: idx === 0,
    }));

    let extraImageUrls = [];
    if (typeof data.imageUrls === 'string' && data.imageUrls.trim()) {
      try {
        const parsedUrls = JSON.parse(data.imageUrls);
        if (Array.isArray(parsedUrls)) extraImageUrls = parsedUrls;
      } catch {
        extraImageUrls = [data.imageUrls.trim()];
      }
    } else if (Array.isArray(data.imageUrls)) {
      extraImageUrls = data.imageUrls;
    }
    extraImageUrls = extraImageUrls.filter(
      (u) => typeof u === 'string' && (/^https?:\/\//i.test(u) || u.startsWith('/uploads/') || u.startsWith('/api/placeholder-image/'))
    );

    const fallbackPlaceholder = `/api/placeholder-image/${data.categorySlug}?label=${encodeURIComponent(
      data.title.slice(0, 22)
    )}`;

    const imageRecords =
      uploadedImages.length > 0
        ? uploadedImages
        : extraImageUrls.length > 0
        ? extraImageUrls.slice(0, 5).map((url, idx) => ({
            url,
            altText: data.title,
            isPrimary: idx === 0,
          }))
        : [{ url: fallbackPlaceholder, altText: data.title, isPrimary: true }];

    const isHighRiskFood = Boolean(foodCheck?.highRisk);
    const initialStatus = isHighRiskFood ? 'FLAGGED' : 'AVAILABLE';
    const coords = resolveCoordinates(data.locationCity, data.latitude, data.longitude);
    const parsedAvailability = data.availabilityDate ? new Date(data.availabilityDate) : null;
    const parsedPrepared = data.preparedAt ? new Date(data.preparedAt) : null;

    const listing = await prisma.$transaction(async (tx) => {
      const created = await tx.donationListing.create({
        data: {
          donorId: req.user.id,
          categoryId: category.id,
          categorySlug: category.slug,
          title: data.title,
          description: data.description,
          condition: data.condition,
          quantityTotal: data.quantityTotal,
          quantityAvailable: data.quantityTotal,
          unit: data.unit,
          locationCity: data.locationCity,
          locationArea: data.locationArea,
          latitude: coords?.lat ?? null,
          longitude: coords?.lng ?? null,
          pickupNotes: data.pickupNotes || null,
          availabilityDate:
            parsedAvailability && !Number.isNaN(parsedAvailability.getTime())
              ? parsedAvailability
              : null,
          pickupTimeWindow: data.pickupTimeWindow || null,
          contactPhone: data.contactPhone || null,
          urgency: data.urgency || 'MEDIUM',
          status: initialStatus,
          foodSafetyConfirmed: Boolean(data.foodSafetyConfirmed),
          foodSubcategory: data.foodSubcategory || null,
          estimatedMeals:
            data.estimatedMeals ?? (data.categorySlug === 'food' ? data.quantityTotal * 2 : null),
          dietaryType: data.dietaryType || null,
          preparedAt:
            parsedPrepared && !Number.isNaN(parsedPrepared.getTime()) ? parsedPrepared : null,
          expiryDate: parsedExpiry,
          storageConditions: data.storageConditions || null,
          packagingStatus: data.packagingStatus || null,
          pickupAddress: data.pickupAddress || null,
          specialInstructions: data.specialInstructions || null,
          highRiskFood: isHighRiskFood,
          metadataJson: metadataString,
          images: {
            create: imageRecords,
          },
        },
        include: {
          category: true,
          images: true,
          donor: { include: { profile: true } },
        },
      });

      if (isHighRiskFood && foodCheck) {
        const log = await tx.aIExecutionLog.create({
          data: {
            agentName: 'FoodSafetyAssistanceAgent',
            tier: 'RED',
            actionType: 'HIGH_RISK_FOOD_FLAG',
            userId: req.user.id,
            listingId: created.id,
            inputSummary: `${created.title} (expires ${parsedExpiry?.toISOString().slice(0, 10)})`,
            outputJson: JSON.stringify(foodCheck),
            reasoningSummary: foodCheck.flags.join(' '),
            confidence: 0.9,
            status: 'AWAITING_APPROVAL',
          },
        });
        await tx.aIApproval.create({
          data: {
            logId: log.id,
            targetType: 'HIGH_RISK_FOOD',
            targetId: created.id,
            riskTier: 'RED',
            summary: `Review high-risk food listing "${created.title}": ${foodCheck.flags.join('; ')}`,
            status: 'PENDING',
          },
        });
      }

      return created;
    });

    if (isHighRiskFood) {
      await notifyAdmins({
        type: 'AI_ALERT',
        title: 'High-risk food listing requires review',
        message: `"${listing.title}" was flagged by Food Safety Assistance Agent for manual moderator approval.`,
        link: '/admin',
      });
    } else {
      await syncMatchesForListing(listing.id).catch(() => {});

      // Notify nearby verified NGOs matching category & deadline priority
      const verifiedNgos = await prisma.nGO.findMany({
        where: { verificationStatus: 'VERIFIED', userId: { not: req.user.id } },
      });
      const matchingNgos = verifiedNgos.filter((ngo) => {
        const cats = String(ngo.acceptedCategories || '').toLowerCase();
        const accepts =
          cats.includes(listing.categorySlug) ||
          (listing.categorySlug === 'winter' && cats.includes('clothing')) ||
          (listing.categorySlug === 'emergency' && cats.includes('essentials'));
        const sameCity =
          ngo.city.toLowerCase() === listing.locationCity.toLowerCase() ||
          String(ngo.areasServed || '').toLowerCase().includes(listing.locationCity.toLowerCase());
        return accepts && sameCity;
      });
      await Promise.all(
        matchingNgos.slice(0, 5).map((ngo) =>
          createNotification({
            userId: ngo.userId,
            type: listing.categorySlug === 'food' ? 'FOOD_ALERT' : 'MATCH',
            title:
              listing.categorySlug === 'food'
                ? `Food Rescue Available in ${listing.locationCity}`
                : `New ${listing.categorySlug} donation near you`,
            message: `"${listing.title}" (${listing.quantityAvailable} ${listing.unit}) in ${listing.locationArea}, ${listing.locationCity}.`,
            link: `/donations/${listing.id}`,
          })
        )
      );
    }

    return res.status(201).json({
      listing: serializeListing(listing, req.user),
      foodCheck,
      message: isHighRiskFood
        ? 'Listing created and placed in safety review queue before public marketplace display.'
        : 'Donation listing published successfully!',
    });
  } catch (err) {
    console.error('Create listing error:', err);
    return res.status(500).json({ error: 'Unable to create donation listing.' });
  }
});

const updateListingSchema = z.object({
  title: z.string().trim().min(3).max(150).optional(),
  description: z.string().trim().min(10).max(3000).optional(),
  condition: z.string().trim().min(2).max(60).optional(),
  quantityTotal: z.coerce.number().int().min(1).max(10000).optional(),
  quantityAvailable: z.coerce.number().int().min(0).max(10000).optional(),
  unit: z.string().trim().min(1).max(40).optional(),
  locationCity: z.string().trim().min(2).max(100).optional(),
  locationArea: z.string().trim().min(2).max(150).optional(),
  pickupNotes: z.string().trim().max(600).optional().nullable(),
  expiryDate: z.string().optional().nullable(),
  storageConditions: z.string().trim().max(300).optional().nullable(),
  packagingStatus: z.string().trim().max(200).optional().nullable(),
  metadata: z.union([z.record(z.any()), z.string()]).optional().nullable(),
});

router.patch('/:id', authenticate, async (req, res) => {
  try {
    const existing = await prisma.donationListing.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Listing not found.' });
    }
    if (existing.donorId !== req.user.id && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'You can only edit your own donation listings.' });
    }

    const parsed = updateListingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update data.' });
    }
    const data = parsed.data;

    let nextExpiry = existing.expiryDate;
    if (existing.categorySlug === 'food' && data.expiryDate !== undefined) {
      const check = evaluateFoodSafety({
        title: data.title || existing.title,
        description: data.description || existing.description,
        expiryDate: data.expiryDate,
        storageConditions: data.storageConditions ?? existing.storageConditions ?? '',
        packagingStatus: data.packagingStatus ?? existing.packagingStatus ?? '',
      });
      if (check.blocked) {
        return res.status(400).json({ error: check.reason });
      }
      nextExpiry = new Date(data.expiryDate);
    }

    const metadataString =
      data.metadata === undefined
        ? existing.metadataJson
        : typeof data.metadata === 'string'
        ? data.metadata
        : data.metadata
        ? JSON.stringify(data.metadata)
        : null;

    const updated = await prisma.donationListing.update({
      where: { id: existing.id },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.condition !== undefined ? { condition: data.condition } : {}),
        ...(data.quantityTotal !== undefined ? { quantityTotal: data.quantityTotal } : {}),
        ...(data.quantityAvailable !== undefined
          ? { quantityAvailable: data.quantityAvailable }
          : {}),
        ...(data.unit !== undefined ? { unit: data.unit } : {}),
        ...(data.locationCity !== undefined ? { locationCity: data.locationCity } : {}),
        ...(data.locationArea !== undefined ? { locationArea: data.locationArea } : {}),
        ...(data.pickupNotes !== undefined ? { pickupNotes: data.pickupNotes } : {}),
        ...(data.storageConditions !== undefined
          ? { storageConditions: data.storageConditions }
          : {}),
        ...(data.packagingStatus !== undefined ? { packagingStatus: data.packagingStatus } : {}),
        expiryDate: nextExpiry,
        metadataJson: metadataString,
      },
      include: {
        category: true,
        images: true,
        donor: { include: { profile: true } },
      },
    });

    await syncMatchesForListing(updated.id).catch(() => {});

    return res.json({ listing: serializeListing(updated, req.user) });
  } catch (err) {
    console.error('Update listing error:', err);
    return res.status(500).json({ error: 'Unable to update listing.' });
  }
});

router.delete('/:id', authenticate, async (req, res) => {
  try {
    const existing = await prisma.donationListing.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Listing not found.' });
    }
    if (existing.donorId !== req.user.id && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'You can only delete your own donation listings.' });
    }

    const activeScheduled = await prisma.donationRequest.count({
      where: {
        listingId: existing.id,
        status: { in: ['SCHEDULED'] },
      },
    });
    if (activeScheduled > 0 && req.user.role !== 'ADMIN') {
      return res.status(400).json({
        error: 'Cancel any scheduled pickups before removing this listing.',
      });
    }

    await prisma.donationListing.update({
      where: { id: existing.id },
      data: { status: 'REMOVED', quantityAvailable: 0 },
    });

    await syncMatchesForListing(existing.id).catch(() => {});

    return res.json({ message: 'Donation listing removed.' });
  } catch (err) {
    console.error('Delete listing error:', err);
    return res.status(500).json({ error: 'Unable to remove listing.' });
  }
});

router.post('/:id/save', authenticate, async (req, res) => {
  try {
    const listing = await prisma.donationListing.findUnique({ where: { id: req.params.id } });
    if (!listing) {
      return res.status(404).json({ error: 'Listing not found.' });
    }

    const existing = await prisma.savedListing.findUnique({
      where: { userId_listingId: { userId: req.user.id, listingId: listing.id } },
    });

    if (existing) {
      await prisma.savedListing.delete({ where: { id: existing.id } });
      return res.json({ saved: false });
    }

    await prisma.savedListing.create({
      data: { userId: req.user.id, listingId: listing.id },
    });
    return res.json({ saved: true });
  } catch (err) {
    console.error('Save listing toggle error:', err);
    return res.status(500).json({ error: 'Unable to update saved status.' });
  }
});

const reportSchema = z.object({
  type: z.enum(['LISTING_ISSUE', 'FOOD_SAFETY', 'SPAM', 'USER_BEHAVIOR']).default('LISTING_ISSUE'),
  reason: z.string().trim().min(4).max(200),
  details: z.string().trim().max(1500).optional(),
});

router.post('/:id/report', authenticate, async (req, res) => {
  try {
    const listing = await prisma.donationListing.findUnique({ where: { id: req.params.id } });
    if (!listing) {
      return res.status(404).json({ error: 'Listing not found.' });
    }
    const parsed = reportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid report.' });
    }

    const report = await prisma.report.create({
      data: {
        reporterId: req.user.id,
        listingId: listing.id,
        type: parsed.data.type,
        reason: parsed.data.reason,
        details: parsed.data.details || null,
      },
    });

    await notifyAdmins({
      type: 'AI_ALERT',
      title: 'Listing reported by user',
      message: `"${listing.title}" was reported for: ${parsed.data.reason}`,
      link: '/admin',
    });

    return res.status(201).json({ report, message: 'Report submitted for administrator review.' });
  } catch (err) {
    console.error('Report listing error:', err);
    return res.status(500).json({ error: 'Unable to submit report.' });
  }
});

export default router;
