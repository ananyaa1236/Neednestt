import prisma from '../../utils/prisma.js';
import { safeJsonParse } from '../../utils/serialize.js';
import { callStructuredLLM, getAIProviderInfo } from './llmClient.js';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'our', 'are', 'was',
  'were', 'have', 'has', 'had', 'need', 'needs', 'needed', 'item', 'items', 'set', 'sets',
  'pack', 'packs', 'box', 'boxes', 'demo', 'good', 'clean', 'new', 'used', 'all', 'any',
  'near', 'area', 'city', 'very', 'some', 'more', 'please', 'urgently', 'urgent', 'help',
]);

const SYNONYM_MAP = {
  jacket: 'winterwear',
  jackets: 'winterwear',
  coat: 'winterwear',
  coats: 'winterwear',
  sweater: 'winterwear',
  sweaters: 'winterwear',
  hoodie: 'winterwear',
  hoodies: 'winterwear',
  winter: 'winterwear',
  warm: 'winterwear',
  fleece: 'winterwear',
  insulated: 'winterwear',
  blanket: 'blanket',
  blankets: 'blanket',
  quilt: 'blanket',
  quilts: 'blanket',
  shawl: 'blanket',
  textbook: 'book',
  textbooks: 'book',
  ncert: 'book',
  cbse: 'book',
  book: 'book',
  books: 'book',
  storybook: 'book',
  storybooks: 'book',
  notebook: 'stationery',
  notebooks: 'stationery',
  stationery: 'stationery',
  pencil: 'stationery',
  pen: 'stationery',
  rice: 'grain',
  wheat: 'grain',
  atta: 'grain',
  flour: 'grain',
  grain: 'grain',
  grains: 'grain',
  dal: 'pulses',
  lentil: 'pulses',
  lentils: 'pulses',
  pulses: 'pulses',
  toor: 'pulses',
  desk: 'desk',
  desks: 'desk',
  table: 'desk',
  tables: 'desk',
  chair: 'chair',
  chairs: 'chair',
  stool: 'chair',
  hygiene: 'hygiene',
  soap: 'hygiene',
  soaps: 'hygiene',
  sanitizer: 'hygiene',
  sanitary: 'hygiene',
  firstaid: 'hygiene',
  aid: 'hygiene',
  children: 'youth',
  child: 'youth',
  kids: 'youth',
  kid: 'youth',
  student: 'youth',
  students: 'youth',
  school: 'youth',
  study: 'education',
  learning: 'education',
  maths: 'mathematics',
  math: 'mathematics',
  mathematics: 'mathematics',
  science: 'science',
  fruit: 'produce',
  fruits: 'produce',
  apple: 'produce',
  apples: 'produce',
  mango: 'produce',
  mangoes: 'produce',
};

const CONDITION_RANK = {
  any: 0,
  usable: 1,
  good: 2,
  'like new': 3,
  'sealed & unopened': 3,
  'fresh produce': 3,
};

export const DEFAULT_WEIGHTS = {
  categoryWeight: 30,
  semanticWeight: 20,
  locationWeight: 15,
  quantityWeight: 15,
  conditionWeight: 10,
  urgencyWeight: 10,
  minMatchThreshold: 40,
};

export async function getMatchingConfig() {
  const existing = await prisma.matchingConfig.findUnique({ where: { id: 'default' } });
  if (existing) return existing;
  return prisma.matchingConfig.create({
    data: { id: 'default', ...DEFAULT_WEIGHTS },
  });
}

function tokenize(text = '') {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
    .map((w) => SYNONYM_MAP[w] || w);
}

