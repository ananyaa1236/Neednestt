import React, { useEffect, useState, useCallback } from 'react';
import {
  ShieldCheck,
  Bot,
  Users,
  Building2,
  Package,
  AlertTriangle,
  FileText,
  Play,
  LayoutGrid,
  Flag,
  Target,
  ClipboardList,
  IndianRupee,
  HeartHandshake,
  Download,
  Printer,
  Truck,
} from 'lucide-react';
import { apiFetch, getToken, resolveMediaUrl, openProtectedDocument, API_BASE } from '../api/client';
import { useToast } from '../context/ToastContext';
import DashboardShell from '../components/DashboardShell';
import { SkeletonDashboard, ErrorBanner, StatusBadge, EmptyState } from '../components/UIState';

export default function AdminDashboardPage() {
  const { showToast } = useToast();
  const [tab, setTab] = useState('overview');
  const [dashboard, setDashboard] = useState(null);
  const [aiStatus, setAiStatus] = useState(null);
  const [approvals, setApprovals] = useState([]);
  const [aiLogs, setAiLogs] = useState([]);
  const [ngos, setNgos] = useState([]);
  const [listings, setListings] = useState([]);
  const [users, setUsers] = useState([]);
  const [reports, setReports] = useState([]);
  const [supportMessages, setSupportMessages] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [adminNeeds, setAdminNeeds] = useState([]);
  const [adminMatches, setAdminMatches] = useState([]);
  const [matchConfig, setMatchConfig] = useState(null);
  const [beneficiaryRequests, setBeneficiaryRequests] = useState([]);
  const [payments, setPayments] = useState([]);
  const [upiDonations, setUpiDonations] = useState([]);
  const [upiSummary, setUpiSummary] = useState({ totalVerifiedAmount: 0, totalVerifiedCount: 0, pendingCount: 0, rejectedCount: 0 });
  const [upiStatusFilter, setUpiStatusFilter] = useState('ALL');
  const [upiStartDate, setUpiStartDate] = useState('');
  const [upiEndDate, setUpiEndDate] = useState('');
  const [upiSearch, setUpiSearch] = useState('');
  const [distributions, setDistributions] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [scanBusy, setScanBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [
        dashRes,
        aiStatusRes,
        approvalsRes,
        logsRes,
        ngoRes,
        listRes,
        userRes,
        repRes,
        auditRes,
        needsRes,
        matchesRes,
      ] = await Promise.all([
        apiFetch('/api/admin/dashboard'),
        apiFetch('/api/ai/status'),
        apiFetch('/api/ai/approvals'),
        apiFetch('/api/ai/logs'),
        apiFetch('/api/admin/ngos/pending'),
        apiFetch('/api/admin/listings'),
        apiFetch('/api/admin/users'),
        apiFetch('/api/admin/reports'),
        apiFetch('/api/admin/audit-logs'),
        apiFetch('/api/admin/needs'),
        apiFetch('/api/admin/matches'),
      ]);

      setDashboard(dashRes);
      setAiStatus(aiStatusRes);
      setApprovals(approvalsRes.approvals || []);
      setAiLogs(logsRes.logs || []);
      setNgos(ngoRes.ngos || []);
      setListings(listRes.listings || []);
      setUsers(userRes.users || []);
      setReports(repRes.reports || []);
      setSupportMessages(repRes.supportMessages || []);
      setAuditLogs(auditRes.logs || []);
      setAdminNeeds(needsRes.needs || []);
      setAdminMatches(matchesRes.matches || []);
      setMatchConfig(matchesRes.config || null);

      const [benRes, payRes, upiRes, distRes, compRes] = await Promise.allSettled([
        apiFetch('/api/admin/beneficiary-requests'),
        apiFetch('/api/admin/payments'),
        apiFetch('/api/payments/upi/admin'),
        apiFetch('/api/admin/distributions'),
        apiFetch('/api/complaints/admin'),
      ]);
      if (benRes.status === 'fulfilled') setBeneficiaryRequests(benRes.value.requests || []);
      if (payRes.status === 'fulfilled') setPayments(payRes.value.transactions || payRes.value.payments || []);
      if (upiRes.status === 'fulfilled') {
        setUpiDonations(upiRes.value.donations || []);
        if (upiRes.value.summary) setUpiSummary(upiRes.value.summary);
      }
      if (distRes.status === 'fulfilled') setDistributions(distRes.value.distributions || []);
      if (compRes.status === 'fulfilled') setComplaints(compRes.value.complaints || []);
    } catch (err) {
      setError(err.message || 'Unable to load admin dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAiDecision = async (id, decision) => {
    const notes = window.prompt(`Optional reviewer note for ${decision}:`, '') ?? '';
    try {
      await apiFetch(`/api/ai/approvals/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, notes }),
      });
      showToast(`AI recommendation ${decision.toLowerCase()}.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleRunSafetyScan = async () => {
    setScanBusy(true);
    try {
      const res = await apiFetch('/api/ai/admin-monitor', { method: 'POST' });
      showToast(
        `Safety scan complete: ${res.summary.scannedListings} listings checked, ${res.summary.newApprovalsQueued} new alerts queued.`,
        'success'
      );
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setScanBusy(false);
    }
  };

  const handleVerifyNgo = async (ngoId, decision) => {
    try {
      await apiFetch(`/api/admin/ngos/${ngoId}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, notes: `Administrator marked ${decision}` }),
      });
      showToast(`NGO marked ${decision}.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleModerateListing = async (listingId, status) => {
    try {
      await apiFetch(`/api/admin/listings/${listingId}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showToast(`Listing updated to ${status}.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleToggleUser = async (userId, currentActive) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !currentActive }),
      });
      showToast('User status updated.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleResolveReport = async (reportId, status) => {
    try {
      await apiFetch(`/api/admin/reports/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolutionNotes: `Marked ${status} by admin.` }),
      });
      showToast(`Report ${status.toLowerCase()}.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleVerifyNeed = async (needId, decision) => {
    try {
      await apiFetch(`/api/admin/needs/${needId}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, notes: `Administrator marked ${decision}` }),
      });
      showToast(`Need requirement marked ${decision}.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleModerateMatch = async (matchId, status) => {
    try {
      await apiFetch(`/api/admin/matches/${matchId}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ status, adminNotes: `Admin moderated match to ${status}` }),
      });
      showToast(`Match updated to ${status}.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveMatchConfig = async (e) => {
    e.preventDefault();
    if (!matchConfig) return;
    try {
      const res = await apiFetch('/api/admin/matching-config', {
        method: 'PATCH',
        body: JSON.stringify(matchConfig),
      });
      showToast(
        `Matching weights saved and ${res.sweep?.matchesSynced ?? 0} match(es) re-scored.`,
        'success'
      );
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleRoleChange = async (userId, role) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      showToast(`User role updated to ${role}.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleVerifyBeneficiary = async (id, decision) => {
    try {
      await apiFetch(`/api/admin/beneficiary-requests/${id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      showToast(`Beneficiary request marked ${decision}.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleAssignBeneficiaryNgo = async (id, ngoId) => {
    if (!ngoId) return;
    try {
      await apiFetch(`/api/admin/beneficiary-requests/${id}/assign-ngo`, {
        method: 'PATCH',
        body: JSON.stringify({ ngoId }),
      });
      showToast('Verified NGO assigned to beneficiary case.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleVerifyUpiDonation = async (id, decision) => {
    try {
      if (decision === 'VERIFIED') {
        const ref = window.prompt(
          'Enter Admin Verification Reference (from Google Pay / Bank Statement after confirming credit to va.run@ptyes):',
          ''
        );
        if (!ref || ref.trim().length < 3) return;
        await apiFetch(`/api/payments/upi/admin/${id}/verify`, {
          method: 'PATCH',
          body: JSON.stringify({ decision: 'VERIFIED', adminVerificationRef: ref.trim() }),
        });
        showToast('UPI payment verified and receipt issued to donor.', 'success');
      } else {
        const reason = window.prompt('Enter rejection reason for this invalid payment claim:', '');
        if (!reason || reason.trim().length < 3) return;
        await apiFetch(`/api/payments/upi/admin/${id}/verify`, {
          method: 'PATCH',
          body: JSON.stringify({ decision: 'REJECTED', rejectionReason: reason.trim() }),
        });
        showToast('UPI payment claim rejected.', 'info');
      }
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Unable to update UPI payment verification.', 'error');
    }
  };

  const handleRefundPayment = async (paymentId) => {
    const reason = window.prompt('Reason for refund:', 'Requested by donor / admin reconciliation');
    if (reason === null) return;
    try {
      await apiFetch(`/api/payments/${paymentId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      showToast('Transaction refunded.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleComplaintDecision = async (id, status) => {
    try {
      await apiFetch(`/api/complaints/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, adminNotes: `Marked ${status} by administrator.` }),
      });
      showToast(`Complaint marked ${status}.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleDownloadCsv = async (type) => {
    try {
      const token = getToken();
      const res = await fetch(`${API_BASE}/api/admin/export/${type}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `neednest-${type}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Exported neednest-${type}.csv`, 'success');
    } catch (err) {
      showToast(err.message || 'Export failed.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <SkeletonDashboard />
      </div>
    );
  }

  const s = dashboard?.stats || {};
  const maxCatCount = Math.max(1, ...(dashboard?.charts?.byCategory?.map((c) => c.count) || [1]));
  const maxReqCount = Math.max(1, ...(dashboard?.charts?.byRequestStatus?.map((r) => r.count) || [1]));

  const sidebarItems = [
    { id: 'overview', label: 'Overview & Charts', icon: LayoutGrid },
    { id: 'ai', label: 'AI Governance', icon: Bot, badge: s.pendingAiApprovals ?? 0 },
    { id: 'match-monitor', label: 'AI Match Monitoring', icon: Target, badge: s.suspiciousMatches ?? 0 },
    { id: 'needs', label: 'Need Approvals', icon: ClipboardList, badge: s.pendingNeeds ?? 0 },
    { id: 'beneficiaries', label: 'Beneficiary Aid', icon: HeartHandshake, badge: beneficiaryRequests.filter((b) => b.status === 'PENDING_VERIFICATION').length },
    { id: 'ngos', label: 'NGO Verification', icon: Building2, badge: s.pendingNgos ?? 0 },
    { id: 'listings', label: 'Donations', icon: Package, badge: listings.length },
    { id: 'distributions', label: 'Distributions', icon: Truck, badge: distributions.length },
    { id: 'payments', label: 'Payment Management', icon: IndianRupee, badge: upiSummary.pendingCount || payments.length },
    { id: 'users', label: 'Users & Roles', icon: Users, badge: users.length },
    { id: 'complaints', label: 'Complaints', icon: AlertTriangle, badge: complaints.filter((c) => c.status === 'OPEN').length },
    { id: 'reports', label: 'Reports & Support', icon: Flag, badge: s.openReports ?? 0 },
    { id: 'audit', label: 'Audit Logs', icon: FileText, badge: auditLogs.length },
  ];

  return (
    <DashboardShell
      eyebrow="Platform Oversight & Human-in-the-Loop AI"
      title="Admin & AI Governance Console"
      subtitle="All figures are queried directly from the database. AI agents escalate high-risk items for human approval."
      activeTab={tab}
      onTabChange={setTab}
      sidebarItems={sidebarItems}
      actions={
        <button onClick={handleRunSafetyScan} disabled={scanBusy} className="btn-primary py-2.5 text-xs">
          <Play className="h-3.5 w-3.5" />
          {scanBusy ? 'Running Scan...' : 'Run AI Monitoring Scan'}
        </button>
      }
      sidebarFooter={
        <div className="rounded-xl bg-cream p-3 text-[11px] text-ink/75">
          <p className="font-semibold text-darkgreen">AI Provider</p>
          <p className="mt-0.5 text-forest font-medium">{aiStatus?.provider?.label || 'Local Rules + LLM'}</p>
        </div>
      }
    >
      <ErrorBanner message={error} />

      {/* Top KPI Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { label: 'Total Users', val: s.totalUsers ?? 0, icon: Users },
          { label: 'Total Donations', val: s.totalDonations ?? 0, icon: Package },
          { label: 'Verified NGOs', val: s.verifiedNgos ?? 0, icon: Building2 },
          { label: 'Pending NGOs', val: s.pendingNgos ?? 0, icon: ShieldCheck },
          { label: 'AI Pending', val: s.pendingAiApprovals ?? 0, icon: Bot },
        ].map((kpi) => (
          <div key={kpi.label} className="card-surface p-4">
            <kpi.icon className="h-4 w-4 text-amberink" />
            <p className="mt-2 font-serif text-2xl font-medium text-forest">{kpi.val}</p>
            <p className="text-[11px] text-ink/65">{kpi.label}</p>
          </div>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
            <div>
              <p className="font-semibold text-darkgreen">Export Reports &amp; Compliance Audits</p>
              <p className="text-[11px] text-ink/65">Download real-time database exports as CSV or print a PDF summary report.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {['donations', 'payments', 'beneficiaries', 'users'].map((t) => (
                <button key={t} type="button" onClick={() => handleDownloadCsv(t)} className="btn-secondary py-1.5 text-xs capitalize">
                  <Download className="h-3.5 w-3.5" /> {t} CSV
                </button>
              ))}
              <button type="button" onClick={() => window.print()} className="btn-primary py-1.5 text-xs">
                <Printer className="h-3.5 w-3.5" /> Print PDF Report
              </button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
          <div className="card-surface p-6">
            <h2 className="font-serif text-xl font-medium text-darkgreen">
              Donations by Category
            </h2>
            <div className="mt-5 space-y-3">
              {(dashboard?.charts?.byCategory || []).map((c) => (
                <div key={c.category}>
                  <div className="flex justify-between text-xs font-medium">
                    <span className="uppercase">{c.category}</span>
                    <span className="font-semibold text-forest">{c.count}</span>
                  </div>
                  <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-cream">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-freshgreen to-forest"
                      style={{ width: `${Math.round((c.count / maxCatCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <h3 className="mt-7 font-serif text-lg font-medium text-darkgreen">
              Requests by Status
            </h3>
            <div className="mt-3 space-y-2.5">
              {(dashboard?.charts?.byRequestStatus || []).map((r) => (
                <div key={r.status}>
                  <div className="flex justify-between text-[11px] font-medium">
                    <span>{r.status.replace(/_/g, ' ')}</span>
                    <span className="font-semibold text-darkgreen">{r.count}</span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-cream">
                    <div
                      className="h-full rounded-full bg-orange"
                      style={{ width: `${Math.round((r.count / maxReqCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card-surface p-6">
            <h2 className="font-serif text-xl font-medium text-darkgreen">
              Recent Admin Audit Activity
            </h2>
            <div className="mt-4 space-y-2.5 text-xs">
              {(dashboard?.recentAuditLogs || []).length === 0 ? (
                <p className="rounded-xl bg-cream/60 p-4 text-ink/65">No audit logs yet.</p>
              ) : (
                (dashboard?.recentAuditLogs || []).map((log) => (
                  <div key={log.id} className="rounded-xl border border-line bg-cream/50 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-forest">{log.action}</span>
                      <span className="text-[10px] text-ink/55">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 text-ink/75">
                      {log.targetType} · By {log.admin?.name}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
        </div>
      )}

      {tab === 'ai' && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="card-surface p-4">
              <p className="text-[11px] uppercase text-ink/55">Total AI Executions</p>
              <p className="mt-1 font-serif text-2xl text-forest">{aiStatus?.metrics?.totalLogs ?? 0}</p>
            </div>
            <div className="card-surface p-4">
              <p className="text-[11px] uppercase text-ink/55">Awaiting Approval</p>
              <p className="mt-1 font-serif text-2xl text-amberink">{aiStatus?.metrics?.pendingApprovals ?? 0}</p>
            </div>
            <div className="card-surface p-4">
              <p className="text-[11px] uppercase text-ink/55">Human Approved</p>
              <p className="mt-1 font-serif text-2xl text-forest">{aiStatus?.metrics?.approvedCount ?? 0}</p>
            </div>
            <div className="card-surface p-4">
              <p className="text-[11px] uppercase text-ink/55">Human Rejected</p>
              <p className="mt-1 font-serif text-2xl text-red-700">{aiStatus?.metrics?.rejectedCount ?? 0}</p>
            </div>
          </div>

          <div>
            <h2 className="font-serif text-2xl font-medium text-darkgreen">
              Multi-Agent System Status ({aiStatus?.provider?.label})
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {(aiStatus?.agents || []).map((agent) => (
                <div key={agent.name} className="card-surface p-5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge status={agent.defaultTier} />
                    <span className="rounded-full bg-mint px-2 py-0.5 text-[10px] font-bold text-darkgreen">
                      {agent.status}
                    </span>
                  </div>
                  <h3 className="mt-3 font-serif text-lg font-medium text-darkgreen">{agent.title}</h3>
                  <p className="mt-1 text-ink/70">{agent.purpose}</p>
                  <div className="mt-3 border-t border-line pt-2.5 text-[11px] text-ink/60">
                    <p>Recommendations logged: <strong>{agent.recommendationsGenerated}</strong></p>
                    <p>
                      Last run:{' '}
                      {agent.lastExecution ? new Date(agent.lastExecution).toLocaleString() : 'Not yet run'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h2 className="font-serif text-2xl font-medium text-darkgreen">
              Human-in-the-Loop AI Approval Queue
            </h2>
            <div className="mt-4 space-y-3">
              {approvals.length === 0 ? (
                <EmptyState title="Approval queue is clear" description="No flagged AI recommendations awaiting review." />
              ) : (
                approvals.map((ap) => (
                  <div key={ap.id} className="card-surface p-5 text-xs">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={ap.riskTier} />
                          <StatusBadge status={ap.status} />
                          <span className="font-semibold text-ink/60">{ap.targetType}</span>
                        </div>
                        <p className="mt-2 text-sm font-semibold text-darkgreen">{ap.summary}</p>
                        {ap.log && (
                          <div className="mt-2 rounded-xl bg-cream/70 p-3 text-[11px] text-ink/80">
                            <p><strong>Agent:</strong> {ap.log.agentName} (Confidence: {Math.round((ap.log.confidence || 0) * 100)}%)</p>
                            <p className="mt-1"><strong>Input:</strong> {ap.log.inputSummary}</p>
                            <p className="mt-1"><strong>Reasoning Summary:</strong> {ap.log.reasoningSummary}</p>
                          </div>
                        )}
                        {ap.reviewer && (
                          <p className="mt-2 text-[11px] text-ink/60">
                            Reviewed by {ap.reviewer.name} on {new Date(ap.decidedAt).toLocaleString()}
                            {ap.reviewerNotes ? ` · Note: "${ap.reviewerNotes}"` : ''}
                          </p>
                        )}
                      </div>
                      {ap.status === 'PENDING' && (
                        <div className="flex shrink-0 gap-2">
                          <button
                            onClick={() => handleAiDecision(ap.id, 'APPROVED')}
                            className="btn-primary py-2 text-xs"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleAiDecision(ap.id, 'REJECTED')}
                            className="btn-secondary py-2 text-xs text-red-700"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div>
            <h2 className="font-serif text-2xl font-medium text-darkgreen">
              AI Decision Logs (Recent)
            </h2>
            <div className="mt-4 overflow-x-auto card-surface">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-cream/70 text-[10px] uppercase text-ink/60">
                  <tr>
                    <th className="px-4 py-3">Agent</th>
                    <th className="px-4 py-3">Tier</th>
                    <th className="px-4 py-3">Input</th>
                    <th className="px-4 py-3">Reasoning Summary</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {aiLogs.slice(0, 25).map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-3 font-semibold text-darkgreen">{l.agentName}</td>
                      <td className="px-4 py-3"><StatusBadge status={l.tier} /></td>
                      <td className="px-4 py-3 max-w-[200px] truncate">{l.inputSummary}</td>
                      <td className="px-4 py-3 max-w-[280px]">{l.reasoningSummary}</td>
                      <td className="px-4 py-3"><StatusBadge status={l.status} /></td>
                      <td className="px-4 py-3 whitespace-nowrap text-ink/60">
                        {new Date(l.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'match-monitor' && (
        <div className="space-y-6">
          {matchConfig && (
            <form onSubmit={handleSaveMatchConfig} className="card-surface p-6 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-xl font-medium text-darkgreen">
                    Configurable AI Matching Weights
                  </h2>
                  <p className="text-ink/65">
                    Tune scoring priorities across category, semantic similarity, proximity, quantity, condition, and urgency.
                  </p>
                </div>
                <button type="submit" className="btn-primary py-2 text-xs">
                  Save Weights &amp; Re-Score
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                {[
                  { key: 'categoryWeight', label: 'Category' },
                  { key: 'semanticWeight', label: 'Semantic' },
                  { key: 'locationWeight', label: 'Location' },
                  { key: 'quantityWeight', label: 'Quantity' },
                  { key: 'conditionWeight', label: 'Condition' },
                  { key: 'urgencyWeight', label: 'Urgency' },
                  { key: 'minMatchThreshold', label: 'Min Score' },
                ].map((field) => (
                  <div key={field.key}>
                    <label className="mb-1 block font-semibold text-darkgreen">{field.label}</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={matchConfig[field.key] ?? 0}
                      onChange={(e) =>
                        setMatchConfig((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))
                      }
                      className="input-field py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            </form>
          )}

          <div>
            <h2 className="font-serif text-2xl font-medium text-darkgreen">
              AI Match Monitoring ({adminMatches.length})
            </h2>
            <div className="mt-4 space-y-3">
              {adminMatches.length === 0 ? (
                <EmptyState title="No matches recorded yet" description="Matches appear here once active needs and donations are scored." />
              ) : (
                adminMatches.map((m) => (
                  <div
                    key={m.id}
                    className={`card-surface p-5 text-xs ${
                      m.isSuspicious || m.status === 'FLAGGED' ? 'border-red-300 bg-red-50/30' : ''
                    }`}
                  >
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-forest px-2.5 py-0.5 text-[10px] font-bold text-white">
                            {m.score}% Match
                          </span>
                          <StatusBadge status={m.status} />
                          {m.isSuspicious && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[10px] font-bold text-red-900">
                              <AlertTriangle className="h-3 w-3" /> Suspicious Pattern
                            </span>
                          )}
                          <span className="text-[11px] text-ink/55">Mode: {m.aiMode}</span>
                        </div>
                        <p className="font-serif text-lg text-darkgreen">
                          Need: {m.need?.title} ↔ Donation: {m.listing?.title}
                        </p>
                        {m.suspiciousReason && (
                          <p className="font-semibold text-red-800">Alert: {m.suspiciousReason}</p>
                        )}
                        <p className="text-ink/75">
                          <strong>Reasons:</strong> {(m.reasons || []).join(' · ')}
                        </p>
                        {m.warnings?.length > 0 && (
                          <p className="text-amber-900">
                            <strong>Warnings:</strong> {m.warnings.join(' · ')}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {m.status !== 'SUGGESTED' && (
                          <button
                            onClick={() => handleModerateMatch(m.id, 'SUGGESTED')}
                            className="btn-primary py-1.5 text-xs"
                          >
                            Approve Match
                          </button>
                        )}
                        {m.status !== 'FLAGGED' && (
                          <button
                            onClick={() => handleModerateMatch(m.id, 'FLAGGED')}
                            className="btn-secondary py-1.5 text-xs"
                          >
                            Flag
                          </button>
                        )}
                        {m.status !== 'DISMISSED' && (
                          <button
                            onClick={() => handleModerateMatch(m.id, 'DISMISSED')}
                            className="btn-secondary py-1.5 text-xs text-red-700"
                          >
                            Dismiss
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'needs' && (
        <div className="space-y-4">
          {adminNeeds.length === 0 ? (
            <EmptyState title="No requirements submitted yet" description="NGO and community need requests appear here for verification." />
          ) : (
            adminNeeds.map((n) => (
              <div key={n.id} className="card-surface flex flex-col justify-between gap-4 p-5 text-xs sm:flex-row sm:items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={n.status} />
                    <StatusBadge status={n.urgency} />
                    {n.isDemo && <span className="rounded-full bg-cream px-2 py-0.5 text-[10px]">DEMO</span>}
                  </div>
                  <h3 className="mt-2 font-serif text-xl text-darkgreen">{n.title}</h3>
                  <p className="mt-1 text-ink/70">
                    {n.ngo ? `${n.ngo.name} (${n.ngo.isVerified ? 'Verified NGO' : 'Pending NGO'})` : n.requester?.name} ·{' '}
                    {n.quantityRequired} {n.unit} · {n.locationArea}, {n.locationCity}
                  </p>
                  <p className="mt-1 text-ink/65">{n.description}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {n.status !== 'ACTIVE' && n.status !== 'FULFILLED' && (
                    <button
                      onClick={() => handleVerifyNeed(n.id, 'ACTIVE')}
                      className="btn-primary py-2 text-xs"
                    >
                      Approve &amp; Publish
                    </button>
                  )}
                  {n.status !== 'REJECTED' && (
                    <button
                      onClick={() => handleVerifyNeed(n.id, 'REJECTED')}
                      className="btn-secondary py-2 text-xs text-red-700"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'ngos' && (
        <div className="space-y-4">
          {ngos.map((ngo) => (
            <div key={ngo.id} className="card-surface flex flex-col justify-between gap-4 p-5 text-xs sm:flex-row sm:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={ngo.verificationStatus} />
                  {ngo.isDemo && <span className="rounded-full bg-cream px-2 py-0.5 text-[10px]">DEMO</span>}
                </div>
                <h3 className="mt-2 font-serif text-xl text-darkgreen">{ngo.name}</h3>
                <p className="mt-1 text-ink/70">
                  Reg: {ngo.registrationNumber} · City: {ngo.city} · {ngo.email}
                </p>
                {ngo.verifications?.[0] && (
                  <p className="mt-1 text-forest">
                    Document: {ngo.verifications[0].documentType} ({ngo.verifications[0].documentRef || 'Ref pending'})
                    {ngo.verifications[0].documentUrl && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          onClick={() =>
                            openProtectedDocument(ngo.verifications[0].documentUrl).catch((err) =>
                              showToast(err.message, 'error')
                            )
                          }
                          className="underline hover:text-amberink"
                        >
                          View Certificate
                        </button>
                      </>
                    )}
                  </p>
                )}
                {(!ngo.registrationNumber || !ngo.verifications?.length) && ngo.verificationStatus === 'PENDING' && (
                  <p className="mt-1 inline-flex items-center gap-1 rounded bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                    <AlertTriangle className="h-3 w-3" /> Missing supporting compliance document — inspect carefully
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {ngo.verificationStatus !== 'VERIFIED' && (
                  <button
                    onClick={() => handleVerifyNgo(ngo.id, 'VERIFIED')}
                    className="btn-primary py-2 text-xs"
                  >
                    Verify NGO
                  </button>
                )}
                {ngo.verificationStatus !== 'REJECTED' && (
                  <button
                    onClick={() => handleVerifyNgo(ngo.id, 'REJECTED')}
                    className="btn-secondary py-2 text-xs text-red-700"
                  >
                    Reject
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'listings' && (
        <div className="space-y-3">
          {listings.map((l) => (
            <div key={l.id} className="card-surface flex flex-col justify-between gap-4 p-4 text-xs sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={l.status} />
                  <span className="uppercase text-ink/55">{l.categorySlug}</span>
                  {l.highRiskFood && (
                    <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                      <AlertTriangle className="h-3.5 w-3.5" /> High-Risk Food
                    </span>
                  )}
                </div>
                <p className="mt-1 font-serif text-lg text-darkgreen">{l.title}</p>
                <p className="text-ink/65">
                  Donor: {l.donor?.name} · {l.locationArea}, {l.locationCity} · {l.quantityAvailable}/{l.quantityTotal} {l.unit}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {l.status !== 'AVAILABLE' && (
                  <button
                    onClick={() => handleModerateListing(l.id, 'AVAILABLE')}
                    className="btn-primary py-1.5 text-xs"
                  >
                    Approve / Restore
                  </button>
                )}
                {l.status !== 'FLAGGED' && (
                  <button
                    onClick={() => handleModerateListing(l.id, 'FLAGGED')}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    Flag
                  </button>
                )}
                {l.status !== 'REMOVED' && (
                  <button
                    onClick={() => handleModerateListing(l.id, 'REMOVED')}
                    className="btn-secondary py-1.5 text-xs text-red-700"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'beneficiaries' && (
        <div className="space-y-4">
          {beneficiaryRequests.length === 0 ? (
            <EmptyState title="No beneficiary requests" description="Requests filed by verified needy individuals appear here." />
          ) : (
            beneficiaryRequests.map((br) => (
              <div key={br.id} className="card-surface flex flex-col justify-between gap-4 p-5 text-xs sm:flex-row sm:items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={br.status} />
                    <StatusBadge status={br.urgency} />
                    <span className="uppercase text-ink/55">{br.categorySlug}</span>
                  </div>
                  <h3 className="mt-1.5 font-serif text-lg text-darkgreen">{br.title || br.requiredItem}</h3>
                  <p className="text-ink/70">{br.description}</p>
                  <p className="mt-1 text-ink/60">
                    Beneficiary: <strong>{br.beneficiary?.name}</strong> · Qty: {br.quantity} {br.unit || 'items'} · {br.locationCity}
                  </p>
                  {(br.supportingDocUrl || br.imageUrl) && (
                    <div className="mt-1.5 flex gap-3">
                      {br.supportingDocUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            openProtectedDocument(br.supportingDocUrl).catch((err) =>
                              showToast(err.message, 'error')
                            )
                          }
                          className="text-forest underline"
                        >
                          Supporting Doc
                        </button>
                      )}
                      {br.imageUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            openProtectedDocument(br.imageUrl).catch((err) =>
                              showToast(err.message, 'error')
                            )
                          }
                          className="text-forest underline"
                        >
                          Attached Photo
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {br.status === 'PENDING_VERIFICATION' && (
                    <>
                      <button onClick={() => handleVerifyBeneficiary(br.id, 'APPROVED')} className="btn-primary py-1.5 text-xs">
                        Verify &amp; Approve
                      </button>
                      <button onClick={() => handleVerifyBeneficiary(br.id, 'REJECTED')} className="btn-secondary py-1.5 text-xs text-red-700">
                        Reject
                      </button>
                    </>
                  )}
                  {(br.status === 'APPROVED' || br.status === 'VERIFIED') && (
                    <select
                      defaultValue=""
                      onChange={(e) => handleAssignBeneficiaryNgo(br.id, e.target.value)}
                      className="input-field py-1.5 text-xs"
                    >
                      <option value="">Assign Verified NGO...</option>
                      {ngos.filter((n) => n.verificationStatus === 'VERIFIED').map((n) => (
                        <option key={n.id} value={n.id}>{n.name}</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'distributions' && (
        <div className="space-y-3">
          {distributions.length === 0 ? (
            <EmptyState title="No distributions logged yet" description="NGO delivery proofs appear here once submitted." />
          ) : (
            distributions.map((d) => (
              <div key={d.id} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
                <div className="flex items-center gap-3">
                  {d.proofImageUrl && (
                    <img src={resolveMediaUrl(d.proofImageUrl)} alt="Proof" className="h-14 w-14 rounded-xl object-cover" />
                  )}
                  <div>
                    <p className="font-semibold text-darkgreen">
                      {d.ngo?.name || 'Partner NGO'} · {d.beneficiariesHelped} helped · {d.mealsServed} meals · {d.quantityDistributed} units
                    </p>
                    <p className="text-ink/70">{d.notes || 'Field distribution verified'}</p>
                    <p className="text-[11px] text-ink/55">Volunteer: {d.volunteer?.name || 'N/A'}</p>
                  </div>
                </div>
                <span className="text-[11px] text-ink/55">{new Date(d.distributedAt).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-6">
          {/* Direct UPI Payment Management */}
          <div className="card-surface p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-serif text-2xl font-medium text-darkgreen">
                  Direct UPI Payment Management (va.run@ptyes)
                </h2>
                <p className="mt-1 text-xs text-ink/70">
                  Independently verify credited funds in Varun&apos;s Google Pay / bank statement before marking a transaction Verified.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 text-xs">
                <div className="rounded-xl border border-line bg-mint/45 px-4 py-2.5">
                  <p className="text-[10px] font-bold uppercase text-ink/60">Total Verified</p>
                  <p className="font-serif text-lg font-medium text-forest">
                    ₹{Number(upiSummary.totalVerifiedAmount || 0).toLocaleString('en-IN')} ({upiSummary.totalVerifiedCount || 0})
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5">
                  <p className="text-[10px] font-bold uppercase text-amber-900">Pending Review</p>
                  <p className="font-serif text-lg font-medium text-amber-950">
                    {upiSummary.pendingCount || 0}
                  </p>
                </div>
              </div>
            </div>

            {/* Filters: Status, Date Range, Search */}
            <div className="grid gap-3 rounded-xl border border-line bg-cream/60 p-3.5 text-xs sm:grid-cols-4">
              <select
                value={upiStatusFilter}
                onChange={(e) => setUpiStatusFilter(e.target.value)}
                aria-label="Filter UPI payments by status"
                className="input-field py-2 text-xs"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING_VERIFICATION">Pending Verification</option>
                <option value="VERIFIED">Verified</option>
                <option value="REJECTED">Rejected</option>
              </select>
              <input
                type="date"
                value={upiStartDate}
                onChange={(e) => setUpiStartDate(e.target.value)}
                aria-label="Filter from date"
                className="input-field py-2 text-xs"
              />
              <input
                type="date"
                value={upiEndDate}
                onChange={(e) => setUpiEndDate(e.target.value)}
                aria-label="Filter to date"
                className="input-field py-2 text-xs"
              />
              <input
                value={upiSearch}
                onChange={(e) => setUpiSearch(e.target.value)}
                placeholder="Search donor or UTR ref..."
                className="input-field py-2 text-xs"
              />
            </div>

            {(() => {
              const filteredUpi = upiDonations.filter((d) => {
                if (upiStatusFilter !== 'ALL' && d.paymentStatus !== upiStatusFilter) return false;
                if (upiStartDate && new Date(d.createdAt) < new Date(upiStartDate)) return false;
                if (upiEndDate) {
                  const end = new Date(upiEndDate);
                  end.setHours(23, 59, 59, 999);
                  if (new Date(d.createdAt) > end) return false;
                }
                if (upiSearch.trim()) {
                  const term = upiSearch.trim().toLowerCase();
                  if (
                    !d.donorName?.toLowerCase().includes(term) &&
                    !d.transactionRef?.toLowerCase().includes(term)
                  ) {
                    return false;
                  }
                }
                return true;
              });

              if (filteredUpi.length === 0) {
                return (
                  <EmptyState
                    title="No matching UPI donations"
                    description="Submitted UPI transaction references will appear here for manual account verification."
                  />
                );
              }

              return (
                <div className="space-y-3">
                  {filteredUpi.map((d) => (
                    <div
                      key={d.id}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-line bg-paper p-4 text-xs sm:flex-row sm:items-center"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-darkgreen">
                            UTR: {d.transactionRef}
                          </span>
                          <StatusBadge status={d.paymentStatus} />
                          {d.receiptNumber && (
                            <span className="font-mono text-[11px] font-semibold text-forest">
                              {d.receiptNumber}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-semibold text-darkgreen">
                          ₹{Number(d.amount).toLocaleString('en-IN')} {d.currency} · {d.donorName} ({d.donor?.email || 'User'})
                        </p>
                        {d.donationMessage && (
                          <p className="mt-0.5 text-ink/75">Message: {d.donationMessage}</p>
                        )}
                        <p className="mt-0.5 text-[11px] text-ink/60">
                          To: {d.receiverName} ({d.receiverUpiId}) · Submitted:{' '}
                          {new Date(d.createdAt).toLocaleString()}
                          {d.adminVerificationRef ? ` · Admin Ref: ${d.adminVerificationRef}` : ''}
                          {d.rejectionReason ? ` · Rejected: ${d.rejectionReason}` : ''}
                        </p>
                      </div>

                      {d.paymentStatus === 'PENDING_VERIFICATION' && (
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleVerifyUpiDonation(d.id, 'VERIFIED')}
                            className="btn-primary py-2 text-xs"
                          >
                            Verify Payment
                          </button>
                          <button
                            type="button"
                            onClick={() => handleVerifyUpiDonation(d.id, 'REJECTED')}
                            className="btn-secondary py-2 text-xs text-red-700"
                          >
                            Reject Claim
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>

          {/* Existing Razorpay Gateway / Sandbox Transactions */}
          <div className="space-y-3">
            <h3 className="font-serif text-xl text-darkgreen">Gateway / Sandbox Transactions</h3>
            {payments.length === 0 ? (
              <EmptyState title="No gateway transactions yet" description="Razorpay sandbox and live monetary donations appear here." />
            ) : (
              payments.map((p) => (
                <div key={p.id} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-forest">{p.receiptNumber}</span>
                      <StatusBadge status={p.status} />
                    </div>
                    <p className="mt-1 font-semibold text-darkgreen">
                      ₹{Number(p.amount).toLocaleString('en-IN')} · {p.donorName || p.donor?.name || 'Donor'} → {p.ngo?.name || 'General Relief'}
                    </p>
                    <p className="text-[11px] text-ink/60">
                      {p.purpose || 'Community Support'} · {new Date(p.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {p.status === 'PAID' && (
                    <button onClick={() => handleRefundPayment(p.id)} className="btn-secondary py-1.5 text-xs text-red-700">
                      Issue Refund
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'complaints' && (
        <div className="space-y-3">
          {complaints.length === 0 ? (
            <EmptyState title="No complaints submitted" description="User and NGO dispute reports appear here." />
          ) : (
            complaints.map((c) => (
              <div key={c.id} className="card-surface flex flex-col justify-between gap-3 p-4 text-xs sm:flex-row sm:items-center">
                <div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={c.status} />
                    <span className="rounded bg-cream px-2 py-0.5 text-[10px] font-bold">{c.againstType}</span>
                  </div>
                  <p className="mt-1.5 font-semibold text-darkgreen">{c.subject}</p>
                  <p className="text-ink/70">{c.description}</p>
                  <p className="mt-1 text-[11px] text-ink/55">By: {c.user?.name || c.reporter?.name} ({c.user?.email || c.reporter?.email})</p>
                </div>
                {c.status !== 'RESOLVED' && c.status !== 'DISMISSED' && (
                  <div className="flex gap-2">
                    <button onClick={() => handleComplaintDecision(c.id, 'RESOLVED')} className="btn-primary py-1.5 text-xs">
                      Resolve
                    </button>
                    <button onClick={() => handleComplaintDecision(c.id, 'DISMISSED')} className="btn-secondary py-1.5 text-xs">
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {['ALL', 'DONOR', 'NGO', 'BENEFICIARY', 'ADMIN'].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  roleFilter === r ? 'bg-forest text-paper' : 'bg-paper text-ink/75 border border-line'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="card-surface overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-cream/70 text-[10px] uppercase text-ink/60">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Activity</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users
                .filter((u) => roleFilter === 'ALL' || u.role === roleFilter)
                .map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-semibold text-darkgreen">{u.name}</td>
                  <td className="px-4 py-3">{u.email}</td>
                  <td className="px-4 py-3">
                    {u.role === 'ADMIN' ? (
                      <StatusBadge status={u.role} />
                    ) : (
                      <select
                        value={u.role}
                        onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        className="rounded-lg border border-line bg-cream px-2 py-1 text-[11px] font-semibold text-darkgreen"
                      >
                        <option value="DONOR">DONOR</option>
                        <option value="NGO">NGO</option>
                        <option value="BENEFICIARY">BENEFICIARY</option>
                      </select>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {u._count?.listings || 0} listings · {u._count?.requests || 0} requests
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={u.isActive ? 'AVAILABLE' : 'REMOVED'} />
                  </td>
                  <td className="px-4 py-3">
                    {u.role !== 'ADMIN' && (
                      <button
                        onClick={() => handleToggleUser(u.id, u.isActive)}
                        className="font-semibold text-forest hover:text-amberink"
                      >
                        {u.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <h2 className="font-serif text-xl text-darkgreen">Listing &amp; Safety Reports</h2>
            {reports.length === 0 ? (
              <EmptyState title="No reports" description="Safety reports will appear here." />
            ) : (
              reports.map((r) => (
                <div key={r.id} className="card-surface p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <StatusBadge status={r.status} />
                    <span className="text-ink/50">{r.type}</span>
                  </div>
                  <p className="mt-2 font-semibold text-darkgreen">{r.reason}</p>
                  {r.details && <p className="mt-1 text-ink/75">{r.details}</p>}
                  {r.listing && <p className="mt-1 text-forest">Listing: {r.listing.title}</p>}
                  {r.status === 'OPEN' && (
                    <div className="mt-3 flex gap-2">
                      <button onClick={() => handleResolveReport(r.id, 'RESOLVED')} className="btn-primary py-1.5 text-xs">
                        Resolve
                      </button>
                      <button onClick={() => handleResolveReport(r.id, 'DISMISSED')} className="btn-secondary py-1.5 text-xs">
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
          <div className="space-y-3">
            <h2 className="font-serif text-xl text-darkgreen">Support Contact Messages</h2>
            {supportMessages.length === 0 ? (
              <EmptyState title="No support messages" description="Support inquiries appear here." />
            ) : (
              supportMessages.map((sm) => (
                <div key={sm.id} className="card-surface p-4 text-xs">
                  <p className="font-semibold text-darkgreen">{sm.subject}</p>
                  <p className="mt-1 text-ink/70">From: {sm.name} ({sm.email})</p>
                  <p className="mt-2 text-ink/80">{sm.message}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-2.5">
          {auditLogs.map((log) => (
            <div key={log.id} className="card-surface flex items-center justify-between gap-4 p-4 text-xs">
              <div className="flex items-start gap-3">
                <FileText className="mt-0.5 h-4 w-4 text-amberink" />
                <div>
                  <p className="font-semibold text-darkgreen">{log.action}</p>
                  <p className="text-ink/70">
                    Target: {log.targetType} ({log.targetId}) · Admin: {log.admin?.name}
                  </p>
                </div>
              </div>
              <span className="text-[11px] text-ink/55">
                {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}
