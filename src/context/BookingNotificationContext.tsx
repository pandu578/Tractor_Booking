import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext.tsx';
import { useLanguage } from './LanguageContext.tsx';
import { subscribePendingBookingAlerts, type BookingDoc } from '../services/tractorDb.ts';
import { formatDateIN } from '../utils/format.ts';

export type BrowserNotificationState = NotificationPermission | 'unsupported';

interface BookingNotificationContextValue {
  pendingBookings: BookingDoc[];
  unreadIds: Set<string>;
  unreadCount: number;
  readCount: number;
  activeToasts: BookingDoc[];
  soundEnabled: boolean;
  permission: BrowserNotificationState;
  bannerDismissed: boolean;
  requestBrowserPermission: () => Promise<BrowserNotificationState>;
  toggleSound: () => void;
  playNotificationChime: () => void;
  sendTestAlert: () => Promise<void>;
  markSeen: (bookingId: string) => void;
  markAllSeen: () => void;
  dismissNotification: (bookingId: string) => void;
  dismissReadNotifications: () => void;
  dismissToast: (bookingId: string) => void;
  dismissEnableBanner: () => void;
}

const SEEN_STORAGE_KEY = 'vts_seen_booking_alerts_v1';
const DISMISSED_STORAGE_KEY = 'vts_dismissed_booking_alerts_v1';
const SOUND_STORAGE_KEY = 'vts_alert_sound_enabled';
const BANNER_DISMISSED_KEY = 'vts_alert_banner_dismissed';

const BookingNotificationContext = createContext<BookingNotificationContextValue | null>(null);

function getBrowserPermission(): BrowserNotificationState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

function loadIdSet(storageKey: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((item): item is string => typeof item === 'string').slice(-200));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set();
}

function saveIdSet(storageKey: string, ids: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(Array.from(ids).slice(-200)));
  } catch {
    // Ignore storage errors
  }
}

function loadSoundPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    return raw === 'false' ? false : true;
  } catch {
    return true;
  }
}

async function closeSystemNotification(bookingId: string): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration('/')) ??
      (await navigator.serviceWorker.getRegistration());
    if (!reg || typeof reg.getNotifications !== 'function') return;
    const tag = `vts-booking-${bookingId}`;
    const existing = await reg.getNotifications({ tag });
    existing.forEach((n) => n.close());
  } catch {
    // Ignore unsupported getNotifications environments
  }
}

