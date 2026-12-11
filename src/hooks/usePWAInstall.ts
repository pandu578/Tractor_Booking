import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    __vtsDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

let capturedDeferredPrompt: BeforeInstallPromptEvent | null =
  typeof window !== 'undefined' ? (window.__vtsDeferredInstallPrompt ?? null) : null;
const promptListeners = new Set<(event: BeforeInstallPromptEvent | null) => void>();

function setCapturedPrompt(event: BeforeInstallPromptEvent | null) {
  capturedDeferredPrompt = event;
  if (typeof window !== 'undefined') {
    window.__vtsDeferredInstallPrompt = event;
  }
  promptListeners.forEach((listener) => listener(event));
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    setCapturedPrompt(e as BeforeInstallPromptEvent);
  });

  window.addEventListener('appinstalled', () => {
    setCapturedPrompt(null);
  });
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaMatch = window.matchMedia?.('(display-mode: standalone)')?.matches ?? false;
  const iosStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return mediaMatch || iosStandalone;
}

function detectIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIPhoneIPadIPod = /iPad|iPhone|iPod/.test(ua);
  const isIPadOS = window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  return (isIPhoneIPadIPod || isIPadOS) && !('MSStream' in window);
}

function detectAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  return /Android/i.test(window.navigator.userAgent);
}

function detectInAppBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|Snapchat|; wv\)|WebView/i.test(ua);
}

function detectInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getAndroidChromeIntentUrl(): string | null {
  if (typeof window === 'undefined') return null;
  if (!detectAndroid()) return null;
  const { host, pathname, search, hash } = window.location;
  if (!host) return null;
  return `intent://${host}${pathname}${search}${hash}#Intent;scheme=https;package=com.android.chrome;end`;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => capturedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(detectStandalone);
  const [isIOS] = useState<boolean>(detectIOS);
  const [isAndroid] = useState<boolean>(detectAndroid);
  const [isInAppBrowser] = useState<boolean>(detectInAppBrowser);
  const [isInIframe] = useState<boolean>(detectInIframe);

  useEffect(() => {
    if (detectStandalone()) {
      setIsInstalled(true);
      return;
    }

    const handlePromptUpdate = (evt: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(evt);
    };

    promptListeners.add(handlePromptUpdate);
    if (capturedDeferredPrompt) {
      setDeferredPrompt(capturedDeferredPrompt);
    }

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setCapturedPrompt(null);
    };

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        setCapturedPrompt(null);
      }
    };

    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery?.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      promptListeners.delete(handlePromptUpdate);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery?.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  const promptInstall = async (): Promise<boolean> => {
    const activePrompt = deferredPrompt ?? capturedDeferredPrompt;
    if (!activePrompt) return false;
    await activePrompt.prompt();
    const { outcome } = await activePrompt.userChoice;
    setCapturedPrompt(null);
    return outcome === 'accepted';
  };

  return {
    canInstall: !isInstalled && Boolean(deferredPrompt),
    isIOS: !isInstalled && isIOS,
    isAndroid,
    isInAppBrowser,
    isInIframe,
    isInstalled,
    promptInstall,
  };
}
