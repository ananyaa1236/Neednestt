import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Clock,
  Sparkles,
  Building2,
  CheckCircle2,
  LayoutGrid,
  Truck,
  Settings,
  Plus,
  Target,
  Users,
  FileUp,
  Camera,
  BarChart3,
  HeartHandshake,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useToast } from '../context/ToastContext';
import DashboardShell from '../components/DashboardShell';
import SmartMatchCard from '../components/SmartMatchCard';
import { SkeletonDashboard, EmptyState, ErrorBanner, StatusBadge } from '../components/UIState';

export default function NgoDashboardPage() {
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Editable org profile fields
  const [description, setDescription] = useState('');
  const [collectionInfo, setCollectionInfo] = useState('');
  const [operatingHours, setOperatingHours] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  // Operational enhancements state
  const [volunteers, setVolunteers] = useState([]);
  const [volForm, setVolForm] = useState({ name: '', phone: '', email: '', area: '', vehicleType: 'Two-Wheeler' });
  const [beneficiaryRequests, setBeneficiaryRequests] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [foodWarnings, setFoodWarnings] = useState([]);

  // Verification Certificate upload
  const [docFile, setDocFile] = useState(null);
  const [docType, setDocType] = useState('Registration Certificate');
  const [docRef, setDocRef] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Distribution proof form
  const [distForm, setDistForm] = useState({
    listingId: '',
    beneficiaryRequestId: '',
    volunteerId: '',
    mealsServed: 0,
    beneficiariesHelped: 1,
    quantityDistributed: 1,
    notes: '',
  });
  const [distProofFile, setDistProofFile] = useState(null);
  const [savingDist, setSavingDist] = useState(false);

  const loadNgo = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/dashboard/ngo');
      setData(res);
      setDescription(res.ngo.description || '');
      setCollectionInfo(res.ngo.collectionInfo || '');
      setOperatingHours(res.ngo.operatingHours || '');
      setPhone(res.ngo.phone || '');

      const [volRes, benRes, anaRes, foodRes] = await Promise.allSettled([
        apiFetch('/api/ngo/volunteers'),
        apiFetch('/api/beneficiaries/requests'),
        apiFetch('/api/ngo/analytics'),
        apiFetch('/api/listings/food-rescue/warnings'),
      ]);
      if (volRes.status === 'fulfilled') setVolunteers(volRes.value.volunteers || []);
      if (benRes.status === 'fulfilled') setBeneficiaryRequests(benRes.value.requests || []);
      if (anaRes.status === 'fulfilled') setAnalytics(anaRes.value);
      if (foodRes.status === 'fulfilled') setFoodWarnings(foodRes.value.urgentFoodDonations || []);
    } catch (err) {
      setError(err.message || 'Unable to load NGO dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNgo();
  }, []);

  const handleSaveOrg = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/api/ngos/${data.ngo.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ description, collectionInfo, operatingHours, phone }),
      });
      showToast('Organisation profile updated.', 'success');
      await loadNgo();
      setTab('overview');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = async (e) => {
    e.preventDefault();
    if (!docFile) {
      showToast('Please select a certificate file.', 'error');
      return;
    }
    setUploadingDoc(true);
    try {
      const fd = new FormData();
      fd.append('document', docFile);
      fd.append('documentType', docType);
      fd.append('documentRef', docRef.trim() || 'NGO-DOC-UPLOAD');
      await apiFetch('/api/ngo/documents', { method: 'POST', body: fd });
      showToast('Verification certificate uploaded for Admin review.', 'success');
      setDocFile(null);
      setDocRef('');
      await loadNgo();
    } catch (err) {
      showToast(err.message || 'Upload failed.', 'error');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleAddVolunteer = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/ngo/volunteers', { method: 'POST', body: JSON.stringify(volForm) });
      showToast('Volunteer added.', 'success');
      setVolForm({ name: '', phone: '', email: '', area: '', vehicleType: 'Two-Wheeler' });
      await loadNgo();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleToggleVolunteer = async (vol) => {
    try {
      await apiFetch(`/api/ngo/volunteers/${vol.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable: !vol.isAvailable }),
      });
      await loadNgo();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteVolunteer = async (id) => {
    try {
      await apiFetch(`/api/ngo/volunteers/${id}`, { method: 'DELETE' });
      showToast('Volunteer removed.', 'success');
      await loadNgo();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleBeneficiaryAccept = async (reqId, status) => {
    try {
      await apiFetch(`/api/beneficiaries/requests/${reqId}/ngo-accept`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      showToast(`Beneficiary request updated to ${status}.`, 'success');
      await loadNgo();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDistributionSubmit = async (e) => {
    e.preventDefault();
    setSavingDist(true);
    try {
      const fd = new FormData();
      Object.entries(distForm).forEach(([k, v]) => {
        if (v !== '' && v !== null && v !== undefined) fd.append(k, v);
      });
      if (distProofFile) fd.append('proof', distProofFile);
      await apiFetch('/api/ngo/distributions', { method: 'POST', body: fd });
      showToast('Distribution & proof logged successfully.', 'success');
      setDistForm({
        listingId: '',
        beneficiaryRequestId: '',
        volunteerId: '',
        mealsServed: 0,
        beneficiariesHelped: 1,
        quantityDistributed: 1,
        notes: '',
      });
      setDistProofFile(null);
      await loadNgo();
    } catch (err) {
      showToast(err.message || 'Could not log distribution.', 'error');
    } finally {
      setSavingDist(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <SkeletonDashboard />
      </div>
    );
  }

  if (error || !data?.ngo) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <ErrorBanner message={error || 'No NGO profile found.'} />
      </div>
    );
  }

  const { ngo, matchingDonations, requests, ngoNeeds = [], incomingNeedMatches = [] } = data;

  const sidebarItems = [
    { id: 'overview', label: 'Operations Overview', icon: LayoutGrid },
    { id: 'need-matches', label: 'Find Donations for Needs', icon: Target, badge: incomingNeedMatches.length },
    { id: 'needs', label: 'My Need Requests', icon: Plus, badge: ngoNeeds.length },
    { id: 'matches', label: 'Smart Matches', icon: Sparkles, badge: matchingDonations?.length || 0 },
    { id: 'collections', label: 'Collections', icon: Truck, badge: requests?.length || 0 },
    { id: 'beneficiaries', label: 'Beneficiary Aid', icon: HeartHandshake, badge: beneficiaryRequests.length },
    { id: 'volunteers', label: 'Volunteers', icon: Users, badge: volunteers.length },
    { id: 'distributions', label: 'Distributions & Impact', icon: BarChart3 },
    { id: 'settings', label: 'Org & Verification Docs', icon: Settings },
  ];

  const completionTotal = ngo.impactStats?.totalRequests || 0;
  const completedCount = ngo.impactStats?.completedCollections || 0;
  const completionRate = completionTotal > 0 ? Math.round((completedCount / completionTotal) * 100) : 0;

  return (
    <DashboardShell
      eyebrow="NGO Operations Hub"
      title={ngo.name}
      subtitle={`${ngo.city} · Accepted categories: ${ngo.acceptedCategories.join(', ')}`}
      activeTab={tab}
      onTabChange={setTab}
      sidebarItems={sidebarItems}
      actions={
        <>
          <Link to="/post-need" className="btn-accent py-2.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            Post a Need
          </Link>
          <Link to={`/ngos/${ngo.id}`} className="btn-secondary py-2.5 text-xs">
            Public Profile
          </Link>
          <button onClick={() => setTab('settings')} className="btn-primary py-2.5 text-xs">
            <Building2 className="h-3.5 w-3.5" />
            Edit Org Info
          </button>
        </>
      }
      sidebarFooter={
        <div className="space-y-2 text-[11px]">
          {ngo.isVerified ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-mint px-2.5 py-1 font-bold text-darkgreen">
              <ShieldCheck className="h-3.5 w-3.5 text-forest" />
              VERIFIED NGO
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 font-bold text-amber-900">
              <Clock className="h-3.5 w-3.5" />
              {ngo.verificationStatus}
            </span>
          )}
          <p className="text-ink/65">
            Completion rate: <strong>{completionRate}%</strong>
          </p>
        </div>
      }
    >
      {!ngo.isVerified && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong>Pending Administrator Verification:</strong> Only verified NGOs can accept donations or aid requests. Upload your registration certificate in <strong>Org &amp; Verification Docs</strong>.
          </div>
          <button type="button" onClick={() => setTab('settings')} className="btn-secondary py-1.5 text-xs">
            Upload Certificate
          </button>
        </div>
      )}

      {foodWarnings.length > 0 && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50/90 p-4 text-xs text-orange-950">
          <p className="flex items-center gap-1.5 font-bold">
            <AlertTriangle className="h-4 w-4 text-amber-700" />
            Food Rescue Priority: {foodWarnings.length} perishable food listing(s) approaching safe consumption deadline!
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {foodWarnings.slice(0, 3).map((fw) => (
              <Link
                key={fw.id}
                to={`/donations/${fw.id}`}
                className="rounded-full bg-paper px-3 py-1 text-[11px] font-semibold text-darkgreen shadow-sm hover:bg-sage"
              >
                {fw.title} ({fw.estimatedMeals || fw.quantityAvailable} meals · {fw.locationCity}) →
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Impact KPI Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/55">Total Requests</p>
          <p className="mt-2 font-serif text-3xl text-forest">{ngo.impactStats?.totalRequests || 0}</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/55">Active Collections</p>
          <p className="mt-2 font-serif text-3xl text-forest">{ngo.impactStats?.activeCollections || 0}</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/55">Completed Collections</p>
          <p className="mt-2 font-serif text-3xl text-forest">{ngo.impactStats?.completedCollections || 0}</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/55">Units Redistributed</p>
          <p className="mt-2 font-serif text-3xl text-forest">{ngo.impactStats?.itemsCollected || 0}</p>
        </div>
      </div>

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="card-surface p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium text-darkgreen">Top AI Matched Donations</h2>
              <button type="button" onClick={() => setTab('matches')} className="text-xs font-semibold text-forest hover:text-amberink">
                See all →
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {matchingDonations?.length ? (
                matchingDonations.slice(0, 3).map((m) => (
                  <Link
                    key={m.listing.id}
                    to={`/donations/${m.listing.id}`}
                    className="block rounded-2xl border border-line bg-cream/60 p-4 transition hover:border-freshgreen hover:bg-paper"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-serif text-base font-medium text-darkgreen">{m.listing.title}</span>
                      <span className="rounded-full bg-mint px-2.5 py-0.5 text-[10px] font-bold text-darkgreen">
                        {m.matchScore}% match
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-ink/70">
                      {m.listing.locationArea}, {m.listing.locationCity} · {m.listing.quantityAvailable} {m.listing.unit}
                    </p>
                  </Link>
                ))
              ) : (
                <p className="rounded-xl bg-cream/60 p-5 text-xs text-ink/65">
                  No new matching donations right now.
                </p>
              )}
            </div>
          </div>

          <div className="card-surface p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium text-darkgreen">Collection Timeline</h2>
              <button type="button" onClick={() => setTab('collections')} className="text-xs font-semibold text-forest hover:text-amberink">
                Manage →
              </button>
            </div>
            {requests?.length ? (
              <ol className="mt-4 space-y-3 border-l-2 border-mint pl-4">
                {requests.slice(0, 4).map((req) => (
                  <li key={req.id} className="relative text-xs">
                    <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-paper bg-forest" />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <StatusBadge status={req.status} />
                        <p className="mt-1 font-semibold text-darkgreen">{req.listing.title}</p>
                        <p className="text-[11px] text-ink/65">
                          {req.quantityRequested} {req.listing.unit} · Donor: {req.listing.donor?.name}
                        </p>
                      </div>
                      <Link to={`/requests/${req.id}`} className="shrink-0 font-semibold text-forest hover:text-amberink">
                        Open →
                      </Link>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-4 rounded-xl bg-cream/60 p-5 text-xs text-ink/65">
                No collection requests submitted yet.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'need-matches' && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amberink">
                <Target className="h-3.5 w-3.5" /> Find Donations for Your Needs
              </p>
              <h2 className="mt-1 font-serif text-2xl font-medium text-darkgreen">
                AI Matches for Your Active Requirements
              </h2>
            </div>
            <Link to="/post-need" className="btn-primary py-2 text-xs">
              <Plus className="h-3.5 w-3.5" />
              Post a Need
            </Link>
          </div>

          <div className="mt-4 grid gap-6 md:grid-cols-2">
            {incomingNeedMatches.length ? (
              incomingNeedMatches.map((m) => (
                <SmartMatchCard
                  key={m.id}
                  match={m}
                  perspective="ngo"
                  onActionDone={loadNgo}
                />
              ))
            ) : (
              <EmptyState
                title="No matching donations scored for your needs yet"
                description="Post an approved requirement or check back as new community donations arrive."
                action={
                  <Link to="/post-need" className="btn-primary text-xs">
                    Post a Need
                  </Link>
                }
              />
            )}
          </div>
        </section>
      )}

      {tab === 'needs' && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-2xl font-medium text-darkgreen">
              My Organisation Requirements ({ngoNeeds.length})
            </h2>
            <Link to="/post-need" className="btn-primary py-2 text-xs">
              <Plus className="h-3.5 w-3.5" />
              Post a Need
            </Link>
          </div>
          <div className="mt-4 space-y-4">
            {ngoNeeds.length ? (
              ngoNeeds.map((need) => (
                <div key={need.id} className="card-surface p-5 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={need.status} />
                        <StatusBadge status={need.urgency} />
                      </div>
                      <h3 className="mt-2 font-serif text-xl text-darkgreen">{need.title}</h3>
                      <p className="mt-1 text-ink/70">
                        {need.locationArea}, {need.locationCity} · Required: {need.quantityRequired} {need.unit} · Committed: {need.quantityCommitted} · Fulfilled: {need.quantityFulfilled}
                      </p>
                    </div>
                    <Link to={`/needs/${need.id}`} className="btn-secondary py-2 text-xs">
                      Open Requirement →
                    </Link>
                  </div>
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-cream">
                    <div
                      className="h-full rounded-full bg-forest transition-all"
                      style={{ width: `${need.progressPct || 0}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <EmptyState
                title="No requirements posted yet"
                description="Publish what your NGO urgently needs so nearby donors can match directly."
                action={
                  <Link to="/post-need" className="btn-primary text-xs">
                    Post a Need
                  </Link>
                }
              />
            )}
          </div>
        </section>
      )}

      {tab === 'matches' && (
        <section>
          <div className="flex items-center justify-between">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amberink">
                <Sparkles className="h-3.5 w-3.5" /> Smart Matching Agent
              </p>
              <h2 className="mt-1 font-serif text-2xl font-medium text-darkgreen">
                Recommended Available Donations
              </h2>
            </div>
            <Link to="/explore" className="text-xs font-semibold text-forest hover:text-amberink">
              Browse all →
            </Link>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {matchingDonations?.length ? (
              matchingDonations.map((m) => (
                <div key={m.listing.id} className="card-surface flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-mint px-2.5 py-0.5 text-[10px] font-bold text-darkgreen">
                        {m.matchScore}% Match Score
                      </span>
                      <span className="text-[11px] text-ink/60">
                        {m.listing.locationArea}, {m.listing.locationCity}
                      </span>
                    </div>
                    <h3 className="mt-2 font-serif text-lg text-darkgreen">{m.listing.title}</h3>
                    <p className="mt-1 text-xs text-ink/70">
                      {m.listing.quantityAvailable} {m.listing.unit} · {m.listing.condition}
                    </p>
                    <ul className="mt-2.5 space-y-1 text-[11px] text-forest">
                      {m.reasons.map((r) => (
                        <li key={r} className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-3 w-3 shrink-0 text-amberink" />
                          {r}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-4">
                    <Link to={`/donations/${m.listing.id}`} className="btn-primary w-full justify-center py-2 text-xs">
                      Review &amp; Request Donation
                    </Link>
                  </div>
                </div>
              ))
            ) : (
              <EmptyState title="No matching donations right now" description="Check back soon as community members post new items." />
            )}
          </div>
        </section>
      )}

      {tab === 'collections' && (
        <section>
          <h2 className="font-serif text-2xl font-medium text-darkgreen">Collection Requests</h2>
          <div className="mt-4 space-y-3">
            {requests?.length ? (
              requests.map((req) => (
                <div key={req.id} className="card-surface flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                  <div>
                    <StatusBadge status={req.status} />
                    <h3 className="mt-1.5 font-serif text-lg text-darkgreen">{req.listing.title}</h3>
                    <p className="text-xs text-ink/70">
                      Qty: {req.quantityRequested} {req.listing.unit} · Donor: {req.listing.donor?.name}
                    </p>
                  </div>
                  <Link to={`/requests/${req.id}`} className="btn-secondary py-2 text-xs">
                    Manage Collection →
                  </Link>
                </div>
              ))
            ) : (
              <EmptyState title="No collection requests yet" description="Request a matched donation to start coordinating pickup." />
            )}
          </div>
        </section>
      )}

      {tab === 'beneficiaries' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-2xl font-medium text-darkgreen">Beneficiary Assistance Queue</h2>
              <p className="text-xs text-ink/70">
                Approved and assigned requests from verified needy individuals in your area.
              </p>
            </div>
          </div>
          {beneficiaryRequests.length ? (
            <div className="space-y-3">
              {beneficiaryRequests.map((br) => (
                <div key={br.id} className="card-surface flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={br.status} />
                      <StatusBadge status={br.urgency} />
                      <span className="rounded-full bg-cream px-2.5 py-0.5 font-semibold text-darkgreen">
                        {br.categorySlug}
                      </span>
                    </div>
                    <h3 className="font-serif text-lg text-darkgreen">{br.title || br.requiredItem}</h3>
                    <p className="text-ink/70">{br.description}</p>
                    <p className="text-[11px] text-ink/60">
                      Qty: {br.quantity} {br.unit || 'items'} · {br.locationArea}, {br.locationCity}
                      {br.beneficiary?.name ? ` · Beneficiary: ${br.beneficiary.name}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {ngo.isVerified && (br.status === 'APPROVED' || br.status === 'VERIFIED') && (
                      <button
                        type="button"
                        onClick={() => handleBeneficiaryAccept(br.id, 'NGO_ASSIGNED')}
                        className="btn-primary py-2 text-xs"
                      >
                        Accept Aid Case
                      </button>
                    )}
                    {ngo.isVerified && br.status === 'NGO_ASSIGNED' && (
                      <button
                        type="button"
                        onClick={() => handleBeneficiaryAccept(br.id, 'IN_PROGRESS')}
                        className="btn-accent py-2 text-xs"
                      >
                        Mark In Progress
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No beneficiary requests waiting" description="Approved assistance requests assigned to or near your NGO appear here." />
          )}
        </section>
      )}

      {tab === 'volunteers' && (
        <section className="space-y-6">
          <form onSubmit={handleAddVolunteer} className="card-surface grid gap-3 p-5 text-xs sm:grid-cols-5">
            <div className="sm:col-span-5">
              <h2 className="font-serif text-xl text-darkgreen">Add Field Volunteer / Pickup Driver</h2>
            </div>
            <input
              required
              placeholder="Full name"
              value={volForm.name}
              onChange={(e) => setVolForm({ ...volForm, name: e.target.value })}
              className="input-field"
            />
            <input
              required
              placeholder="Phone number"
              value={volForm.phone}
              onChange={(e) => setVolForm({ ...volForm, phone: e.target.value })}
              className="input-field"
            />
            <input
              placeholder="Service locality / area"
              value={volForm.area}
              onChange={(e) => setVolForm({ ...volForm, area: e.target.value })}
              className="input-field"
            />
            <select
              value={volForm.vehicleType}
              onChange={(e) => setVolForm({ ...volForm, vehicleType: e.target.value })}
              className="input-field"
            >
              <option value="Two-Wheeler">Two-Wheeler</option>
              <option value="Car / Hatchback">Car / Hatchback</option>
              <option value="Pickup Van">Pickup Van</option>
              <option value="On Foot">On Foot</option>
            </select>
            <button type="submit" className="btn-primary justify-center py-2 text-xs">
              <Plus className="h-3.5 w-3.5" /> Add Volunteer
            </button>
          </form>

          {volunteers.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {volunteers.map((v) => (
                <div key={v.id} className="card-surface flex items-center justify-between gap-3 p-4 text-xs">
                  <div>
                    <p className="font-serif text-base text-darkgreen">{v.name}</p>
                    <p className="text-ink/70">
                      {v.phone} · {v.area || 'All zones'} · {v.vehicleType || 'Standard'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleVolunteer(v)}
                      className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                        v.isAvailable ? 'bg-mint text-darkgreen' : 'bg-cream text-ink/60'
                      }`}
                    >
                      {v.isAvailable ? 'Available' : 'Busy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteVolunteer(v.id)}
                      className="rounded-lg p-1.5 text-ink/55 hover:bg-red-50 hover:text-red-700"
                      title="Remove volunteer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No volunteers added yet" description="Add pickup volunteers above to assign them to collections and food rescue runs." />
          )}
        </section>
      )}

      {tab === 'distributions' && (
        <section className="space-y-6">
          {analytics && (
            <div className="grid gap-4 md:grid-cols-4">
              <div className="card-surface p-4">
                <p className="text-[11px] font-semibold uppercase text-ink/55">Distributions Logged</p>
                <p className="mt-1 font-serif text-3xl text-forest">{analytics.totals?.totalDistributions || 0}</p>
              </div>
              <div className="card-surface p-4">
                <p className="text-[11px] font-semibold uppercase text-ink/55">Meals Served</p>
                <p className="mt-1 font-serif text-3xl text-forest">{analytics.totals?.mealsServed || 0}</p>
              </div>
              <div className="card-surface p-4">
                <p className="text-[11px] font-semibold uppercase text-ink/55">Beneficiaries Helped</p>
                <p className="mt-1 font-serif text-3xl text-forest">{analytics.totals?.beneficiariesHelped || 0}</p>
              </div>
              <div className="card-surface p-4">
                <p className="text-[11px] font-semibold uppercase text-ink/55">Active Volunteers</p>
                <p className="mt-1 font-serif text-3xl text-forest">{volunteers.filter((v) => v.isAvailable).length}</p>
              </div>
            </div>
          )}

          {analytics?.monthly?.length > 0 && (
            <div className="card-surface p-5">
              <h3 className="font-serif text-lg text-darkgreen">Monthly Distribution Trend</h3>
              <div className="mt-4 space-y-2.5 text-xs">
                {analytics.monthly.map((m) => (
                  <div key={m.month} className="grid grid-cols-12 items-center gap-3">
                    <span className="col-span-3 font-semibold text-darkgreen">{m.month}</span>
                    <div className="col-span-6 h-2.5 overflow-hidden rounded-full bg-cream">
                      <div
                        className="h-full rounded-full bg-forest"
                        style={{ width: `${Math.min(100, Math.max(10, m.beneficiariesHelped * 4))}%` }}
                      />
                    </div>
                    <span className="col-span-3 text-right text-[11px] text-ink/70">
                      {m.beneficiariesHelped} helped · {m.mealsServed} meals
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleDistributionSubmit} className="card-surface space-y-4 p-5 text-xs">
            <h3 className="font-serif text-xl text-darkgreen">Log Distribution &amp; Delivery Proof</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-semibold">Beneficiaries Helped</label>
                <input
                  type="number"
                  min={1}
                  value={distForm.beneficiariesHelped}
                  onChange={(e) => setDistForm({ ...distForm, beneficiariesHelped: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Meals Served (Food)</label>
                <input
                  type="number"
                  min={0}
                  value={distForm.mealsServed}
                  onChange={(e) => setDistForm({ ...distForm, mealsServed: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Assigned Volunteer</label>
                <select
                  value={distForm.volunteerId}
                  onChange={(e) => setDistForm({ ...distForm, volunteerId: e.target.value })}
                  className="input-field"
                >
                  <option value="">-- Optional --</option>
                  {volunteers.map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold">Link Beneficiary Case (optional)</label>
                <select
                  value={distForm.beneficiaryRequestId}
                  onChange={(e) => setDistForm({ ...distForm, beneficiaryRequestId: e.target.value })}
                  className="input-field"
                >
                  <option value="">-- General Community Drive --</option>
                  {beneficiaryRequests.map((br) => (
                    <option key={br.id} value={br.id}>{br.title || br.requiredItem} ({br.status})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">Delivery Proof Photo</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setDistProofFile(e.target.files?.[0] || null)}
                  className="input-field"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Distribution Notes</label>
              <input
                value={distForm.notes}
                onChange={(e) => setDistForm({ ...distForm, notes: e.target.value })}
                placeholder="Where and how items were distributed..."
                className="input-field"
              />
            </div>
            <button type="submit" disabled={savingDist || !ngo.isVerified} className="btn-primary text-xs">
              <Camera className="h-3.5 w-3.5" />
              {savingDist ? 'Recording...' : ngo.isVerified ? 'Submit Distribution Proof' : 'Verified NGO Required'}
            </button>
          </form>

          {analytics?.distributions?.length > 0 && (
            <div className="grid gap-4 md:grid-cols-2">
              {analytics.distributions.map((d) => (
                <div key={d.id} className="card-surface flex gap-3 p-4 text-xs">
                  {d.proofImageUrl && (
                    <img
                      src={resolveMediaUrl(d.proofImageUrl)}
                      alt="Delivery proof"
                      className="h-16 w-16 rounded-xl object-cover"
                    />
                  )}
                  <div>
                    <p className="font-semibold text-darkgreen">
                      {d.beneficiariesHelped} people helped · {d.mealsServed} meals · {d.quantityDistributed} units
                    </p>
                    <p className="mt-0.5 text-ink/70">{d.notes || 'Completed field distribution'}</p>
                    <p className="mt-1 text-[10px] text-ink/55">{new Date(d.distributedAt).toLocaleString()}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'settings' && (
        <div className="space-y-6">
          <form onSubmit={handleUploadDoc} className="card-surface space-y-4 p-6 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif text-xl text-darkgreen">NGO Registration Certificate &amp; Compliance Docs</h2>
                <p className="text-ink/65">Upload 80G / 12A / Trust Registration PDF or Image for Admin verification.</p>
              </div>
              <StatusBadge status={ngo.verificationStatus} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                placeholder="Document type"
                className="input-field"
              />
              <input
                value={docRef}
                onChange={(e) => setDocRef(e.target.value)}
                placeholder="Registration Ref # (optional)"
                className="input-field"
              />
              <input
                type="file"
                accept=".pdf,image/*"
                onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                className="input-field"
              />
            </div>
            <button type="submit" disabled={uploadingDoc} className="btn-secondary text-xs">
              <FileUp className="h-3.5 w-3.5" />
              {uploadingDoc ? 'Uploading...' : 'Upload Registration Document'}
            </button>
          </form>

          <form onSubmit={handleSaveOrg} className="card-surface space-y-4 p-6 text-xs">
          <h2 className="font-serif text-xl text-darkgreen">Edit Organisation Details</h2>
          <div>
            <label className="mb-1 block font-semibold">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="input-field"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold">Operating Hours</label>
              <input
                value={operatingHours}
                onChange={(e) => setOperatingHours(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Contact Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input-field" />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-semibold">Collection Info</label>
            <input
              value={collectionInfo}
              onChange={(e) => setCollectionInfo(e.target.value)}
              className="input-field"
            />
          </div>
          <button type="submit" disabled={saving} className="btn-primary text-xs">
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </form>
        </div>
      )}
    </DashboardShell>
  );
}
