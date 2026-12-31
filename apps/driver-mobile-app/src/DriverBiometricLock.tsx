import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import { Login } from './auth';

import { biometricCopy, biometricLock, hasNativeBiometricLock, type BiometricLockStatus } from './native/biometric-lock';
import './driver-biometric-lock.css';

const LockContext = createContext<{ status: BiometricLockStatus | null; busy: boolean; error: string; change: (enabled: boolean, language: string) => void } | null>(null);

export function DriverBiometricGate({ userId, children }: { userId: string | null; children: ReactNode }) {
  const native = hasNativeBiometricLock();
  const [statusUserId, setStatusUserId] = useState(userId);
  const [storedStatus, setStoredStatus] = useState<{ userId: string; value: BiometricLockStatus | null } | null>(null);
  const status = storedStatus?.userId === userId ? storedStatus.value : null;
  function setStatus(value: BiometricLockStatus | null | ((previous: BiometricLockStatus | null) => BiometricLockStatus | null)) {
    if (!userId) return;
    setStoredStatus(previous => ({ userId, value: typeof value === 'function' ? value(previous?.userId === userId ? previous.value : null) : value }));
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (statusUserId !== userId) {
    setStatusUserId(userId);
    setStoredStatus(null);
    setError('');
  }
  const current = useRef(status);
  const epoch = useRef(0);
  const inFlight = useRef(false);
  const foreground = useRef(true);
  current.current = status;

  useEffect(() => {
    if (!native || !userId) return;
    let active = true;
    let remove: (() => void) | undefined;
    const read = async () => {
      const request = ++epoch.current;
      try {
        const value = await biometricLock.getStatus({ userId });
        if (active && request === epoch.current && foreground.current) { setStatus(value); setError(''); }
      } catch { if (active && request === epoch.current) { setStatus(null); setError('unavailable'); } }
    };
    void read();
    void import('@capacitor/app').then(async ({ App }) => {
      const listener = await App.addListener('appStateChange', ({ isActive }) => {
        foreground.current = isActive;
        if (!isActive) {
          ++epoch.current;
          if (!current.current || current.current.enabled) setStatus(value => value ? { ...value, locked: true } : null);
        } else if (!inFlight.current) {
          // Android resumes the Activity as the biometric prompt dismisses. Its result owns this update.
          void read();
        }
      });
      if (!active) await listener.remove(); else remove = () => { void listener.remove(); };
    }).catch(() => { if (active) { setStatus(null); setError('unavailable'); } });
    return () => { active = false; ++epoch.current; remove?.(); };
  }, [native, userId]);

  async function act(language: string, enabled?: boolean) {
    if (!userId || inFlight.current) return;
    const c = biometricCopy(language);
    inFlight.current = true; setBusy(true); setError('');
    const request = ++epoch.current;
    try {
      const options = { userId, title: c.unlock, cancel: c.cancel };
      const value = enabled === undefined ? await biometricLock.unlock(options) : await biometricLock.setEnabled({ ...options, enabled });
      if (request === epoch.current && foreground.current) setStatus(value);
    } catch { if (request === epoch.current) setError('unavailable'); }
    finally { inFlight.current = false; setBusy(false); }
  }

  async function prepareCredentials() {
    if (!userId) return;
    if (inFlight.current) throw new Error('Authentication is already in progress.');
    inFlight.current = true; setBusy(true); setError('');
    try {
      const { error: failed } = await supabase.auth.signOut({ scope: 'local' });
      if (failed) throw failed;
      await biometricLock.forgetAccount({ userId });
    } finally { inFlight.current = false; setBusy(false); }
  }

  const locked = native && Boolean(userId) && (!status || status.locked);
  // Delivery-proof dialogs render into document.body; mask them too while locked.
  useLayoutEffect(() => {
    if (!locked) return;
    document.body.setAttribute('data-driver-biometric-locked', '');
    const saved = new Map<HTMLElement, { inert: boolean; aria: string | null }>();
    const mask = () => {
      for (const element of Array.from(document.body.children)) {
        if (!(element instanceof HTMLElement) || element.id === 'root' || saved.has(element)) continue;
        saved.set(element, { inert: element.inert, aria: element.getAttribute('aria-hidden') });
        element.inert = true; element.setAttribute('aria-hidden', 'true');
      }
    };
    mask();
    const observer = new MutationObserver(mask); observer.observe(document.body, { childList: true });
    return () => {
      observer.disconnect(); document.body.removeAttribute('data-driver-biometric-locked');
      for (const [element, previous] of saved) {
        element.inert = previous.inert;
        if (previous.aria === null) element.removeAttribute('aria-hidden'); else element.setAttribute('aria-hidden', previous.aria);
      }
    };
  }, [locked]);
  return <LockContext.Provider value={native && userId ? { status, busy, error, change: (enabled, language) => { void act(language, enabled); } } : null}>
    {userId && <div className="driver-biometric-content" inert={locked} aria-hidden={locked} style={locked ? { visibility: 'hidden' } : undefined}>{children}</div>}
    {(!userId || locked) && <div className={locked ? 'driver-biometric-screen' : undefined}>
      <Login fingerprint={locked ? {
        busy, checking: !status && !error, failed: Boolean(error),
        unlock: language => { void act(language); }, prepareCredentials,
      } : undefined} />
    </div>}
  </LockContext.Provider>;
}

export function DriverBiometricSetting({ language }: { language: string }) {
  const lock = useContext(LockContext);
  const c = biometricCopy(language);
  if (!lock?.status) return null;
  return <section className="driver-biometric-card driver-biometric-setting">
    <label><strong>{c.title}</strong><button type="button" role="switch" aria-checked={lock.status.enabled} aria-label={c.title}
      disabled={lock.busy || !lock.status.available} onClick={() => lock.change(!lock.status!.enabled, language)}>{lock.status.enabled ? c.on : c.off}</button></label>
    <p>{lock.status.available ? c.help : c.unavailable}</p>
    {lock.error && <p role="alert">{c.error}</p>}
  </section>;
}
