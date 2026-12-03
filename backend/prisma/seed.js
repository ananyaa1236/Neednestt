import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { runFullNeedMatchingSweep, DEFAULT_WEIGHTS } from '../src/services/ai/needMatchingEngine.js';

const prisma = new PrismaClient();

function addDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

export async function seedDatabase(options = { reset: true }) {
  const existingUsers = await prisma.user.count();
  if (!options.reset && existingUsers > 0) {
    return { skipped: true };
  }

  if (options.reset) {
    await prisma.uPIDonation.deleteMany();
    await prisma.complaint.deleteMany();
    await prisma.paymentTransaction.deleteMany();
    await prisma.distributionRecord.deleteMany();
    await prisma.volunteer.deleteMany();
    await prisma.beneficiaryRequest.deleteMany();
    await prisma.smartMatch.deleteMany();
    await prisma.needRequirement.deleteMany();
    await prisma.matchingConfig.deleteMany();
    await prisma.aIApproval.deleteMany();
    await prisma.aIExecutionLog.deleteMany();
    await prisma.adminAuditLog.deleteMany();
    await prisma.report.deleteMany();
    await prisma.supportMessage.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.savedListing.deleteMany();
    await prisma.pickupCoordination.deleteMany();
    await prisma.donationRequest.deleteMany();
    await prisma.donationImage.deleteMany();
    await prisma.donationListing.deleteMany();
    await prisma.nGOVerification.deleteMany();
    await prisma.nGO.deleteMany();
    await prisma.category.deleteMany();
    await prisma.userProfile.deleteMany();
    await prisma.user.deleteMany();
  }

  const categories = await Promise.all([
    prisma.category.create({
      data: {
        slug: 'food',
        name: 'Food & Groceries',
        description: 'Packaged staples, grains, sealed food supplies, and fresh produce with safety checks.',
        icon: 'utensils',
        sortOrder: 1,
      },
    }),
    prisma.category.create({
      data: {
        slug: 'clothing',
        name: 'Clothing',
        description: 'Clean clothes, winter wear, blankets, shoes, and bags in wearable condition.',
        icon: 'shirt',
        sortOrder: 2,
      },
    }),
    prisma.category.create({
      data: {
        slug: 'books',
        name: 'Books & Education',
        description: 'School textbooks, college guides, storybooks, stationery, and school bags.',
        icon: 'book-open',
        sortOrder: 3,
      },
    }),
    prisma.category.create({
      data: {
        slug: 'furniture',
        name: 'Furniture & Home',
        description: 'Tables, chairs, beds, kitchen utensils, and working home appliances.',
        icon: 'armchair',
        sortOrder: 4,
      },
    }),
    prisma.category.create({
      data: {
        slug: 'essentials',
        name: 'Other Essentials',
        description: 'Hygiene kits, personal care supplies, and everyday household necessities.',
        icon: 'package',
        sortOrder: 5,
      },
    }),
    prisma.category.create({
      data: {
        slug: 'medical',
        name: 'Medical Supplies',
        description: 'First-aid kits, sealed bandages, mobility aids, and wellness supplies.',
        icon: 'heart-pulse',
        sortOrder: 6,
      },
    }),
    prisma.category.create({
      data: {
        slug: 'pet-food',
        name: 'Pet Food',
        description: 'Unopened dry kibble, canned pet meals, and pet nutrition supplies.',
        icon: 'paw-print',
        sortOrder: 7,
      },
    }),
    prisma.category.create({
      data: {
        slug: 'animal-welfare',
        name: 'Animal Welfare',
        description: 'Pet beds, leashes, animal shelter blankets, and veterinary care kits.',
        icon: 'dog',
        sortOrder: 8,
      },
    }),
    prisma.category.create({
      data: {
        slug: 'winter',
        name: 'Blankets & Winter Essentials',
        description: 'Thermal wear, quilts, woollens, and cold-weather protection.',
        icon: 'snowflake',
        sortOrder: 9,
      },
    }),
    prisma.category.create({
      data: {
        slug: 'emergency',
        name: 'Emergency Donation',
        description: 'Urgent disaster-relief packs, solar torches, tarpaulins, and emergency kits.',
        icon: 'siren',
        sortOrder: 10,
      },
    }),
  ]);

  const catMap = Object.fromEntries(categories.map((c) => [c.slug, c]));

  const adminHash = await bcrypt.hash('AdminPass123!', 10);
  const donorHash = await bcrypt.hash('DonorPass123!', 10);
  const ngoHash = await bcrypt.hash('NgoPass123!', 10);

  const admin = await prisma.user.create({
    data: {
      email: 'admin@neednest.example',
      passwordHash: adminHash,
      name: 'Meera Nair (Demo Admin)',
      role: 'ADMIN',
      profile: {
        create: {
          city: 'Bengaluru',
          state: 'Karnataka',
          bio: 'Platform Safety & NGO Verification Lead (Demo Account).',
          notifyInApp: true,
        },
      },
    },
  });

  const donor1 = await prisma.user.create({
    data: {
      email: 'ananya.donor@neednest.example',
      passwordHash: donorHash,
      name: 'Ananya Sharma (Demo Donor)',
      role: 'DONOR',
      profile: {
        create: {
          phone: '+91-98000-00101',
          address: '14th Cross, Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          bio: 'Sharing surplus books, winter wear, and sealed pantry staples with nearby families.',
          notifyInApp: true,
        },
      },
    },
  });

  const donor2 = await prisma.user.create({
    data: {
      email: 'rohan.donor@neednest.example',
      passwordHash: donorHash,
      name: 'Rohan Kulkarni (Demo Donor)',
      role: 'DONOR',
      profile: {
        create: {
          phone: '+91-98000-00102',
          address: 'Bandra West',
          city: 'Mumbai',
          state: 'Maharashtra',
          bio: 'Passing along household furniture and community pantry supplies.',
          notifyInApp: true,
        },
      },
    },
  });

  const ngoUser1 = await prisma.user.create({
    data: {
      email: 'care@neednest.example',
      passwordHash: ngoHash,
      name: 'Community Care Collective Lead',
      role: 'NGO',
      profile: {
        create: {
          city: 'Bengaluru',
          state: 'Karnataka',
          bio: 'Coordinator for Community Care Collective (Demo NGO).',
          notifyInApp: true,
        },
      },
    },
  });

  const ngoUser2 = await prisma.user.create({
    data: {
      email: 'udaan@neednest.example',
      passwordHash: ngoHash,
      name: 'Udaan Learning Circle Lead',
      role: 'NGO',
      profile: {
        create: {
          city: 'Mumbai',
          state: 'Maharashtra',
          bio: 'Education coordinator for Udaan Learning Circle (Demo NGO).',
          notifyInApp: true,
        },
      },
    },
  });

  const ngoUser3 = await prisma.user.create({
    data: {
      email: 'harbor@neednest.example',
      passwordHash: ngoHash,
      name: 'Harbor Grain Network Lead',
      role: 'NGO',
      profile: {
        create: {
          city: 'Pune',
          state: 'Maharashtra',
          bio: 'Applicant coordinator for Harbor Grain Network (Demo NGO).',
          notifyInApp: true,
        },
      },
    },
  });

  const ngo1 = await prisma.nGO.create({
    data: {
      userId: ngoUser1.id,
      name: 'Community Care Collective (Demo NGO)',
      description:
        'Illustrative demo organisation redistributing winter clothing, hygiene kits, and sealed dry groceries to urban shelters and community kitchens.',
      registrationNumber: 'DEMO-REG-KA-2024-019',
      address: '42 Residency Road, Shanthala Nagar',
      city: 'Bengaluru',
      areasServed: JSON.stringify(['Indiranagar', 'Koramangala', 'Shivajinagar', 'Bengaluru Central']),
      email: 'care@neednest.example',
      phone: '+91-80-4000-0101',
      website: 'https://neednest.example/demo-ngo/community-care',
      acceptedCategories: JSON.stringify(['food', 'clothing', 'essentials']),
      operatingHours: 'Mon–Sat, 9:00 AM – 6:30 PM',
      collectionInfo: 'Volunteer van pickups within 10 km for bulk donations; drop-off desk open daily.',
      verificationStatus: 'VERIFIED',
      isDemo: true,
      verifications: {
        create: {
          documentType: 'Demo Society Registration Certificate',
          documentRef: 'DEMO-CERT-001',
          notes: 'Demo verification approved by Admin for prototype demonstration.',
          status: 'VERIFIED',
          reviewedById: admin.id,
          reviewedAt: new Date(),
        },
      },
    },
  });

  const ngo2 = await prisma.nGO.create({
    data: {
      userId: ngoUser2.id,
      name: 'Udaan Learning Circle (Demo NGO)',
      description:
        'Illustrative demo education collective connecting donated textbooks, notebooks, school bags, and study furniture with community learning centres.',
      registrationNumber: 'DEMO-REG-MH-2024-084',
      address: '18 Chapel Road, Bandra West',
      city: 'Mumbai',
      areasServed: JSON.stringify(['Bandra', 'Dadar', 'Andheri', 'Dharavi']),
      email: 'udaan@neednest.example',
      phone: '+91-22-4000-0202',
      website: 'https://neednest.example/demo-ngo/udaan',
      acceptedCategories: JSON.stringify(['books', 'furniture', 'clothing']),
      operatingHours: 'Tue–Sun, 10:00 AM – 5:00 PM',
      collectionInfo: 'Book-box pickups arranged every Wednesday and Saturday.',
      verificationStatus: 'VERIFIED',
      isDemo: true,
      verifications: {
        create: {
          documentType: 'Demo Public Trust Deed',
          documentRef: 'DEMO-CERT-002',
          notes: 'Demo verification approved by Admin for prototype demonstration.',
          status: 'VERIFIED',
          reviewedById: admin.id,
          reviewedAt: new Date(),
        },
      },
    },
  });

  const ngo3 = await prisma.nGO.create({
    data: {
      userId: ngoUser3.id,
      name: 'Harbor Grain Network (Demo NGO)',
      description:
        'Illustrative demo organisation awaiting administrator verification to collect surplus packaged grains and hygiene supplies.',
      registrationNumber: 'DEMO-REG-MH-2026-312',
      address: '7 FC Road, Shivajinagar',
      city: 'Pune',
      areasServed: JSON.stringify(['Shivajinagar', 'Kothrud', 'Deccan']),
      email: 'harbor@neednest.example',
      phone: '+91-20-4000-0303',
      website: 'https://neednest.example/demo-ngo/harbor',
      acceptedCategories: JSON.stringify(['food', 'essentials']),
      operatingHours: 'Mon–Fri, 9:30 AM – 5:30 PM',
      collectionInfo: 'Scheduled evening pickups for sealed pantry food.',
      verificationStatus: 'PENDING',
      isDemo: true,
      verifications: {
        create: {
          documentType: 'Demo NGO Darpan & 12A Filing',
          documentRef: 'DEMO-CERT-PENDING-003',
          notes: 'Submitted for administrator review.',
          status: 'PENDING',
        },
      },
    },
  });

  const listing1 = await prisma.donationListing.create({
    data: {
      donorId: donor1.id,
      categoryId: catMap.food.id,
      categorySlug: 'food',
      title: 'Sealed Whole Wheat Flour & Toor Dal Packs (Demo)',
      description:
        'Unopened retail packs of whole wheat atta (5 kg x 4) and toor dal (1 kg x 6) left over from a community drive. Stored in a dry kitchen pantry.',
      condition: 'Sealed & Unopened',
      quantityTotal: 10,
      quantityAvailable: 10,
      unit: 'packs',
      locationCity: 'Bengaluru',
      locationArea: 'Indiranagar',
      pickupNotes: 'Available weekdays after 5 PM or weekend mornings.',
      status: 'AVAILABLE',
      isDemo: true,
      foodSafetyConfirmed: true,
      expiryDate: addDays(95),
      storageConditions: 'Cool, dry pantry away from direct sunlight',
      packagingStatus: 'Factory sealed original packs',
      highRiskFood: false,
      metadataJson: JSON.stringify({
        foodType: 'Dry grains & pulses',
        allergens: 'Contains wheat/gluten',
        dietaryTag: 'Vegetarian / Shelf-stable',
      }),
      images: {
        create: [
          {
            url: '/api/placeholder-image/food?label=Grains+%26+Pulses',
            altText: 'Sealed wheat flour and pulses packs',
            isPrimary: true,
          },
        ],
      },
    },
  });

  const listing2 = await prisma.donationListing.create({
    data: {
      donorId: donor1.id,
      categoryId: catMap.books.id,
      categorySlug: 'books',
      title: 'Class 9 & 10 NCERT Science + Maths Textbooks Set (Demo)',
      description:
        'Complete set of lightly used CBSE/NCERT textbooks with clean pages, plus 12 unused ruled notebooks and a geometry box.',
      condition: 'Like new',
      quantityTotal: 4,
      quantityAvailable: 4,
      unit: 'sets',
      locationCity: 'Bengaluru',
      locationArea: 'Indiranagar',
      pickupNotes: 'Can hand over at Indiranagar metro gate or doorstep pickup.',
      status: 'AVAILABLE',
      isDemo: true,
      metadataJson: JSON.stringify({
        bookName: 'NCERT Class 9 & 10 Science & Mathematics',
        classOrLevel: 'Class 9–10 (Secondary)',
        subject: 'Science & Mathematics',
        language: 'English',
      }),
      images: {
        create: [
          {
            url: '/api/placeholder-image/books?label=NCERT+Textbooks',
            altText: 'Stack of textbooks and notebooks',
            isPrimary: true,
          },
        ],
      },
    },
  });

  const listing3 = await prisma.donationListing.create({
    data: {
      donorId: donor1.id,
      categoryId: catMap.clothing.id,
      categorySlug: 'clothing',
      title: 'Warm Fleece Blankets & Winter Jackets (Demo)',
      description:
        'Freshly laundered adult unisex fleece blankets and 6 insulated winter jackets in clean wearable condition.',
      condition: 'Good',
      quantityTotal: 12,
      quantityAvailable: 9,
      unit: 'pieces',
      locationCity: 'Bengaluru',
      locationArea: 'Koramangala',
      pickupNotes: 'Packed in two breathable cotton laundry bags.',
      status: 'PARTIALLY_CLAIMED',
      isDemo: true,
      metadataJson: JSON.stringify({
        clothingType: 'Winter jackets & blankets',
        size: 'M / L / Free size blankets',
        suitability: 'Adults (Unisex)',
      }),
      images: {
        create: [
          {
            url: '/api/placeholder-image/clothing?label=Winter+Wear',
            altText: 'Folded winter jackets and blankets',
            isPrimary: true,
          },
        ],
      },
    },
  });

  const listing4 = await prisma.donationListing.create({
    data: {
      donorId: donor2.id,
      categoryId: catMap.furniture.id,
      categorySlug: 'furniture',
      title: 'Solid Wood Study Desk & Two Chairs (Demo)',
      description:
        'Sturdy teak-finish study desk with drawer and two ergonomic wooden chairs. Ideal for a community study room or student household.',
      condition: 'Good',
      quantityTotal: 1,
      quantityAvailable: 1,
      unit: 'set',
      locationCity: 'Mumbai',
      locationArea: 'Bandra West',
      pickupNotes: 'Ground floor pickup; elevator not needed. Needs a small carrier van.',
      status: 'AVAILABLE',
      isDemo: true,
      metadataJson: JSON.stringify({
        dimensions: '120 cm x 60 cm x 75 cm',
        workingStatus: 'Fully intact, drawer slides smoothly',
        pickupRequirements: 'Two people + compact tempo/van recommended',
      }),
      images: {
        create: [
          {
            url: '/api/placeholder-image/furniture?label=Study+Desk',
            altText: 'Wooden study desk and chairs',
            isPrimary: true,
          },
        ],
      },
    },
  });

  const listing5 = await prisma.donationListing.create({
    data: {
      donorId: donor2.id,
      categoryId: catMap.essentials.id,
      categorySlug: 'essentials',
      title: 'Unopened Family Hygiene & First-Aid Kits (Demo)',
      description:
        'Sealed family hygiene packs containing soap bars, toothbrushes, sanitary pads, hand sanitizer, and basic bandage rolls.',
      condition: 'Like new',
      quantityTotal: 15,
      quantityAvailable: 15,
      unit: 'kits',
      locationCity: 'Mumbai',
      locationArea: 'Dadar',
      pickupNotes: 'Boxed and ready for NGO van pickup.',
      status: 'AVAILABLE',
      isDemo: true,
      metadataJson: JSON.stringify({
        essentialType: 'Hygiene & basic first-aid',
        sealStatus: 'Factory sealed individual pouches',
      }),
      images: {
        create: [
          {
            url: '/api/placeholder-image/essentials?label=Hygiene+Kits',
            altText: 'Sealed hygiene kits',
            isPrimary: true,
          },
        ],
      },
    },
  });

  const listing6 = await prisma.donationListing.create({
    data: {
      donorId: donor2.id,
      categoryId: catMap.food.id,
      categorySlug: 'food',
      title: 'Fresh Alphonso Mangoes & Apples Crates (Demo)',
      description:
        'Surplus orchard crates of fresh apples and mangoes from a residential co-op order. Best collected within 48 hours.',
      condition: 'Fresh Produce',
      quantityTotal: 6,
      quantityAvailable: 6,
      unit: 'crates',
      locationCity: 'Mumbai',
      locationArea: 'Bandra West',
      pickupNotes: 'Prefer morning collection between 8 AM and 11 AM.',
      status: 'FLAGGED',
      isDemo: true,
      foodSafetyConfirmed: true,
      expiryDate: addDays(3),
      storageConditions: 'Keep cool & ventilated; refrigerate ripe fruit',
      packagingStatus: 'Ventilated cardboard crates',
      highRiskFood: true,
      metadataJson: JSON.stringify({
        foodType: 'Fresh perishable produce',
        allergens: 'None',
        dietaryTag: 'Fresh fruit',
      }),
      images: {
        create: [
          {
            url: '/api/placeholder-image/food?label=Fresh+Produce',
            altText: 'Fresh fruit crates',
            isPrimary: true,
          },
        ],
      },
    },
  });

  const listing7 = await prisma.donationListing.create({
    data: {
      donorId: donor1.id,
      categoryId: catMap.books.id,
      categorySlug: 'books',
      title: 'Illustrated Children Storybooks & Art Supplies (Demo)',
      description:
        'Collection of 20 bilingual storybooks for ages 6–11 along with unused crayons and drawing pads.',
      condition: 'Like new',
      quantityTotal: 1,
      quantityAvailable: 0,
      unit: 'bundle',
      locationCity: 'Bengaluru',
      locationArea: 'Indiranagar',
      pickupNotes: 'Already handed over to Community Care Collective.',
      status: 'COMPLETED',
      isDemo: true,
      metadataJson: JSON.stringify({
        bookName: 'Bilingual Children Storybooks Bundle',
        classOrLevel: 'Primary (Ages 6–11)',
        subject: 'Reading & Art',
        language: 'English & Hindi',
      }),
      images: {
        create: [
          {
            url: '/api/placeholder-image/books?label=Storybooks',
            altText: 'Children storybooks bundle',
            isPrimary: true,
          },
        ],
      },
    },
  });

  // Active request in PICKUP_COORDINATION
  const req1 = await prisma.donationRequest.create({
    data: {
      listingId: listing3.id,
      requesterId: ngoUser1.id,
      ngoId: ngo1.id,
      quantityRequested: 3,
      message: 'Community Care Collective would like 3 winter jackets for our Koramangala evening shelter drive.',
      status: 'PICKUP_COORDINATION',
      pickup: {
        create: {
          proposedDate: addDays(2).toISOString().slice(0, 10),
          proposedWindow: '4:00 PM – 6:00 PM',
          pickupAddress: 'Koramangala 4th Block Community Gate',
          contactNote: 'Volunteer driver Arjun will call upon arrival.',
          confirmedByDonor: true,
          confirmedByRequester: false,
          notes: 'Awaiting requester confirmation of the 4–6 PM window before marking scheduled.',
        },
      },
    },
  });

  // Completed request for impact statistics & history
  await prisma.donationRequest.create({
    data: {
      listingId: listing7.id,
      requesterId: ngoUser1.id,
      ngoId: ngo1.id,
      quantityRequested: 1,
      message: 'For our weekend children reading corner.',
      status: 'COMPLETED',
      pickup: {
        create: {
          proposedDate: addDays(-3).toISOString().slice(0, 10),
          proposedWindow: '11:00 AM – 12:30 PM',
          pickupAddress: 'Indiranagar 14th Cross',
          confirmedByDonor: true,
          confirmedByRequester: true,
          scheduledAt: addDays(-3),
          completedAt: addDays(-2),
          notes: 'Handover completed smoothly.',
        },
      },
    },
  });

  // Pending request from Udaan on Desk
  await prisma.donationRequest.create({
    data: {
      listingId: listing4.id,
      requesterId: ngoUser2.id,
      ngoId: ngo2.id,
      quantityRequested: 1,
      message: 'This desk set would equip our Bandra tutoring room.',
      status: 'PENDING',
    },
  });

  await prisma.savedListing.create({
    data: {
      userId: ngoUser1.id,
      listingId: listing1.id,
    },
  });

  await prisma.notification.createMany({
    data: [
      {
        userId: donor1.id,
        type: 'REQUEST',
        title: 'Pickup coordination update',
        message: `Community Care Collective requested 3 pieces from "${listing3.title}". Confirm the pickup window to schedule.`,
        link: `/requests/${req1.id}`,
      },
      {
        userId: donor2.id,
        type: 'REQUEST',
        title: 'New donation request received',
        message: `Udaan Learning Circle requested "${listing4.title}". Review and accept or decline.`,
        link: '/requests',
      },
      {
        userId: ngoUser1.id,
        type: 'VERIFICATION',
        title: 'NGO verification active',
        message: 'Your demo NGO profile is marked Verified and visible in the NEEDNEST NGO Directory.',
        link: '/ngo/dashboard',
      },
      {
        userId: admin.id,
        type: 'AI_ALERT',
        title: 'AI Governance review pending',
        message: '2 items await human administrator approval: 1 high-risk short-expiry food listing and 1 pending NGO verification.',
        link: '/admin',
      },
    ],
  });

  const aiLogFood = await prisma.aIExecutionLog.create({
    data: {
      agentName: 'FoodSafetyAssistanceAgent',
      tier: 'RED',
      actionType: 'HIGH_RISK_FOOD_FLAG',
      userId: donor2.id,
      listingId: listing6.id,
      inputSummary: 'Fresh Alphonso Mangoes & Apples Crates — 3 days remaining shelf life',
      outputJson: JSON.stringify({
        riskLevel: 'HIGH',
        flags: ['Short shelf-life (<= 3 days)', 'Perishable fresh produce requires prompt cold/ventilated pickup'],
        reminders: [
          'AI does not certify food safety. Donor and recipient must inspect freshness before handover.',
          'Prioritize same-day or next-morning pickup.',
        ],
        requiresManualReview: true,
      }),
      reasoningSummary:
        'Perishable produce expiring within 3 days was flagged RED for human moderator confirmation before broad marketplace visibility.',
      confidence: 0.91,
      status: 'AWAITING_APPROVAL',
    },
  });

  const aiLogNgo = await prisma.aIExecutionLog.create({
    data: {
      agentName: 'AdminMonitoringAgent',
      tier: 'RED',
      actionType: 'NGO_APPLICATION_PRECHECK',
      userId: ngoUser3.id,
      ngoId: ngo3.id,
      inputSummary: 'NGO application: Harbor Grain Network (Demo NGO) — Reg DEMO-REG-MH-2026-312',
      outputJson: JSON.stringify({
        completenessScore: 0.92,
        checks: ['Registration reference format present', 'Service areas listed', 'Needs human verification of registration certificate'],
        recommendedHumanAction: 'Verify registration certificate DEMO-CERT-PENDING-003 before granting Verified badge.',
      }),
      reasoningSummary:
        'NGO verification cannot be granted automatically. Escalated to administrator queue for human document inspection.',
      confidence: 0.88,
      status: 'AWAITING_APPROVAL',
    },
  });

  await prisma.aIExecutionLog.create({
    data: {
      agentName: 'SmartMatchingAgent',
      tier: 'GREEN',
      actionType: 'MATCH_RECOMMENDATION',
      userId: ngoUser1.id,
      listingId: listing1.id,
      ngoId: ngo1.id,
      inputSummary: 'Matched sealed dry grains in Indiranagar, Bengaluru with verified local NGOs',
      outputJson: JSON.stringify({
        matchScore: 94,
        matchedNgo: ngo1.name,
        reasons: ['Same city (Bengaluru)', 'Serves Indiranagar', 'Accepts Food & Groceries', 'Verified NGO status'],
      }),
      reasoningSummary: 'Strong geographic and category overlap with verified NGO Community Care Collective.',
      confidence: 0.94,
      status: 'EXECUTED',
    },
  });

  await prisma.aIApproval.createMany({
    data: [
      {
        logId: aiLogFood.id,
        targetType: 'HIGH_RISK_FOOD',
        targetId: listing6.id,
        riskTier: 'RED',
        summary: 'Short-expiry perishable produce listing requires administrator safety review before publishing.',
        status: 'PENDING',
      },
      {
        logId: aiLogNgo.id,
        targetType: 'NGO_VERIFICATION',
        targetId: ngo3.id,
        riskTier: 'RED',
        summary: 'Pending NGO verification for Harbor Grain Network (Demo NGO) — requires human certificate verification.',
        status: 'PENDING',
      },
    ],
  });

  await prisma.adminAuditLog.createMany({
    data: [
      {
        adminId: admin.id,
        action: 'VERIFY_NGO',
        targetType: 'NGO',
        targetId: ngo1.id,
        detailsJson: JSON.stringify({ ngoName: ngo1.name, status: 'VERIFIED', note: 'Demo seed verification' }),
      },
      {
        adminId: admin.id,
        action: 'VERIFY_NGO',
        targetType: 'NGO',
        targetId: ngo2.id,
        detailsJson: JSON.stringify({ ngoName: ngo2.name, status: 'VERIFIED', note: 'Demo seed verification' }),
      },
    ],
  });

  await prisma.report.create({
    data: {
      reporterId: donor1.id,
      listingId: listing6.id,
      type: 'FOOD_SAFETY',
      reason: 'Short expiry window confirmation needed',
      details: 'Demo report: please verify morning collection window for fresh fruit crates.',
      status: 'OPEN',
    },
  });

  await prisma.matchingConfig.create({
    data: {
      id: 'default',
      ...DEFAULT_WEIGHTS,
      updatedById: admin.id,
    },
  });

  await prisma.needRequirement.create({
    data: {
      requesterId: ngoUser1.id,
      ngoId: ngo1.id,
      categoryId: catMap.clothing.id,
      categorySlug: 'clothing',
      title: 'Winter Jackets & Fleece Blankets for Evening Shelters (Demo)',
      description:
        'Needed for our Koramangala and Indiranagar night-shelter warmth drive. Clean adult or youth jackets and fleece blankets.',
      quantityRequired: 20,
      quantityCommitted: 3,
      quantityFulfilled: 0,
      unit: 'pieces',
      conditionPreference: 'Good',
      locationCity: 'Bengaluru',
      locationArea: 'Koramangala',
      urgency: 'HIGH',
      requiredByDate: addDays(14),
      additionalNotes: 'Volunteer van pickup available within 10 km.',
      status: 'PARTIALLY_FULFILLED',
      reviewedById: admin.id,
      reviewedAt: new Date(),
      isDemo: true,
    },
  });

  await prisma.needRequirement.create({
    data: {
      requesterId: ngoUser1.id,
      ngoId: ngo1.id,
      categoryId: catMap.food.id,
      categorySlug: 'food',
      title: 'Sealed Dry Grains, Atta & Pulses Packs (Demo)',
      description:
        'Factory-sealed whole wheat flour, rice, and toor dal for weekly family ration kits in Bengaluru.',
      quantityRequired: 12,
      quantityCommitted: 0,
      quantityFulfilled: 0,
      unit: 'packs',
      conditionPreference: 'Sealed & Unopened',
      locationCity: 'Bengaluru',
      locationArea: 'Indiranagar',
      urgency: 'HIGH',
      requiredByDate: addDays(10),
      status: 'ACTIVE',
      reviewedById: admin.id,
      reviewedAt: new Date(),
      isDemo: true,
    },
  });

  await prisma.needRequirement.create({
    data: {
      requesterId: ngoUser2.id,
      ngoId: ngo2.id,
      categoryId: catMap.furniture.id,
      categorySlug: 'furniture',
      title: 'Study Desks & Chairs for Bandra Tutoring Room (Demo)',
      description:
        'Sturdy wooden study desks and chairs for our community evening tutoring centre.',
      quantityRequired: 2,
      quantityCommitted: 0,
      quantityFulfilled: 0,
      unit: 'set',
      conditionPreference: 'Good',
      locationCity: 'Mumbai',
      locationArea: 'Bandra West',
      urgency: 'MEDIUM',
      requiredByDate: addDays(21),
      status: 'ACTIVE',
      reviewedById: admin.id,
      reviewedAt: new Date(),
      isDemo: true,
    },
  });

  const pendingNeed = await prisma.needRequirement.create({
    data: {
      requesterId: ngoUser2.id,
      ngoId: ngo2.id,
      categoryId: catMap.books.id,
      categorySlug: 'books',
      title: 'Secondary School Science & Maths Textbooks (Demo)',
      description:
        'Clean NCERT or state-board science and mathematics textbooks for Bandra community study circle.',
      quantityRequired: 8,
      unit: 'sets',
      conditionPreference: 'Good',
      locationCity: 'Mumbai',
      locationArea: 'Bandra West',
      urgency: 'MEDIUM',
      requiredByDate: addDays(30),
      status: 'PENDING_REVIEW',
      isDemo: true,
    },
  });

  const needLog = await prisma.aIExecutionLog.create({
    data: {
      agentName: 'AdminMonitoringAgent',
      tier: 'YELLOW',
      actionType: 'NEED_SUBMISSION_REVIEW',
      userId: ngoUser2.id,
      ngoId: ngo2.id,
      inputSummary: `New requirement: "${pendingNeed.title}" (8 sets in Mumbai)`,
      outputJson: JSON.stringify({ requiresHumanApproval: true }),
      reasoningSummary: 'New requirement awaits administrator review before publishing.',
      confidence: 0.9,
      status: 'AWAITING_APPROVAL',
    },
  });

  await prisma.aIApproval.create({
    data: {
      logId: needLog.id,
      targetType: 'NEED_VERIFICATION',
      targetId: pendingNeed.id,
      riskTier: 'YELLOW',
      summary: `Review need requirement "${pendingNeed.title}" from ${ngo2.name}`,
      status: 'PENDING',
    },
  });

  await runFullNeedMatchingSweep({ userId: admin.id });

  // Seed Demo Beneficiary Account, Volunteer, Distribution, and Test Payment Receipt
  const benHash = await bcrypt.hash('BeneficiaryPass123!', 10);
  const beneficiaryUser = await prisma.user.create({
    data: {
      email: 'priya.beneficiary@neednest.example',
      passwordHash: benHash,
      name: 'Priya Verma (Demo Beneficiary)',
      role: 'BENEFICIARY',
      profile: {
        create: {
          phone: '+91-98000-00909',
          address: 'Sector 4 Community Block',
          city: 'Bengaluru',
          state: 'Karnataka',
          latitude: 12.9716,
          longitude: 77.5946,
          bio: 'Community family seeking winter blankets and school supplies (Demo Account).',
          notifyInApp: true,
        },
      },
    },
  });

  await prisma.beneficiaryRequest.create({
    data: {
      beneficiaryId: beneficiaryUser.id,
      categorySlug: 'books',
      title: 'Class 9 Science & Maths Study Books (Demo)',
      quantity: 1,
      unit: 'set',
      description: 'Looking for secondary school science and maths textbooks for upcoming board exam prep.',
      locationCity: 'Bengaluru',
      locationArea: 'Koramangala',
      latitude: 12.9352,
      longitude: 77.6245,
      urgency: 'HIGH',
      status: 'APPROVED',
      assignedNgoId: ngo1.id,
      verifiedById: admin.id,
      verifiedAt: new Date(),
      isDemo: true,
    },
  });

  const volunteer1 = await prisma.volunteer.create({
    data: {
      ngoId: ngo1.id,
      name: 'Arjun Rao (Demo Volunteer)',
      phone: '+91-98000-00333',
      email: 'arjun.vol@neednest.example',
      area: 'Indiranagar & Koramangala',
      vehicleType: 'Electric Cargo Van',
      isAvailable: true,
    },
  });

  await prisma.distributionRecord.create({
    data: {
      ngoId: ngo1.id,
      listingId: listing7.id,
      volunteerId: volunteer1.id,
      mealsServed: 45,
      beneficiariesHelped: 18,
      quantityDistributed: 1,
      notes: 'Demo distribution record: Children reading corner & community meal kit drive completed.',
      distributedAt: addDays(-2),
    },
  });

  await prisma.paymentTransaction.create({
    data: {
      donorId: donor1.id,
      donorName: donor1.name,
      donorEmail: donor1.email,
      ngoId: ngo1.id,
      amount: 500,
      currency: 'INR',
      method: 'UPI',
      purpose: 'Food Rescue',
      provider: 'razorpay-sandbox',
      razorpayOrderId: 'order_test_demo_seed_001',
      razorpayPaymentId: 'pay_test_demo_seed_001',
      receiptNumber: 'NN-RCPT-DEMO-001',
      status: 'PAID',
      notes: 'Demo test-mode contribution receipt',
    },
  });

  await prisma.uPIDonation.createMany({
    data: [
      {
        donorId: donor1.id,
        donorName: 'Ananya Sharma (Demo Donor)',
        amount: 500,
        currency: 'INR',
        receiverName: 'Varun',
        receiverUpiId: 'va.run@ptyes',
        paymentMethod: 'Google Pay / UPI',
        paymentType: 'Direct UPI Payment',
        upiUri: 'upi://pay?pa=va.run@ptyes&pn=Varun&am=500&cu=INR&tn=NEEDNEST%20Donation',
        transactionRef: 'DEMO-UTR-880001',
        paymentStatus: 'VERIFIED',
        donationMessage: 'Demo verified test contribution for community food kits.',
        receiptNumber: 'NN-UPI-DEMO-001',
        verifiedAt: addDays(-1),
        adminVerificationRef: 'DEMO-GPAY-BANK-REF-001',
        verifiedById: admin.id,
      },
      {
        donorId: donor1.id,
        donorName: 'Ananya Sharma (Demo Donor)',
        amount: 100,
        currency: 'INR',
        receiverName: 'Varun',
        receiverUpiId: 'va.run@ptyes',
        paymentMethod: 'Google Pay / UPI',
        paymentType: 'Direct UPI Payment',
        upiUri: 'upi://pay?pa=va.run@ptyes&pn=Varun&am=100&cu=INR&tn=NEEDNEST%20Donation',
        transactionRef: 'DEMO-UTR-880002',
        paymentStatus: 'PENDING_VERIFICATION',
        donationMessage: 'Demo pending verification UPI submission.',
      },
    ],
  });

  return { skipped: false, seeded: true };
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seedDatabase({ reset: true })
    .then((res) => {
      console.log('NEEDNEST seed completed:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
