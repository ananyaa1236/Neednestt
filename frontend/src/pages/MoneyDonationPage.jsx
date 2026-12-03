import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IndianRupee,
  ShieldCheck,
  CreditCard,
  Smartphone,
  Landmark,
  CheckCircle2,
  Printer,
  ArrowLeft,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ErrorBanner, Modal, StatusBadge } from '../components/UIState';

const PRESET_AMOUNTS = [250, 500, 1000, 2500, 5000];
const PURPOSES = [
  'Food Rescue',
  'Medical Aid',
  'Education',
  'Animal Welfare',
  'Winter Essentials',
  'Emergency Relief',
  'General Welfare',
];

export default function MoneyDonationPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [ngos, setNgos] = useState([]);
  const [config, setConfig] = useState(null);
  const [amount, setAmount] = useState(500);
  const [method, setMethod] = useState('UPI');
  const [purpose, setPurpose] = useState('Food Rescue');
  const [ngoId, setNgoId] = useState('');
  const [donorName, setDonorName] = useState(user?.name || '');
  const [donorEmail, setDonorEmail] = useState(user?.email || '');
  const [notes, setNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sandboxOrder, setSandboxOrder] = useState(null);
  const [receipt, setReceipt] = useState(null);

  useEffect(() => {
    apiFetch('/api/ngos?verifiedOnly=true').then((r) => setNgos(r.ngos || [])).catch(() => {});
    apiFetch('/api/payments/config').then(setConfig).catch(() => {});
  }, []);

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(amount),
          method,
          purpose,
          ngoId: ngoId || null,
          donorName: donorName || user?.name,
          donorEmail: donorEmail || user?.email,
          notes,
        }),
      });

      if (res.order.provider === 'razorpay' && window.Razorpay) {
        const rzp = new window.Razorpay({
          key: res.order.keyId,
          amount: res.order.amountPaise,
          currency: res.order.currency,
          name: 'NEEDNEST',
          description: purpose,
          order_id: res.order.id,
          handler: async (response) => {
            const ver = await apiFetch('/api/payments/verify', {
              method: 'POST',
              body: JSON.stringify(response),
            });
            setReceipt(ver.transaction);
            showToast('Donation verified & receipt issued!', 'success');
          },
          prefill: { name: donorName, email: donorEmail },
        });
        rzp.open();
      } else {
        setSandboxOrder(res);
      }
    } catch (err) {
      setError(err.message || 'Could not initialize payment order.');
    } finally {
      setBusy(false);
    }
  };

  const handleSandboxOutcome = async (succeed) => {
    if (!sandboxOrder) return;
    setBusy(true);
    try {
      const ver = await apiFetch('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({
          razorpay_order_id: sandboxOrder.order.id,
          simulateTestSuccess: succeed,
          simulateTestFailure: !succeed,
        }),
      });
      setSandboxOrder(null);
      setReceipt(ver.transaction);
      showToast('Test-mode donation verified & receipt generated!', 'success');
    } catch (err) {
      setSandboxOrder(null);
      setError(err.message || 'Test-mode payment failed.');
      showToast(err.message || 'Payment failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-cream/35">
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <Link
          to="/explore"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:text-amberink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Marketplace
        </Link>

        <div className="mt-4 mb-6">
          <p className="text-[11px] font-bold uppercase tracking-[2px] text-amberink">
            Razorpay Integration (Test Mode)
          </p>
          <h1 className="mt-1.5 font-serif text-3xl font-medium text-darkgreen sm:text-4xl">
            Monetary Contribution &amp; Digital Receipt
          </h1>
          <p className="mt-1 text-sm text-ink/75">
            Support food rescue logistics, medical aid, education kits, and verified NGO operations with server-verified payments.
          </p>
        </div>

        {!config?.liveConfigured && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-forest/25 bg-mint/45 p-4 text-xs text-darkgreen">
            <span>
              <strong>Direct UPI Portal Available:</strong> Prefer paying directly via Google Pay / UPI QR (<code>va.run@ptyes</code> · Varun)?
            </span>
            <Link to="/donate-money" className="btn-primary py-2 text-xs">
              Open Direct UPI Donation Portal →
            </Link>
          </div>
        )}

        {!config?.liveConfigured && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amberink" />
            <span>
              <strong>Razorpay Test-Mode Sandbox Active:</strong> Server-side HMAC verification and receipts work end-to-end. Set <code>RAZORPAY_KEY_ID</code> &amp; <code>RAZORPAY_KEY_SECRET</code> in <code>backend/.env</code> to enable live Razorpay gateway checkout.
            </span>
          </div>
        )}

        {receipt ? (
          <div className="card-surface p-8 shadow-lift animate-fade-in-up">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
              <div className="flex items-center gap-3">
                <div className="grid h-12 w-12 place-items-center rounded-2xl bg-mint text-forest">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amberink">
                    Official Digital Receipt
                  </p>
                  <h2 className="font-serif text-2xl text-darkgreen">{receipt.receiptNumber}</h2>
                </div>
              </div>
              <StatusBadge status={receipt.status} />
            </div>

            <dl className="mt-6 grid gap-4 text-xs sm:grid-cols-2">
              <div className="rounded-xl bg-cream/70 p-3.5">
                <dt className="text-ink/60">Donor</dt>
                <dd className="mt-0.5 font-semibold text-darkgreen">
                  {receipt.donorName} ({receipt.donorEmail})
                </dd>
              </div>
              <div className="rounded-xl bg-cream/70 p-3.5">
                <dt className="text-ink/60">Amount &amp; Method</dt>
                <dd className="mt-0.5 font-semibold text-forest">
                  ₹{receipt.amount} INR · {receipt.method}
                </dd>
              </div>
              <div className="rounded-xl bg-cream/70 p-3.5">
                <dt className="text-ink/60">Purpose</dt>
                <dd className="mt-0.5 font-semibold text-darkgreen">{receipt.purpose}</dd>
              </div>
              <div className="rounded-xl bg-cream/70 p-3.5">
                <dt className="text-ink/60">Razorpay Order / Payment ID</dt>
                <dd className="mt-0.5 font-mono text-[11px] text-ink/80">
                  {receipt.razorpayOrderId} / {receipt.razorpayPaymentId}
                </dd>
              </div>
            </dl>

            <div className="mt-7 flex flex-wrap gap-3 print:hidden">
              <button type="button" onClick={() => window.print()} className="btn-primary text-xs">
                <Printer className="h-4 w-4" />
                Print / Save PDF Receipt
              </button>
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="btn-secondary text-xs"
              >
                Make Another Contribution
              </button>
              {user && (
                <Link to="/dashboard" className="btn-secondary text-xs">
                  View in Dashboard
                </Link>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateOrder} className="card-surface space-y-6 p-6 sm:p-8">
            <ErrorBanner message={error} />

            <div>
              <label className="mb-2 block text-xs font-semibold text-darkgreen">
                Select Amount (INR) *
              </label>
              <div className="flex flex-wrap gap-2">
                {PRESET_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAmount(amt)}
                    className={`rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                      Number(amount) === amt
                        ? 'border-forest bg-forest text-white'
                        : 'border-line bg-cream/70 text-ink hover:border-freshgreen'
                    }`}
                  >
                    ₹{amt}
                  </button>
                ))}
              </div>
              <div className="relative mt-3 max-w-xs">
                <IndianRupee className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink/45" />
                <input
                  type="number"
                  min={10}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="input-field pl-9"
                />
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold text-darkgreen">
                Payment Method *
              </label>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { id: 'UPI', label: 'UPI', icon: Smartphone },
                  { id: 'CARD', label: 'Card', icon: CreditCard },
                  { id: 'NETBANKING', label: 'Net Banking', icon: Landmark },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethod(m.id)}
                    className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-xs font-semibold transition ${
                      method === m.id
                        ? 'border-forest bg-mint/45 text-darkgreen'
                        : 'border-line bg-paper text-ink/75'
                    }`}
                  >
                    <m.icon className="h-4 w-4 text-amberink" />
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-darkgreen">Cause / Purpose *</label>
                <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className="input-field">
                  {PURPOSES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-darkgreen">
                  Direct to Verified NGO (Optional)
                </label>
                <select value={ngoId} onChange={(e) => setNgoId(e.target.value)} className="input-field">
                  <option value="">NEEDNEST General Relief Pool</option>
                  {ngos.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name} ({n.city})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-darkgreen">Your Name *</label>
                <input
                  required
                  value={donorName}
                  onChange={(e) => setDonorName(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-darkgreen">Receipt Email *</label>
                <input
                  type="email"
                  required
                  value={donorEmail}
                  onChange={(e) => setDonorEmail(e.target.value)}
                  className="input-field"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">Note (Optional)</label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Dedication or specific relief instruction..."
                className="input-field"
              />
            </div>

            <button type="submit" disabled={busy} className="btn-primary w-full justify-center text-xs">
              <ShieldCheck className="h-4 w-4" />
              {busy ? 'Preparing Secure Order...' : `Proceed to Donate ₹${amount}`}
            </button>
          </form>
        )}
      </div>

      <Modal
        open={Boolean(sandboxOrder)}
        onClose={() => setSandboxOrder(null)}
        title="Razorpay Test-Mode Checkout"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-2xl border border-line bg-cream/70 p-4 space-y-1.5">
            <p className="font-semibold text-darkgreen">
              Order ID: <span className="font-mono">{sandboxOrder?.order?.id}</span>
            </p>
            <p>
              Amount: <strong>₹{sandboxOrder?.transaction?.amount} INR</strong> ({sandboxOrder?.transaction?.method})
            </p>
            <p>Purpose: {sandboxOrder?.transaction?.purpose}</p>
          </div>
          <p className="text-ink/70">
            Simulate Razorpay payment outcome to verify server-side HMAC signature validation and digital receipt issuance:
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSandboxOutcome(true)}
              className="btn-primary flex-1 py-2.5 text-xs"
            >
              Simulate Payment Success
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSandboxOutcome(false)}
              className="btn-secondary py-2.5 text-xs text-red-700"
            >
              Simulate Failure
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
