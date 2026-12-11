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
  activeToasts: BookingDoc[];
  soundEnabled: boolean;
  permission: BrowserNotificationState;
  bannerDismissed: boolean;
  requestBrowserPermission: () => Promise<BrowserNotificationState>;
  toggleSound: () => void;
  playNotificationChime: () => void;
  markSeen: (bookingId: string) => void;
  markAllSeen: () => void;
  dismissToast: (bookingId: string) => void;
  dismissEnableBanner: () => void;
}

const SEEN_STORAGE_KEY = 'vts_seen_booking_alerts_v1';
const SOUND_STORAGE_KEY = 'vts_alert_sound_enabled';
const BANNER_DISMISSED_KEY = 'vts_alert_banner_dismissed';

const BookingNotificationContext = createContext<BookingNotificationContextValue | null>(null);

function getBrowserPermission(): BrowserNotificationState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

function loadSeenIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(SEEN_STORAGE_KEY);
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

function saveSeenIds(ids: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-200)));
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

export function BookingNotificationProvider({ children }: { children: ReactNode }) {
  const { user, authLoading } = useAuth();
  const { lang, t, translateServiceName } = useLanguage();
  const navigate = useNavigate();

  const [pendingBookings, setPendingBookings] = useState<BookingDoc[]>([]);
  const [seenIds, setSeenIds] = useState<Set<string>>(loadSeenIds);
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
  const initializedRef = useRef(false);

  // Refs for latest localized strings/prefs inside Firestore callback without restarting listener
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

  const playNotificationChime = useCallback(() => {
    if (typeof window === 'undefined') return;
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
        void ctx.resume();
      }

      const now = ctx.currentTime;
      const notes = [880, 1108.73, 1318.51]; // Warm A5-C#6-E6 chime
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.11);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.34);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.36);
      });
    } catch {
      // Audio playback blocked before user gesture
    }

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
      if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
      if (Notification.permission !== 'granted') return;

      const cur = latestRef.current;
      const svc = cur.translateServiceName(booking.serviceName);
      const dateStr = formatDateIN(booking.bookingDate, cur.lang);
      const title = `${cur.t.notifications.newBookingTitle} (${booking.bookingCode})`;
      const body = `${booking.customerName} · ${booking.customerVillage}\n${svc} · ${dateStr} · ${booking.customerMobile}`;

      try {
        const notif = new Notification(title, {
          body,
          tag: booking._id,
          icon: '/favicon.ico',
        });
        notif.onclick = () => {
          window.focus();
          const dest =
            cur.userRole === 'owner' ? '/owner-dashboard' : '/driver-dashboard';
          navigate(dest);
          notif.close();
        };
      } catch {
        // Fallback when Notification constructor isn't permitted in some mobile contexts
      }
    },
    [navigate]
  );

  const uid = user?.id ?? null;
  const userRole = user?.role ?? null;

  useEffect(() => {
    if (authLoading || !uid || (userRole !== 'owner' && userRole !== 'driver')) {
      setPendingBookings([]);
      setActiveToasts([]);
      knownIdsRef.current = new Set();
      initializedRef.current = false;
      return;
    }

    initializedRef.current = false;
    knownIdsRef.current = new Set();

    const unsub = subscribePendingBookingAlerts(
      (items) => {
        setPendingBookings(items);

        if (!initializedRef.current) {
          knownIdsRef.current = new Set(items.map((b) => b._id));
          initializedRef.current = true;
          return;
        }

        const newlyArrived = items.filter((b) => !knownIdsRef.current.has(b._id));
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
        playNotificationChime();
        setBannerDismissed(true);
      }
      return result;
    } catch {
      const current = getBrowserPermission();
      setPermission(current);
      return current;
    }
  }, [playNotificationChime]);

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

  const markSeen = useCallback((bookingId: string) => {
    setSeenIds((prev) => {
      if (prev.has(bookingId)) return prev;
      const next = new Set(prev);
      next.add(bookingId);
      saveSeenIds(next);
      return next;
    });
    setActiveToasts((prev) => prev.filter((b) => b._id !== bookingId));
  }, []);

  const markAllSeen = useCallback(() => {
    setSeenIds((prev) => {
      const next = new Set(prev);
      for (const b of pendingBookings) {
        next.add(b._id);
      }
      saveSeenIds(next);
      return next;
    });
    setActiveToasts([]);
  }, [pendingBookings]);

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
    for (const b of pendingBookings) {
      if (!seenIds.has(b._id)) {
        set.add(b._id);
      }
    }
    return set;
  }, [pendingBookings, seenIds]);

  const value = useMemo<BookingNotificationContextValue>(
    () => ({
      pendingBookings,
      unreadIds,
      unreadCount: unreadIds.size,
      activeToasts,
      soundEnabled,
      permission,
      bannerDismissed,
      requestBrowserPermission,
      toggleSound,
      playNotificationChime,
      markSeen,
      markAllSeen,
      dismissToast,
      dismissEnableBanner,
    }),
    [
      pendingBookings,
      unreadIds,
      activeToasts,
      soundEnabled,
      permission,
      bannerDismissed,
      requestBrowserPermission,
      toggleSound,
      playNotificationChime,
      markSeen,
      markAllSeen,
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
