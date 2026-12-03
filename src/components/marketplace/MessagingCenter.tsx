import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  Flag,
  MessageCircle,
  Mic,
  Phone,
  Send,
  ShieldAlert,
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
import { startBrowserRecognition } from '../../lib/voice.ts';
import type {
  AppLanguage,
  ConversationDoc,
  MessageDoc,
} from '../../../shared/types.ts';
import { formatRelativeTime, toMillis } from '../../../shared/marketplace.ts';
import { SpeakButton } from '../SpeakButton.tsx';
import {
  AvatarInitials,
  BottomSheet,
  EmptyState,
  StatusChip,
  triggerHaptic,
} from '../ui/DesignSystem.tsx';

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
  const [listening, setListening] = useState(false);

  const [sharePhoneOpen, setSharePhoneOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Suspicious or abusive messages');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const recRef = useRef<{ stop: () => void } | null>(null);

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

  const handleSend = async (textOverride?: string) => {
    if (!activeConv) return;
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
      const scan = await apiFetch<{
        cleanText: string;
        masked: boolean;
        flagged: boolean;
        blocked: boolean;
        warningUr?: string;
        warningEn?: string;
      }>('/api/agents/trust/scan-message', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: activeConv.id,
          text: rawText,
          messageIndex: activeConv.messageCount || messages.length,
          phoneAlreadyShared,
          actorName: currentName,
          actorRole: role,
        }),
      });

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

  const handleVoiceDictate = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    setListening(true);
    recRef.current = startBrowserRecognition(language, {
      onFinal: (txt) => {
        setListening(false);
        setDraft((prev) => `${prev ? `${prev} ` : ''}${txt}`.slice(0, 500));
      },
      onError: () => setListening(false),
      onEnd: () => setListening(false),
    });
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
            className="flex items-center gap-2"
          >
            <button
              type="button"
              onClick={handleVoiceDictate}
              aria-label="Voice dictate"
              className={`min-h-[54px] min-w-[54px] rounded-[16px] flex items-center justify-center shrink-0 ${
                listening ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-white border border-[#292D3A]/10 text-[#3B1EFF]'
              }`}
            >
              <Mic className="w-5 h-5" strokeWidth={2} />
            </button>

            <input
              type="text"
              maxLength={500}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={language === 'ur' ? 'پیغام لکھیں...' : 'Type a message...'}
              className="flex-1 min-h-[54px] px-4 rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-body focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
            />

            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send message"
              className="min-h-[54px] min-w-[54px] rounded-[16px] bg-[#3B1EFF] text-white flex items-center justify-center shrink-0 disabled:opacity-45"
            >
              <Send className="w-5 h-5" strokeWidth={2} />
            </button>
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
          <input
            type="text"
            maxLength={200}
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder={language === 'ur' ? 'وجہ لکھیں...' : 'Describe reason...'}
            className="w-full min-h-[50px] px-4 rounded-[14px] bg-[#D7E8FA]/45 text-[#292D3A] type-caption focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
          />
        </div>
      </BottomSheet>
    </div>
  );
};
