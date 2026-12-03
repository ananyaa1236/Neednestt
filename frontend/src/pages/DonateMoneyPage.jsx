import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  IndianRupee,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  Clock,
  Smartphone,
  QrCode,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ErrorBanner, StatusBadge } from '../components/UIState';

const PRESET_AMOUNTS = [50, 100, 200, 500, 1000];
const DEFAULT_UPI_CONFIG = {
  receiverName: 'Varun',
  receiverUpiId: 'va.run@ptyes',
  paymentMethod: 'Google Pay / UPI',
  currency: 'INR',
  paymentType: 'Direct UPI Payment',
  referenceQrPath: '/payment/neednest-upi-qr.jpg',
};

export function buildUpiPaymentUri(amount) {
  const num = Number(amount);
  const formatted = Number.isInteger(num)
    ? String(num)
    : num.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `upi://pay?pa=va.run@ptyes&pn=Varun&am=${formatted}&cu=INR&tn=NEEDNEST%20Donation`;
}

export default function DonateMoneyPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [config, setConfig] = useState(DEFAULT_UPI_CONFIG);
  const [selectedPreset, setSelectedPreset] = useState(100);
  const [customAmount, setCustomAmount] = useState('');
  const [donorName, setDonorName] = useState(user?.name || '');
  const [donationMessage, setDonationMessage] = useState('');

  const [step, setStep] = useState('select'); // select | pay | submitted
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrGenerating, setQrGenerating] = useState(false);
  const [showStaticQr, setShowStaticQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const [transactionRef, setTransactionRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRecord, setSubmittedRecord] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.name && !donorName) {
      setDonorName(user.name);
    }
  }, [user?.name]);

  useEffect(() => {
    apiFetch('/api/payments/upi/config')
      .then((res) => {
        if (res?.receiverUpiId) setConfig(res);
      })
      .catch(() => {});
  }, []);

  const activeAmount = customAmount.trim() !== '' ? Number(customAmount) : Number(selectedPreset);
  const isAmountValid = Number.isFinite(activeAmount) && activeAmount >= 1 && activeAmount <= 500000;
  const upiUri = isAmountValid ? buildUpiPaymentUri(activeAmount) : '';

  useEffect(() => {
    if (step !== 'pay' || !upiUri) return;
    let cancelled = false;
    setQrGenerating(true);
    QRCode.toDataURL(upiUri, {
      width: 280,
      margin: 2,
      color: { dark: '#0E332B', light: '#FFFEFA' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      })
      .finally(() => {
        if (!cancelled) setQrGenerating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [step, upiUri]);

  const handleProceedToPayment = (e) => {
    e.preventDefault();
    setError('');
    if (!isAmountValid) {
      setError('Please enter a valid donation amount between ₹1 and ₹5,00,000.');
      return;
    }
    if (donorName.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    setStep('pay');
  };

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(config.receiverUpiId);
      setCopied(true);
      showToast(`Copied UPI ID: ${config.receiverUpiId}`, 'success');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      showToast(`UPI ID: ${config.receiverUpiId}`, 'info');
    }
  };

  const handleSubmitReference = async (e) => {
    e.preventDefault();
    setError('');
    if (!user) {
      setError('Please sign in first so we can securely save your donation under your account.');
      return;
    }
    const trimmedRef = transactionRef.trim();
    if (trimmedRef.length < 6) {
      setError('Please enter a valid UPI transaction reference / UTR number (at least 6 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/payments/upi/submit', {
        method: 'POST',
        body: JSON.stringify({
          amount: activeAmount,
          donorName: donorName.trim(),
          transactionRef: trimmedRef,
          donationMessage: donationMessage.trim() || null,
        }),
      });
      setSubmittedRecord(res.donation);
      setStep('submitted');
      showToast('Payment reference submitted for admin verification.', 'info');
    } catch (err) {
      setError(err.message || 'Unable to submit payment reference.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-cream/40">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/explore"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:text-orange"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Explore
          </Link>
          <Link to="/donate/money" className="text-xs font-medium text-ink/65 hover:text-forest">
            Looking for Razorpay Test Sandbox? →
          </Link>
        </div>

        <div className="mt-4 border-b border-line pb-6">
          <p className="text-[11px] font-bold uppercase tracking-[2px] text-orange">
            DIRECT UPI PAYMENT PORTAL · INR
          </p>
          <h1 className="mt-2 font-serif text-3xl font-medium text-darkgreen sm:text-4xl">
            Donate Money via UPI
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink/75">
            Contribute directly via Google Pay, Paytm, PhonePe, or any UPI app. All submitted transaction references remain Pending Verification until an administrator confirms receipt in the receiving account.
          </p>
        </div>

        {/* Step 1: Donation Amount & Details */}
        {step === 'select' && (
          <div className="mt-8 grid gap-8 lg:grid-cols-[1.15fr_0.85fr]">
            <form onSubmit={handleProceedToPayment} className="card-surface space-y-6 p-6 sm:p-8">
              <ErrorBanner message={error} />

              <div>
                <label className="mb-2.5 block text-xs font-semibold uppercase tracking-wider text-darkgreen">
                  Select Donation Amount (INR) *
                </label>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                  {PRESET_AMOUNTS.map((amt) => {
                    const active = customAmount.trim() === '' && Number(selectedPreset) === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => {
                          setSelectedPreset(amt);
                          setCustomAmount('');
                        }}
                        className={`rounded-xl border py-3 text-sm font-semibold transition ${
                          active
                            ? 'border-forest bg-forest text-white shadow-sm'
                            : 'border-line bg-cream/70 text-darkgreen hover:border-forest/50'
                        }`}
                      >
                        ₹{amt}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4">
                  <label htmlFor="custom-amount" className="mb-1 block text-xs font-semibold text-darkgreen">
                    Or Enter Custom Amount (₹)
                  </label>
                  <div className="relative max-w-xs">
                    <IndianRupee className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink/45" />
                    <input
                      id="custom-amount"
                      type="number"
                      min={1}
                      max={500000}
                      step="any"
                      value={customAmount}
                      onChange={(e) => setCustomAmount(e.target.value)}
                      placeholder="Enter amount (e.g. 750)"
                      className="input-field pl-9"
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="donor-name" className="mb-1 block text-xs font-semibold text-darkgreen">
                    Donor Name *
                  </label>
                  <input
                    id="donor-name"
                    required
                    value={donorName}
                    onChange={(e) => setDonorName(e.target.value)}
                    placeholder="Your full name"
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-darkgreen">
                    Payment Method
                  </label>
                  <div className="input-field flex items-center gap-2 bg-cream/60 text-ink/80">
                    <Smartphone className="h-4 w-4 text-orange" />
                    <span>{config.paymentMethod}</span>
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="donation-message" className="mb-1 block text-xs font-semibold text-darkgreen">
                  Donation Message (Optional)
                </label>
                <textarea
                  id="donation-message"
                  rows={3}
                  maxLength={500}
                  value={donationMessage}
                  onChange={(e) => setDonationMessage(e.target.value)}
                  placeholder="Optional note or cause preference (e.g., school books or food packets)..."
                  className="input-field"
                />
              </div>

              <div className="rounded-xl border border-line bg-cream/70 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-ink/70">Selected Amount</span>
                  <span className="font-serif text-xl font-medium text-forest">
                    ₹{isAmountValid ? activeAmount.toLocaleString('en-IN') : '0'} {config.currency}
                  </span>
                </div>
              </div>

              <button type="submit" className="btn-primary w-full justify-center py-3.5 text-sm">
                <QrCode className="h-4 w-4" />
                Proceed to Payment
              </button>
            </form>

            {/* Receiver Confirmation & Transparency Card */}
            <aside className="space-y-4">
              <div className="card-surface p-6">
                <p className="text-[11px] font-bold uppercase tracking-wider text-forest">
                  Confirmed Receiver Details
                </p>
                <dl className="mt-4 space-y-3 text-xs">
                  <div className="flex justify-between border-b border-line pb-2">
                    <dt className="text-ink/65">Receiver Name</dt>
                    <dd className="font-semibold text-darkgreen">{config.receiverName}</dd>
                  </div>
                  <div className="flex justify-between border-b border-line pb-2">
                    <dt className="text-ink/65">Receiving UPI ID</dt>
                    <dd className="font-mono font-semibold text-forest">{config.receiverUpiId}</dd>
                  </div>
                  <div className="flex justify-between border-b border-line pb-2">
                    <dt className="text-ink/65">Payment Type</dt>
                    <dd className="font-medium text-darkgreen">{config.paymentType}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink/65">Currency</dt>
                    <dd className="font-medium text-darkgreen">{config.currency}</dd>
                  </div>
                </dl>
              </div>

              <div className="card-surface border-amber-200 bg-amber-50/60 p-5 text-xs text-amber-950">
                <p className="flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className="h-4 w-4 text-orange" /> Honest Verification Policy
                </p>
                <p className="mt-1.5 leading-relaxed text-amber-900">
                  Direct UPI payments do not auto-confirm in the browser. After paying via UPI, enter your transaction reference ID so an administrator can verify the real payment and issue your official receipt.
                </p>
              </div>
            </aside>
          </div>
        )}

        {/* Step 2: Dynamic QR + Reference QR + Transaction Reference Form */}
        {step === 'pay' && (
          <div className="mt-8 grid gap-8 lg:grid-cols-2">
            {/* QR Display Card */}
            <div className="card-surface p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-orange">
                    Step 1 · Scan &amp; Pay
                  </p>
                  <h2 className="font-serif text-2xl font-medium text-darkgreen">
                    ₹{activeAmount.toLocaleString('en-IN')} {config.currency}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('select')}
                  className="text-xs font-semibold text-forest hover:text-orange"
                >
                  Change Amount
                </button>
              </div>

              <div className="mt-5 flex flex-col items-center rounded-2xl border border-line bg-cream/60 p-5 text-center">
                {!showStaticQr ? (
                  <>
                    <span className="rounded-full bg-mint px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-darkgreen">
                      Dynamic UPI QR · Pre-filled ₹{activeAmount}
                    </span>
                    <div className="mt-4 rounded-2xl border border-line bg-paper p-3 shadow-card">
                      {qrGenerating ? (
                        <div className="grid h-56 w-56 place-items-center text-xs text-ink/60">
                          Generating dynamic QR...
                        </div>
                      ) : qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={`Dynamic UPI QR code for ₹${activeAmount} to ${config.receiverUpiId}`}
                          className="h-56 w-56 object-contain sm:h-64 sm:w-64"
                        />
                      ) : (
                        <div className="grid h-56 w-56 place-items-center text-xs text-red-700">
                          Unable to render QR image. Use Copy UPI ID below.
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <span className="rounded-full bg-amber-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-950">
                      Original Reference QR (Static)
                    </span>
                    <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-paper p-2 shadow-card">
                      <img
                        src={config.referenceQrPath || '/payment/neednest-upi-qr.jpg'}
                        alt="Original static UPI QR for Varun (va.run@ptyes)"
                        className="max-h-72 w-auto rounded-xl object-contain"
                      />
                    </div>
                    <p className="mt-2 max-w-xs text-[11px] text-amber-900">
                      Static QR does not include ₹{activeAmount} automatically—please type{' '}
                      <strong>₹{activeAmount}</strong> in your UPI app if scanning this static image.
                    </p>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setShowStaticQr((s) => !s)}
                  className="mt-3 text-xs font-semibold text-forest underline underline-offset-4 hover:text-orange"
                >
                  {showStaticQr
                    ? 'Switch back to Dynamic Amount QR'
                    : 'View Original Uploaded Reference QR'}
                </button>
              </div>

              {/* Payment Metadata & Action Buttons */}
              <div className="mt-5 space-y-2.5 rounded-2xl border border-line bg-paper p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-ink/65">Receiver Name</span>
                  <strong className="text-darkgreen">{config.receiverName}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink/65">Receiving UPI ID</span>
                  <strong className="font-mono text-forest">{config.receiverUpiId}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink/65">Exact Donation Amount</span>
                  <strong className="text-forest">₹{activeAmount.toLocaleString('en-IN')} INR</strong>
                </div>
              </div>

              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleCopyUpi}
                  className="btn-secondary justify-center py-2.5 text-xs"
                >
                  {copied ? <Check className="h-4 w-4 text-forest" /> : <Copy className="h-4 w-4" />}
                  {copied ? 'Copied UPI ID' : 'Copy UPI ID'}
                </button>
                <a
                  href={upiUri}
                  className="btn-accent justify-center py-2.5 text-xs"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open UPI App
                </a>
              </div>

              <div className="mt-4 rounded-xl bg-cream/80 p-3.5 text-[11px] text-ink/75">
                <p className="font-semibold text-darkgreen">Scan &amp; Pay Instructions:</p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>Open Google Pay, Paytm, PhonePe, or BHIM on your phone.</li>
                  <li>Scan the Dynamic QR above (or tap <strong>Open UPI App</strong> on mobile).</li>
                  <li>Verify receiver displays <strong>{config.receiverName}</strong> (<code>{config.receiverUpiId}</code>) and amount <strong>₹{activeAmount}</strong>.</li>
                  <li>Complete the payment and copy the 12-digit UPI Reference / UTR number.</li>
                </ol>
              </div>
            </div>

            {/* Transaction Reference Submission Card */}
            <div className="card-surface flex flex-col justify-between p-6 sm:p-8">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-orange">
                  Step 2 · Submit Transaction Reference
                </p>
                <h2 className="mt-1 font-serif text-2xl font-medium text-darkgreen">
                  Confirm Your UPI Reference
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-ink/75">
                  After completing the UPI transfer, enter your transaction reference / UTR ID below. Your donation will enter <strong>Pending Verification</strong> until an administrator verifies the real payment in the receiving account.
                </p>

                {!user && (
                  <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-orange" />
                    <div>
                      <p className="font-semibold">Sign in required to submit reference</p>
                      <p className="mt-1">
                        Sign in so your donation history and verified receipt stay linked securely to your account.
                      </p>
                      <Link
                        to="/auth"
                        state={{ from: '/donate-money' }}
                        className="btn-primary mt-3 py-2 text-xs"
                      >
                        Sign In / Create Account
                      </Link>
                    </div>
                  </div>
                )}

                <form onSubmit={handleSubmitReference} className="mt-5 space-y-4">
                  <ErrorBanner message={error} />

                  <div>
                    <label htmlFor="upi-tx-ref" className="mb-1 block text-xs font-semibold text-darkgreen">
                      UPI Transaction Reference / UTR Number *
                    </label>
                    <input
                      id="upi-tx-ref"
                      required
                      minLength={6}
                      maxLength={60}
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      placeholder="e.g. 432918273645 or UPI-REF-123456"
                      className="input-field font-mono"
                    />
                    <p className="mt-1 text-[11px] text-ink/60">
                      Found in your Google Pay / Paytm / PhonePe transaction receipt screen.
                    </p>
                  </div>

                  <div className="rounded-xl bg-cream/70 p-3.5 text-xs text-ink/80">
                    <p><strong>Donor:</strong> {donorName}</p>
                    <p><strong>Amount:</strong> ₹{activeAmount.toLocaleString('en-IN')} INR</p>
                    {donationMessage && <p><strong>Message:</strong> {donationMessage}</p>}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !user}
                    className="btn-primary w-full justify-center py-3 text-xs"
                  >
                    <Clock className="h-4 w-4" />
                    {submitting ? 'Submitting Reference...' : 'Submit Payment Details for Verification'}
                  </button>
                </form>
              </div>

              <p className="mt-6 border-t border-line pt-4 text-[11px] text-ink/60">
                Status will remain <strong>Pending Verification</strong> until checked by an authorized administrator. No automatic or fake confirmation is issued.
              </p>
            </div>
          </div>
        )}

        {/* Step 3: Submitted — Pending Verification State */}
        {step === 'submitted' && submittedRecord && (
          <div className="card-surface mx-auto mt-8 max-w-2xl p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
              <div className="flex items-center gap-3">
                <div className="grid h-12 w-12 place-items-center rounded-2xl bg-amber-100 text-amber-900">
                  <Clock className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-orange">
                    Submitted for Review
                  </p>
                  <h2 className="font-serif text-2xl font-medium text-darkgreen">
                    Pending Verification
                  </h2>
                </div>
              </div>
              <StatusBadge status={submittedRecord.paymentStatus} />
            </div>

            <p className="mt-4 text-xs leading-relaxed text-ink/80">
              Your UPI transaction reference has been recorded safely. An administrator will verify the actual credit in <strong>{submittedRecord.receiverName}&apos;s</strong> UPI account (<code>{submittedRecord.receiverUpiId}</code>) before marking this donation as Verified and issuing your receipt.
            </p>

            <dl className="mt-5 grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-xl bg-cream/70 p-3.5">
                <dt className="text-ink/60">Donor Name</dt>
                <dd className="mt-0.5 font-semibold text-darkgreen">{submittedRecord.donorName}</dd>
              </div>
              <div className="rounded-xl bg-cream/70 p-3.5">
                <dt className="text-ink/60">Amount</dt>
                <dd className="mt-0.5 font-semibold text-forest">
                  ₹{Number(submittedRecord.amount).toLocaleString('en-IN')} {submittedRecord.currency}
                </dd>
              </div>
              <div className="rounded-xl bg-cream/70 p-3.5">
                <dt className="text-ink/60">Transaction Reference</dt>
                <dd className="mt-0.5 font-mono font-semibold text-darkgreen">
                  {submittedRecord.transactionRef}
                </dd>
              </div>
              <div className="rounded-xl bg-cream/70 p-3.5">
                <dt className="text-ink/60">Submitted At</dt>
                <dd className="mt-0.5 text-ink/80">
                  {new Date(submittedRecord.createdAt).toLocaleString()}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/dashboard" className="btn-primary text-xs">
                <CheckCircle2 className="h-4 w-4" />
                View Donation History in Dashboard
              </Link>
              <button
                type="button"
                onClick={() => {
                  setStep('select');
                  setTransactionRef('');
                  setSubmittedRecord(null);
                }}
                className="btn-secondary text-xs"
              >
                Make Another Donation
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
