import React, { useEffect, useState, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ShieldCheck,
  MapPin,
  Calendar,
  Package,
  Sparkles,
  CheckCircle2,
  Plus,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import SmartMatchCard from '../components/SmartMatchCard';
import {
  LoadingState,
  ErrorBanner,
  StatusBadge,
  CategoryLabel,
} from '../components/UIState';

export default function NeedDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [need, setNeed] = useState(null);
  const [matches, setMatches] = useState([]);
  const [contributions, setContributions] = useState([]);
  const [myListings, setMyListings] = useState([]);
  const [selectedListingId, setSelectedListingId] = useState('');
  const [offerQty, setOfferQty] = useState(1);
  const [offerMsg, setOfferMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/needs/${id}`);
      setNeed(res.need);
      setMatches(res.matches || []);
      setContributions(res.contributions || []);

      if (user && res.need && user.id !== res.need.requesterId) {
        const mine = await apiFetch(
          `/api/listings?mine=true&category=${res.need.categorySlug}`
        );
        const avail = (mine.listings || []).filter(
          (l) => ['AVAILABLE', 'PARTIALLY_CLAIMED'].includes(l.status) && l.quantityAvailable > 0
        );
        setMyListings(avail);
        if (avail[0]) {
          setSelectedListingId(avail[0].id);
          setOfferQty(
            Math.min(
              avail[0].quantityAvailable,
              Math.max(1, res.need.remainingToCommit || 1)
            )
          );
        }
      }
    } catch (err) {
      setError(err.message || 'Unable to load requirement details.');
    } finally {
      setLoading(false);
    }
  }, [id, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleFulfilOffer = async (e) => {
    e.preventDefault();
    if (!user) {
      navigate('/auth', { state: { from: `/needs/${id}` } });
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/needs/${id}/fulfil`, {
        method: 'POST',
        body: JSON.stringify({
          listingId: selectedListingId,
          quantityOffered: Number(offerQty),
          message: offerMsg,
        }),
      });
      showToast('Donation offer sent to the organisation!', 'success');
      navigate(`/requests/${res.request.id}`);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <LoadingState label="Loading requirement details..." />
      </div>
    );
  }

  if (error || !need) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <ErrorBanner message={error || 'Requirement not found.'} />
        <Link to="/smart-matches" className="btn-secondary mt-4 text-xs">
          Back to Smart Matches
        </Link>
      </div>
    );
  }

  const isOwner = user && user.id === need.requesterId;
  const committedPct =
    need.quantityRequired > 0
      ? Math.min(100, Math.round((need.quantityCommitted / need.quantityRequired) * 100))
      : 0;
  const fulfilledPct = need.progressPct || 0;

  return (
    <div className="bg-cream/35">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Link
          to="/smart-matches"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:text-amberink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Smart Matches
        </Link>

        <div className="mt-5 grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-6">
            <div className="card-surface p-6 sm:p-8">
              <div className="flex flex-wrap items-center gap-2">
                <CategoryLabel slug={need.categorySlug} />
                <StatusBadge status={need.urgency} />
                <StatusBadge status={need.status} />
                {need.isDemo && (
                  <span className="rounded-full bg-cream px-2.5 py-0.5 text-[10px] font-semibold text-ink/60">
                    Demo Need
                  </span>
                )}
              </div>

              <h1 className="mt-4 font-serif text-3xl font-medium text-darkgreen">
                {need.title}
              </h1>

              {need.ngo ? (
                <Link
                  to={`/ngos/${need.ngo.id}`}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:text-amberink"
                >
                  <ShieldCheck className="h-4 w-4 text-amberink" />
                  {need.ngo.name} {need.ngo.isVerified && '· Verified NGO'}
                </Link>
              ) : (
                <p className="mt-2 text-xs text-ink/70">
                  Requested by community member: <strong>{need.requester?.name}</strong>
                </p>
              )}

              <p className="mt-4 text-sm leading-relaxed text-ink/80">{need.description}</p>

              {/* Partial Fulfilment Progress Card */}
              <div className="mt-6 rounded-2xl border border-line bg-cream/70 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-darkgreen">
                  <span>Partial Fulfilment Tracker</span>
                  <span>
                    {need.quantityFulfilled} / {need.quantityRequired} {need.unit} fulfilled
                  </span>
                </div>
                <div className="relative mt-3 h-3 w-full overflow-hidden rounded-full bg-line">
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-freshgreen/55 transition-all"
                    style={{ width: `${committedPct}%` }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-forest transition-all"
                    style={{ width: `${fulfilledPct}%` }}
                  />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-3 text-center text-xs">
                  <div className="rounded-xl bg-paper p-2.5">
                    <p className="font-serif text-xl text-darkgreen">{need.quantityRequired}</p>
                    <p className="text-[10px] text-ink/60">Required</p>
                  </div>
                  <div className="rounded-xl bg-paper p-2.5">
                    <p className="font-serif text-xl text-amberink">{need.quantityCommitted}</p>
                    <p className="text-[10px] text-ink/60">Committed</p>
                  </div>
                  <div className="rounded-xl bg-paper p-2.5">
                    <p className="font-serif text-xl text-forest">{need.remainingToCommit}</p>
                    <p className="text-[10px] text-ink/60">Remaining</p>
                  </div>
                </div>
              </div>

              <div className="mt-6 grid gap-3 border-t border-line pt-5 text-xs sm:grid-cols-2">
                <p className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-amberink" />
                  <span>
                    Pickup area: <strong>{need.locationArea}, {need.locationCity}</strong>
                  </span>
                </p>
                <p className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-forest" />
                  <span>
                    Condition preference: <strong>{need.conditionPreference}</strong>
                  </span>
                </p>
                {need.requiredByDate && (
                  <p className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-amberink" />
                    <span>
                      Needed by: <strong>{new Date(need.requiredByDate).toLocaleDateString()}</strong>
                    </span>
                  </p>
                )}
                {need.additionalNotes && (
                  <p className="sm:col-span-2 rounded-xl bg-cream/70 p-3 text-ink/80">
                    <strong>Notes:</strong> {need.additionalNotes}
                  </p>
                )}
              </div>
            </div>

            {/* Matched Donations */}
            <div>
              <h2 className="flex items-center gap-2 font-serif text-2xl font-medium text-darkgreen">
                <Sparkles className="h-5 w-5 text-amberink" />
                AI Matched Donations ({matches.length})
              </h2>
              <div className="mt-4 space-y-4">
                {matches.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-line bg-paper p-6 text-center text-xs text-ink/65">
                    No matching donations scored yet for this requirement.
                  </div>
                ) : (
                  matches.map((m) => (
                    <SmartMatchCard
                      key={m.id}
                      match={{ ...m, need }}
                      perspective={isOwner ? 'ngo' : 'donor'}
                      onActionDone={loadData}
                    />
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Fulfil This Need */}
          <div className="space-y-5">
            {!isOwner && ['ACTIVE', 'APPROVED', 'PARTIALLY_FULFILLED'].includes(need.status) && (
              <div className="card-surface p-6">
                <h2 className="font-serif text-xl font-medium text-darkgreen">
                  Donate to Fulfil This Need
                </h2>
                <p className="mt-1 text-xs text-ink/70">
                  Offer one of your matching available listings, or list a new {need.categorySlug} donation now.
                </p>

                {user && myListings.length > 0 ? (
                  <form onSubmit={handleFulfilOffer} className="mt-4 space-y-3 text-xs">
                    <div>
                      <label className="mb-1 block font-semibold">Select Your Listing *</label>
                      <select
                        value={selectedListingId}
                        onChange={(e) => setSelectedListingId(e.target.value)}
                        className="input-field"
                      >
                        {myListings.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.title} ({l.quantityAvailable} {l.unit} available)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold">Quantity to Offer *</label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={offerQty}
                        onChange={(e) => setOfferQty(e.target.value)}
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold">Pickup Note</label>
                      <textarea
                        rows={2}
                        value={offerMsg}
                        onChange={(e) => setOfferMsg(e.target.value)}
                        placeholder="Share preferred pickup hours..."
                        className="input-field"
                      />
                    </div>
                    <button type="submit" disabled={submitting} className="btn-primary w-full justify-center text-xs">
                      <CheckCircle2 className="h-4 w-4" />
                      {submitting ? 'Sending Offer...' : 'Offer Donation'}
                    </button>
                  </form>
                ) : (
                  <div className="mt-4 space-y-3">
                    <p className="rounded-xl bg-cream/70 p-3 text-xs text-ink/75">
                      {user
                        ? `You don't have an active "${need.categorySlug}" listing yet.`
                        : 'Sign in to offer an existing listing or create a new donation.'}
                    </p>
                    <Link
                      to={`/donate?category=${need.categorySlug}`}
                      className="btn-accent w-full justify-center text-xs"
                    >
                      <Plus className="h-4 w-4" />
                      List New {need.categorySlug} Donation
                    </Link>
                  </div>
                )}
              </div>
            )}

            <div className="card-surface p-6 text-xs">
              <h3 className="font-serif text-lg font-medium text-darkgreen">
                Donor Contributions ({contributions.length})
              </h3>
              {contributions.length === 0 ? (
                <p className="mt-2 text-ink/65">No confirmed donor contributions yet.</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {contributions.map((c) => (
                    <div key={c.id} className="rounded-xl border border-line bg-cream/60 p-3">
                      <div className="flex items-center justify-between">
                        <StatusBadge status={c.status} />
                        <span className="font-semibold text-forest">
                          {c.quantityRequested} {need.unit}
                        </span>
                      </div>
                      {c.listing?.title && (
                        <p className="mt-1 font-medium text-darkgreen">{c.listing.title}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
