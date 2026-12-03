import { auth } from './firebase.ts';

export async function getAuthHeader(forceRefresh = false): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  const token = await user.getIdToken(forceRefresh);
  return { Authorization: `Bearer ${token}` };
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const doRequest = async (forceRefresh: boolean) => {
    const authHeaders = await getAuthHeader(forceRefresh);
    return fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
        ...(options.headers || {}),
      },
    });
  };

  let res = await doRequest(false);
  if (res.status === 401 && auth.currentUser) {
    res = await doRequest(true);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.messageUr || data?.error || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export interface QueuedAction {
  id: string;
  labelUr: string;
  labelEn: string;
  createdAt: string;
}

const OFFLINE_QUEUE_KEY = 'emazdoor_offline_queue_v1';

export function getOfflineQueue(): QueuedAction[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedAction[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineNotice(labelUr: string, labelEn: string): void {
  try {
    const list = getOfflineQueue();
    list.push({
      id: `q_${Date.now()}`,
      labelUr,
      labelEn,
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(list.slice(-20)));
  } catch {
    // ignore storage quota errors
  }
}

export function clearOfflineQueue(): void {
  try {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
  } catch {
    // ignore
  }
}
