import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import { AuthBrand } from './auth/brand';

import { biometricCopy, biometricLock, hasNativeBiometricLock, type BiometricLockStatus } from './native/biometric-lock';
import './driver-biometric-lock.css';

const LockContext = createContext<{ status: BiometricLockStatus | null; busy: boolean; error: string; change: (enabled: boolean) => void } | null>(null);

export function DriverBiometricGate({ userId, language, children }: { userId: string; language: string; children: ReactNode }) {
  const native = hasNativeBiometricLock();
  const c = biometricCopy(language);
  const [storedStatus, setStoredStatus] = useState<{ userId: string; value: BiometricLockStatus | null } | null>(null);
  const status = storedStatus?.userId === userId ? storedStatus.value : null;
  function setStatus(value: BiometricLockStatus | null | ((previous: BiometricLockStatus | null) => BiometricLockStatus | null)) {
    setStoredStatus(previous => ({ userId, value: typeof value === 'function' ? value(previous?.userId === userId ? previous.value : null) : value }));
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = useRef(status);
  const epoch = useRef(0);
  const inFlight = useRef(false);
  const foreground = useRef(true);
  current.current = status;

  useEffect(() => {
    if (!native) return;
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

  async function act(enabled?: boolean) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    const request = ++epoch.current;
    try {
      const options = { userId, title: c.unlock, cancel: c.cancel };
      const value = enabled === undefined ? await biometricLock.unlock(options) : await biometricLock.setEnabled({ ...options, enabled });
      if (request === epoch.current && foreground.current) setStatus(value);
    } catch { if (request === epoch.current) setError('unavailable'); }
    finally { inFlight.current = false; setBusy(false); }
  }

  async function signOut() {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true);
    try {
      if (!supabase) throw new Error('Session unavailable');
      const { error: failed } = await supabase.auth.signOut({ scope: 'local' });
      if (failed) throw failed;
      await biometricLock.forgetAccount({ userId });
    } catch { setError('unavailable'); }
    finally { inFlight.current = false; setBusy(false); }
  }

  const locked = native && (!status || status.locked);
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
  if (!native) return <>{children}</>;
  return <LockContext.Provider value={{ status, busy, error, change: enabled => { void act(enabled); } }}>
    <div className="driver-biometric-content" inert={locked} aria-hidden={locked} style={locked ? { visibility: 'hidden' } : undefined}>{children}</div>
    {locked && <section className="driver-biometric-screen" role="dialog" aria-modal="true" aria-label={c.unlock}>
      <div className="driver-biometric-entry">
        <AuthBrand />
        {!status && !error && <p role="status">{c.checking}</p>}
        {error && <p role="alert">{c.error}</p>}
        <button type="button" className="driver-biometric-unlock" aria-busy={busy} disabled={busy || (!status && !error)} onClick={() => { void act(); }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M5 5a10 10 0 0 1 14 0"/>
            <path d="M3 13a9 9 0 0 1 18 0c0 2-.1 3.7-.4 5.5"/>
            <path d="M6 18c.3-1.7.5-3.4.5-5a5.5 5.5 0 0 1 11 0c0 2.4-.3 4.7-.8 7"/>
            <path d="M8 21c.7-2.6 1-5.2 1-8a3 3 0 0 1 6 0c0 3.3-.4 6.2-1.2 9"/>
            <path d="M12 13c0 3-.3 5.7-1 8"/>
          </svg>
          <span>{c.fingerprint}</span>
        </button>
        <button type="button" className="driver-biometric-signout" disabled={busy} onClick={() => { void signOut(); }}>{c.signOut}</button>
      </div>
    </section>}
  </LockContext.Provider>;
}

export function DriverBiometricSetting({ language }: { language: string }) {
  const lock = useContext(LockContext);
  const c = biometricCopy(language);
  if (!lock?.status) return null;
  return <section className="driver-biometric-card driver-biometric-setting">
    <label><strong>{c.title}</strong><button type="button" role="switch" aria-checked={lock.status.enabled} aria-label={c.title}
      disabled={lock.busy || !lock.status.available} onClick={() => lock.change(!lock.status!.enabled)}>{lock.status.enabled ? c.on : c.off}</button></label>
    <p>{lock.status.available ? c.help : c.unavailable}</p>
    {lock.error && <p role="alert">{c.error}</p>}
  </section>;
}
