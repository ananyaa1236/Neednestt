export function safeJsonParse(value, fallback = null) {
  if (!value) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
    profile: user.profile || null,
    ngo: user.ngo ? serializeNGO(user.ngo) : null,
  };
}

export function serializeNGO(ngo, stats = null) {
  if (!ngo) return null;
  return {
    id: ngo.id,
    userId: ngo.userId,
    name: ngo.name,
    logoUrl: ngo.logoUrl,
    description: ngo.description,
    registrationNumber: ngo.registrationNumber,
    address: ngo.address,
    city: ngo.city,
    latitude: ngo.latitude,
    longitude: ngo.longitude,
    areasServed: safeJsonParse(ngo.areasServed, []),
    email: ngo.email,
    phone: ngo.phone,
    website: ngo.website,
    acceptedCategories: safeJsonParse(ngo.acceptedCategories, []),
    operatingHours: ngo.operatingHours,
    collectionInfo: ngo.collectionInfo,
    verificationStatus: ngo.verificationStatus,
    isVerified: ngo.verificationStatus === 'VERIFIED',
    isDemo: ngo.isDemo,
    createdAt: ngo.createdAt,
    updatedAt: ngo.updatedAt,
    verifications: ngo.verifications || undefined,
    impactStats: stats || undefined,
  };
}

export function serializeListing(listing, currentUser = null, savedSet = null, hasApprovedConnection = false) {
  if (!listing) return null;
  const isOwnerOrAdmin =
    currentUser && (currentUser.id === listing.donorId || currentUser.role === 'ADMIN');

  // Protect donor privacy publicly: never leak donor email or full street address publicly
  const donorSummary = listing.donor
    ? {
        id: listing.donor.id,
        name: listing.donor.name,
        role: listing.donor.role,
        city: listing.donor.profile?.city || listing.locationCity,
        // Contact/address details only visible to owner, admin, or approved request connection
        ...(isOwnerOrAdmin || hasApprovedConnection
          ? {
              phone: listing.contactPhone || listing.donor.profile?.phone || null,
              address: listing.pickupAddress || listing.donor.profile?.address || null,
            }
          : {}),
      }
    : null;

  return {
    id: listing.id,
    donorId: listing.donorId,
    categoryId: listing.categoryId,
    categorySlug: listing.categorySlug,
    category: listing.category || null,
    title: listing.title,
    description: listing.description,
    condition: listing.condition,
    quantityTotal: listing.quantityTotal,
    quantityAvailable: listing.quantityAvailable,
    unit: listing.unit,
    locationCity: listing.locationCity,
    locationArea: listing.locationArea,
    latitude: listing.latitude,
    longitude: listing.longitude,
    pickupNotes: listing.pickupNotes,
    availabilityDate: listing.availabilityDate,
    pickupTimeWindow: listing.pickupTimeWindow,
    urgency: listing.urgency || 'MEDIUM',
    status: listing.status,
    isDemo: Boolean(listing.isDemo),
    foodSafetyConfirmed: listing.foodSafetyConfirmed,
    foodSubcategory: listing.foodSubcategory,
    estimatedMeals: listing.estimatedMeals,
    dietaryType: listing.dietaryType,
    preparedAt: listing.preparedAt,
    expiryDate: listing.expiryDate,
    storageConditions: listing.storageConditions,
    packagingStatus: listing.packagingStatus,
    specialInstructions: listing.specialInstructions,
    highRiskFood: listing.highRiskFood,
    metadata: safeJsonParse(listing.metadataJson, {}),
    images: listing.images || [],
    donor: donorSummary,
    isSaved: savedSet ? savedSet.has(listing.id) : false,
    requestCount: listing._count?.requests ?? undefined,
    createdAt: listing.createdAt,
    updatedAt: listing.updatedAt,
  };
}

