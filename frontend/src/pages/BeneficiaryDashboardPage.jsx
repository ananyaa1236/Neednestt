import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  ShieldCheck,
  Clock,
  CheckCircle2,
  Package,
  Star,
  LayoutGrid,
  Bell,
  HeartHandshake,
  Lock,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import DashboardShell from '../components/DashboardShell';
import DonationCard from '../components/DonationCard';
import {
  SkeletonDashboard,
  EmptyState,
  ErrorBanner,
  StatusBadge,
  CategoryLabel,
  Modal,
} from '../components/UIState';

const BEN_CATEGORIES = [
  { slug: 'food', label: 'Food' },
  { slug: 'clothing', label: 'Clothes' },
  { slug: 'medical', label: 'Medical Assistance' },
  { slug: 'financial', label: 'Financial Assistance' },
  { slug: 'books', label: 'Education Supplies' },
  { slug: 'winter', label: 'Blankets' },
  { slug: 'pet-food', label: 'Pet Food' },
  { slug: 'emergency', label: 'Emergency Help' },
  { slug: 'shelter', label: 'Shelter Support' },
];

export default function BeneficiaryDashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState(null);
  const [tab, setTab] = useState('requests');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // New request form
  const [showForm, setShowForm] = useState(false);
  const [categorySlug, setCategorySlug] = useState('food');
  const [title, setTitle] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [unit, setUnit] = useState('items');
  const [description, setDescription] = useState('');
  const [locationCity, setLocationCity] = useState(user?.profile?.city || '');
  const [locationArea, setLocationArea] = useState('');
  const [urgency, setUrgency] = useState('MEDIUM');
  const [docFile, setDocFile] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Confirm receipt modal
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [rating, setRating] = useState(5);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/beneficiaries/dashboard');
      setData(res);
    } catch (err) {
      setError(err.message || 'Unable to load beneficiary dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('categorySlug', categorySlug);
      formData.append('title', title);
      formData.append('quantity', String(quantity));
      formData.append('unit', unit);
      formData.append('description', description);
      formData.append('locationCity', locationCity);
      formData.append('locationArea', locationArea);
      formData.append('urgency', urgency);
      if (docFile) formData.append('document', docFile);
      if (imageFile) formData.append('image', imageFile);

      const res = await apiFetch('/api/beneficiaries/requests', {
        method: 'POST',
        body: formData,
      });
      showToast(res.message || 'Assistance request submitted!', 'success');
      setShowForm(false);
      setTitle('');
      setDescription('');
      setDocFile(null);
      setImageFile(null);
      await loadDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReceipt = async (e) => {
    e.preventDefault();
    if (!confirmTarget) return;
    try {
      await apiFetch(`/api/beneficiaries/requests/${confirmTarget.id}/confirm`, {
        method: 'PATCH',
        body: JSON.stringify({ feedback, rating: Number(rating) }),
      });
      showToast('Receipt confirmed! Thank you for sharing feedback.', 'success');
      setConfirmTarget(null);
      setFeedback('');
      await loadDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <SkeletonDashboard />
      </div>
    );
  }

  const stats = data?.stats || {};
  const requests = data?.requests || [];
  const matchingDonations = data?.matchingDonations || [];
  const notifications = data?.notifications || [];

  const sidebarItems = [
    { id: 'requests', label: 'My Aid Requests', icon: HeartHandshake, badge: requests.length },
    { id: 'nearby', label: 'Nearby Donations', icon: Package, badge: matchingDonations.length },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: notifications.length },
  ];

  return (
    <DashboardShell
      eyebrow="Beneficiary & Community Support"
      title={`Welcome, ${user?.name}`}
      subtitle="Submit verified assistance requests, track NGO assignment, and confirm aid delivery. Your personal contact information is protected."
      activeTab={tab}
      onTabChange={setTab}
      sidebarItems={sidebarItems}
      actions={
        <button type="button" onClick={() => setShowForm((v) => !v)} className="btn-primary py-2.5 text-xs">
          <Plus className="h-3.5 w-3.5" />
          {showForm ? 'Close Request Form' : 'Request Assistance'}
        </button>
      }
      sidebarFooter={
        <div className="rounded-xl bg-cream p-3 text-[11px] text-ink/75">
          <p className="flex items-center gap-1 font-semibold text-darkgreen">
            <Lock className="h-3.5 w-3.5 text-forest" /> Privacy Protection
          </p>
          <p className="mt-1 text-[10px] text-ink/65">
            Personal address, phone, and supporting documents are visible only to human moderators and your assigned verified NGO.
          </p>
        </div>
      }
    >
      <ErrorBanner message={error} />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: 'Total Requests', val: stats.totalRequests ?? 0, icon: LayoutGrid },
          { label: 'Pending Verification', val: stats.pendingCount ?? 0, icon: Clock },
          { label: 'Active / Assigned', val: stats.activeCount ?? 0, icon: ShieldCheck },
          { label: 'Fulfilled', val: stats.fulfilledCount ?? 0, icon: CheckCircle2 },
        ].map((card) => (
          <div key={card.label} className="card-surface p-4">
            <card.icon className="h-4 w-4 text-amberink" />
            <p className="mt-2 font-serif text-2xl font-medium text-forest">{card.val}</p>
            <p className="mt-0.5 text-[11px] text-ink/65">{card.label}</p>
          </div>
        ))}
      </div>

      {showForm && (
        <form onSubmit={handleSubmitRequest} className="card-surface space-y-4 p-6 text-xs animate-fade-in-up">
          <h2 className="font-serif text-2xl font-medium text-darkgreen">
            Submit New Assistance Request
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold">Category *</label>
              <select
                value={categorySlug}
                onChange={(e) => setCategorySlug(e.target.value)}
                className="input-field"
              >
                {BEN_CATEGORIES.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Required Item *</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Winter blankets or Class 9 textbooks"
                className="input-field"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold">Description *</label>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain your requirement clearly for moderator verification..."
              className="input-field"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-semibold">Quantity *</label>
              <input
                type="number"
                min={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Unit *</label>
              <input
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">City *</label>
              <input
                required
                value={locationCity}
                onChange={(e) => setLocationCity(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Area / Locality *</label>
              <input
                required
                value={locationArea}
                onChange={(e) => setLocationArea(e.target.value)}
                className="input-field"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-semibold">Urgency *</label>
              <select value={urgency} onChange={(e) => setUrgency(e.target.value)} className="input-field">
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Supporting Document (Optional PDF/Img)</label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                className="input-field py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Item Reference Image (Optional)</label>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                onChange={(e) => setImageFile(e.target.files?.[0] || null)}
                className="input-field py-1.5"
              />
            </div>
          </div>

          <button type="submit" disabled={submitting} className="btn-primary text-xs">
            {submitting ? 'Submitting...' : 'Submit for Human Verification'}
          </button>
        </form>
      )}

      {tab === 'requests' &&
        (requests.length ? (
          <div className="space-y-4">
            {requests.map((req) => (
              <div key={req.id} className="card-surface p-5 text-xs">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CategoryLabel slug={req.categorySlug} />
                      <StatusBadge status={req.status} />
                      <StatusBadge status={req.urgency} />
                    </div>
                    <h3 className="mt-2 font-serif text-xl text-darkgreen">{req.title}</h3>
                    <p className="mt-1 text-ink/75">{req.description}</p>
                    <p className="mt-2 text-ink/65">
                      Qty: <strong>{req.quantity} {req.unit}</strong> · {req.locationArea}, {req.locationCity}
                    </p>
                    {req.assignedNgo && (
                      <p className="mt-1 font-semibold text-forest">
                        Assigned NGO: {req.assignedNgo.name}
                      </p>
                    )}
                    {req.beneficiaryFeedback && (
                      <p className="mt-2 rounded-xl bg-mint/40 p-2.5 text-darkgreen">
                        Your Feedback ({req.rating}/5★): {req.beneficiaryFeedback}
                      </p>
                    )}
                  </div>

                  {['NGO_ASSIGNED', 'IN_PROGRESS', 'APPROVED', 'VERIFIED'].includes(req.status) && (
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(req)}
                      className="btn-primary shrink-0 py-2 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Confirm Receipt
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No assistance requests yet"
            description="Click 'Request Assistance' above to submit a verified need request."
            action={
              <button type="button" onClick={() => setShowForm(true)} className="btn-primary text-xs">
                Request Assistance
              </button>
            }
          />
        ))}

      {tab === 'nearby' &&
        (matchingDonations.length ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {matchingDonations.map((item) => (
              <DonationCard key={item.id} listing={item} />
            ))}
          </div>
        ) : (
          <EmptyState title="No available donations nearby right now" description="Check Explore Donations for all categories." />
        ))}

      {tab === 'notifications' &&
        (notifications.length ? (
          <div className="space-y-2.5">
            {notifications.map((n) => (
              <div key={n.id} className="card-surface p-4 text-xs">
                <p className="font-semibold text-darkgreen">{n.title}</p>
                <p className="mt-0.5 text-ink/70">{n.message}</p>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No notifications" description="Updates about verification and NGO assignment appear here." />
        ))}

      <Modal
        open={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title="Confirm Aid Receipt & Feedback"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmReceipt} className="space-y-4 text-xs">
          <p className="text-ink/75">
            Confirming receipt for <strong>{confirmTarget?.title}</strong> marks this request Fulfilled.
          </p>
          <div>
            <label className="mb-1 flex items-center gap-1 font-semibold">
              <Star className="h-3.5 w-3.5 text-amberink" /> Rating (1–5)
            </label>
            <select value={rating} onChange={(e) => setRating(e.target.value)} className="input-field">
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} Star{n > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-semibold">Feedback (Optional)</label>
            <textarea
              rows={3}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="Share how the handover went..."
              className="input-field"
            />
          </div>
          <button type="submit" className="btn-primary w-full justify-center text-xs">
            Confirm Receipt &amp; Mark Fulfilled
          </button>
        </form>
      </Modal>
    </DashboardShell>
  );
}