export function computeDeterministicSemantic(need, listing) {
  const needTitleTokens = new Set(tokenize(need.title));
  const needAllTokens = new Set([
    ...needTitleTokens,
    ...tokenize(need.description),
    ...tokenize(need.additionalNotes),
  ]);

  const listingMeta = safeJsonParse(listing.metadataJson, listing.metadata || {});
  const metaText = Object.values(listingMeta || {}).join(' ');
  const listingTitleTokens = new Set(tokenize(listing.title));
  const listingAllTokens = new Set([
    ...listingTitleTokens,
    ...tokenize(listing.description),
    ...tokenize(metaText),
  ]);

  if (needAllTokens.size === 0 || listingAllTokens.size === 0) {
    return { ratio: 0.25, matchedConcepts: [] };
  }

  const matchedTitle = [...needTitleTokens].filter((t) => listingTitleTokens.has(t));
  const matchedAll = [...needAllTokens].filter((t) => listingAllTokens.has(t));

  const titleScore =
    needTitleTokens.size > 0 ? matchedTitle.length / needTitleTokens.size : 0;
  const unionSize = new Set([...needAllTokens, ...listingAllTokens]).size;
  const jaccard = unionSize > 0 ? matchedAll.length / unionSize : 0;

  const ratio = Math.min(1, titleScore * 0.65 + Math.min(1, jaccard * 2.2) * 0.35);
  return {
    ratio,
    matchedConcepts: Array.from(new Set([...matchedTitle, ...matchedAll])).slice(0, 5),
  };
}

export function checkHardEligibility(listing, need, now = new Date()) {
  if (!listing || !need) {
    return { eligible: false, gateReason: 'Missing listing or requirement record.' };
  }
  if (listing.categorySlug !== need.categorySlug) {
    return { eligible: false, gateReason: 'Unrelated donation category.' };
  }
  if (!['AVAILABLE', 'PARTIALLY_CLAIMED'].includes(listing.status) || listing.quantityAvailable <= 0) {
    return { eligible: false, gateReason: 'Listing is unavailable or already reserved.' };
  }
  if (listing.donorId === need.requesterId) {
    return { eligible: false, gateReason: 'Donor cannot match their own requirement.' };
  }
  if (!['APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'].includes(need.status)) {
    return { eligible: false, gateReason: 'Requirement is not approved or active.' };
  }

  const remainingNeeded = Math.max(0, need.quantityRequired - (need.quantityCommitted || 0));
  if (remainingNeeded <= 0) {
    return { eligible: false, gateReason: 'Requirement already has sufficient committed quantity.' };
  }

  if (need.requiredByDate) {
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (new Date(need.requiredByDate) < todayStart) {
      return { eligible: false, gateReason: 'Requirement deadline has expired.' };
    }
  }

  if (listing.categorySlug === 'food') {
    if (listing.status === 'FLAGGED') {
      return { eligible: false, gateReason: 'Food listing is flagged pending human safety review.' };
    }
    if (!listing.expiryDate) {
      return { eligible: false, gateReason: 'Food listing is missing an expiry date.' };
    }
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (new Date(listing.expiryDate) < todayStart) {
      return { eligible: false, gateReason: 'Expired food donations cannot be matched.' };
    }
  }

  return { eligible: true, remainingNeeded };
}

