import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase.ts';
import { markNotificationRead } from '../../lib/firestoreData.ts';
import type { AppLanguage, NotificationDoc } from '../../../shared/types.ts';
import { formatRelativeTime, toMillis } from '../../../shared/marketplace.ts';
import { t } from '../../../shared/i18n.ts';
import { BottomSheet, EmptyState } from '../ui/DesignSystem.tsx';
import { SpeakButton } from '../SpeakButton.tsx';

interface NotificationCenterProps {
  uid: string;
  language: AppLanguage;
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({ uid, language }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationDoc[]>([]);

  useEffect(() => {
    if (!uid) return;
    const q = query(collection(db, 'notifications'), where('toUid', '==', uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationDoc, 'id'>) }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setItems(list);
      },
      () => {}
    );
    return () => unsub();
  }, [uid]);

  const unreadCount = items.filter((n) => !n.read).length;

  const markAllRead = async () => {
    const unread = items.filter((n) => !n.read).slice(0, 20);
    await Promise.all(unread.map((n) => markNotificationRead(n.id, true).catch(() => {})));
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('notificationsTitle', language)}
        className="relative min-h-[44px] min-w-[44px] rounded-full bg-white text-[#292D3A] border border-[#292D3A]/10 flex items-center justify-center active:scale-[0.98] transition-transform"
      >
        <Bell className="w-5 h-5" strokeWidth={2} />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -end-1 min-w-[20px] h-[20px] px-1 rounded-full bg-[#3B1EFF] text-white text-[11px] font-medium tabular-nums flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('notificationsTitle', language)}
        trailing={
          unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => void markAllRead()}
              className="min-h-[36px] px-3 rounded-full bg-[#D7E8FA]/60 text-[#3B1EFF] type-caption font-medium inline-flex items-center gap-1"
            >
              <CheckCheck className="w-4 h-4" strokeWidth={2} />
              <span>{language === 'ur' ? 'سب پڑھے' : 'Mark all'}</span>
            </button>
          ) : null
        }
      >
        {items.length === 0 ? (
          <EmptyState
            title={language === 'ur' ? 'کوئی نئی اطلاع نہیں' : 'No notifications yet'}
            message={
              language === 'ur'
                ? 'نئے کام، پیغامات اور ڈیلز کی اطلاعات یہاں آئیں گی۔'
                : 'New job alerts, messages, and deal confirmations will appear here.'
            }
          />
        ) : (
          <div className="space-y-3">
            {items.slice(0, 30).map((n) => {
              const title = language === 'ur' ? n.titleUr : n.titleEn;
              const body = language === 'ur' ? n.messageUr : n.messageEn;
              return (
                <div
                  key={n.id}
                  onClick={() => {
                    if (!n.read) void markNotificationRead(n.id, true).catch(() => {});
                  }}
                  className={`p-4 rounded-[16px] border space-y-2 cursor-pointer ${
                    n.read
                      ? 'bg-white border-[#292D3A]/10'
                      : 'bg-[#D7E8FA]/55 border-[#3B1EFF]/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="type-body font-medium text-[#292D3A]">{title}</div>
                      <p className="type-caption text-[#292D3A]/75 mt-0.5">{body}</p>
                    </div>
                    <SpeakButton text={`${title}. ${body}`} language={language} compact />
                  </div>
                  <div className="flex items-center justify-between type-caption text-[#292D3A]/55 tabular-nums">
                    <span>{formatRelativeTime(n.createdAt, language)}</span>
                    {!n.read && (
                      <span className="px-2 py-0.5 rounded-full bg-[#3B1EFF] text-white text-[11px]">
                        {language === 'ur' ? 'نیا' : 'New'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </BottomSheet>
    </>
  );
};
