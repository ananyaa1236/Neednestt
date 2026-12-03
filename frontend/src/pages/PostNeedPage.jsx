import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Sparkles,
  Wand2,
  ShieldAlert,
  CheckCircle2,
  ArrowLeft,
  Clock,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ErrorBanner, StatusBadge } from '../components/UIState';

export default function PostNeedPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [nlPrompt, setNlPrompt] = useState('');
  const [parsing, setParsing] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState([]);

  const [categorySlug, setCategorySlug] = useState('clothing');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [quantityRequired, setQuantityRequired] = useState(5);
  const [unit, setUnit] = useState('items');
  const [conditionPreference, setConditionPreference] = useState('Good');
  const [locationCity, setLocationCity] = useState(user?.ngo?.city || user?.profile?.city || '');
  const [locationArea, setLocationArea] = useState('');
  const [urgency, setUrgency] = useState('MEDIUM');
  const [requiredByDate, setRequiredByDate] = useState('');
  const [referenceImageUrl, setReferenceImageUrl] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedNeed, setSubmittedNeed] = useState(null);

  const isUnverifiedNgo = user?.role === 'NGO' && !user?.ngo?.isVerified;

  const handleParseWithAI = async () => {
    if (!nlPrompt.trim()) {
      showToast('Enter a short sentence describing what you need first.', 'info');
      return;
    }
    setParsing(true);
    try {
      const res = await apiFetch('/api/needs/parse', {
        method: 'POST',
        body: JSON.stringify({ prompt: nlPrompt }),
      });
      if (res.title) setTitle(res.title);
      if (res.categorySlug) setCategorySlug(res.categorySlug);
      if (res.quantityRequired) setQuantityRequired(res.quantityRequired);
      if (res.unit) setUnit(res.unit);
      if (res.locationCity) setLocationCity(res.locationCity);
      if (res.urgency) setUrgency(res.urgency);
      if (res.conditionPreference) setConditionPreference(res.conditionPreference);
      if (res.description) setDescription(res.description);
      setAiSuggestions(res.suggestions || []);
      showToast('AI pre-filled requirement fields for your review.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setParsing(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/needs', {
        method: 'POST',
        body: JSON.stringify({
          categorySlug,
          title,
          description,
          quantityRequired: Number(quantityRequired),
          unit,
          conditionPreference,
          locationCity,
          locationArea,
          urgency,
          requiredByDate: requiredByDate || null,
          referenceImageUrl: referenceImageUrl || null,
          additionalNotes: additionalNotes || null,
        }),
      });
      setSubmittedNeed(res.need);
      showToast(res.message || 'Need requirement submitted for review.', 'success');
    } catch (err) {
      setError(err.message || 'Unable to submit requirement.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedNeed) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
        <div className="card-surface p-8 text-center shadow-lift sm:p-10 animate-fade-in-up">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-mint text-forest">
            <Clock className="h-7 w-7 text-amberink" />
          </div>
          <p className="mt-4 text-[11px] font-bold uppercase tracking-[2px] text-amberink">
            Submitted for Human Verification
          </p>
          <h1 className="mt-2 font-serif text-3xl font-medium text-darkgreen">
            Need Requirement Logged
          </h1>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-ink/75">
            Your requirement is currently <strong>Pending Review</strong>. Once an administrator approves it, our AI Smart Matching Engine will automatically score compatible community donations.
          </p>

          <div className="mx-auto mt-6 max-w-md rounded-2xl border border-line bg-cream/70 p-4 text-left text-xs">
            <div className="flex items-center justify-between">
              <StatusBadge status={submittedNeed.status} />
              <StatusBadge status={submittedNeed.urgency} />
            </div>
            <p className="mt-2 font-serif text-lg text-darkgreen">{submittedNeed.title}</p>
            <p className="mt-1 text-ink/70">
              Need: {submittedNeed.quantityRequired} {submittedNeed.unit} · {submittedNeed.locationArea}, {submittedNeed.locationCity}
            </p>
          </div>

          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link to={`/needs/${submittedNeed.id}`} className="btn-primary text-xs">
              View Requirement Status
            </Link>
            <Link to="/smart-matches" className="btn-secondary text-xs">
              Explore Smart Matches
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-cream/35">
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <Link
          to="/smart-matches"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:text-amberink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Smart Matches
        </Link>

        <div className="mt-4 mb-6">
          <p className="text-[11px] font-bold uppercase tracking-[2px] text-amberink">
            NGO &amp; Recipient Requirements
          </p>
          <h1 className="mt-1.5 font-serif text-3xl font-medium text-darkgreen sm:text-4xl">
            Post a Community Need
          </h1>
          <p className="mt-1 text-sm text-ink/75">
            Verified NGOs and eligible community recipients can request essential items. Every requirement is reviewed by a human moderator before publishing.
          </p>
        </div>

        {isUnverifiedNgo && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
            <div>
              <p className="font-bold">Unverified NGO Account</p>
              <p className="mt-1 leading-relaxed">
                Your NGO profile status is currently <strong>{user?.ngo?.verificationStatus || 'PENDING'}</strong>. Only admin-verified NGOs can publish organisation requirements.
              </p>
            </div>
          </div>
        )}

        {/* Natural Language AI Quick Fill */}
        <div className="mb-6 rounded-2xl border border-freshgreen/40 bg-mint/35 p-5 shadow-card">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-forest">
            <Sparkles className="h-4 w-4 text-amberink" />
            Natural Language AI Helper
          </div>
          <p className="mt-1 text-xs text-ink/75">
            Describe your need in plain language (e.g. &ldquo;We urgently need 25 winter jackets for children in Hisar&rdquo;) and let AI structure the form for you to verify.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              value={nlPrompt}
              onChange={(e) => setNlPrompt(e.target.value)}
              placeholder="e.g. We urgently need 25 winter jackets for children in Bengaluru"
              className="input-field flex-1"
            />
            <button
              type="button"
              onClick={handleParseWithAI}
              disabled={parsing}
              className="btn-primary shrink-0 py-2.5 text-xs"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {parsing ? 'Parsing...' : 'Auto-Fill with AI'}
            </button>
          </div>
          {aiSuggestions.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-[11px] text-darkgreen">
              {aiSuggestions.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          )}
        </div>

        <form onSubmit={handleSubmit} className="card-surface space-y-5 p-6 sm:p-8">
          <ErrorBanner message={error} />

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">Item Name *</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Winter Jackets for Children"
                className="input-field"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">Category *</label>
              <select
                value={categorySlug}
                onChange={(e) => setCategorySlug(e.target.value)}
                className="input-field"
              >
                <option value="food">Food &amp; Groceries</option>
                <option value="clothing">Clothing</option>
                <option value="books">Books &amp; Education</option>
                <option value="furniture">Furniture &amp; Home</option>
                <option value="essentials">Daily Essentials</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-darkgreen">
              Requirement Description *
            </label>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe who needs the items, sizing/specification details, and how they will be distributed..."
              className="input-field"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">Required Qty *</label>
              <input
                type="number"
                min={1}
                required
                value={quantityRequired}
                onChange={(e) => setQuantityRequired(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">Unit *</label>
              <input
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="pieces, packs, sets"
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">Condition Preference</label>
              <select
                value={conditionPreference}
                onChange={(e) => setConditionPreference(e.target.value)}
                className="input-field"
              >
                <option value="Any">Any usable condition</option>
                <option value="Like new">Like new</option>
                <option value="Good">Good</option>
                <option value="Usable">Usable</option>
                <option value="Sealed & Unopened">Sealed &amp; Unopened</option>
                <option value="Fresh Produce">Fresh Produce</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">Urgency Level *</label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value)}
                className="input-field"
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">City *</label>
              <input
                required
                value={locationCity}
                onChange={(e) => setLocationCity(e.target.value)}
                placeholder="e.g. Hisar, Bengaluru"
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">Pickup Locality *</label>
              <input
                required
                value={locationArea}
                onChange={(e) => setLocationArea(e.target.value)}
                placeholder="e.g. Koramangala"
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">Required-By Date</label>
              <input
                type="date"
                value={requiredByDate}
                onChange={(e) => setRequiredByDate(e.target.value)}
                className="input-field"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">
                Optional Reference Image URL
              </label>
              <input
                value={referenceImageUrl}
                onChange={(e) => setReferenceImageUrl(e.target.value)}
                placeholder="https://..."
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-darkgreen">
                Additional Requirements / Pickup Notes
              </label>
              <input
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="e.g. Van pickup available, sizes M/L preferred"
                className="input-field"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || isUnverifiedNgo}
              className="btn-primary text-xs"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? 'Submitting...' : 'Submit Need for Review'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
