import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Package,
  Heart,
  Bell,
  CheckCircle2,
  ArrowRight,
  LayoutGrid,
  Inbox,
  Send,
  Clock,
  Sparkles,
  Target,
  Receipt,
  IndianRupee,
  Flag,
  Printer,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import DonationCard from '../components/DonationCard';
import SmartMatchCard from '../components/SmartMatchCard';
import DashboardShell from '../components/DashboardShell';
import { SkeletonDashboard, EmptyState, ErrorBanner, StatusBadge } from '../components/UIState';

export default function UserDashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [receiptModal, setReceiptModal] = useState(null);
  const [complaintOpen, setComplaintOpen] = useState(false);
  const [complaintForm, setComplaintForm] = useState({ againstType: 'NGO', subject: '', description: '' });
  const [submittingComplaint, setSubmittingComplaint] = useState(false);

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/dashboard/user');
      setData(res);
    } catch (err) {
      setError(err.message || 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleToggleSave = async (listingId) => {
    try {
      const res = await apiFetch(`/api/listings/${listingId}/save`, { method: 'POST' });
      showToast(res.saved ? 'Saved item.' : 'Removed from saved.', 'success');
      await loadDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleComplaintSubmit = async (e) => {
    e.preventDefault();
    setSubmittingComplaint(true);
    try {
      await apiFetch('/api/complaints', {
        method: 'POST',
        body: JSON.stringify(complaintForm),
      });
      showToast('Issue submitted to Trust & Safety team.', 'success');
      setComplaintForm({ againstType: 'NGO', subject: '', description: '' });
      setComplaintOpen(false);
    } catch (err) {
      showToast(err.message || 'Could not submit report.', 'error');
    } finally {
      setSubmittingComplaint(false);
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
  const myListings = data?.myListings || [];
  const incomingRequests = data?.incomingRequests || [];
  const outgoingRequests = data?.outgoingRequests || [];
  const savedListings = data?.savedListings || [];
  const notifications = data?.notifications || [];
  const matchedNeedsForMyListings = data?.matchedNeedsForMyListings || [];
  const activeRequirements = data?.activeRequirements || [];
  const myNeeds = data?.myNeeds || [];
  const payments = data?.payments || [];
  const upiDonations = data?.upiDonations || [];
  const completedListings = myListings.filter((l) => l.status === 'COMPLETED');

  // Compute category breakdown from user's own real listings
  const catCounts = myListings.reduce((acc, item) => {
    acc[item.categorySlug] = (acc[item.categorySlug] || 0) + 1;
    return acc;
  }, {});
  const catEntries = Object.entries(catCounts);
  const maxCat = Math.max(1, ...Object.values(catCounts));

  const sidebarItems = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'needed', label: 'Where Needed', icon: Target, badge: matchedNeedsForMyListings.length },
    { id: 'donations', label: 'My Donations', icon: Package, badge: myListings.length },
    { id: 'incoming', label: 'Incoming Requests', icon: Inbox, badge: incomingRequests.length },
    { id: 'outgoing', label: 'Requests Made', icon: Send, badge: outgoingRequests.length },
    { id: 'completed', label: 'Completed', icon: CheckCircle2, badge: completedListings.length },
    { id: 'receipts', label: 'Donation History & Receipts', icon: Receipt, badge: upiDonations.length + payments.length },
    { id: 'saved', label: 'Saved Items', icon: Heart, badge: savedListings.length },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: notifications.length },
  ];

  return (
    <DashboardShell
      eyebrow="Donor & Community Hub"
      title={`Welcome, ${user?.name}`}
      subtitle="Track your active listings, incoming pickup requests, saved items, and completed community handovers."
      activeTab={tab}
      onTabChange={setTab}
      sidebarItems={sidebarItems}
      actions={
        <>
          <button
            type="button"
            onClick={() => setComplaintOpen(true)}
            className="btn-secondary py-2.5 text-xs"
          >
            <Flag className="h-3.5 w-3.5" />
            Report Issue
          </button>
          <Link to="/donate-money" className="btn-secondary py-2.5 text-xs">
            <IndianRupee className="h-3.5 w-3.5" />
            Donate Money
          </Link>
          <Link to="/donate" className="btn-primary py-2.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            Donate an Item
          </Link>
        </>
      }
      sidebarFooter={
        <div className="rounded-xl bg-cream p-3 text-[11px] text-ink/75">
          <p className="font-semibold text-darkgreen">Total Units Shared</p>
          <p className="mt-1 font-serif text-2xl font-medium text-forest">
            {stats.totalItemsShared ?? 0}
          </p>
          <p className="text-[10px] text-ink/60">Confirmed completed handovers</p>
        </div>
      }
    >
      <ErrorBanner message={error} />

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { label: 'My Listings', val: stats.totalListings ?? 0, icon: Package },
          { label: 'Incoming Pending', val: stats.incomingPending ?? 0, icon: Bell },
          { label: 'Active Requests', val: stats.outgoingActive ?? 0, icon: ArrowRight },
          { label: 'Completed', val: stats.completedCount ?? 0, icon: CheckCircle2 },
          { label: 'Saved Items', val: stats.savedCount ?? 0, icon: Heart },
        ].map((card) => (
          <div key={card.label} className="card-surface p-4">
            <card.icon className="h-4 w-4 text-amberink" />
            <p className="mt-2 font-serif text-2xl font-medium text-forest">{card.val}</p>
            <p className="mt-0.5 text-[11px] text-ink/65">{card.label}</p>
          </div>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Quick Category & Money Donation Launcher */}
          <div className="card-surface p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-forest">
                  Quick Contribute
                </p>
                <h2 className="mt-0.5 font-serif text-xl font-medium text-darkgreen">
                  Start a donation by cause
                </h2>
              </div>
              <Link to="/donate/money" className="btn-secondary py-2 text-xs">
                <IndianRupee className="h-3.5 w-3.5" /> Financial Contribution
              </Link>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {[
                { label: 'Food Rescue', to: '/donate?category=food' },
                { label: 'Money Aid', to: '/donate/money' },
                { label: 'Clothes', to: '/donate?category=clothing' },
                { label: 'Medical', to: '/donate?category=medical' },
                { label: 'Education', to: '/donate?category=books' },
                { label: 'Pet Food', to: '/donate?category=pet-food' },
                { label: 'Animal Care', to: '/donate?category=animal-welfare' },
                { label: 'Winter / Blankets', to: '/donate?category=winter' },
                { label: 'Emergency', to: '/donate?category=emergency' },
                { label: 'Essentials & Furniture', to: '/donate?category=essentials' },
              ].map((cat) => (
                <Link
                  key={cat.label}
                  to={cat.to}
                  className="rounded-xl border border-line bg-cream/65 px-3 py-2.5 text-center text-xs font-semibold text-darkgreen transition hover:border-forest hover:bg-sage/50"
                >
                  {cat.label}
                </Link>
              ))}
            </div>
          </div>

          {/* Where Is My Donation Needed? Preview */}
          <div className="card-surface p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amberink">
                  <Sparkles className="h-3.5 w-3.5" /> Where Is My Donation Needed?
                </p>
                <h2 className="mt-1 font-serif text-2xl font-medium text-darkgreen">
                  Verified organisations &amp; recipients seeking your items
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setTab('needed')}
                className="text-xs font-semibold text-forest hover:text-amberink"
              >
                View all opportunities ({matchedNeedsForMyListings.length}) →
              </button>
            </div>

            {matchedNeedsForMyListings.length > 0 ? (
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {matchedNeedsForMyListings.slice(0, 2).map((m) => (
                  <SmartMatchCard
                    key={m.id}
                    match={m}
                    perspective="donor"
                    onActionDone={loadDashboard}
                  />
                ))}
              </div>
            ) : activeRequirements.length > 0 ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {activeRequirements.slice(0, 4).map((n) => (
                  <Link
                    key={n.id}
                    to={`/needs/${n.id}`}
                    className="rounded-2xl border border-line bg-cream/65 p-4 transition hover:border-freshgreen hover:bg-paper"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge status={n.urgency} />
                      <span className="text-[11px] font-semibold text-forest">
                        {n.remainingToCommit} {n.unit} needed
                      </span>
                    </div>
                    <p className="mt-2 font-serif text-lg text-darkgreen">{n.title}</p>
                    <p className="mt-1 text-[11px] text-ink/70">
                      {n.ngo ? n.ngo.name : n.requester?.name} · {n.locationCity}
                    </p>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-cream/70 p-4 text-xs text-ink/65">
                No active NGO requirements right now. Check Smart Matches anytime.
              </p>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
          {/* Category Breakdown Chart */}
          <div className="card-surface p-6">
            <h2 className="font-serif text-xl font-medium text-darkgreen">
              Your Donations by Category
            </h2>
            {catEntries.length === 0 ? (
              <div className="mt-4 rounded-xl bg-cream/70 p-6 text-center text-xs text-ink/65">
                No listings yet. Add your first donation to see your category breakdown.
              </div>
            ) : (
              <div className="mt-5 space-y-3">
                {catEntries.map(([slug, count]) => (
                  <div key={slug}>
                    <div className="flex justify-between text-xs font-medium">
                      <span className="uppercase text-darkgreen">{slug}</span>
                      <span className="text-forest font-semibold">{count}</span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-cream">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-freshgreen to-forest transition-all duration-500"
                        style={{ width: `${Math.round((count / maxCat) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-6 border-t border-line pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink/70">Active available listings</span>
                <span className="font-semibold text-forest">{stats.activeListings ?? 0}</span>
              </div>
            </div>
          </div>

          {/* Activity Timeline & Notification Panel */}
          <div className="card-surface p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium text-darkgreen">
                Recent Activity &amp; Alerts
              </h2>
              <Link to="/notifications" className="text-xs font-semibold text-forest hover:text-amberink">
                View all →
              </Link>
            </div>
            {notifications.length === 0 ? (
              <div className="mt-4 rounded-xl bg-cream/70 p-6 text-center text-xs text-ink/65">
                You&apos;re all caught up—no recent alerts.
              </div>
            ) : (
              <ol className="mt-4 space-y-3 border-l-2 border-mint pl-4">
                {notifications.slice(0, 5).map((n) => (
                  <li key={n.id} className="relative text-xs">
                    <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-paper bg-orange" />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-darkgreen">{n.title}</p>
                        <p className="mt-0.5 text-ink/70">{n.message}</p>
                        <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-ink/50">
                          <Clock className="h-3 w-3" />
                          {new Date(n.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      {n.link && (
                        <Link to={n.link} className="shrink-0 font-semibold text-forest hover:text-amberink">
                          Open →
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
        </div>
      )}

      {tab === 'needed' && (
        <div className="space-y-8">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif text-2xl font-medium text-darkgreen">
                  Where Is My Donation Needed?
                </h2>
                <p className="text-xs text-ink/70">
                  Live matches scored against your currently available donation listings.
                </p>
              </div>
              <Link to="/post-need" className="btn-secondary py-2 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Post a Personal Need
              </Link>
            </div>

            {matchedNeedsForMyListings.length > 0 ? (
              <div className="mt-4 grid gap-6 md:grid-cols-2">
                {matchedNeedsForMyListings.map((m) => (
                  <SmartMatchCard
                    key={m.id}
                    match={m}
                    perspective="donor"
                    onActionDone={loadDashboard}
                  />
                ))}
              </div>
            ) : (
              <div className="mt-4">
                <EmptyState
                  title="No direct listing matches yet"
                  description="Publish a donation or browse urgent requirements below to contribute."
                  action={
                    <Link to="/donate" className="btn-primary text-xs">
                      Donate an Item
                    </Link>
                  }
                />
              </div>
            )}
          </div>

          {activeRequirements.length > 0 && (
            <div>
              <h3 className="font-serif text-xl font-medium text-darkgreen">
                Urgent &amp; Active NGO Requirements Nearby
              </h3>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {activeRequirements.map((n) => (
                  <div key={n.id} className="card-surface flex flex-col justify-between p-5 text-xs">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge status={n.urgency} />
                        <span className="font-semibold text-forest">
                          Remaining: {n.remainingToCommit} / {n.quantityRequired} {n.unit}
                        </span>
                      </div>
                      <h4 className="mt-2 font-serif text-lg text-darkgreen">{n.title}</h4>
                      <p className="mt-1 text-ink/70">
                        {n.ngo ? n.ngo.name : n.requester?.name} · {n.locationArea}, {n.locationCity}
                      </p>
                    </div>
                    <div className="mt-4 flex gap-2">
                      <Link to={`/needs/${n.id}`} className="btn-secondary flex-1 py-2 text-xs">
                        View Details
                      </Link>
                      <Link to={`/donate?category=${n.categorySlug}`} className="btn-primary flex-1 py-2 text-xs">
                        Donate
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {myNeeds.length > 0 && (
            <div>
              <h3 className="font-serif text-xl font-medium text-darkgreen">
                My Submitted Requirements ({myNeeds.length})
              </h3>
              <div className="mt-3 space-y-2.5">
                {myNeeds.map((n) => (
                  <Link
                    key={n.id}
                    to={`/needs/${n.id}`}
                    className="card-surface flex items-center justify-between p-4 text-xs hover:border-freshgreen"
                  >
                    <div>
                      <StatusBadge status={n.status} />
                      <p className="mt-1 font-serif text-base text-darkgreen">{n.title}</p>
                    </div>
                    <span className="font-semibold text-forest">
                      {n.quantityFulfilled}/{n.quantityRequired} {n.unit}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'donations' &&
        (myListings.length ? (
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {myListings.map((item) => (
              <DonationCard key={item.id} listing={item} onToggleSave={handleToggleSave} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No donations listed yet"
            description="Share food staples, books, clothing, or household essentials with your community."
            action={
              <Link to="/donate" className="btn-primary text-xs">
                Create Your First Listing
              </Link>
            }
          />
        ))}

      {tab === 'incoming' &&
        (incomingRequests.length ? (
          <div className="space-y-3">
            {incomingRequests.map((req) => (
              <div key={req.id} className="card-surface flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                <div>
                  <StatusBadge status={req.status} />
                  <h3 className="mt-1.5 font-serif text-lg text-darkgreen">{req.listing.title}</h3>
                  <p className="text-xs text-ink/70">
                    Requested by <strong>{req.ngo ? req.ngo.name : req.requester.name}</strong> · Qty:{' '}
                    {req.quantityRequested} {req.listing.unit}
                  </p>
                </div>
                <Link to={`/requests/${req.id}`} className="btn-primary py-2 text-xs">
                  Review &amp; Coordinate
                </Link>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No incoming requests" description="When someone requests your listed items, they appear here." />
        ))}

      {tab === 'outgoing' &&
        (outgoingRequests.length ? (
          <div className="space-y-3">
            {outgoingRequests.map((req) => (
              <div key={req.id} className="card-surface flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                <div>
                  <StatusBadge status={req.status} />
                  <h3 className="mt-1.5 font-serif text-lg text-darkgreen">{req.listing.title}</h3>
                  <p className="text-xs text-ink/70">
                    Donor: <strong>{req.listing.donor?.name}</strong> · Qty: {req.quantityRequested} {req.listing.unit}
                  </p>
                </div>
                <Link to={`/requests/${req.id}`} className="btn-secondary py-2 text-xs">
                  Track Pickup
                </Link>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No requests made yet"
            description="Browse the marketplace to request items you or your community need."
            action={
              <Link to="/explore" className="btn-primary text-xs">
                Explore Donations
              </Link>
            }
          />
        ))}

      {tab === 'completed' &&
        (completedListings.length ? (
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {completedListings.map((item) => (
              <DonationCard key={item.id} listing={item} />
            ))}
          </div>
        ) : (
          <EmptyState title="No completed donations yet" description="Completed handovers will appear here along with your impact count." />
        ))}

      {tab === 'saved' &&
        (savedListings.length ? (
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {savedListings.map((item) => (
              <DonationCard key={item.id} listing={item} onToggleSave={handleToggleSave} />
            ))}
          </div>
        ) : (
          <EmptyState title="No saved items" description="Tap the heart icon on any marketplace item to bookmark it here." />
        ))}

      {tab === 'receipts' && (
        <div className="space-y-4">
          {/* Direct UPI Donation History */}
          <div className="card-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-serif text-xl text-darkgreen">UPI Donation History</h3>
                <p className="text-xs text-ink/70">
                  Direct UPI contributions to Varun (<code>va.run@ptyes</code>). Receipts unlock once an administrator verifies receipt in the account.
                </p>
              </div>
              <Link to="/donate-money" className="btn-primary py-2 text-xs">
                <IndianRupee className="h-3.5 w-3.5" /> Donate via UPI
              </Link>
            </div>
            {upiDonations.length > 0 ? (
              <div className="mt-4 space-y-2.5">
                {upiDonations.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-cream/60 p-4 text-xs">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-darkgreen">Ref: {d.transactionRef}</span>
                        <StatusBadge status={d.paymentStatus} />
                        {d.receiptNumber && (
                          <span className="font-mono text-[11px] font-semibold text-forest">
                            {d.receiptNumber}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-medium text-darkgreen">
                        ₹{Number(d.amount).toLocaleString('en-IN')} {d.currency} → {d.receiverName} ({d.receiverUpiId})
                      </p>
                      {d.donationMessage && (
                        <p className="mt-0.5 text-ink/70">Message: {d.donationMessage}</p>
                      )}
                      {d.rejectionReason && (
                        <p className="mt-0.5 text-red-700">Reason: {d.rejectionReason}</p>
                      )}
                      <p className="mt-0.5 text-[11px] text-ink/60">
                        Submitted: {new Date(d.createdAt).toLocaleString()}
                        {d.verifiedAt ? ` · Reviewed: ${new Date(d.verifiedAt).toLocaleString()}` : ''}
                      </p>
                    </div>
                    <div>
                      {d.paymentStatus === 'VERIFIED' ? (
                        <button
                          type="button"
                          onClick={() => setReceiptModal({ ...d, isUpi: true })}
                          className="btn-secondary py-1.5 text-xs"
                        >
                          <Receipt className="h-3.5 w-3.5" /> View Receipt
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-ink/60">
                          {d.paymentStatus === 'PENDING_VERIFICATION'
                            ? 'Awaiting admin check'
                            : 'Not verified'}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-xs text-ink/65">No direct UPI donations submitted yet.</p>
            )}
          </div>

          <div className="card-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-serif text-xl text-darkgreen">Gateway / Sandbox Receipts</h3>
                <p className="text-xs text-ink/70">
                  Receipts for Razorpay financial donations and completed in-kind handovers.
                </p>
              </div>
              <Link to="/donate/money" className="btn-secondary py-2 text-xs">
                <IndianRupee className="h-3.5 w-3.5" /> Gateway Sandbox
              </Link>
            </div>
            {payments.length > 0 ? (
              <div className="mt-4 space-y-2.5">
                {payments.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-cream/60 p-3.5 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-forest">{p.receiptNumber}</span>
                        <StatusBadge status={p.status} />
                      </div>
                      <p className="mt-1 font-medium text-darkgreen">
                        ₹{Number(p.amount).toLocaleString('en-IN')} · {p.purpose || 'Community Relief'}
                        {p.ngo?.name ? ` → ${p.ngo.name}` : ''}
                      </p>
                      <p className="text-[11px] text-ink/60">{new Date(p.createdAt).toLocaleString()}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReceiptModal(p)}
                      className="btn-secondary py-1.5 text-xs"
                    >
                      <Receipt className="h-3.5 w-3.5" /> View Receipt
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-xs text-ink/65">No monetary transactions yet.</p>
            )}
          </div>

          {completedListings.length > 0 && (
            <div className="card-surface p-5">
              <h4 className="font-serif text-lg text-darkgreen">In-Kind Handover Certificates</h4>
              <div className="mt-3 space-y-2">
                {completedListings.map((l) => (
                  <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-paper p-3 text-xs">
                    <div>
                      <p className="font-semibold text-darkgreen">{l.title}</p>
                      <p className="text-[11px] text-ink/65">
                        {l.quantity} {l.unit} · {l.locationCity} · Completed
                      </p>
                    </div>
                    <span className="rounded-full bg-sage px-2.5 py-1 text-[10px] font-bold text-forest">
                      HANDOVER VERIFIED
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'notifications' &&
        (notifications.length ? (
          <div className="space-y-2.5">
            {notifications.map((n) => (
              <div key={n.id} className="card-surface flex items-center justify-between gap-4 p-4 text-xs">
                <div>
                  <p className="font-semibold text-darkgreen">{n.title}</p>
                  <p className="mt-0.5 text-ink/70">{n.message}</p>
                </div>
                {n.link && (
                  <Link to={n.link} className="shrink-0 font-semibold text-forest hover:text-amberink">
                    Open →
                  </Link>
                )}
              </div>
            ))}
            <Link to="/notifications" className="inline-block pt-2 text-xs font-semibold text-forest hover:text-amberink">
              View all notifications →
            </Link>
          </div>
        ) : (
          <EmptyState title="You're all caught up" description="No recent notifications." />
        ))}

      {/* Digital Receipt Modal */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-darkgreen/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line bg-paper p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-forest">NEEDNEST Official Receipt</p>
                <h3 className="font-serif text-xl text-darkgreen">{receiptModal.receiptNumber}</h3>
              </div>
              <button type="button" onClick={() => setReceiptModal(null)} className="rounded-lg p-1 text-ink/60 hover:bg-cream">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2 rounded-xl bg-cream p-4 text-xs">
              <div className="flex justify-between"><span className="text-ink/65">Donor</span><span className="font-semibold text-darkgreen">{receiptModal.donorName || user?.name}</span></div>
              <div className="flex justify-between"><span className="text-ink/65">Amount</span><span className="font-bold text-forest">₹{Number(receiptModal.amount).toLocaleString('en-IN')} INR</span></div>
              {receiptModal.isUpi ? (
                <>
                  <div className="flex justify-between"><span className="text-ink/65">Receiver</span><span>{receiptModal.receiverName} ({receiptModal.receiverUpiId})</span></div>
                  <div className="flex justify-between"><span className="text-ink/65">Transaction Ref</span><span className="font-mono font-semibold">{receiptModal.transactionRef}</span></div>
                  <div className="flex justify-between"><span className="text-ink/65">Admin Ref</span><span className="font-mono">{receiptModal.adminVerificationRef || 'Verified'}</span></div>
                  <div className="flex justify-between"><span className="text-ink/65">Status</span><StatusBadge status={receiptModal.paymentStatus} /></div>
                  <div className="flex justify-between"><span className="text-ink/65">Verified At</span><span>{receiptModal.verifiedAt ? new Date(receiptModal.verifiedAt).toLocaleString() : '—'}</span></div>
                </>
              ) : (
                <>
                  <div className="flex justify-between"><span className="text-ink/65">Purpose</span><span>{receiptModal.purpose || 'General Relief'}</span></div>
                  <div className="flex justify-between"><span className="text-ink/65">Beneficiary NGO</span><span>{receiptModal.ngo?.name || 'NEEDNEST Relief Pool'}</span></div>
                  <div className="flex justify-between"><span className="text-ink/65">Status</span><StatusBadge status={receiptModal.status} /></div>
                  <div className="flex justify-between"><span className="text-ink/65">Date</span><span>{new Date(receiptModal.createdAt).toLocaleString()}</span></div>
                </>
              )}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => window.print()} className="btn-primary py-2 text-xs">
                <Printer className="h-3.5 w-3.5" /> Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Complaint Modal */}
      {complaintOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-darkgreen/40 p-4 backdrop-blur-sm">
          <form onSubmit={handleComplaintSubmit} className="w-full max-w-md space-y-3 rounded-2xl border border-line bg-paper p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl text-darkgreen">Report an Issue or Dispute</h3>
              <button type="button" onClick={() => setComplaintOpen(false)} className="rounded-lg p-1 text-ink/60 hover:bg-cream">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="text-xs font-semibold text-darkgreen">Category</label>
              <select
                value={complaintForm.againstType}
                onChange={(e) => setComplaintForm({ ...complaintForm, againstType: e.target.value })}
                className="input-field mt-1"
              >
                <option value="NGO">NGO / Partner Organisation</option>
                <option value="LISTING">Donation / Pickup Issue</option>
                <option value="USER">Community Member</option>
                <option value="PAYMENT">Payment / Receipt Support</option>
                <option value="OTHER">Other Platform Issue</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-darkgreen">Subject</label>
              <input
                required
                value={complaintForm.subject}
                onChange={(e) => setComplaintForm({ ...complaintForm, subject: e.target.value })}
                placeholder="Brief summary of the issue"
                className="input-field mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-darkgreen">Details</label>
              <textarea
                required
                rows={3}
                value={complaintForm.description}
                onChange={(e) => setComplaintForm({ ...complaintForm, description: e.target.value })}
                placeholder="Share what happened so an admin can investigate..."
                className="input-field mt-1"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setComplaintOpen(false)} className="btn-secondary py-2 text-xs">
                Cancel
              </button>
              <button type="submit" disabled={submittingComplaint} className="btn-primary py-2 text-xs">
                {submittingComplaint ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>
        </div>
      )}
    </DashboardShell>
  );
}