export async function scorePair({ listing, need, config = DEFAULT_WEIGHTS, useLLM = false }) {
  const now = new Date();
  const gate = checkHardEligibility(listing, need, now);
  if (!gate.eligible) {
    return { eligible: false, score: 0, gateReason: gate.gateReason };
  }

  const weights = {
    categoryWeight: config.categoryWeight ?? 30,
    semanticWeight: config.semanticWeight ?? 20,
    locationWeight: config.locationWeight ?? 15,
    quantityWeight: config.quantityWeight ?? 15,
    conditionWeight: config.conditionWeight ?? 10,
    urgencyWeight: config.urgencyWeight ?? 10,
  };

  const reasons = [];
  const warnings = [];
  const breakdown = {
    category: weights.categoryWeight,
    semantic: 0,
    location: 0,
    quantity: 0,
    condition: 0,
    urgency: 0,
  };

  reasons.push(`Exact category match (${need.categorySlug}).`);

  // 1. Semantic similarity (deterministic + optional LLM refinement)
  const detSemantic = computeDeterministicSemantic(need, listing);
  let semanticRatio = detSemantic.ratio;
  let aiMode = 'local-rules';

  if (useLLM && getAIProviderInfo().configured) {
    const llm = await callStructuredLLM({
      systemPrompt:
        'You evaluate item compatibility between a community donation listing and an NGO/recipient requirement. Never invent facts. Return JSON: { semanticScore0to1: number, reason: string, warning: string|null }.',
      userPrompt: `Need: ${need.title} | ${need.description}\nDonation: ${listing.title} | ${listing.description}`,
    });
    if (llm && typeof llm.semanticScore0to1 === 'number' && llm.semanticScore0to1 >= 0 && llm.semanticScore0to1 <= 1) {
      semanticRatio = Math.max(0, Math.min(1, detSemantic.ratio * 0.4 + llm.semanticScore0to1 * 0.6));
      aiMode = getAIProviderInfo().provider;
      if (llm.reason) reasons.push(llm.reason);
      if (llm.warning) warnings.push(llm.warning);
    }
  }

  breakdown.semantic = Math.round(semanticRatio * weights.semanticWeight);
  if (detSemantic.matchedConcepts.length > 0) {
    reasons.push(`Matching item concepts: ${detSemantic.matchedConcepts.join(', ')}.`);
  } else {
    warnings.push('Low keyword overlap in title/description — verify exact item fit.');
  }

  // 2. Location proximity (never treated as proof of suitability)
  const needCity = (need.locationCity || '').trim().toLowerCase();
  const needArea = (need.locationArea || '').trim().toLowerCase();
  const listCity = (listing.locationCity || '').trim().toLowerCase();
  const listArea = (listing.locationArea || '').trim().toLowerCase();
  const ngoAreas = Array.isArray(need.ngo?.areasServed)
    ? need.ngo.areasServed.map((a) => String(a).toLowerCase())
    : safeJsonParse(need.ngo?.areasServed, []).map((a) => String(a).toLowerCase());

  if (needCity && listCity && needCity === listCity) {
    if (needArea && listArea && (needArea.includes(listArea) || listArea.includes(needArea))) {
      breakdown.location = weights.locationWeight;
      reasons.push(`Same city and nearby pickup locality (${listing.locationArea}, ${listing.locationCity}).`);
    } else if (ngoAreas.some((a) => listArea.includes(a) || a.includes(listArea))) {
      breakdown.location = Math.round(weights.locationWeight * 0.9);
      reasons.push(`Within active NGO service area (${listing.locationArea}, ${listing.locationCity}).`);
    } else {
      breakdown.location = Math.round(weights.locationWeight * 0.8);
      reasons.push(`Located in the same city (${listing.locationCity}).`);
    }
  } else {
    breakdown.location = Math.round(weights.locationWeight * 0.15);
    warnings.push(
      `Different city (${listing.locationCity} vs ${need.locationCity}) — coordinate inter-city transport before requesting.`
    );
  }

  // 3. Quantity compatibility
  const remaining = gate.remainingNeeded;
  if (listing.quantityAvailable >= remaining) {
    breakdown.quantity = weights.quantityWeight;
    reasons.push(
      `Available quantity (${listing.quantityAvailable} ${listing.unit}) can cover the remaining ${remaining} ${need.unit}.`
    );
  } else {
    const ratio = listing.quantityAvailable / Math.max(1, remaining);
    breakdown.quantity = Math.max(4, Math.round(Math.min(1, ratio + 0.2) * weights.quantityWeight));
    reasons.push(
      `Partial fulfilment candidate: offers ${listing.quantityAvailable} of ${remaining} remaining ${need.unit}.`
    );
    warnings.push(
      `Partial quantity match (${listing.quantityAvailable}/${remaining} ${need.unit}) — additional donors needed to complete the goal.`
    );
  }

  // 4. Condition compatibility
  const prefKey = (need.conditionPreference || 'Any').toLowerCase();
  const listCondKey = (listing.condition || 'Good').toLowerCase();
  const prefRank = CONDITION_RANK[prefKey] ?? 0;
  const listRank = CONDITION_RANK[listCondKey] ?? 2;
  let conditionIncompatible = false;

  if (prefRank === 0 || listRank >= prefRank) {
    breakdown.condition = weights.conditionWeight;
    reasons.push(`Item condition (${listing.condition}) meets preference (${need.conditionPreference}).`);
  } else if (listRank === prefRank - 1) {
    breakdown.condition = Math.round(weights.conditionWeight * 0.4);
    warnings.push(
      `Item condition (${listing.condition}) is below preferred (${need.conditionPreference}).`
    );
  } else {
    breakdown.condition = 0;
    conditionIncompatible = true;
    warnings.push(
      `Incompatible condition: listing is "${listing.condition}" while requirement prefers "${need.conditionPreference}".`
    );
  }

  // 5. Urgency & timing (+ food storage/expiry constraints)
  const urgencyMultiplier =
    need.urgency === 'CRITICAL'
      ? 1.0
      : need.urgency === 'HIGH'
      ? 0.85
      : need.urgency === 'MEDIUM'
      ? 0.65
      : 0.45;
  let timingPts = Math.round(weights.urgencyWeight * urgencyMultiplier);

  if (need.urgency === 'CRITICAL' || need.urgency === 'HIGH') {
    reasons.push(`${need.urgency} priority requirement.`);
  }

  if (listing.categorySlug === 'food' && listing.expiryDate) {
    const expiry = new Date(listing.expiryDate);
    const daysLeft = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));
    if (need.requiredByDate && expiry < new Date(need.requiredByDate)) {
      timingPts = Math.max(0, timingPts - 5);
      warnings.push('Food best-before date is earlier than the requirement deadline.');
    } else if (daysLeft <= 5) {
      warnings.push(`Short shelf-life (${daysLeft} day(s) remaining) — prioritize prompt pickup.`);
    }
    if (!listing.storageConditions || listing.storageConditions.trim().length < 4) {
      warnings.push('Food storage instructions are minimal; inspect before acceptance.');
    }
    warnings.push('AI matching never certifies food safety; inspect items physically at handover.');
  }
  breakdown.urgency = timingPts;

  const totalScore = Math.max(
    0,
    Math.min(
      100,
      breakdown.category +
        breakdown.semantic +
        breakdown.location +
        breakdown.quantity +
        breakdown.condition +
        breakdown.urgency
    )
  );

  // Suspicious match check for Admin Monitoring
  let isSuspicious = false;
  const suspiciousReasons = [];
  if (listing.quantityAvailable > 500 || need.quantityRequired > 500) {
    isSuspicious = true;
    suspiciousReasons.push('Unusually high quantity (>500 units) requires verification');
  }
  if (conditionIncompatible) {
    isSuspicious = true;
    suspiciousReasons.push('Condition incompatibility between donation and requirement');
  }
  if (needCity && listCity && needCity !== listCity && semanticRatio < 0.2) {
    isSuspicious = true;
    suspiciousReasons.push('Distant location combined with low item description overlap');
  }

  return {
    eligible: true,
    score: totalScore,
    breakdown,
    reasons,
    warnings,
    aiMode,
    isSuspicious,
    suspiciousReason: suspiciousReasons.join('; ') || null,
    conditionIncompatible,
  };
}

