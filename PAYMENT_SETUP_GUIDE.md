# NEEDNEST Direct UPI Payment Setup & Verification Guide

This guide explains how the **Direct UPI Donation Portal** works inside NEEDNEST and how administrators verify real donations safely without fake payment confirmations.

---

## 1. Confirmed Receiving Account Configuration

- **Receiver Name:** `Varun`
- **Receiving UPI ID:** `va.run@ptyes`
- **Payment Method:** `Google Pay / UPI`
- **Currency:** `INR`
- **Payment Type:** `Direct UPI Payment`
- **Reference Static QR Image:** `frontend/public/payment/neednest-upi-qr.jpg`

> **Important:** The receiving UPI ID (`va.run@ptyes`) and receiver name (`Varun`) are enforced server-side inside `backend/src/routes/payments.js` (`UPI_CONFIG`). Frontend requests cannot override the receiver UPI ID or spoof a payment status.

---

## 2. How Dynamic QR vs. Reference Static QR Works

1. **Donor selects an amount** (`₹50`, `₹100`, `₹200`, `₹500`, `₹1000`, or a custom INR amount) on `/donate-money` (`DonateMoneyPage.jsx`), enters their name and optional message, and clicks **Proceed to Payment**.
2. **Dynamic QR generation (`qrcode` library):**
   NEEDNEST generates a dynamic UPI QR code using the exact URI format:
   ```text
   upi://pay?pa=va.run@ptyes&pn=Varun&am=AMOUNT&cu=INR&tn=NEEDNEST%20Donation
   ```
   When scanned with Google Pay, Paytm, PhonePe, or BHIM, the payer's app automatically fills in `va.run@ptyes`, `Varun`, and the exact `₹AMOUNT`.
3. **Original Static Reference QR (`frontend/public/payment/neednest-upi-qr.jpg`):**
   Your uploaded QR image is included as an optional reference view on the payment screen. Because a static QR does not embed a custom amount, the UI clearly warns donors to type the amount manually if they scan the static image instead of the dynamic QR.
4. **Open UPI App & Copy UPI ID:**
   - **Open UPI App** triggers the generated `upi://pay?...` deep link on mobile devices.
   - **Copy UPI ID** copies `va.run@ptyes` cleanly to the clipboard.

---

## 3. Why Payments Start as `PENDING_VERIFICATION`

Direct UPI deep links and QR scans do **not** send an automatic bank webhook to your server. Therefore, NEEDNEST **never** marks a donation as paid/verified just because:
- A QR code was generated or scanned
- The donor clicked **Open UPI App**
- The donor typed a transaction reference number

When the donor submits their UPI Reference / UTR ID (`POST /api/payments/upi/submit`):
- The backend validates the amount (`₹1`–`₹5,00,000`), enforces a unique `transactionRef` (blocking duplicate UTR submissions with HTTP `409`), and saves the record in `UPIDonation` with `paymentStatus = "PENDING_VERIFICATION"`.
- Administrators receive an in-app notification to review the submission.

---

## 4. How an Administrator Verifies Real Payments

1. Sign in as an **Admin** (`ADMIN` role) and open **Admin & AI Governance → Payment Management**.
2. Review each `PENDING_VERIFICATION` row:
   - **Donor Name**
   - **Amount (`₹... INR`)**
   - **Submitted Transaction Reference / UTR**
   - **Timestamp & Donation Message**
3. **Check your real receiving account (Google Pay / Paytm / Bank Statement for `va.run@ptyes`):**
   - Confirm the exact INR amount was actually credited.
   - Match the 12-digit UPI Reference / UTR number against your UPI app history or bank statement.
4. **Record the Decision in NEEDNEST:**
   - Click **Verify Payment** and enter your **Admin Verification Reference** (for example, your bank/Google Pay statement reference).
     - NEEDNEST marks the record `VERIFIED`, sets `verifiedAt`, issues a unique receipt number (`NN-UPI-...`), logs `VERIFY_UPI_DONATION` in `AdminAuditLog`, and notifies the donor.
   - Or click **Reject Claim** and enter a reason if no matching credit exists in the account.
     - NEEDNEST marks the record `REJECTED`, logs `REJECT_UPI_DONATION` in `AdminAuditLog`, and notifies the donor.

---

## 5. Donor History & Receipts

- Signed-in donors view their own submissions under **Donor Dashboard → Donation History & Receipts** (`GET /api/payments/upi/my`).
- Official printable receipts (`GET /api/payments/upi/:id/receipt`) are **only** unlocked once an administrator has marked the payment `VERIFIED`.
- Donors can never access another user's donations or modify payment statuses (`PATCH /api/payments/upi/:id/status` returns `403 Forbidden`).

---

## 6. Database & Security Summary

- **Prisma Model:** `UPIDonation` in `backend/prisma/schema.prisma` and `backend/prisma/schema.postgresql.prisma`
- **Rate Limiting:** `upiSubmitLimiter` limits submissions to 20 per 15 minutes per IP in normal/production mode (plus global `/api/payments` limiter).
- **Duplicate Prevention:** Unique constraint on normalized uppercase `transactionRef` in Prisma + explicit `409 Conflict` check.
- **Audit Trail:** Every verification or rejection writes a permanent `AdminAuditLog` entry with admin ID, target ID, and verification reference details.
