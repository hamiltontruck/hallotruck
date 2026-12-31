import "./driver-portal-login.css";
import { getMyDriverWorkspace } from "../services/partner-driver.service";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../services/supabase.client";
import { useLanguage } from "../i18n/LanguageProvider";
import {
  requestPasswordResetEmail,
  type PasswordResetRequester,
} from "../services/password-recovery.service";
import { passwordRecoveryCopy } from "../i18n/passwordRecoveryCopy";
import {
  requireValidEmail,
  requireValidEthiopianPhone,
} from "../domain/contact-validation";
import { isValidNewRolePassword, ROLE_PIN_ERROR } from "../domain/password-recovery";

export function Login({
  passwordResetRequester = requestPasswordResetEmail,
  initialResetMode = false,
}: {
  passwordResetRequester?: PasswordResetRequester;
  initialResetMode?: boolean;
} = {}) {
  const navigate = useNavigate();
  const { language, selectedLanguage, setLanguage, t } = useLanguage();
  const resetCopy = passwordRecoveryCopy[language];
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [resetMode, setResetMode] = useState(initialResetMode);
  const signingIn = !resetMode && mode === "login";
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function routeDriver(userId: string) {
    const { data, error: profileError } = await supabase
      .from("profiles")
      .select("role,driver_status")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) throw profileError;
    if (data?.role !== "driver") {
      await supabase.auth.signOut();
      throw new Error(t("driver.error.access"));
    }

    const workspace = await getMyDriverWorkspace();
    navigate(workspace.kind === "partner" ? "/partner/driver" : data.driver_status === "approved" ? "/driver/jobs" : "/driver/documents", { replace: true });
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) void routeDriver(data.session.user.id).catch(() => undefined);
    });
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const normalizedEmail = requireValidEmail(email);

      if (resetMode) {
        await passwordResetRequester(normalizedEmail);
        setMessage(resetCopy.sent);
        return;
      }

      if (mode === "signup") {
        if (!fullName.trim()) throw new Error(t("driver.error.namePhone"));
        if (!isValidNewRolePassword(password)) throw new Error(ROLE_PIN_ERROR);
        const normalizedPhone = requireValidEthiopianPhone(phone);

        const { data, error: signupError } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              phone: normalizedPhone,
              role: "driver",
            },
          },
        });

        if (signupError) {
          if (signupError.message.toLowerCase().includes("already registered")) {
            setMode("login");
            setMessage("This driver account already exists. Sign in with the same email and password to continue to document onboarding.");
            return;
          }
          throw signupError;
        }

        if (data.session) {
          await routeDriver(data.session.user.id);
        } else {
          setMode("login");
          setMessage("Account created. Confirm your email if requested, then sign in to complete the required driver documents.");
        }
      } else {
        const { data: loginData, error: loginError } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (loginError) throw loginError;
        await routeDriver(loginData.user.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("driver.error.auth"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="driver-portal-login">
      <div className="driver-portal-login__page">
        <header className="driver-portal-login__hero">
          <img className="driver-portal-login__scenery" src="./vehicles/driver-portal-highland-road.png" alt="" width={2172} height={724} />
          <div className="driver-portal-login__language" role="group" aria-label="Language">
            {([["en", "EN", "English"], ["om", "OR", "Afaan Oromoo"], ["am", "አማ", "አማርኛ"], ["so", "SO", "Soomaali"], ["ti", "ትግ", "ትግርኛ"]] as const).map(([value, label, name]) => (
              <button key={value} type="button" lang={value} aria-label={name} aria-pressed={selectedLanguage === value} onClick={() => setLanguage(value)}>{label}</button>
            ))}
          </div>
          <div className="driver-portal-login__brand">
            <strong>HALLO</strong>
            <span>Logistics</span>
          </div>
          <p className="driver-portal-login__badge">{language === "om" ? "Poortaalii Konkolaachisaa" : language === "am" ? "የአሽከርካሪ ፖርታል" : "Driver Portal"}</p>
        </header>
        <section className="driver-portal-login__card" aria-labelledby="driver-portal-heading">
        <h1 id="driver-portal-heading">
          {resetMode ? resetCopy.driverTitle : mode === "login" ? (selectedLanguage === "en" ? "Welcome, Driver" : t("driver.login.title")) : t("driver.signup.title")}
        </h1>

        <p className="driver-portal-login__description">
          {resetMode ? resetCopy.driverDescription : mode === "login" ? (selectedLanguage === "en" ? "Sign in to your HALLO Driver account" : t("driver.login.desc")) : "Create your driver account. Verification documents are required before Jobs, Trip and Earnings are unlocked."}
        </p>

        {error && <div className="border border-route/50 bg-route/5 text-route px-4 py-3 text-sm mb-5">{error}</div>}
        {message && <div className="border border-amber bg-amber/10 text-asphalt px-4 py-3 text-sm mb-5">{message}</div>}

        <form onSubmit={handleSubmit} className={signingIn ? "driver-portal-login__form" : "space-y-4"}>
          {!resetMode && mode === "signup" && (
            <>
              <label className="block">
                <span className="font-body text-sm text-asphalt">{t("common.fullName")}</span>
                <input value={fullName} onChange={(event) => setFullName(event.target.value)} className="mt-1 w-full border border-line px-4 py-3 font-body outline-none focus:border-route" autoComplete="name" maxLength={120} required />
              </label>
              <label className="block">
                <span className="font-body text-sm text-asphalt">{t("common.phone")}</span>
                <input type="tel" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1 w-full border border-line px-4 py-3 font-body outline-none focus:border-route" placeholder="09xxxxxxxx" autoComplete="tel" maxLength={17} required />
              </label>
            </>
          )}

          <label className="block">
            <span className={signingIn ? "sr-only" : "font-body text-sm text-asphalt"}>{resetMode ? resetCopy.email : t("common.email")}</span>
            <span className={signingIn ? "driver-portal-login__field" : "block"}>
              {signingIn && <span className="driver-portal-login__field-icon" aria-hidden="true">✉</span>}
              <input type="email" placeholder={signingIn ? (selectedLanguage === "en" ? "Email address" : t("common.email")) : undefined} value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 w-full border border-line px-4 py-3 font-body outline-none focus:border-route" autoComplete="email" maxLength={254} required />
            </span>
          </label>

          {!resetMode && <label className="block">
            <span className={signingIn ? "sr-only" : "font-body text-sm text-asphalt"}>{t("common.password")}</span>
            <div className={signingIn ? "driver-portal-login__password driver-portal-login__field" : "driver-portal-login__password"}>
            {signingIn && <span className="driver-portal-login__field-icon" aria-hidden="true">🔒</span>}
            <input placeholder={signingIn ? (selectedLanguage === "en" ? "Password / PIN" : t("common.password")) : undefined} type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full border border-line px-4 py-3 font-body outline-none focus:border-route" inputMode={mode === "signup" ? "numeric" : undefined} pattern={mode === "signup" ? "[0-9]{6}" : undefined} minLength={mode === "signup" ? 6 : undefined} maxLength={mode === "signup" ? 6 : undefined} autoComplete={mode === "login" ? "current-password" : "new-password"} required />
              <button type="button" aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
                {language === "om" ? (showPassword ? "Dhoksi" : "Agarsiisi") : language === "am" ? (showPassword ? "ደብቅ" : "አሳይ") : (showPassword ? "Hide" : "Show")}
              </button>
            </div>
          </label>}

          {!resetMode && mode === "login" && <button type="button" onClick={() => { setResetMode(true); setShowPassword(false); setError(null); setMessage(null); }} className="driver-portal-login__forgot">{resetCopy.forgot}</button>}
          <button type="submit" disabled={busy} className="driver-portal-login__submit">
            {busy ? t("common.wait") : resetMode ? resetCopy.send : mode === "login" ? t("driver.login.submit") : "Create account & continue to documents"}
          </button>
        </form>

        {resetMode ? (
          <button type="button" onClick={() => { setResetMode(false); setError(null); setMessage(null); }} className="w-full mt-5 font-body text-sm font-semibold text-route underline">{resetCopy.backDriver}</button>
        ) : (
          <>
            <button type="button" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setResetMode(false); setShowPassword(false); setError(null); setMessage(null); }} className="driver-portal-login__secondary">
              {mode === "login" ? t("driver.login.switchSignup") : t("driver.login.switchLogin")}
            </button>
          </>
        )}
        </section>
      </div>
    </main>
  );
}