export async function syncMatchesForNeed(needId, { useLLM = false } = {}) {
  const [need, config] = await Promise.all([
    prisma.needRequirement.findUnique({
      where: { id: needId },
      include: { ngo: true },
    }),
    getMatchingConfig(),
  ]);

  if (!need) return [];

  if (!['APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'].includes(need.status)) {
    await prisma.smartMatch.deleteMany({
      where: { needId: need.id, status: { in: ['SUGGESTED', 'FLAGGED'] } },
    });
    return [];
  }

  const candidateListings = await prisma.donationListing.findMany({
    where: {
      categorySlug: need.categorySlug,
      status: { in: ['AVAILABLE', 'PARTIALLY_CLAIMED'] },
      quantityAvailable: { gt: 0 },
      donorId: { not: need.requesterId },
    },
    include: {
      category: true,
      images: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
      donor: { include: { profile: true } },
    },
  });

  const activeListingIds = [];
  const results = [];

  for (const listing of candidateListings) {
    const scored = await scorePair({ listing, need, config, useLLM });
    if (!scored.eligible || scored.score < (config.minMatchThreshold ?? 40)) {
      continue;
    }

    activeListingIds.push(listing.id);

    const existing = await prisma.smartMatch.findUnique({
      where: { needId_listingId: { needId: need.id, listingId: listing.id } },
    });

    const nextStatus =
      existing?.status === 'DISMISSED' || existing?.status === 'CONVERTED'
        ? existing.status
        : scored.isSuspicious
        ? 'FLAGGED'
        : 'SUGGESTED';

    const saved = await prisma.smartMatch.upsert({
      where: { needId_listingId: { needId: need.id, listingId: listing.id } },
      create: {
        needId: need.id,
        listingId: listing.id,
        score: scored.score,
        breakdownJson: JSON.stringify(scored.breakdown),
        reasonsJson: JSON.stringify(scored.reasons),
        warningsJson: JSON.stringify(scored.warnings),
        aiMode: scored.aiMode,
        isSuspicious: scored.isSuspicious,
        suspiciousReason: scored.suspiciousReason,
        status: nextStatus,
      },
      update: {
        score: scored.score,
        breakdownJson: JSON.stringify(scored.breakdown),
        reasonsJson: JSON.stringify(scored.reasons),
        warningsJson: JSON.stringify(scored.warnings),
        aiMode: scored.aiMode,
        isSuspicious: scored.isSuspicious,
        suspiciousReason: scored.suspiciousReason,
        status: nextStatus,
      },
    });

    results.push(saved);
  }

  // Clean up non-converted matches that are no longer eligible
  await prisma.smartMatch.deleteMany({
    where: {
      needId: need.id,
      status: { in: ['SUGGESTED', 'FLAGGED'] },
      listingId: { notIn: activeListingIds },
    },
  });

  return results;
}

