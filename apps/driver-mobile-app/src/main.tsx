import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Session } from "@supabase/supabase-js";
import { driverIdleSessionKey, startDriverIdleSession } from "./driver-idle-session";
import { DriverBiometricGate } from "./DriverBiometricLock";
import { Splash } from "./auth/Splash";
import { DriverAccess } from "./onboarding";
import { supabase } from "./supabase";
import { DriverWorkspace } from "./App";
import "./tailwind.css";
import "./driver-v4.css";
import "./styles.css";
import "./auth.css";
import "./auth-brand.css";
import "./auth-language-compact.css";
import "./onboarding.css";
import "./auth/driver-auth.css";
import "./driver-android-responsive.css";

function syncAndroidViewport() {
  const viewport = window.visualViewport;
  const height = Math.round(viewport?.height ?? window.innerHeight);
  document.documentElement.style.setProperty("--driver-app-height", `${height}px`);
}

syncAndroidViewport();
window.addEventListener("resize", syncAndroidViewport, { passive: true });
window.addEventListener("orientationchange", syncAndroidViewport, { passive: true });
window.visualViewport?.addEventListener("resize", syncAndroidViewport, { passive: true });
window.visualViewport?.addEventListener("scroll", syncAndroidViewport, { passive: true });

function Root() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [welcome, setWelcome] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setWelcome(false), 2500);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) { setSession(data.session); if (data.session) setWelcome(false); setLoading(false); }
    }).catch(() => { if (active) setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (active) { setSession(next); if (next) setWelcome(false); }
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  const idleKey = session ? driverIdleSessionKey(session) : null;
  useEffect(() => {
    if (!idleKey) return;
    return startDriverIdleSession({
      key: idleKey,
      storage: { getItem: key => window.localStorage.getItem(key), setItem: (key, value) => window.localStorage.setItem(key, value) },
      window,
      document,
      onExpire: () => {
        setLoading(true);
        setSession(null);
        setWelcome(false);
        void supabase.auth.signOut({ scope: "local" }).catch(() => undefined).finally(() => setLoading(false));
      },
    });
  }, [idleKey]);
  if (loading) return <Splash />;
  if (!session && welcome) return <Splash onContinue={() => setWelcome(false)} />;
  return <DriverBiometricGate userId={session?.user.id ?? null}>
    {session && <DriverAccess session={session}><DriverWorkspace userId={session.user.id} key={session.user.id} /></DriverAccess>}
  </DriverBiometricGate>;
}
createRoot(document.getElementById("root")!).render(<StrictMode><Root/></StrictMode>);
