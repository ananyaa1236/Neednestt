import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin,
  ShieldCheck,
  AlertTriangle,
  ThumbsUp,
  ThumbsDown,
  Sparkles,
  CheckCircle2,
  ArrowUpRight,
  Package,
  ChevronDown,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { CategoryLabel, StatusBadge } from './UIState';

export default function SmartMatchCard({
  match,
  perspective = 'donor', // 'donor' | 'ngo' | 'all'
  onActionDone = null,
}) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [feedback, setFeedback] = useState(match.feedback || null);
  const [busy, setBusy] = useState(false);

  const need = match.need;
  const listing = match.listing;
  if (!need || !listing) return null;

  const scoreTone =
    match.score >= 80
      ? 'bg-forest text-white'
      : match.score >= 60
      ? 'bg-orange text-ink'
      : 'bg-cream text-darkgreen border border-line';

  const progressPct =
    need.quantityRequired > 0
      ? Math.min(100, Math.round(((need.quantityCommitted || 0) / need.quantityRequired) * 100))
      : 0;
  const fulfilledPct =
    need.quantityRequired > 0
      ? Math.min(100, Math.round(((need.quantityFulfilled || 0) / need.quantityRequired) * 100))
      : 0;

  const isListingOwner = user && user.id === listing.donorId;
  const isNeedOwner = user && user.id === need.requesterId;

  const handleFeedback = async (value) => {
    if (!user) {
      showToast('Sign in to submit match relevance feedback.', 'info');
      return;
    }
    try {
      await apiFetch(`/api/matches/${match.id}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ feedback: value }),
      });
      setFeedback(value);
      showToast('Thank you! Your feedback helps improve match accuracy.', 'success');
      if (value === 'NOT_RELEVANT') onActionDone?.();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleOfferOrRequest = async () => {
    if (!user) {
      showToast('Please sign in to proceed with this donation match.', 'info');
      return;
    }
    setBusy(true);
    try {
      const qty = Math.min(
        listing.quantityAvailable,
        Math.max(1, need.quantityRequired - (need.quantityCommitted || 0))
      );

      if (isListingOwner) {
        const res = await apiFetch(`/api/needs/${need.id}/fulfil`, {
          method: 'POST',
          body: JSON.stringify({
            listingId: listing.id,
            quantityOffered: qty,
          }),
        });
        showToast('Offer sent to the NGO/recipient! Track it under Requests.', 'success');
        onActionDone?.(res);
      } else {
        const res = await apiFetch('/api/requests', {
          method: 'POST',
          body: JSON.stringify({
            listingId: listing.id,
            needId: need.id,
            quantityRequested: qty,
            message: `Matched to requirement "${need.title}" (${match.score}% match score).`,
          }),
        });
        showToast('Donation request submitted to donor!', 'success');
        onActionDone?.(res);
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="card-surface flex flex-col justify-between p-5 sm:p-6 transition-all duration-200 hover:border-freshgreen hover:shadow-lift">
      <div>
        {/* Top Row: Score + Category + Urgency */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${scoreTone}`}>
              <Sparkles className="h-3.5 w-3.5" />
              {match.score}% Match
            </span>
            <CategoryLabel slug={need.categorySlug} />
            <StatusBadge status={need.urgency} />
          </div>
          {match.status === 'CONVERTED' && <StatusBadge status="CONVERTED" />}
        </div>

        {/* Need & Listing Pair Summary */}
        <div className="mt-4 space-y-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-amberink">
              NEED: {need.ngo?.name || need.requester?.name || 'Community Need'}
              {need.ngo?.isVerified && (
                <span className="ml-1.5 inline-flex items-center gap-0.5 text-forest">
                  <ShieldCheck className="h-3 w-3" /> Verified NGO
                </span>
              )}
            </p>
            <Link to={`/needs/${need.id}`} className="mt-0.5 block">
              <h3 className="font-serif text-xl font-medium text-darkgreen hover:text-forest">
                {need.title}
              </h3>
            </Link>
          </div>

          <div className="rounded-xl border border-line bg-cream/70 p-3 text-xs">
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink/55">
              Matched Available Donation
            </p>
            <Link
              to={`/donations/${listing.id}`}
              className="mt-0.5 block font-semibold text-darkgreen hover:text-forest"
            >
              {listing.title}
            </Link>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink/75">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3 text-amberink" />
                Need: {need.locationCity} · Donation: {listing.locationArea}, {listing.locationCity}
              </span>
              <span className="inline-flex items-center gap-1">
                <Package className="h-3 w-3 text-forest" />
                Required: <strong>{need.quantityRequired}</strong> · Available:{' '}
                <strong>{listing.quantityAvailable}</strong> {listing.unit}
              </span>
            </div>
          </div>
        </div>

        {/* Fulfilment Progress Bar */}
        <div className="mt-3.5 rounded-xl bg-cream/60 p-3 text-[11px]">
          <div className="flex justify-between font-medium text-darkgreen">
            <span>Requirement Progress</span>
            <span>
              Fulfilled: {need.quantityFulfilled} · Committed: {need.quantityCommitted} / {need.quantityRequired} {need.unit}
            </span>
          </div>
          <div className="relative mt-1.5 h-2 w-full overflow-hidden rounded-full bg-line">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-freshgreen/50 transition-all"
              style={{ width: `${progressPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-forest transition-all"
              style={{ width: `${fulfilledPct}%` }}
            />
          </div>
        </div>

        {/* Why this match? */}
        <div className="mt-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider text-forest">
              Why this match?
            </p>
            <button
              type="button"
              onClick={() => setShowBreakdown((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink/65 hover:text-forest"
            >
              Score breakdown
              <ChevronDown className={`h-3 w-3 transition-transform ${showBreakdown ? 'rotate-180' : ''}`} />
            </button>
          </div>

          <ul className="mt-2 space-y-1 text-xs text-ink/80">
            {(match.reasons || []).map((r) => (
              <li key={r} className="flex items-start gap-1.5">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-freshgreen" />
                <span>{r}</span>
              </li>
            ))}
          </ul>

          {showBreakdown && match.breakdown && (
            <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl border border-line bg-cream/60 p-2.5 text-[10px]">
              {Object.entries(match.breakdown).map(([k, val]) => (
                <div key={k} className="rounded-lg bg-paper px-2 py-1 text-center">
                  <span className="block uppercase text-ink/55">{k}</span>
                  <strong className="text-forest">{val} pts</strong>
                </div>
              ))}
            </div>
          )}

          {match.warnings?.length > 0 && (
            <div className="mt-3 space-y-1 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-[11px] text-amber-950">
              {match.warnings.map((w) => (
                <p key={w} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amberink" />
                  <span>{w}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions + Match Feedback */}
      <div className="mt-5 space-y-3 border-t border-line pt-4">
        <div className="flex flex-wrap gap-2">
          <Link
            to={perspective === 'ngo' ? `/donations/${listing.id}` : `/needs/${need.id}`}
            className="btn-secondary flex-1 py-2 text-xs"
          >
            View Details
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>

          {(isListingOwner || (isNeedOwner && perspective !== 'donor') || (!isListingOwner && !isNeedOwner)) &&
            match.status !== 'CONVERTED' && (
              <button
                type="button"
                disabled={busy}
                onClick={handleOfferOrRequest}
                className="btn-primary flex-1 py-2 text-xs"
              >
                {busy
                  ? 'Submitting...'
                  : isListingOwner
                  ? 'Donate Now'
                  : 'Request Donation'}
              </button>
            )}
        </div>

        <div className="flex items-center justify-between text-[11px] text-ink/60">
          <span>Was this match helpful?</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleFeedback('HELPFUL')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 transition ${
                feedback === 'HELPFUL'
                  ? 'border-forest bg-mint text-darkgreen font-semibold'
                  : 'border-line hover:border-forest/40'
              }`}
            >
              <ThumbsUp className="h-3 w-3" />
              Helpful
            </button>
            <button
              type="button"
              onClick={() => handleFeedback('NOT_RELEVANT')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 transition ${
                feedback === 'NOT_RELEVANT'
                  ? 'border-red-300 bg-red-50 text-red-800 font-semibold'
                  : 'border-line hover:border-red-300'
              }`}
            >
              <ThumbsDown className="h-3 w-3" />
              Not Relevant
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