export async function syncMatchesForListing(listingId, { useLLM = false } = {}) {
  const [listing, config] = await Promise.all([
    prisma.donationListing.findUnique({
      where: { id: listingId },
      include: { donor: { include: { profile: true } } },
    }),
    getMatchingConfig(),
  ]);

  if (!listing) return [];

  if (!['AVAILABLE', 'PARTIALLY_CLAIMED'].includes(listing.status) || listing.quantityAvailable <= 0) {
    await prisma.smartMatch.deleteMany({
      where: { listingId: listing.id, status: { in: ['SUGGESTED', 'FLAGGED'] } },
    });
    return [];
  }

  const candidateNeeds = await prisma.needRequirement.findMany({
    where: {
      categorySlug: listing.categorySlug,
      status: { in: ['APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'] },
      requesterId: { not: listing.donorId },
    },
    include: { ngo: true },
  });

  const activeNeedIds = [];
  const results = [];

  for (const need of candidateNeeds) {
    const scored = await scorePair({ listing, need, config, useLLM });
    if (!scored.eligible || scored.score < (config.minMatchThreshold ?? 40)) {
      continue;
    }

    activeNeedIds.push(need.id);
    const existing = await prisma.smartMatch.findUnique({
      where: { needId_listingId: { needId: need.id, listingId: listing.id } },
    });

    const nextStatus =
      existing?.status === 'DISMISSED' || existing?.status === 'CONVERTED'
        ? existing.status
        : scored.isSuspicious
        ? 'FLAGGED'
        : 'SUGGESTED';

    const saved = await prisma.smartMatch.upsert({
      where: { needId_listingId: { needId: need.id, listingId: listing.id } },
      create: {
        needId: need.id,
        listingId: listing.id,
        score: scored.score,
        breakdownJson: JSON.stringify(scored.breakdown),
        reasonsJson: JSON.stringify(scored.reasons),
        warningsJson: JSON.stringify(scored.warnings),
        aiMode: scored.aiMode,
        isSuspicious: scored.isSuspicious,
        suspiciousReason: scored.suspiciousReason,
        status: nextStatus,
      },
      update: {
        score: scored.score,
        breakdownJson: JSON.stringify(scored.breakdown),
        reasonsJson: JSON.stringify(scored.reasons),
        warningsJson: JSON.stringify(scored.warnings),
        aiMode: scored.aiMode,
        isSuspicious: scored.isSuspicious,
        suspiciousReason: scored.suspiciousReason,
        status: nextStatus,
      },
    });

    results.push(saved);
  }

  await prisma.smartMatch.deleteMany({
    where: {
      listingId: listing.id,
      status: { in: ['SUGGESTED', 'FLAGGED'] },
      needId: { notIn: activeNeedIds },
    },
  });

  return results;
}

