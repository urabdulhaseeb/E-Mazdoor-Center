import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  EyeOff,
  Flag,
  RotateCcw,
  Shield,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { formatRelativeTime, toMillis } from '../../shared/marketplace.ts';
import type { ReportDoc } from '../../shared/types.ts';
import {
  AvatarInitials,
  EmptyState,
  Soundbars,
  StatusChip,
  ToastBanner,
} from './ui/DesignSystem.tsx';

interface FlagRecord {
  uid: string;
  name: string;
  role: 'worker' | 'contractor';
  flagged: boolean;
  reason: string;
  lowRatingCount: number;
  noShowCount: number;
  disputeCount: number;
  abusiveCount: number;
  updatedAt: string;
}

interface UnifiedReport extends ReportDoc {
  source: 'firestore' | 'server';
}

interface AdminConsoleProps {
  onExit: () => void;
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({ onExit }) => {
  const { isAdmin, firebaseUser, loginAdminGoogle, logout } = useAuth();
  const [flags, setFlags] = useState<FlagRecord[]>([]);
  const [reports, setReports] = useState<UnifiedReport[]>([]);
  const [reportFilter, setReportFilter] = useState<'open' | 'reviewed' | 'dismissed' | 'all'>('open');
  const [seededCount, setSeededCount] = useState<number>(18);
  const [seededListingsCount, setSeededListingsCount] = useState<number>(8);
  const [loading, setLoading] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const fetchAdminData = async () => {
    setLoading(true);
    setError('');
    try {
      const [serverRes, fsReportsSnap] = await Promise.all([
        apiFetch<{
          flags: FlagRecord[];
          reports?: ReportDoc[];
          seededCount: number;
          seededListingsCount?: number;
        }>('/api/admin/flags'),
        getDocs(collection(db, 'reports')).catch((err) => {
          console.warn('Firestore reports list warning:', err);
          return null;
        }),
      ]);

      setFlags(serverRes.flags || []);
      setSeededCount(serverRes.seededCount ?? 0);
      if (typeof serverRes.seededListingsCount === 'number') {
        setSeededListingsCount(serverRes.seededListingsCount);
      }

      const merged = new Map<string, UnifiedReport>();
      if (fsReportsSnap) {
        for (const d of fsReportsSnap.docs) {
          const data = d.data() as Omit<ReportDoc, 'id'>;
          merged.set(d.id, { id: d.id, ...data, source: 'firestore' });
        }
      }
      for (const r of serverRes.reports || []) {
        const dup = Array.from(merged.values()).some(
          (ex) =>
            ex.id === r.id ||
            (ex.targetId === r.targetId && ex.reason === r.reason && ex.reporterId === r.reporterId)
        );
        if (!dup) {
          merged.set(r.id, { ...r, source: 'server' });
        }
      }

      const sorted = Array.from(merged.values()).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      setReports(sorted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin records');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void fetchAdminData();
    }
  }, [isAdmin]);

  const filteredReports = useMemo(() => {
    if (reportFilter === 'all') return reports;
    return reports.filter((r) => r.status === reportFilter);
  }, [reports, reportFilter]);

  const openReportsCount = useMemo(
    () => reports.filter((r) => r.status === 'open').length,
    [reports]
  );

  const handleToggleFlag = async (rec: FlagRecord, nextFlagged: boolean) => {
    setError('');
    setMessage('');
    try {
      await apiFetch('/api/admin/flags/update', {
        method: 'POST',
        body: JSON.stringify({
          uid: rec.uid,
          flagged: nextFlagged,
          name: rec.name,
          role: rec.role,
          reason: nextFlagged ? 'Confirmed by admin review' : 'Cleared by admin review',
        }),
      });
      setMessage(
        `${rec.name} flag ${nextFlagged ? 'confirmed (excluded from matching)' : 'cleared (restored to matching)'}.`
      );
      await fetchAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleReportAction = async (
    report: UnifiedReport,
    nextStatus: 'reviewed' | 'dismissed',
    hideListing?: boolean
  ) => {
    setError('');
    setMessage('');
    setActionBusyId(report.id);
    try {
      if (hideListing && report.targetType === 'job') {
        try {
          await updateDoc(doc(db, 'jobs', report.targetId), {
            status: 'hidden',
            riskFlag: 'high',
            riskReason: 'Hidden by admin review',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `jobs/${report.targetId}`);
        }
      }

      if (report.source === 'firestore') {
        try {
          await updateDoc(doc(db, 'reports', report.id), {
            status: nextStatus,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `reports/${report.id}`);
        }
      } else {
        await apiFetch('/api/admin/reports/update', {
          method: 'POST',
          body: JSON.stringify({ reportId: report.id, status: nextStatus }),
        });
      }

      setReports((prev) =>
        prev.map((r) => (r.id === report.id ? { ...r, status: nextStatus } : r))
      );
      setMessage(
        hideListing
          ? `Listing ${report.targetId} hidden and report marked reviewed.`
          : `Report marked as ${nextStatus}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update report');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDemoAction = async (action: 'load' | 'reset') => {
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const res = await apiFetch<{ count: number }>(`/api/admin/demo/${action}`, { method: 'POST' });
      setSeededCount(res.count);
      setMessage(
        action === 'load'
          ? `Loaded ${res.count} seeded Pakistani workers across Karachi & Lahore.`
          : `Reset demo state and restored ${res.count} clean worker profiles.`
      );
      await fetchAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setLoading(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#D7E8FA] flex items-center justify-center p-5">
        <div className="w-full max-w-md bg-white rounded-[28px] p-6 space-y-6 shadow-sheet animate-card-in">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onExit}
              className="min-h-[48px] px-4 rounded-full bg-[#D7E8FA]/55 text-[#292D3A] type-caption font-medium inline-flex items-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={2} />
              <span>Back</span>
            </button>
            <div className="w-11 h-11 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] flex items-center justify-center">
              <Shield className="w-5 h-5" strokeWidth={2} />
            </div>
          </div>

          <div className="space-y-1.5">
            <h1 className="type-title text-[#292D3A]">Admin Review Console</h1>
            <p className="type-caption text-[#292D3A]/65">
              Sign in with the authorized admin Google account to review Trust Agent flags, safety reports, or reset demo data.
            </p>
          </div>

          {firebaseUser && !isAdmin && (
            <div className="p-4 rounded-[16px] bg-[#D7E8FA]/55 text-[#292D3A] type-caption">
              Signed in as a non-admin account. Log out or switch to the authorized admin Google account.
            </div>
          )}

          {error && (
            <div className="p-4 rounded-[16px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={async () => {
              setError('');
              try {
                await loginAdminGoogle();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Admin sign-in failed');
              }
            }}
            className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium active:scale-[0.98] transition-transform"
          >
            Sign in as Admin (Google)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#D7E8FA] px-5 py-6">
      <ToastBanner message={message} onDone={() => setMessage('')} />

      <div className="max-w-4xl mx-auto space-y-5 animate-card-in">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-[#3B1EFF] text-white flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6" strokeWidth={2} />
            </div>
            <div>
              <h1 className="type-heading text-[#292D3A]">Admin Review Console</h1>
              <p className="type-caption text-[#292D3A]/65 tabular-nums">
                {firebaseUser?.email} · {seededCount} demo workers · {seededListingsCount} seeded listings · {openReportsCount} open reports
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onExit}
              className="min-h-[48px] px-4 rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-caption font-medium"
            >
              Exit
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="min-h-[48px] px-4 rounded-[16px] bg-white border border-[#E5484D]/40 text-[#E5484D] type-caption font-medium"
            >
              Log out
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-[16px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium">
            {error}
          </div>
        )}

        {/* Demo Data Controls */}
        <div className="bg-white rounded-[20px] p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="type-heading text-[#292D3A]">Demo Data</h2>
            <p className="type-caption text-[#292D3A]/65">
              Load or reset the 18 seeded Pakistani workers (Karachi & Lahore) and clear demo negotiation state.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleDemoAction('load')}
              className="min-h-[56px] px-5 rounded-[16px] bg-[#3B1EFF] text-white type-caption font-medium inline-flex items-center gap-2 active:scale-[0.98]"
            >
              <Database className="w-4 h-4" strokeWidth={2} />
              <span>Load Demo Data</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleDemoAction('reset')}
              className="min-h-[56px] px-5 rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-caption font-medium inline-flex items-center gap-2 active:scale-[0.98]"
            >
              <RotateCcw className="w-4 h-4" strokeWidth={2} />
              <span>Reset Demo Data</span>
            </button>
          </div>
        </div>

        {/* Safety Reports & Marketplace Moderation Queue */}
        <div className="bg-white rounded-[20px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Flag className="w-5 h-5 text-[#3B1EFF]" strokeWidth={2} />
              <h2 className="type-heading text-[#292D3A]">Safety Reports & Listing Moderation</h2>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['open', 'reviewed', 'dismissed', 'all'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setReportFilter(tab)}
                  className={`min-h-[38px] px-3.5 rounded-full type-caption font-medium capitalize ${
                    reportFilter === tab
                      ? 'bg-[#3B1EFF] text-white'
                      : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                  }`}
                >
                  {tab}
                  {tab === 'open' && openReportsCount > 0 ? ` (${openReportsCount})` : ''}
                </button>
              ))}
            </div>
          </div>

          {filteredReports.length === 0 ? (
            <EmptyState
              title="No safety reports in this view"
              message="User reports on job listings, conversations, or accounts appear here for moderation."
            />
          ) : (
            <div className="divide-y divide-[#292D3A]/10">
              {filteredReports.map((rep) => {
                const isBusy = actionBusyId === rep.id;
                return (
                  <div
                    key={rep.id}
                    className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#D7E8FA] text-[#292D3A] text-xs font-medium uppercase">
                          {rep.targetType}
                        </span>
                        <span className="type-caption font-medium text-[#292D3A] truncate max-w-[220px]">
                          ID: {rep.targetId}
                        </span>
                        <StatusChip
                          status={
                            rep.status === 'open'
                              ? 'flagged'
                              : rep.status === 'reviewed'
                                ? 'cleared'
                                : 'closed'
                          }
                          language="en"
                        />
                        <span className="type-caption text-[#292D3A]/55 tabular-nums">
                          {formatRelativeTime(rep.createdAt, 'en')}
                        </span>
                      </div>
                      <p className="type-body font-medium text-[#292D3A]">{rep.reason}</p>
                      {rep.details && (
                        <p className="type-caption text-[#292D3A]/75">{rep.details}</p>
                      )}
                    </div>

                    {rep.status === 'open' && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        {rep.targetType === 'job' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReportAction(rep, 'reviewed', true)}
                            className="min-h-[44px] px-3.5 rounded-[14px] bg-[#E5484D] text-white type-caption font-medium inline-flex items-center gap-1.5 active:scale-[0.98] disabled:opacity-50"
                          >
                            <EyeOff className="w-4 h-4" strokeWidth={2} />
                            <span>Hide Listing</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReportAction(rep, 'reviewed', false)}
                          className="min-h-[44px] px-3.5 rounded-[14px] bg-[#5DF9C0] text-[#292D3A] type-caption font-medium inline-flex items-center gap-1.5 active:scale-[0.98] disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-4 h-4" strokeWidth={2} />
                          <span>Reviewed</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReportAction(rep, 'dismissed', false)}
                          className="min-h-[44px] px-3.5 rounded-[14px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-caption font-medium inline-flex items-center gap-1.5 active:scale-[0.98] disabled:opacity-50"
                        >
                          <XCircle className="w-4 h-4" strokeWidth={2} />
                          <span>Dismiss</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Flagged Accounts Review Table-like List */}
        <div className="bg-white rounded-[20px] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="type-heading text-[#292D3A]">Flagged Accounts</h2>
            {loading && <Soundbars mode="loading" tone="ocean" size="sm" />}
          </div>

          {flags.length === 0 ? (
            <EmptyState
              title="No flagged accounts"
              message="Users flagged automatically by the Trust Agent for no-shows, disputes, or low ratings appear here."
            />
          ) : (
            <div className="divide-y divide-[#292D3A]/10">
              {flags.map((rec) => (
                <div
                  key={rec.uid}
                  className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <AvatarInitials name={rec.name} size="sm" />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="type-body font-medium text-[#292D3A]">{rec.name}</span>
                        <span className="type-caption text-[#292D3A]/65">({rec.role})</span>
                        <StatusChip status={rec.flagged ? 'flagged' : 'cleared'} language="en" />
                      </div>
                      <p className="type-caption text-[#292D3A]">{rec.reason || 'Trust signal logged'}</p>
                      <div className="type-caption text-[#292D3A]/65 tabular-nums">
                        Low ratings: {rec.lowRatingCount} · No-shows: {rec.noShowCount} · Disputes: {rec.disputeCount} · Abusive: {rec.abusiveCount}
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleFlag(rec, false)}
                      className="min-h-[48px] px-4 rounded-[14px] bg-[#5DF9C0] text-[#292D3A] type-caption font-medium active:scale-[0.98]"
                    >
                      Clear flag
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleFlag(rec, true)}
                      className="min-h-[48px] px-4 rounded-[14px] bg-white border border-[#E5484D]/40 text-[#E5484D] type-caption font-medium active:scale-[0.98]"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
