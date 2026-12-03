import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  Flag,
  Loader2,
  MessageCircle,
  Mic,
  Phone,
  Send,
  ShieldAlert,
  Square,
  Volume2,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase.ts';
import { apiFetch } from '../../lib/api.ts';
import {
  blockConversationByUser,
  fileSafetyReportDoc,
  markConversationMessagesRead,
  sendConversationMessage,
  sharePhoneInConversation,
} from '../../lib/firestoreData.ts';
import type {
  AppLanguage,
  ConversationDoc,
  MessageDoc,
} from '../../../shared/types.ts';
import { formatRelativeTime, sanitizeAndMaskText, toMillis } from '../../../shared/marketplace.ts';
import { speakText, startFastVoiceDictation, stopSpeaking } from '../../lib/voice.ts';
import { SpeakButton } from '../SpeakButton.tsx';
import {
  AvatarInitials,
  BottomSheet,
  EmptyState,
  StatusChip,
  triggerHaptic,
} from '../ui/DesignSystem.tsx';
import { VoiceInput } from '../ui/VoiceField.tsx';

interface MessagingCenterProps {
  currentUid: string;
  currentName: string;
  currentPhone: string;
  role: 'worker' | 'contractor';
  language: AppLanguage;
  conversations: ConversationDoc[];
  initialConversationId?: string | null;
  onClearInitialConversation?: () => void;
  onSendOfferFromChat?: (conv: ConversationDoc) => void;
  onFeedback?: (msg: string) => void;
}

const QUICK_REPLIES = [
  { ur: 'جی دستیاب ہوں', en: 'Yes, I am available' },
  { ur: 'کل صبح 8 بجے آ جاؤں گا', en: 'I can reach at 8 AM tomorrow' },
  { ur: 'اجرت کی تصدیق کر دیں', en: 'Please confirm the daily wage' },
  { ur: 'کیا کھانا اور سواری شامل ہے؟', en: 'Are meals or transport included?' },
  { ur: 'سائٹ کا پتہ بتا دیں', en: 'Please share the site landmark' },
];