export async function runFullNeedMatchingSweep({ userId = null, useLLM = false } = {}) {
  const activeNeeds = await prisma.needRequirement.findMany({
    where: { status: { in: ['APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'] } },
    select: { id: true },
  });

  let totalSynced = 0;
  for (const n of activeNeeds) {
    const list = await syncMatchesForNeed(n.id, { useLLM });
    totalSynced += list.length;
  }

  const provider = getAIProviderInfo();
  const log = await prisma.aIExecutionLog.create({
    data: {
      agentName: 'SmartMatchingAgent',
      tier: 'GREEN',
      actionType: 'NEED_MATCH_SWEEP',
      userId,
      inputSummary: `Evaluated ${activeNeeds.length} active requirements against available donations`,
      outputJson: JSON.stringify({ activeNeeds: activeNeeds.length, matchesSynced: totalSynced }),
      reasoningSummary:
        'Evaluated category, semantic overlap, location, quantity, condition, urgency, and food expiry gates.',
      confidence: 0.9,
      status: 'EXECUTED',
    },
  });

  return {
    activeNeeds: activeNeeds.length,
    matchesSynced: totalSynced,
    aiMode: provider.provider,
    logId: log.id,
  };
}

export async function parseNeedFromText(prompt = '') {
  const provider = getAIProviderInfo();
  const text = prompt.trim();
  if (!text) {
    return {
      title: '',
      categorySlug: 'essentials',
      quantityRequired: 1,
      unit: 'items',
      locationCity: '',
      urgency: 'MEDIUM',
      conditionPreference: 'Any',
      description: '',
      suggestions: ['Enter a short description of what your organisation or community needs.'],
      aiMode: provider.provider,
    };
  }

  if (provider.configured) {
    const llm = await callStructuredLLM({
      systemPrompt:
        'Extract structured community need fields from the user text WITHOUT inventing details not present. Allowed categorySlug: food, clothing, books, furniture, essentials. Allowed urgency: LOW, MEDIUM, HIGH, CRITICAL. Output JSON: { title, categorySlug, quantityRequired (int), unit, locationCity, urgency, conditionPreference, description, suggestions (array of strings) }.',
      userPrompt: text,
    });
    if (llm && ['food', 'clothing', 'books', 'furniture', 'essentials'].includes(llm.categorySlug)) {
      return {
        title: String(llm.title || text.slice(0, 80)),
        categorySlug: llm.categorySlug,
        quantityRequired: Math.max(1, parseInt(llm.quantityRequired, 10) || 1),
        unit: String(llm.unit || 'items'),
        locationCity: String(llm.locationCity || ''),
        urgency: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(llm.urgency) ? llm.urgency : 'MEDIUM',
        conditionPreference: String(llm.conditionPreference || 'Any'),
        description: String(llm.description || text),
        suggestions: Array.isArray(llm.suggestions) ? llm.suggestions : [],
        aiMode: provider.provider,
      };
    }
  }

  const lower = text.toLowerCase();
  const qtyMatch = lower.match(/\b(\d{1,4})\b/);
  const quantityRequired = qtyMatch ? Math.max(1, parseInt(qtyMatch[1], 10)) : 1;

  let categorySlug = 'essentials';
  if (/rice|wheat|flour|dal|grain|food|meal|grocer|fruit|milk/.test(lower)) categorySlug = 'food';
  else if (/jacket|coat|blanket|cloth|sweater|shirt|winter|shoe/.test(lower)) categorySlug = 'clothing';
  else if (/book|textbook|ncert|notebook|stationery|school|study/.test(lower)) categorySlug = 'books';
  else if (/desk|table|chair|bed|furniture|utensil|lamp/.test(lower)) categorySlug = 'furniture';

  const cityMatch = text.match(/\bin\s+([A-Z][a-zA-Z\s]{1,25})(?:[.,]|$)/);
  const locationCity = cityMatch ? cityMatch[1].trim() : '';

  let urgency = 'MEDIUM';
  if (/critical|emergency|immediate|today|asap/.test(lower)) urgency = 'CRITICAL';
  else if (/urgent|urgently|soon|priority/.test(lower)) urgency = 'HIGH';

  const suggestions = [];
  if (!locationCity) suggestions.push('Add your city and pickup locality for accurate local matching.');
  if (categorySlug === 'clothing') suggestions.push('Specify sizes or age group (e.g., children vs. adults).');
  if (categorySlug === 'books') suggestions.push('Mention class/grade, subject, and language.');
  if (categorySlug === 'food') suggestions.push('Specify sealed/dry preference and dietary or storage needs.');

  const cleanTitle = text.replace(/^(we\s+)?(urgently\s+)?need\s+/i, '').slice(0, 90);

  return {
    title: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1),
    categorySlug,
    quantityRequired,
    unit: categorySlug === 'food' ? 'packs' : categorySlug === 'books' ? 'books' : 'items',
    locationCity,
    urgency,
    conditionPreference: categorySlug === 'food' ? 'Sealed & Unopened' : 'Good',
    description: text,
    suggestions,
    aiMode: 'local-rules',
  };
}

export async function analyzeNeedSubmission({ title = '', description = '', categorySlug = '', requesterId }) {
  const existingNeeds = await prisma.needRequirement.findMany({
    where: {
      requesterId,
      status: { in: ['PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'PARTIALLY_FULFILLED'] },
    },
    select: { id: true, title: true, categorySlug: true },
  });

  const normTitle = title.trim().toLowerCase();
  const exactDuplicate = existingNeeds.find(
    (n) => n.title.trim().toLowerCase() === normTitle && n.categorySlug === categorySlug
  );

  const suggestions = [];
  if (description.trim().length < 25) {
    suggestions.push('Add more detail on who will receive the items and any sizing/specification needs.');
  }
  if (categorySlug === 'clothing' && !/size|adult|kid|child|men|women|unisex/i.test(description)) {
    suggestions.push('Consider mentioning size range or age group (e.g. children ages 6-12).');
  }
  if (categorySlug === 'books' && !/class|grade|subject|language/i.test(description)) {
    suggestions.push('Mention target grade/level and preferred language.');
  }

  return {
    isDuplicate: Boolean(exactDuplicate),
    duplicateNeedId: exactDuplicate?.id || null,
    suggestions,
  };
}