export function serializeNeed(need, currentUser = null) {
  if (!need) return null;
  const isOwnerOrAdmin =
    currentUser && (currentUser.id === need.requesterId || currentUser.role === 'ADMIN');

  const remainingToCommit = Math.max(0, need.quantityRequired - (need.quantityCommitted || 0));
  const remainingToFulfil = Math.max(0, need.quantityRequired - (need.quantityFulfilled || 0));
  const progressPct =
    need.quantityRequired > 0
      ? Math.min(100, Math.round(((need.quantityFulfilled || 0) / need.quantityRequired) * 100))
      : 0;

  return {
    id: need.id,
    requesterId: need.requesterId,
    ngoId: need.ngoId,
    categoryId: need.categoryId,
    categorySlug: need.categorySlug,
    title: need.title,
    description: need.description,
    quantityRequired: need.quantityRequired,
    quantityCommitted: need.quantityCommitted || 0,
    quantityFulfilled: need.quantityFulfilled || 0,
    remainingToCommit,
    remainingToFulfil,
    progressPct,
    unit: need.unit,
    conditionPreference: need.conditionPreference,
    locationCity: need.locationCity,
    locationArea: need.locationArea,
    urgency: need.urgency,
    requiredByDate: need.requiredByDate,
    referenceImageUrl: need.referenceImageUrl,
    additionalNotes: need.additionalNotes,
    status: need.status,
    rejectionReason: isOwnerOrAdmin ? need.rejectionReason : undefined,
    isDemo: Boolean(need.isDemo),
    createdAt: need.createdAt,
    updatedAt: need.updatedAt,
    ngo: need.ngo
      ? {
          id: need.ngo.id,
          name: need.ngo.name,
          city: need.ngo.city,
          isVerified: need.ngo.verificationStatus === 'VERIFIED',
          isDemo: Boolean(need.ngo.isDemo),
        }
      : null,
    requester: need.requester
      ? {
          id: need.requester.id,
          name: need.requester.name,
          role: need.requester.role,
          city: need.requester.profile?.city || need.locationCity,
        }
      : null,
  };
}

export function serializeMatch(match, currentUser = null) {
  if (!match) return null;
  return {
    id: match.id,
    needId: match.needId,
    listingId: match.listingId,
    score: match.score,
    breakdown: safeJsonParse(match.breakdownJson, {}),
    reasons: safeJsonParse(match.reasonsJson, []),
    warnings: safeJsonParse(match.warningsJson, []),
    aiMode: match.aiMode,
    isSuspicious: Boolean(match.isSuspicious),
    suspiciousReason: match.suspiciousReason,
    status: match.status,
    feedback: match.feedback,
    feedbackNotes: match.feedbackNotes,
    adminNotes: match.adminNotes,
    createdAt: match.createdAt,
    updatedAt: match.updatedAt,
    need: match.need ? serializeNeed(match.need, currentUser) : undefined,
    listing: match.listing ? serializeListing(match.listing, currentUser) : undefined,
  };
}

export function serializeBeneficiaryRequest(reqRow, currentUser = null) {
  if (!reqRow) return null;
  const isOwner = currentUser && currentUser.id === reqRow.beneficiaryId;
  const isAdmin = currentUser && currentUser.role === 'ADMIN';
  const isAssignedNgo =
    currentUser && currentUser.ngo && reqRow.assignedNgoId === currentUser.ngo.id;

  return {
    id: reqRow.id,
    beneficiaryId: reqRow.beneficiaryId,
    categorySlug: reqRow.categorySlug,
    title: reqRow.title,
    quantity: reqRow.quantity,
    unit: reqRow.unit,
    description: reqRow.description,
    locationCity: reqRow.locationCity,
    locationArea: reqRow.locationArea,
    latitude: reqRow.latitude,
    longitude: reqRow.longitude,
    urgency: reqRow.urgency,
    supportingDocUrl: isOwner || isAdmin || isAssignedNgo ? reqRow.supportingDocUrl : null,
    imageUrl: reqRow.imageUrl,
    status: reqRow.status,
    rejectionReason: isOwner || isAdmin ? reqRow.rejectionReason : undefined,
    assignedNgoId: reqRow.assignedNgoId,
    matchedListingId: reqRow.matchedListingId,
    beneficiaryConfirmedAt: reqRow.beneficiaryConfirmedAt,
    beneficiaryFeedback: reqRow.beneficiaryFeedback,
    rating: reqRow.rating,
    isDemo: Boolean(reqRow.isDemo),
    createdAt: reqRow.createdAt,
    updatedAt: reqRow.updatedAt,
    assignedNgo: reqRow.assignedNgo
      ? {
          id: reqRow.assignedNgo.id,
          name: reqRow.assignedNgo.name,
          city: reqRow.assignedNgo.city,
          isVerified: reqRow.assignedNgo.verificationStatus === 'VERIFIED',
        }
      : null,
    beneficiary: reqRow.beneficiary
      ? {
          id: reqRow.beneficiary.id,
          name:
            isOwner || isAdmin || isAssignedNgo
              ? reqRow.beneficiary.name
              : reqRow.beneficiary.name?.split(' ')[0] || 'Beneficiary',
          city: reqRow.locationCity,
          ...(isOwner || isAdmin || isAssignedNgo
            ? {
                phone: reqRow.beneficiary.profile?.phone || null,
                address: reqRow.beneficiary.profile?.address || null,
              }
            : {}),
        }
      : null,
  };
}
