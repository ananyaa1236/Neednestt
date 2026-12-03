import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  Plus,
  RefreshCw,
  MapPin,
  ShieldCheck,
  ArrowUpRight,
  Search,
  Calendar,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import SmartMatchCard from '../components/SmartMatchCard';
import {
  SkeletonGrid,
  EmptyState,
  ErrorBanner,
  StatusBadge,
  CategoryLabel,
} from '../components/UIState';

export default function SmartMatchesPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState('matches'); // 'matches' | 'needs' | 'mine'
  const [category, setCategory] = useState('');
  const [city, setCity] = useState('');
  const [urgency, setUrgency] = useState('');
  const [q, setQ] = useState('');

  const [matches, setMatches] = useState([]);
  const [needs, setNeeds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sweeping, setSweeping] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (category) params.set('category', category);
      if (city.trim()) params.set('city', city.trim());
      if (urgency) params.set('urgency', urgency);
      if (q.trim()) params.set('q', q.trim());

      if (tab === 'matches') {
        const res = await apiFetch(`/api/matches?${params.toString()}`);
        setMatches(res.matches || []);
      } else if (tab === 'mine') {
        params.set('mode', 'donor');
        const res = await apiFetch(`/api/matches?${params.toString()}`);
        setMatches(res.matches || []);
      } else {
        const res = await apiFetch(`/api/needs?${params.toString()}`);
        setNeeds(res.needs || []);
      }
    } catch (err) {
      setError(err.message || 'Unable to load smart matches.');
    } finally {
      setLoading(false);
    }
  }, [tab, category, city, urgency, q]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSweep = async () => {
    if (!user) {
      showToast('Sign in to refresh AI need matching.', 'info');
      return;
    }
    setSweeping(true);
    try {
      const res = await apiFetch('/api/matches/sweep', { method: 'POST' });
      showToast(
        `AI sweep complete: ${res.matchesSynced} match(es) scored across ${res.activeNeeds} active need(s).`,
        'success'
      );
      await loadData();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSweeping(false);
    }
  };

  return (
    <div className="bg-cream/35">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="rounded-3xl border border-line bg-gradient-to-br from-paper via-cream/80 to-mint/45 p-6 shadow-card sm:p-8">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[2px] text-amberink">
                <Sparkles className="h-3.5 w-3.5" />
                AI Smart Need Matching System
              </p>
              <h1 className="mt-2 font-serif text-3xl font-medium text-darkgreen sm:text-4xl">
                Smart Matches &amp; Community Needs
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm text-ink/75">
                Connects verified NGO and recipient requirements with compatible donations using explainable scoring across category, item fit, proximity, quantity, condition, and urgency.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleSweep}
                disabled={sweeping}
                className="btn-secondary py-2.5 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${sweeping ? 'animate-spin' : ''}`} />
                {sweeping ? 'Scoring Matches...' : 'Refresh AI Matches'}
              </button>
              <Link to="/post-need" className="btn-primary py-2.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Post a Need
              </Link>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="mt-6 flex flex-wrap gap-2 border-t border-line/70 pt-5">
            <button
              type="button"
              onClick={() => setTab('matches')}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                tab === 'matches'
                  ? 'bg-forest text-white shadow-sm'
                  : 'border border-line bg-paper text-ink/75 hover:border-forest/40'
              }`}
            >
              AI Recommended Matches
            </button>
            <button
              type="button"
              onClick={() => setTab('needs')}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                tab === 'needs'
                  ? 'bg-forest text-white shadow-sm'
                  : 'border border-line bg-paper text-ink/75 hover:border-forest/40'
              }`}
            >
              Active NGO &amp; Recipient Needs
            </button>
            {user && (
              <button
                type="button"
                onClick={() => setTab('mine')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  tab === 'mine'
                    ? 'bg-forest text-white shadow-sm'
                    : 'border border-line bg-paper text-ink/75 hover:border-forest/40'
                }`}
              >
                Where My Donations Fit
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="mt-6 grid gap-3 rounded-2xl border border-line bg-paper p-4 shadow-card md:grid-cols-4">
          {tab === 'needs' ? (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink/40" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search needed item..."
                className="input-field pl-9"
              />
            </div>
          ) : (
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink/40" />
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Filter by city (e.g. Bengaluru)"
                className="input-field pl-9"
              />
            </div>
          )}

          {tab === 'needs' && (
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink/40" />
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Filter by city..."
                className="input-field pl-9"
              />
            </div>
          )}

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter by category"
            className="input-field"
          >
            <option value="">All Categories</option>
            <option value="food">Food &amp; Groceries</option>
            <option value="clothing">Clothing</option>
            <option value="books">Books &amp; Education</option>
            <option value="furniture">Furniture &amp; Home</option>
            <option value="essentials">Daily Essentials</option>
          </select>

          <select
            value={urgency}
            onChange={(e) => setUrgency(e.target.value)}
            aria-label="Filter by urgency"
            className="input-field"
          >
            <option value="">All Urgency Levels</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
        </div>

        {/* Content */}
        <div className="mt-8">
          <ErrorBanner message={error} />
          {loading ? (
            <SkeletonGrid count={4} cols="md:grid-cols-2" />
          ) : tab === 'needs' ? (
            needs.length === 0 ? (
              <EmptyState
                title="No active need requirements match"
                description="Verified NGOs and eligible community accounts can post new requirements for review."
                action={
                  <Link to="/post-need" className="btn-primary text-xs">
                    Post a Need
                  </Link>
                }
              />
            ) : (
              <div className="grid gap-6 md:grid-cols-2">
                {needs.map((need) => {
                  const committedPct =
                    need.quantityRequired > 0
                      ? Math.min(100, Math.round((need.quantityCommitted / need.quantityRequired) * 100))
                      : 0;
                  const fulfilledPct = need.progressPct || 0;
                  return (
                    <article
                      key={need.id}
                      className="card-surface flex flex-col justify-between p-6 transition hover:-translate-y-0.5 hover:shadow-lift"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <CategoryLabel slug={need.categorySlug} />
                            <StatusBadge status={need.urgency} />
                            <StatusBadge status={need.status} />
                          </div>
                          {need.isDemo && (
                            <span className="rounded-full bg-cream px-2 py-0.5 text-[10px] font-semibold text-ink/60">
                              Demo
                            </span>
                          )}
                        </div>

                        <Link to={`/needs/${need.id}`} className="mt-3 block">
                          <h2 className="font-serif text-2xl font-medium text-darkgreen hover:text-forest">
                            {need.title}
                          </h2>
                        </Link>
                        <p className="mt-1 text-xs font-medium text-forest">
                          {need.ngo ? (
                            <span className="inline-flex items-center gap-1">
                              <ShieldCheck className="h-3.5 w-3.5 text-amberink" />
                              {need.ngo.name}
                            </span>
                          ) : (
                            need.requester?.name
                          )}
                        </p>
                        <p className="mt-2 text-xs leading-relaxed text-ink/75">{need.description}</p>

                        <div className="mt-4 rounded-xl bg-cream/70 p-3.5 text-xs">
                          <div className="flex justify-between font-semibold text-darkgreen">
                            <span>
                              Required: {need.quantityRequired} {need.unit}
                            </span>
                            <span className="text-forest">
                              Remaining: {need.remainingToCommit} {need.unit}
                            </span>
                          </div>
                          <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full bg-line">
                            <div
                              className="absolute inset-y-0 left-0 rounded-full bg-freshgreen/50"
                              style={{ width: `${committedPct}%` }}
                            />
                            <div
                              className="absolute inset-y-0 left-0 rounded-full bg-forest"
                              style={{ width: `${fulfilledPct}%` }}
                            />
                          </div>
                          <p className="mt-1.5 text-[11px] text-ink/65">
                            Committed: {need.quantityCommitted} · Fulfilled: {need.quantityFulfilled}
                          </p>
                        </div>
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-line pt-4 text-xs">
                        <div className="space-y-0.5 text-ink/70">
                          <p className="flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-amberink" />
                            {need.locationArea}, {need.locationCity}
                          </p>
                          {need.requiredByDate && (
                            <p className="flex items-center gap-1 text-[11px]">
                              <Calendar className="h-3 w-3" />
                              Needed by {new Date(need.requiredByDate).toLocaleDateString()}
                            </p>
                          )}
                        </div>
                        <Link to={`/needs/${need.id}`} className="btn-primary py-2 px-4 text-xs">
                          View &amp; Fulfil
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : matches.length === 0 ? (
            <EmptyState
              title={tab === 'mine' ? 'No matches for your current donations yet' : 'No smart matches found'}
              description={
                tab === 'mine'
                  ? 'List an available item or browse active community needs to start helping.'
                  : 'Try clearing a filter or posting a new donation or requirement.'
              }
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link to="/donate" className="btn-primary text-xs">
                    Donate an Item
                  </Link>
                  <button type="button" onClick={() => setTab('needs')} className="btn-secondary text-xs">
                    Browse Active Needs
                  </button>
                </div>
              }
            />
          ) : (
            <div className="grid gap-6 md:grid-cols-2">
              {matches.map((m) => (
                <SmartMatchCard
                  key={m.id}
                  match={m}
                  perspective={tab === 'mine' ? 'donor' : 'all'}
                  onActionDone={loadData}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