async function dispatchSystemNotification(
  title: string,
  options: {
    body: string;
    tag: string;
    url: string;
    onDesktopClick?: () => void;
  }
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;

  const swOptions: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: options.body,
    tag: options.tag,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    vibrate: [200, 100, 200],
    renotify: true,
    requireInteraction: true,
    data: { url: options.url },
  };

  if ('serviceWorker' in navigator) {
    try {
      const reg =
        (await navigator.serviceWorker.getRegistration('/')) ??
        (await navigator.serviceWorker.getRegistration()) ??
        (await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 1500)),
        ]));
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, swOptions);
        return true;
      }
    } catch {
      // Fall through to window.Notification fallback for desktop browsers without SW
    }
  }

  try {
    const notif = new Notification(title, {
      body: options.body,
      tag: options.tag,
      icon: '/pwa-192x192.png',
    });
    notif.onclick = () => {
      window.focus();
      options.onDesktopClick?.();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function BookingNotificationProvider({ children }: { children: ReactNode }) {
  const { user, authLoading } = useAuth();
  const { lang, t, translateServiceName } = useLanguage();
  const navigate = useNavigate();

  const [activeBookings, setActiveBookings] = useState<BookingDoc[]>([]);
  const [seenIds, setSeenIds] = useState<Set<string>>(() => loadIdSet(SEEN_STORAGE_KEY));
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    loadIdSet(DISMISSED_STORAGE_KEY)
  );
  const [activeToasts, setActiveToasts] = useState<BookingDoc[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(loadSoundPref);
  const [permission, setPermission] = useState<BrowserNotificationState>(getBrowserPermission);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(BANNER_DISMISSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const audioCtxRef = useRef<AudioContext | null>(null);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const prevActiveIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  const latestRef = useRef({
    lang,
    t,
    translateServiceName,
    soundEnabled,
    permission,
    userRole: user?.role ?? null,
  });
  latestRef.current = {
    lang,
    t,
    translateServiceName,
    soundEnabled,
    permission,
    userRole: user?.role ?? null,
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unlockAudio = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === 'suspended') {
          void audioCtxRef.current.resume().catch(() => undefined);
        }
      } catch {
        // Ignore blocked audio context
      }
    };

    window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
    window.addEventListener('touchstart', unlockAudio, { once: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { once: true, passive: true });

    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('touchstart', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncPermission = () => setPermission(getBrowserPermission());
    window.addEventListener('focus', syncPermission);
    document.addEventListener('visibilitychange', syncPermission);
    return () => {
      window.removeEventListener('focus', syncPermission);
      document.removeEventListener('visibilitychange', syncPermission);
    };
  }, []);

  const playNotificationChime = useCallback(() => {
    if (typeof window === 'undefined') return;

    const triggerChime = async () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;

        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        const now = ctx.currentTime + 0.01;
        const notes = [880, 1108.73, 1318.51];
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.11);
          gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
          gain.gain.exponentialRampToValueAtTime(0.2, now + idx * 0.11 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.34);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.11);
          osc.stop(now + idx * 0.11 + 0.36);
        });
      } catch {
        // Audio playback blocked before user gesture
      }
    };

    void triggerChime();

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([180, 90, 180]);
      }
    } catch {
      // Vibration unsupported
    }
  }, []);

  const showBrowserNotification = useCallback(
    (booking: BookingDoc) => {
      const cur = latestRef.current;
      const svc = cur.translateServiceName(booking.serviceName);
      const dateStr = formatDateIN(booking.bookingDate, cur.lang);
      const title = `${cur.t.notifications.newBookingTitle} (${booking.bookingCode})`;
      const body = `${booking.customerName} · ${booking.customerVillage}\n${svc} · ${dateStr} · ${booking.customerMobile}`;
      const dest = cur.userRole === 'owner' ? '/owner-dashboard' : '/driver-dashboard';

      void dispatchSystemNotification(title, {
        body,
        tag: `vts-booking-${booking._id}`,
        url: dest,
        onDesktopClick: () => navigate(dest),
      });
    },
    [navigate]
  );

  const sendTestAlert = useCallback(async () => {
    playNotificationChime();
    const cur = latestRef.current;
    const dest = cur.userRole === 'owner' ? '/owner-dashboard' : '/driver-dashboard';
    await dispatchSystemNotification(cur.t.notifications.newBookingTitle, {
      body: `${cur.t.brand} — ${cur.t.notifications.alertsEnabled}`,
      tag: 'vts-test-alert',
      url: dest,
      onDesktopClick: () => navigate(dest),
    });
  }, [navigate, playNotificationChime]);

  const uid = user?.id ?? null;
  const userRole = user?.role ?? null;

  useEffect(() => {
    if (authLoading || !uid || (userRole !== 'owner' && userRole !== 'driver')) {
      setActiveBookings([]);
      setActiveToasts([]);
      knownIdsRef.current = new Set();
      prevActiveIdsRef.current = new Set();
      initializedRef.current = false;
      return;
    }

    initializedRef.current = false;
    knownIdsRef.current = new Set();
    prevActiveIdsRef.current = new Set();

    const unsub = subscribePendingBookingAlerts(
      (items) => {
        const currentIds = new Set(items.map((b) => b._id));
        setActiveBookings(items);

        // Automatically remove toasts, phone notifications, and stored IDs for completed/cancelled/deleted jobs
        if (initializedRef.current) {
          const removedIds: string[] = [];
          prevActiveIdsRef.current.forEach((oldId) => {
            if (!currentIds.has(oldId)) {
              removedIds.push(oldId);
            }
          });

          if (removedIds.length > 0) {
            const removedSet = new Set(removedIds);
            setActiveToasts((prev) => prev.filter((toast) => !removedSet.has(toast._id)));
            removedIds.forEach((id) => {
              void closeSystemNotification(id);
            });
            setSeenIds((prev) => {
              let changed = false;
              const next = new Set(prev);
              removedIds.forEach((id) => {
                if (next.delete(id)) changed = true;
              });
              if (changed) saveIdSet(SEEN_STORAGE_KEY, next);
              return changed ? next : prev;
            });
            setDismissedIds((prev) => {
              let changed = false;
              const next = new Set(prev);
              removedIds.forEach((id) => {
                if (next.delete(id)) changed = true;
              });
              if (changed) saveIdSet(DISMISSED_STORAGE_KEY, next);
              return changed ? next : prev;
            });
          }
        } else {
          // Prune stale IDs from localStorage for bookings already completed before page opened
          setSeenIds((prev) => {
            let changed = false;
            const next = new Set<string>();
            prev.forEach((id) => {
              if (currentIds.has(id)) {
                next.add(id);
              } else {
                changed = true;
              }
            });
            if (changed) saveIdSet(SEEN_STORAGE_KEY, next);
            return changed ? next : prev;
          });
          setDismissedIds((prev) => {
            let changed = false;
            const next = new Set<string>();
            prev.forEach((id) => {
              if (currentIds.has(id)) {
                next.add(id);
              } else {
                changed = true;
              }
            });
            if (changed) saveIdSet(DISMISSED_STORAGE_KEY, next);
            return changed ? next : prev;
          });
        }

        prevActiveIdsRef.current = currentIds;

        if (!initializedRef.current) {
          knownIdsRef.current = new Set(items.map((b) => b._id));
          initializedRef.current = true;
          return;
        }

        // Only trigger live chime / phone popup for newly arriving Pending customer bookings
        const newlyArrived = items.filter(
          (b) => b.status === 'Pending' && !knownIdsRef.current.has(b._id)
        );
        for (const b of items) {
          knownIdsRef.current.add(b._id);
        }

        if (newlyArrived.length > 0) {
          setActiveToasts((prev) => {
            const existingIds = new Set(prev.map((x) => x._id));
            const additions = newlyArrived.filter((b) => !existingIds.has(b._id));
            return [...additions, ...prev].slice(0, 4);
          });

          if (latestRef.current.soundEnabled) {
            playNotificationChime();
          }

          for (const b of newlyArrived.slice(0, 3)) {
            showBrowserNotification(b);
          }
        }
      },
      () => {
        // Silent fallback so alert listener never crashes dashboards
      }
    );

    return () => {
      unsub();
    };
  }, [authLoading, uid, userRole, playNotificationChime, showBrowserNotification]);

  const requestBrowserPermission = useCallback(async (): Promise<BrowserNotificationState> => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      setPermission('unsupported');
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === 'granted') {
        setBannerDismissed(true);
        await sendTestAlert();
      }
      return result;
    } catch {
      const current = getBrowserPermission();
      setPermission(current);
      return current;
    }
  }, [sendTestAlert]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SOUND_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      if (next) {
        playNotificationChime();
      }
      return next;
    });
  }, [playNotificationChime]);

  const visibleBookings = useMemo(
    () => activeBookings.filter((b) => !dismissedIds.has(b._id)),
    [activeBookings, dismissedIds]
  );

  const markSeen = useCallback((bookingId: string) => {
    setSeenIds((prev) => {
      if (prev.has(bookingId)) return prev;
      const next = new Set(prev);
      next.add(bookingId);
      saveIdSet(SEEN_STORAGE_KEY, next);
      return next;
    });
    setActiveToasts((prev) => prev.filter((b) => b._id !== bookingId));
  }, []);

  const markAllSeen = useCallback(() => {
    setSeenIds((prev) => {
      const next = new Set(prev);
      for (const b of visibleBookings) {
        next.add(b._id);
      }
      saveIdSet(SEEN_STORAGE_KEY, next);
      return next;
    });
    setActiveToasts([]);
  }, [visibleBookings]);

  const dismissNotification = useCallback((bookingId: string) => {
    setSeenIds((prev) => {
      if (prev.has(bookingId)) return prev;
      const next = new Set(prev);
      next.add(bookingId);
      saveIdSet(SEEN_STORAGE_KEY, next);
      return next;
    });
    setDismissedIds((prev) => {
      if (prev.has(bookingId)) return prev;
      const next = new Set(prev);
      next.add(bookingId);
      saveIdSet(DISMISSED_STORAGE_KEY, next);
      return next;
    });
    setActiveToasts((prev) => prev.filter((b) => b._id !== bookingId));
    void closeSystemNotification(bookingId);
  }, []);

  const dismissReadNotifications = useCallback(() => {
    const readIds = visibleBookings.filter((b) => seenIds.has(b._id)).map((b) => b._id);
    if (readIds.length === 0) return;
    setDismissedIds((prev) => {
      const next = new Set(prev);
      readIds.forEach((id) => next.add(id));
      saveIdSet(DISMISSED_STORAGE_KEY, next);
      return next;
    });
    const readSet = new Set(readIds);
    setActiveToasts((prev) => prev.filter((b) => !readSet.has(b._id)));
    readIds.forEach((id) => {
      void closeSystemNotification(id);
    });
  }, [visibleBookings, seenIds]);

  const dismissToast = useCallback((bookingId: string) => {
    setActiveToasts((prev) => prev.filter((b) => b._id !== bookingId));
  }, []);

  const dismissEnableBanner = useCallback(() => {
    setBannerDismissed(true);
    try {
      window.sessionStorage.setItem(BANNER_DISMISSED_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const unreadIds = useMemo(() => {
    const set = new Set<string>();
    for (const b of visibleBookings) {
      if (!seenIds.has(b._id)) {
        set.add(b._id);
      }
    }
    return set;
  }, [visibleBookings, seenIds]);

  const readCount = useMemo(
    () => visibleBookings.filter((b) => seenIds.has(b._id)).length,
    [visibleBookings, seenIds]
  );

  const value = useMemo<BookingNotificationContextValue>(
    () => ({
      pendingBookings: visibleBookings,
      unreadIds,
      unreadCount: unreadIds.size,
      readCount,
      activeToasts,
      soundEnabled,
      permission,
      bannerDismissed,
      requestBrowserPermission,
      toggleSound,
      playNotificationChime,
      sendTestAlert,
      markSeen,
      markAllSeen,
      dismissNotification,
      dismissReadNotifications,
      dismissToast,
      dismissEnableBanner,
    }),
    [
      visibleBookings,
      unreadIds,
      readCount,
      activeToasts,
      soundEnabled,
      permission,
      bannerDismissed,
      requestBrowserPermission,
      toggleSound,
      playNotificationChime,
      sendTestAlert,
      markSeen,
      markAllSeen,
      dismissNotification,
      dismissReadNotifications,
      dismissToast,
      dismissEnableBanner,
    ]
  );

  return (
    <BookingNotificationContext.Provider value={value}>
      {children}
    </BookingNotificationContext.Provider>
  );
}

export function useBookingNotifications(): BookingNotificationContextValue {
  const ctx = useContext(BookingNotificationContext);
  if (!ctx) {
    throw new Error('useBookingNotifications must be used inside BookingNotificationProvider');
  }
  return ctx;
}
