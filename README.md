# NEEDNEST — Give More. Waste Less.

NEEDNEST is a full-stack community redistribution, food rescue, beneficiary aid, and verified NGO welfare platform built with React, Tailwind CSS, Express, and Prisma (SQLite locally, PostgreSQL-ready for production).

## Roles & Dashboards

- **Donor (`DONOR`)**: `/dashboard` — Post 10 categories of donations (Food Rescue, Clothes, Blankets & Winter, Education Supplies, Medical, Pet Food, Animal Welfare, Emergency, Furniture, Essentials), contribute financially (`/donate/money`), view AI Smart Matches ("Where Is My Donation Needed?"), track pickups, download/print digital receipts, and file reports.
- **Verified NGO (`NGO`)**: `/ngo/dashboard` — Upload registration certificates (`80G`/`12A`/Trust docs), manage volunteers and service areas, receive Food Rescue deadline alerts, accept matched donations & approved beneficiary cases (blocked until Admin-verified), log distributions with delivery proof photos, and track monthly analytics.
- **Needy People / Beneficiary (`BENEFICIARY`)**: `/beneficiary/dashboard` — Submit assistance requests with optional supporting documents/images, track verification & NGO assignment (`PENDING_VERIFICATION -> VERIFIED -> APPROVED -> NGO_ASSIGNED -> IN_PROGRESS -> FULFILLED`), confirm receipt, and submit feedback while keeping phone/street address private.
- **Administrator (`ADMIN`)**: `/admin` — Review NGO certificates & suspicious profiles, verify/assign beneficiary requests (with duplicate detection), manage user roles & account activation, review Razorpay payments & refunds, investigate complaints, run AI safety scans, tune matching weights, print PDF reports, and export CSV datasets.

## Features & Workflows

- **Food Rescue & Waste Prevention**: Perishable listings track meals served, vegetarian/non-vegetarian tags, preparation time, safe consumption deadlines, and storage notes, automatically notifying nearby verified NGOs and surfacing deadline urgency warnings.
- **AI Smart Need Matching**: Evaluates category, description similarity, geographic Haversine distance (`km`), quantity fit, condition, and urgency with admin-configurable weights and image-assisted classification (`/api/ai/classify`).
- **Razorpay Monetary Relief**: Uses official Razorpay HMAC-SHA256 verification and webhooks when `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` are set, and runs a clearly labelled local test-mode sandbox when omitted.
- **Location & Maps**: Uses Google Maps embed when `VITE_GOOGLE_MAPS_API_KEY` is provided and an interactive privacy-safe coordinate map otherwise, with marketplace distance filtering (`km`).

## Demo Accounts (Seeded)

- **Donor**: `aarav.donor@neednest.example` / `DonorPass123!`
- **Verified NGO**: `care.ngo@neednest.example` / `NgoPass123!`
- **Beneficiary**: `priya.beneficiary@neednest.example` / `BeneficiaryPass123!`
- **Admin**: `admin@neednest.example` / `AdminPass123!`

## Quick Start

```bash
# 1. Install dependencies
npm install
npm --prefix backend install
npm --prefix frontend install

# 2. Push schema & seed database
npx --prefix backend prisma db push
npx --prefix backend prisma generate
npm --prefix backend run db:seed

# 3. Run backend & frontend tests
npm test

# 4. Start development servers
npm run dev
```

Configure `backend/.env` and `frontend/.env` using `backend/.env.example` and `frontend/.env.example`.