export const MessagingCenter: React.FC<MessagingCenterProps> = ({
  currentUid,
  currentName,
  currentPhone,
  role,
  language,
  conversations,
  initialConversationId,
  onClearInitialConversation,
  onSendOfferFromChat,
  onFeedback,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<MessageDoc[]>([]);
  const [demoMessagesByConv, setDemoMessagesByConv] = useState<Record<string, MessageDoc[]>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [warning, setWarning] = useState('');
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const [speakingDraft, setSpeakingDraft] = useState(false);
  const [voiceError, setVoiceError] = useState('');

  const [sharePhoneOpen, setSharePhoneOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Suspicious or abusive messages');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const voiceHandleRef = useRef<{ stop: () => void } | null>(null);
  const draftBaseRef = useRef<string>('');
  const latestDraftRef = useRef<string>(draft);
  latestDraftRef.current = draft;

  useEffect(() => {
    return () => {
      voiceHandleRef.current?.stop();
      voiceHandleRef.current = null;
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    voiceHandleRef.current?.stop();
    voiceHandleRef.current = null;
    setVoiceStatus('idle');
    setVoiceError('');
  }, [selectedId]);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedId(initialConversationId);
      onClearInitialConversation?.();
    }
  }, [initialConversationId, onClearInitialConversation]);

  const sortedConvs = useMemo(
    () => [...conversations].sort((a, b) => toMillis(b.lastMessageAt) - toMillis(a.lastMessageAt)),
    [conversations]
  );

  const activeConv = useMemo(
    () => sortedConvs.find((c) => c.id === selectedId) || null,
    [sortedConvs, selectedId]
  );

  // Real-time messages listener for selected Firestore conversation
  useEffect(() => {
    if (!activeConv) {
      setMessages([]);
      return;
    }
    if (activeConv.isDemo) {
      setMessages(demoMessagesByConv[activeConv.id] || []);
      return;
    }
    const q = query(
      collection(db, 'conversations', activeConv.id, 'messages'),
      where('participants', 'array-contains', currentUid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MessageDoc, 'id'>) }))
          .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setMessages(list);
        void markConversationMessagesRead(activeConv, currentUid, list);
      },
      () => {}
    );
    return () => unsub();
  }, [activeConv, currentUid, demoMessagesByConv]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleToggleUrduVoice = () => {
    triggerHaptic(16);
    setVoiceError('');

    if (voiceStatus === 'listening') {
      voiceHandleRef.current?.stop();
      voiceHandleRef.current = null;
      setVoiceStatus('idle');
      return;
    }

    if (voiceStatus === 'transcribing') return;

    if (speakingDraft) {
      stopSpeaking();
      setSpeakingDraft(false);
    }

    draftBaseRef.current = latestDraftRef.current;
    setVoiceStatus('listening');

    const formatAppend = (spoken: string) => {
      const cleaned = spoken.trim();
      if (!cleaned) return draftBaseRef.current;
      const base = draftBaseRef.current.trim();
      const combined = base ? `${base} ${cleaned}` : cleaned;
      return combined.slice(0, 500);
    };

    voiceHandleRef.current = startFastVoiceDictation('ur', {
      fieldHint: 'Direct message in Urdu between worker and contractor',
      onStart: () => setVoiceStatus('listening'),
      onInterim: (interim) => {
        setDraft(formatAppend(interim));
      },
      onTranscribing: () => setVoiceStatus('transcribing'),
      onFinal: (finalText) => {
        setDraft(formatAppend(finalText));
        setVoiceStatus('idle');
        voiceHandleRef.current = null;
      },
      onError: (ur, en) => {
        setVoiceError(language === 'ur' ? ur : en);
        setVoiceStatus('idle');
        voiceHandleRef.current = null;
      },
      onEnd: () => {
        setVoiceStatus('idle');
        voiceHandleRef.current = null;
      },
    });
  };

  const handleSend = async (textOverride?: string) => {
    if (!activeConv) return;
    if (voiceStatus === 'listening') {
      voiceHandleRef.current?.stop();
      voiceHandleRef.current = null;
      setVoiceStatus('idle');
    }
    const rawText = (textOverride ?? draft).trim();
    if (!rawText) return;
    if (activeConv.status === 'blocked') {
      onFeedback?.(language === 'ur' ? 'یہ بات چیت بلاک ہے۔' : 'This conversation is blocked.');
      return;
    }

    setSending(true);
    setWarning('');
    try {
      const phoneAlreadyShared = Boolean(activeConv.sharedPhones?.worker || activeConv.sharedPhones?.contractor);
      const msgIdx = activeConv.messageCount || messages.length;
      let scan: {
        cleanText: string;
        masked: boolean;
        flagged: boolean;
        blocked: boolean;
        warningUr?: string;
        warningEn?: string;
      };
      try {
        scan = await apiFetch('/api/agents/trust/scan-message', {
          method: 'POST',
          body: JSON.stringify({
            conversationId: activeConv.id,
            text: rawText,
            messageIndex: msgIdx,
            phoneAlreadyShared,
            actorName: currentName,
            actorRole: role,
          }),
        });
      } catch {
        const localMask = sanitizeAndMaskText(rawText, !phoneAlreadyShared && msgIdx < 2);
        scan = {
          cleanText: localMask.cleaned,
          masked: localMask.masked,
          flagged: localMask.hasAbusiveSignal || localMask.hasScamSignal,
          blocked: false,
          warningUr: localMask.masked ? 'پہلے ایپ میں بات کریں — ذاتی نمبر محفوظ رکھا گیا ہے۔' : undefined,
          warningEn: localMask.masked ? 'Pehle app mein baat karein — contact info was masked.' : undefined,
        };
      }

      if (scan.warningUr || scan.warningEn) {
        setWarning((language === 'ur' ? scan.warningUr : scan.warningEn) || '');
      }
      if (scan.blocked) {
        setSending(false);
        return;
      }

      if (!textOverride) setDraft('');

      if (activeConv.isDemo) {
        const demoMsg: MessageDoc = {
          id: `demo_msg_${Date.now()}`,
          conversationId: activeConv.id,
          participants: activeConv.participants,
          senderId: currentUid,
          senderRole: role,
          text: scan.cleanText,
          type: 'text',
          masked: scan.masked,
          flagged: scan.flagged,
          readBy: [currentUid],
          createdAt: new Date().toISOString(),
        };
        setDemoMessagesByConv((prev) => ({
          ...prev,
          [activeConv.id]: [...(prev[activeConv.id] || []), demoMsg],
        }));
        triggerHaptic(14);
        return;
      }

      await sendConversationMessage({
        conversation: activeConv,
        senderId: currentUid,
        senderRole: role,
        text: scan.cleanText,
        masked: scan.masked,
        flagged: scan.flagged,
        senderName: currentName,
      });
      triggerHaptic(14);
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Message could not be sent');
    } finally {
      setSending(false);
    }
  };

  const handleConfirmSharePhone = async () => {
    if (!activeConv || !currentPhone) return;
    try {
      if (!activeConv.isDemo) {
        await sharePhoneInConversation({
          conversation: activeConv,
          role,
          uid: currentUid,
          name: currentName,
          phone: currentPhone,
        });
      }
      setSharePhoneOpen(false);
      onFeedback?.(language === 'ur' ? 'آپ کا نمبر شیئر کر دیا گیا۔' : 'Your phone number was shared.');
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Could not share phone');
    }
  };

  const handleBlock = async () => {
    if (!activeConv) return;
    try {
      if (!activeConv.isDemo) {
        await blockConversationByUser(activeConv.id, currentUid);
      }
      setBlockOpen(false);
      onFeedback?.(language === 'ur' ? 'صارف بلاک کر دیا گیا۔' : 'Conversation blocked.');
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Could not block');
    }
  };

  const handleReport = async () => {
    if (!activeConv) return;
    try {
      if (!activeConv.isDemo) {
        await fileSafetyReportDoc({
          reporterId: currentUid,
          targetType: 'conversation',
          targetId: activeConv.id,
          reason: reportReason,
        }).catch(() => {});
      }
      await apiFetch('/api/marketplace/report', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'conversation',
          targetId: activeConv.id,
          reason: reportReason,
        }),
      });
      setReportOpen(false);
      onFeedback?.(language === 'ur' ? 'رپورٹ درج ہو گئی۔' : 'Report submitted.');
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Could not submit report');
    }
  };

  // ================= CONVERSATIONS LIST =================
  if (!activeConv) {
    return (
      <div className="space-y-4 animate-card-in">
        <div className="flex items-center justify-between">
          <h2 className="type-title text-[#292D3A]">
            {language === 'ur' ? 'پیغامات' : 'Messages'}
          </h2>
          <span className="type-caption text-[#292D3A]/65 tabular-nums">
            {sortedConvs.length}
          </span>
        </div>

        {sortedConvs.length === 0 ? (
          <EmptyState
            icon={<MessageCircle className="w-6 h-6" strokeWidth={2} />}
            title={language === 'ur' ? 'ابھی کوئی پیغام نہیں' : 'No messages yet'}
            message={
              role === 'worker'
                ? language === 'ur'
                  ? 'Explore میں کسی کام پر دلچسپی ظاہر کریں یا ٹھیکیدار کو پیغام بھیجیں۔'
                  : 'Express interest or message a contractor from Explore to start chatting.'
                : language === 'ur'
                  ? 'جب مزدور آپ کے اشتہارات پر پیغام بھیجیں گے تو وہ یہاں نظر آئیں گے۔'
                  : 'Conversations with interested workers will appear here.'
            }
          />
        ) : (
          <div className="space-y-2.5">
            {sortedConvs.map((conv) => {
              const otherName = role === 'worker' ? conv.contractorName : conv.workerName;
              const unread = conv.unreadCounts?.[currentUid] || 0;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedId(conv.id)}
                  className="w-full text-start bg-white rounded-[20px] p-4 flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarInitials name={otherName} />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="type-heading text-[#292D3A] truncate">{otherName}</span>
                        {conv.status === 'blocked' && <StatusChip status="blocked" language={language} />}
                      </div>
                      <div className="type-caption text-[#3B1EFF] truncate">{conv.jobTitle}</div>
                      <div className="type-caption text-[#292D3A]/65 truncate">{conv.lastMessage}</div>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className="type-caption text-[#292D3A]/55 tabular-nums">
                      {formatRelativeTime(conv.lastMessageAt, language)}
                    </span>
                    {unread > 0 && (
                      <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#3B1EFF] text-white text-[12px] font-medium tabular-nums flex items-center justify-center">
                        {unread}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ================= ACTIVE CHAT SCREEN =================
  const otherName = role === 'worker' ? activeConv.contractorName : activeConv.workerName;
  const otherUid = role === 'worker' ? activeConv.contractorId : activeConv.workerId;

  return (
    <div className="space-y-3 animate-card-in">
      {/* Chat Header */}
      <div className="bg-white rounded-[20px] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label="Back to chats"
              className="w-10 h-10 rounded-full bg-[#D7E8FA]/60 text-[#292D3A] flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="w-5 h-5 rtl:rotate-180" strokeWidth={2} />
            </button>
            <AvatarInitials name={otherName} size="sm" />
            <div className="min-w-0">
              <div className="type-heading text-[#292D3A] truncate">{otherName}</div>
              <div className="type-caption text-[#292D3A]/65 truncate">{activeConv.jobTitle}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {currentPhone && activeConv.status === 'active' && (
              <button
                type="button"
                onClick={() => setSharePhoneOpen(true)}
                aria-label="Share phone"
                className="w-10 h-10 rounded-full bg-[#5DF9C0] text-[#292D3A] flex items-center justify-center"
                title={language === 'ur' ? 'اپنا نمبر شیئر کریں' : 'Share my number'}
              >
                <Phone className="w-4 h-4" strokeWidth={2} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setBlockOpen(true)}
              aria-label="Block"
              className="w-10 h-10 rounded-full bg-[#D7E8FA]/60 text-[#292D3A] flex items-center justify-center"
            >
              <Ban className="w-4 h-4" strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              aria-label="Report"
              className="w-10 h-10 rounded-full bg-[#E5484D]/10 text-[#E5484D] flex items-center justify-center"
            >
              <Flag className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        </div>

        {/* Pinned Listing Summary Bar */}
        <div className="p-3 rounded-[14px] bg-[#D7E8FA]/50 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="type-caption font-medium text-[#292D3A] truncate">{activeConv.jobWageSummary}</div>
            <div className="type-caption text-[#292D3A]/65 truncate">{activeConv.jobTitle}</div>
          </div>
          {role === 'contractor' && onSendOfferFromChat && activeConv.status === 'active' ? (
            <button
              type="button"
              onClick={() => onSendOfferFromChat(activeConv)}
              className="min-h-[40px] px-3.5 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium shrink-0"
            >
              {language === 'ur' ? 'آفر بھیجیں' : 'Send offer'}
            </button>
          ) : (
            <StatusChip status={activeConv.jobStatus} language={language} />
          )}
        </div>
      </div>

      {/* Trust Masking / Safety Warning */}
      {warning && (
        <div className="p-3.5 rounded-[16px] bg-[#292D3A] text-white type-caption flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#5DF9C0] shrink-0" strokeWidth={2} />
          <span>{warning}</span>
        </div>
      )}

      {/* Messages Feed */}
      <div className="bg-white rounded-[20px] p-4 min-h-[280px] max-h-[50dvh] overflow-y-auto space-y-3">
        {messages.length === 0 ? (
          <div className="py-10 text-center type-caption text-[#292D3A]/55">
            {language === 'ur'
              ? 'پہلے ایپ میں بات کریں — نیچے فوری جواب منتخب کریں یا پیغام لکھیں۔'
              : 'Pehle app mein baat karein — pick a quick reply or type below.'}
          </div>
        ) : (
          messages.map((m) => {
            if (m.type === 'system' || m.senderRole === 'system') {
              return (
                <div key={m.id} className="text-center">
                  <span className="inline-block px-3.5 py-1 rounded-full bg-[#D7E8FA]/65 text-[#292D3A]/75 type-caption">
                    {m.text}
                  </span>
                </div>
              );
            }
            const isMine = m.senderId === currentUid;
            const isReadByOther = (m.readBy || []).includes(otherUid);
            return (
              <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[82%] rounded-[18px] px-4 py-2.5 space-y-1 ${
                    isMine
                      ? 'bg-[#3B1EFF] text-white'
                      : 'bg-[#D7E8FA]/60 text-[#292D3A]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="type-body break-words">{m.text}</p>
                    {!isMine && <SpeakButton text={m.text} language={language} compact />}
                  </div>
                  <div
                    className={`flex items-center justify-end gap-1 text-[11px] tabular-nums ${
                      isMine ? 'text-white/75' : 'text-[#292D3A]/55'
                    }`}
                  >
                    <span>{formatRelativeTime(m.createdAt, language)}</span>
                    {isMine &&
                      (isReadByOther ? (
                        <CheckCheck className="w-3.5 h-3.5 text-[#5DF9C0]" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      ))}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick Replies + Composer */}
      {activeConv.status === 'blocked' ? (
        <div className="p-4 rounded-[16px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium text-center">
          {language === 'ur' ? 'یہ بات چیت بلاک کر دی گئی ہے۔' : 'This conversation has been blocked.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {QUICK_REPLIES.map((qr, i) => {
              const txt = language === 'ur' ? qr.ur : qr.en;
              return (
                <button
                  key={i}
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSend(txt)}
                  className="shrink-0 min-h-[40px] px-3.5 rounded-full bg-white border border-[#292D3A]/10 text-[#292D3A] type-caption font-medium active:scale-[0.98]"
                >
                  {txt}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="space-y-1.5"
          >
            <div
              className={`rounded-[20px] bg-white border transition-all p-2.5 space-y-2 ${
                voiceStatus === 'listening'
                  ? 'border-[#3B1EFF] ring-2 ring-[#5DF9C0]/70'
                  : 'border-[#292D3A]/15 focus-within:border-[#3B1EFF] focus-within:ring-2 focus-within:ring-[#3B1EFF]/20'
              }`}
            >
              <textarea
                rows={2}
                maxLength={500}
                dir="auto"
                value={draft}
                disabled={sending}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={
                  voiceStatus === 'listening'
                    ? language === 'ur'
                      ? 'سن رہا ہے... اردو میں بولیں'
                      : 'Listening... speak in Urdu now'
                    : voiceStatus === 'transcribing'
                      ? language === 'ur'
                        ? 'اردو تحریر لکھی جا رہی ہے...'
                        : 'Converting Urdu speech to text...'
                      : language === 'ur'
                        ? 'پیغام لکھیں یا نیچے اردو مائیک بٹن سے بولیں...'
                        : 'Type a message or tap Speak Urdu below...'
                }
                className="w-full bg-transparent px-2 py-1 type-body text-[#292D3A] placeholder:text-[#292D3A]/45 resize-none focus:outline-none"
              />

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#292D3A]/10">
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={handleToggleUrduVoice}
                    disabled={sending || voiceStatus === 'transcribing'}
                    aria-pressed={voiceStatus === 'listening'}
                    aria-label={
                      voiceStatus === 'listening'
                        ? language === 'ur'
                          ? 'اردو آواز بند کریں'
                          : 'Stop Urdu voice input'
                        : language === 'ur'
                          ? 'اردو میں بول کر لکھیں'
                          : 'Voice to text in Urdu'
                    }
                    className={`min-h-[42px] px-3.5 rounded-full inline-flex items-center gap-2 type-caption font-medium transition-all active:scale-[0.97] ${
                      voiceStatus === 'listening'
                        ? 'bg-[#5DF9C0] text-[#292D3A] shadow-sm animate-pulse'
                        : voiceStatus === 'transcribing'
                          ? 'bg-[#3B1EFF] text-white'
                          : 'bg-[#3B1EFF]/10 text-[#3B1EFF] hover:bg-[#3B1EFF]/15'
                    }`}
                  >
                    {voiceStatus === 'transcribing' ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" strokeWidth={2} />
                    ) : voiceStatus === 'listening' ? (
                      <Square className="w-3.5 h-3.5 fill-current shrink-0" strokeWidth={2} />
                    ) : (
                      <Mic className="w-4 h-4 shrink-0" strokeWidth={2} />
                    )}
                    <span className="truncate">
                      {voiceStatus === 'transcribing'
                        ? language === 'ur'
                          ? 'تحریر ہو رہی ہے...'
                          : 'Transcribing...'
                        : voiceStatus === 'listening'
                          ? language === 'ur'
                            ? 'بند کریں'
                            : 'Stop'
                          : language === 'ur'
                            ? 'اردو بولیں'
                            : 'Speak Urdu'}
                    </span>
                  </button>

                  {draft.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(10);
                        if (speakingDraft) {
                          stopSpeaking();
                          setSpeakingDraft(false);
                          return;
                        }
                        speakText(draft, 'ur', {
                          onStart: () => setSpeakingDraft(true),
                          onEnd: () => setSpeakingDraft(false),
                        });
                      }}
                      aria-label={language === 'ur' ? 'پیغام سنیں' : 'Listen to draft'}
                      className={`min-h-[42px] min-w-[42px] rounded-full flex items-center justify-center shrink-0 transition-all active:scale-[0.96] ${
                        speakingDraft
                          ? 'bg-[#3B1EFF] text-white'
                          : 'bg-[#292D3A]/[0.06] text-[#292D3A]/70 hover:bg-[#292D3A]/10'
                      }`}
                    >
                      <Volume2 className={`w-4 h-4 ${speakingDraft ? 'animate-pulse' : ''}`} strokeWidth={2} />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  aria-label="Send message"
                  className="min-h-[42px] px-4 rounded-full bg-[#3B1EFF] text-white inline-flex items-center gap-1.5 type-caption font-medium shrink-0 disabled:opacity-45 active:scale-[0.96] transition-transform"
                >
                  <span>{language === 'ur' ? 'بھیجیں' : 'Send'}</span>
                  <Send className="w-4 h-4 rtl:rotate-180" strokeWidth={2} />
                </button>
              </div>
            </div>

            {voiceStatus === 'listening' && (
              <div className="type-micro text-[#3B1EFF] font-medium px-1">
                {language === 'ur'
                  ? 'مائیک آن ہے — اردو میں بولیں، الفاظ خودبخود لکھے جائیں گے'
                  : 'Urdu voice-to-text active — speak now, words appear automatically'}
              </div>
            )}

            {voiceError && (
              <div className="type-micro text-[#E5484D] font-medium px-1">{voiceError}</div>
            )}
          </form>
        </div>
      )}

      {/* Share Phone Confirm Sheet */}
      <BottomSheet
        open={sharePhoneOpen}
        onClose={() => setSharePhoneOpen(false)}
        title={language === 'ur' ? 'اپنا فون نمبر شیئر کریں' : 'Share My Phone Number'}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setSharePhoneOpen(false)}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'نہیں' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmSharePhone()}
              className="min-h-[54px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'ہاں، شیئر کریں' : 'Yes, Share'}
            </button>
          </div>
        }
      >
        <p className="type-body text-[#292D3A]/80">
          {language === 'ur'
            ? `کیا آپ ${otherName} کے ساتھ اپنا نمبر (${currentPhone}) شیئر کرنا چاہتے ہیں؟`
            : `Share your phone number (${currentPhone}) with ${otherName} in this chat?`}
        </p>
      </BottomSheet>

      {/* Block Confirm Sheet */}
      <BottomSheet
        open={blockOpen}
        onClose={() => setBlockOpen(false)}
        title={language === 'ur' ? 'صارف کو بلاک کریں' : 'Block Conversation'}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setBlockOpen(false)}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'منسوخ' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => void handleBlock()}
              className="min-h-[54px] rounded-[16px] bg-[#E5484D] text-white type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'بلاک کریں' : 'Block'}
            </button>
          </div>
        }
      >
        <p className="type-body text-[#292D3A]/80">
          {language === 'ur'
            ? 'بلاک کرنے کے بعد مزید پیغامات نہیں بھیجے جا سکیں گے۔'
            : 'Neither side will be able to send messages after blocking.'}
        </p>
      </BottomSheet>

      {/* Report Sheet */}
      <BottomSheet
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title={language === 'ur' ? 'بات چیت کی رپورٹ' : 'Report Conversation'}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setReportOpen(false)}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'منسوخ' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!reportReason.trim()}
              onClick={() => void handleReport()}
              className="min-h-[54px] rounded-[16px] bg-[#E5484D] text-white type-body font-medium active:scale-[0.98] disabled:opacity-45"
            >
              {language === 'ur' ? 'رپورٹ بھیجیں' : 'Submit Report'}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="space-y-2">
            {[
              { ur: 'ایڈوانس پیسے یا اسکیم کا مطالبہ', en: 'Asking for advance payment / scam' },
              { ur: 'نامناسب یا بدتمیز پیغامات', en: 'Suspicious or abusive messages' },
              { ur: 'جعلی پروفائل یا غلط معلومات', en: 'Fake profile or misleading info' },
            ].map((opt) => (
              <button
                key={opt.en}
                type="button"
                onClick={() => setReportReason(opt.en)}
                className={`w-full min-h-[48px] px-4 py-2 rounded-[14px] text-start type-caption font-medium border transition-colors ${
                  reportReason === opt.en
                    ? 'border-[#E5484D] bg-[#E5484D]/10 text-[#E5484D]'
                    : 'border-[#292D3A]/15 bg-white text-[#292D3A]'
                }`}
              >
                {language === 'ur' ? opt.ur : opt.en}
              </button>
            ))}
          </div>
          <VoiceInput
            maxLength={200}
            value={reportReason}
            onChange={setReportReason}
            language={language}
            label={language === 'ur' ? 'وجہ' : 'Reason'}
            placeholder={language === 'ur' ? 'وجہ لکھیں یا بولیں...' : 'Speak or describe reason...'}
          />
        </div>
      </BottomSheet>
    </div>
  );
};
