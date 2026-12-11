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
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider, OWNER_EMAIL } from '../firebase.ts';
import { ensureOwnerCatalogSeeded, fetchDriverProfile } from '../services/tractorDb.ts';

export type UserRole = 'owner' | 'driver';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  mobile?: string;
  role: UserRole;
}

interface AuthContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  authError: string;
  authErrorCode: string;
  clearAuthError: () => void;
  signInWithGoogle: (preferredPortal?: UserRole) => Promise<AuthUser | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function extractUserEmail(fbUser: FirebaseUser): string {
  const direct = (fbUser.email ?? '').trim().toLowerCase();
  if (direct) return direct;
  const fromProvider = fbUser.providerData?.find((p) => p?.email)?.email ?? '';
  return fromProvider.trim().toLowerCase();
}

function formatFirebaseAuthError(err: unknown): { code: string; message: string } {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');

  if (code === 'auth/popup-blocked') {
    return {
      code,
      message:
        'Your browser blocked the Google Sign-In popup. Please allow popups for this site or click "Open in New Tab" below and sign in there.',
    };
  }
  if (code === 'auth/popup-closed-by-user') {
    return {
      code,
      message:
        'The Google Sign-In window closed before sign-in finished. If you are inside an embedded preview, click "Open in New Tab" below and sign in there.',
    };
  }
  if (code === 'auth/cancelled-popup-request') {
    return {
      code,
      message: 'Sign-in was interrupted by another sign-in request. Please click the button once and complete sign-in.',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return {
      code,
      message: `Google Sign-In is not enabled for "${host}". Please open the app using its official link or add this domain in Firebase Authentication Authorized Domains.`,
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      message: 'Network error while connecting to Google Sign-In. Please check your internet connection and try again.',
    };
  }
  if (code === 'auth/web-storage-unsupported' || code === 'auth/operation-not-supported-in-this-environment') {
    return {
      code,
      message:
        'This browser window blocks sign-in storage. Click "Open in New Tab" below to sign in from a regular browser tab.',
    };
  }
  return {
    code: code || 'auth/error',
    message: rawMessage || 'Unable to sign in with Google right now. Please try again.',
  };
}

async function resolveStaffUser(fbUser: FirebaseUser): Promise<{
  staff: AuthUser | null;
  attemptedEmail: string;
}> {
  const email = extractUserEmail(fbUser);
  if (!email) {
    return { staff: null, attemptedEmail: '' };
  }

  if (email === OWNER_EMAIL) {
    return {
      attemptedEmail: email,
      staff: {
        id: fbUser.uid,
        name: fbUser.displayName || 'Vijay Tractor Service Owner',
        email,
        role: 'owner',
      },
    };
  }

  const driverProfile = await fetchDriverProfile();
  if (
    driverProfile &&
    driverProfile.isActive &&
    driverProfile.email.trim().toLowerCase() === email
  ) {
    return {
      attemptedEmail: email,
      staff: {
        id: fbUser.uid,
        name: driverProfile.name || fbUser.displayName || 'Tractor Driver',
        email,
        mobile: driverProfile.mobile,
        role: 'driver',
      },
    };
  }

  return { staff: null, attemptedEmail: email };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [authErrorCode, setAuthErrorCode] = useState('');
  const signingInRef = useRef(false);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;

      // Avoid racing with an active signInWithGoogle() call
      if (signingInRef.current) {
        return;
      }

      if (!fbUser) {
        setUser(null);
        setAuthLoading(false);
        return;
      }

      try {
        const { staff, attemptedEmail } = await resolveStaffUser(fbUser);
        if (!active) return;
        if (!staff) {
          setUser(null);
          setAuthErrorCode('auth/not-authorized');
          setAuthError(
            attemptedEmail
              ? `Signed in as ${attemptedEmail}, which is not authorized yet. Sign in with the Owner Google account (${OWNER_EMAIL}), or ask the Owner to add ${attemptedEmail} in Owner Dashboard → Driver Account.`
              : `This Google account is not authorized as Owner or Driver. Sign in with ${OWNER_EMAIL} or ask the Owner to authorize your email.`
          );
          await signOut(auth).catch(() => {});
        } else {
          setAuthError('');
          setAuthErrorCode('');
          setUser(staff);
          if (staff.role === 'owner') {
            void ensureOwnerCatalogSeeded().catch(() => {});
          }
        }
      } catch (err) {
        if (!active) return;
        const formatted = formatFirebaseAuthError(err);
        setUser(null);
        setAuthErrorCode(formatted.code);
        setAuthError(formatted.message);
      } finally {
        if (active) setAuthLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(
    async (preferredPortal?: UserRole): Promise<AuthUser | null> => {
      setAuthError('');
      setAuthErrorCode('');
      signingInRef.current = true;
      try {
        const result = await signInWithPopup(auth, googleProvider);
        const { staff, attemptedEmail } = await resolveStaffUser(result.user);

        if (!staff) {
          await signOut(auth).catch(() => {});
          const emailLabel = attemptedEmail || 'this Google account';
          const msg =
            preferredPortal === 'driver'
              ? `${emailLabel} is not registered as the active Driver yet. Sign in as Owner (${OWNER_EMAIL}) first and add ${emailLabel} under Owner Dashboard → Driver Account.`
              : `${emailLabel} is not authorized as Owner or Driver. Please choose ${OWNER_EMAIL} for Owner Login, or add ${emailLabel} under Owner Dashboard → Driver Account.`;
          setAuthErrorCode('auth/not-authorized');
          setAuthError(msg);
          setUser(null);
          return null;
        }

        setAuthError('');
        setAuthErrorCode('');
        setUser(staff);
        setAuthLoading(false);

        if (staff.role === 'owner') {
          // Seed default services & tractor settings in background so dashboard opens immediately
          void ensureOwnerCatalogSeeded().catch(() => {});
        }
        return staff;
      } catch (err) {
        const formatted = formatFirebaseAuthError(err);
        setAuthErrorCode(formatted.code);
        setAuthError(formatted.message);
        return null;
      } finally {
        signingInRef.current = false;
      }
    },
    []
  );

  const logout = useCallback(async () => {
    setAuthError('');
    setAuthErrorCode('');
    setUser(null);
    await signOut(auth).catch(() => {});
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError('');
    setAuthErrorCode('');
  }, []);

  const value = useMemo(
    () => ({
      user,
      authLoading,
      authError,
      authErrorCode,
      clearAuthError,
      signInWithGoogle,
      logout,
    }),
    [user, authLoading, authError, authErrorCode, clearAuthError, signInWithGoogle, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
