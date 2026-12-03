import React, { useEffect, useState } from 'react';
import {
  Activity,
  Briefcase,
  Handshake,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { AgentLogEntry, AppLanguage } from '../../shared/types.ts';
import { BottomSheet, EmptyState, Soundbars } from './ui/DesignSystem.tsx';

interface AgentActivityPanelProps {
  language: AppLanguage;
  open: boolean;
  onToggle: () => void;
}

function getAgentMeta(agentName?: string) {
  const n = (agentName || '').toLowerCase();
  if (n.includes('onboard')) return { label: 'Onboarding', icon: UserCheck };
  if (n.includes('intake') || n.includes('job') || n.includes('listing')) return { label: 'Intake', icon: Briefcase };
  if (n.includes('match')) return { label: 'Matching', icon: Users };
  if (n.includes('negotiat')) return { label: 'Negotiation', icon: Handshake };
  if (n.includes('trust')) return { label: 'Trust', icon: ShieldCheck };
  return { label: 'Orchestrator', icon: Sparkles };
}

function extractScore(text?: string): number | null {
  if (!text) return null;
  const match = text.match(/(\d{1,3})\s*\/\s*100|score[:=\s]+(\d{1,3})/i);
  if (!match) return null;
  const val = Number(match[1] || match[2]);
  return Number.isFinite(val) && val >= 0 && val <= 100 ? val : null;
}

function formatLogTime(raw: unknown): string {
  try {
    const d = typeof raw === 'string' || typeof raw === 'number' ? new Date(raw) : null;
    if (!d || Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

export const AgentActivityPanel: React.FC<AgentActivityPanelProps> = ({ language, open, onToggle }) => {
  const [logs, setLogs] = useState<AgentLogEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ logs: AgentLogEntry[] }>('/api/logs');
      setLogs(Array.isArray(res.logs) ? res.logs : []);
    } catch {
      // ignore if offline or unauthenticated
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void loadLogs();
    const timer = window.setInterval(() => void loadLogs(), 5000);
    return () => window.clearInterval(timer);
  }, [open]);

  return (
    <BottomSheet
      open={open}
      onClose={onToggle}
      title={language === 'ur' ? 'ایجنٹ سرگرمی' : 'Agent Activity'}
      trailing={
        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={loading}
          aria-label="Refresh"
          className="min-h-[44px] min-w-[44px] rounded-full bg-[#3B1EFF]/10 flex items-center justify-center text-[#3B1EFF] hover:bg-[#3B1EFF]/15 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={2} />
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 type-caption text-[#292D3A]/65">
          <span>
            {language === 'ur'
              ? 'پانچوں AI ایجنٹس کے فیصلوں کا لائیو ریکارڈ'
              : 'Live vertical timeline of all five AI agents'}
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-[#292D3A] tabular-nums shrink-0">
            <span
              className={`w-2.5 h-2.5 rounded-full ${loading ? 'bg-[#3B1EFF]' : 'bg-[#5DF9C0]'}`}
              aria-hidden="true"
            />
            {logs.length}
          </span>
        </div>

        {loading && logs.length === 0 ? (
          <div className="py-10 flex flex-col items-center gap-3">
            <Soundbars mode="loading" tone="ocean" size="md" />
            <span className="type-caption text-[#292D3A]/65">
              {language === 'ur' ? 'لوڈ ہو رہا ہے...' : 'Loading activity...'}
            </span>
          </div>
        ) : logs.length === 0 ? (
          <EmptyState
            icon={<Activity className="w-6 h-6" strokeWidth={2} />}
            title={language === 'ur' ? 'ابھی کوئی سرگرمی نہیں' : 'No agent events yet'}
            message={
              language === 'ur'
                ? 'وائس پروفائل، جاب پوسٹ یا مذاکرات شروع کریں۔'
                : 'Start onboarding, posting a job, matching, or negotiating.'
            }
          />
        ) : (
          <div className="relative ps-5 space-y-4">
            {/* Subtle vertical timeline line */}
            <div
              className="absolute top-2 bottom-2 start-[9px] w-[1.5px] bg-[#292D3A]/10"
              aria-hidden="true"
            />

            {logs.map((log, idx) => {
              const meta = getAgentMeta(log.agentName);
              const Icon = meta.icon;
              const score =
                meta.label === 'Matching'
                  ? extractScore(`${log.inputSummary || ''} ${log.outputSummary || ''}`)
                  : null;
              const isLatestRunning = idx === 0 && loading;

              return (
                <div key={log.id || idx} className="relative flex items-start gap-3">
                  {/* Colored dot on timeline: Ocean Blue for running, Mint for done */}
                  <span
                    className={`absolute -start-5 top-2 w-3 h-3 rounded-full ring-4 ring-white ${
                      isLatestRunning ? 'bg-[#3B1EFF]' : 'bg-[#5DF9C0]'
                    }`}
                    aria-hidden="true"
                  />

                  <div className="flex-1 min-w-0 rounded-[16px] bg-[#D7E8FA]/35 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className="w-4 h-4 text-[#3B1EFF] shrink-0" strokeWidth={2} />
                        <span className="type-caption font-medium text-[#292D3A] truncate">
                          {meta.label}
                        </span>
                      </div>
                      <span className="text-[12px] text-[#292D3A]/65 tabular-nums shrink-0">
                        {formatLogTime(log.createdAt)}
                      </span>
                    </div>

                    <p className="type-caption text-[#292D3A] line-clamp-2 break-words">
                      {log.outputSummary || log.inputSummary || '—'}
                    </p>

                    {/* Tiny Ocean Blue score bar on Matching steps */}
                    {score !== null && (
                      <div className="flex items-center gap-2 pt-0.5">
                        <div className="flex-1 h-1.5 rounded-full bg-[#3B1EFF]/15 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#3B1EFF]"
                            style={{ width: `${score}%` }}
                          />
                        </div>
                        <span className="text-[12px] font-medium text-[#3B1EFF] tabular-nums">
                          {score}/100
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
