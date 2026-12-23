import { isCustomerNative, openNativeGoogleSignIn } from '../native/customer-native';
import { nativeGoogleWasCancelled } from '../native/google-native-sign-in';
import { CustomerInformationLinks } from "../CustomerInformation";
import { customerIdleSessionKey, startCustomerIdleSession } from "./customer-idle-session";
import { Mail, LockKeyhole, Eye, EyeOff } from "lucide-react";
import wordmark from "./assets/wordmark.webp";
import splashImage from "./assets/splash.webp";
import skyline from "./assets/skyline.webp";
import googleMark from "./assets/google.svg";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import {
  classifyCustomerProfile,
  type CustomerProfileRow,
} from "./customer-access-policy";
import {
  customerSupabase,
  customerSupabaseConfigured,
} from "./customer-supabase";
import {
  isValidCustomerFullName,
  isValidSixDigitPin,
  normalizeEthiopianMobile,
  sanitizeCustomerFullName,
  sanitizeEthiopianPhoneInput,
} from "./customer-auth-validation";
import { beginCustomerGoogleSignIn } from "./google-sign-in";
import { captureAnalyticsEvent } from "../services/analytics";

export type CustomerIdentity = {
  userId: string;
  fullName: string;
};

type Language = "om" | "en" | "am";
type AuthState =
  | { kind: "booting" }
  | { kind: "configuration-error" }
  | { kind: "signed-out"; error: string | null; notice: string | null }
  | { kind: "allowed"; identity: CustomerIdentity }
  | { kind: "unsupported-role"; role: string | null }
  | { kind: "missing-profile"; session: Session }
  | { kind: "load-error"; message: string };

type CustomerAuthBoundaryProps = {
  children: (identity: CustomerIdentity) => ReactNode;
};

const LANGUAGE_KEY = "hallo-customer-language";

const COPY = {
  om: {
    customerOnly: "CUSTOMER QOFA",
    createTitle: "Akkaawuntii HALLO kee uumi",
    signInTitle: "Baga nagaan deebite",
    createDescription: "Maqaa, lakkoofsa bilbilaa Itoophiyaa, imeelii fi PIN lakkoofsa 6 fayyadamuun akkaawuntii Customer uumi.",
    signInDescription: "Gara akkaawuntii keetti seeni.",
    language: "Afaan",
    fullName: "Maqaa guutuu",
    phone: "Bilbila",
    email: "Imeelii",
    password: "PIN lakkoofsa 6",
    continueWithGoogle: "Google'n itti fufi",
    creating: "AKKAAWUNTII UUMAA JIRA…",
    verifying: "AKKAAWUNTII MIRKANEESSAA JIRA…",
    createAccount: "CREATE ACCOUNT",
    signIn: "SEENI",
    backToSignIn: "Gara seenuutti deebi'i",
    invalidLogin: "Imeeliin ykn password dogoggora.",
    emailNotConfirmed: "Seenuu dura imeelii kee mirkaneessi.",
    alreadyRegistered: "Imeelii kanaan akkaawuntiin duraan jira.",
    weakPassword: "PIN lakkoofsa 6 qofa galchi.",
    network: "Server bira ga'uun hin danda'amne. Internet kee ilaali.",
    authUnavailable: "Authentication yeroo ammaatti hin hojjatu. Irra deebi'ii yaali.",
    phoneInvalid: "Lakkoofsa bilbilaa Itoophiyaa sirrii galchi.",
    nameInvalid: "Maqaa guutuu kee galchi.",
    emailInvalid: "Imeelii sirrii galchi.",
    passwordInvalid: "PIN lakkoofsa 6 qofa galchi.",
    createdNotice: "Akkaawuntiin uumameera. Imeelii kee mirkaneessi; sana booda seeni.",
    retry: "Mirkaneessa irra deebi'i",
    signOut: "Ba'i",
    verifyingAccount: "Akkaawuntii Customer mirkaneessaa jira…",
    configurationEyebrow: "CONFIGURATION BARBAACHISA",
    configurationTitle: "Customer login hin qophoofne",
    configurationDescription: "Build environment keessatti VITE_SUPABASE_URL fi VITE_SUPABASE_ANON_KEY kaa'i. Service-role key app kana keessatti hin saaxilin.",
    deniedEyebrow: "SEENUUN DHORKAME",
    deniedTitle: "Akkaawuntii Customer barbaachisa",
    deniedDescription: "Akkaawuntiin kun database keessatti role Customer hin qabu. Driver, Admin, CEO fi Partner app kana banuu hin danda'an.",
    driverRedirectEyebrow: "DRIVER ARGAME",
    driverRedirectTitle: "Gara Driver app geessaa jira",
    driverRedirectDescription: "Akkaawuntiin kun database keessatti role Driver qaba. Gara HALLO Driver app sirriitti si geessaa jira.",
    openDriverApp: "DRIVER APP BANI",
    missingEyebrow: "PROFILE HIN JIRU",
    missingTitle: "Database profile hin argamne",
    missingDescription: "Auth account jira, garuu profile row hin deebine. Authorization tilmaamaan hin murtaa'u.",
    connectionEyebrow: "RAKKOO WALQUNNAMTII NAGEENYAA",
    connectionTitle: "Role mirkaneessuun hin milkoofne",
    profileLoadError: "Database profile mirkaneessuun hin danda'amne. Walqunnamtii kee ilaalii irra deebi'i.",
  },
  en: {
    customerOnly: "CUSTOMER ONLY",
    createTitle: "Create your HALLO account",
    signInTitle: "Welcome Shippers",
    createDescription: "Create a Customer account using your name, Ethiopian phone number, email and 6-digit PIN.",
    signInDescription: "Sign in to your account",
    language: "Language",
    fullName: "Full name",
    phone: "Phone",
    email: "Email address",
    password: "6-digit PIN",
    continueWithGoogle: "Continue with Google",
    creating: "CREATING ACCOUNT…",
    verifying: "VERIFYING ACCOUNT…",
    createAccount: "CREATE ACCOUNT",
    signIn: "Sign In",
    backToSignIn: "Back to Sign in",
    invalidLogin: "The email or password is incorrect.",
    emailNotConfirmed: "Confirm your email before signing in.",
    alreadyRegistered: "An account already exists for this email.",
    weakPassword: "Enter exactly 6 digits for your PIN.",
    network: "The server could not be reached. Check your internet connection.",
    authUnavailable: "Authentication is temporarily unavailable. Please try again.",
    phoneInvalid: "Enter a valid Ethiopian mobile number.",
    nameInvalid: "Enter your full name.",
    emailInvalid: "Enter a valid email address.",
    passwordInvalid: "Enter exactly 6 digits for your PIN.",
    createdNotice: "Account created. Confirm your email, then sign in.",
    retry: "Retry verification",
    signOut: "Sign out",
    verifyingAccount: "Verifying Customer account…",
    configurationEyebrow: "CONFIGURATION REQUIRED",
    configurationTitle: "Customer login is not configured",
    configurationDescription: "Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in the build environment. Never expose a service-role key in this app.",
    deniedEyebrow: "ACCESS DENIED",
    deniedTitle: "Customer account required",
    deniedDescription: "This account does not have the Customer database role. Driver, Admin, CEO and Partner workspaces cannot open this app.",
    driverRedirectEyebrow: "DRIVER DETECTED",
    driverRedirectTitle: "Opening the Driver app",
    driverRedirectDescription: "This account has the Driver database role. You are being sent to the correct HALLO Driver app.",
    openDriverApp: "OPEN DRIVER APP",
    missingEyebrow: "PROFILE MISSING",
    missingTitle: "Database profile not found",
    missingDescription: "An auth account exists, but no profile row was returned. Authorization is never guessed.",
    connectionEyebrow: "SECURE CONNECTION ERROR",
    connectionTitle: "Role verification failed",
    profileLoadError: "The database profile could not be verified. Check your connection and try again.",
  },
  am: {
    customerOnly: "ለደንበኛ ብቻ",
    createTitle: "የHALLO መለያዎን ይፍጠሩ",
    signInTitle: "እንኳን ደህና መጡ",
    createDescription: "ስምዎን፣ የኢትዮጵያ ስልክ ቁጥር፣ ኢሜይል እና ባለ 6 አሃዝ PIN በመጠቀም የCustomer መለያ ይፍጠሩ።",
    signInDescription: "ወደ መለያዎ ይግቡ።",
    language: "ቋንቋ",
    fullName: "ሙሉ ስም",
    phone: "ስልክ",
    email: "ኢሜይል",
    password: "ባለ 6 አሃዝ PIN",
    continueWithGoogle: "በGoogle ይቀጥሉ",
    creating: "መለያ በመፍጠር ላይ…",
    verifying: "መለያ በማረጋገጥ ላይ…",
    createAccount: "መለያ ይፍጠሩ",
    signIn: "ይግቡ",
    backToSignIn: "ወደ መግቢያ ይመለሱ",
    invalidLogin: "ኢሜይሉ ወይም የይለፍ ቃሉ ትክክል አይደለም።",
    emailNotConfirmed: "ከመግባትዎ በፊት ኢሜይልዎን ያረጋግጡ።",
    alreadyRegistered: "በዚህ ኢሜይል መለያ አስቀድሞ አለ።",
    weakPassword: "ባለ 6 አሃዝ PIN ብቻ ያስገቡ።",
    network: "Server ላይ መድረስ አልተቻለም። ኢንተርኔትዎን ይፈትሹ።",
    authUnavailable: "Authentication ለጊዜው አይገኝም። እንደገና ይሞክሩ።",
    phoneInvalid: "ትክክለኛ የኢትዮጵያ ሞባይል ቁጥር ያስገቡ።",
    nameInvalid: "ሙሉ ስምዎን ያስገቡ።",
    emailInvalid: "ትክክለኛ ኢሜይል ያስገቡ።",
    passwordInvalid: "ባለ 6 አሃዝ PIN ብቻ ያስገቡ።",
    createdNotice: "መለያ ተፈጥሯል። ኢሜይልዎን ያረጋግጡ፣ ከዚያ ይግቡ።",
    retry: "እንደገና ያረጋግጡ",
    signOut: "ውጣ",
    verifyingAccount: "የCustomer መለያ በማረጋገጥ ላይ…",
    configurationEyebrow: "ማዋቀር ያስፈልጋል",
    configurationTitle: "Customer login አልተዋቀረም",
    configurationDescription: "በbuild environment ውስጥ VITE_SUPABASE_URL እና VITE_SUPABASE_ANON_KEY ያስቀምጡ። Service-role key በዚህ app ውስጥ አያሳዩ።",
    deniedEyebrow: "መዳረሻ ተከልክሏል",
    deniedTitle: "የCustomer መለያ ያስፈልጋል",
    deniedDescription: "ይህ መለያ በdatabase ውስጥ Customer role የለውም። Driver፣ Admin፣ CEO እና Partner ይህን app መክፈት አይችሉም።",
    driverRedirectEyebrow: "DRIVER ተገኝቷል",
    driverRedirectTitle: "የDriver app በመክፈት ላይ",
    driverRedirectDescription: "ይህ መለያ በdatabase ውስጥ Driver role አለው። ወደ ትክክለኛው HALLO Driver app እየተላኩ ነው።",
    openDriverApp: "DRIVER APP ክፈት",
    missingEyebrow: "PROFILE አልተገኘም",
    missingTitle: "Database profile አልተገኘም",
    missingDescription: "Auth account አለ፣ ነገር ግን profile row አልተመለሰም። Authorization በግምት አይወሰንም።",
    connectionEyebrow: "የደህንነት ግንኙነት ችግኝ",
    connectionTitle: "Role ማረጋገጥ አልተሳካም",
    profileLoadError: "Database profile ማረጋገጥ አልተቻለም። ግንኙነትዎን ይፈትሹና እንደገና ይሞክሩ።",
  },
} as const;

const PROFILE_COPY = {
  om: {
    eyebrow: "GOOGLE GALMEE",
    title: "Akkaawuntii Customer kee xumuri",
    description: "Google'n seenteetta. HALLO Customer profile kee uumuuf maqaa fi lakkoofsa bilbilaa Itoophiyaa mirkaneessi.",
    fullName: "Maqaa guutuu",
    phone: "Bilbila",
    submit: "GALMEE XUMURI",
    saving: "GALMEE XUMURAA JIRA…",
    failed: "Customer profile uumuu hin dandeenye. Odeeffannoo kee ilaalii irra deebi'i.",
  },
  en: {
    eyebrow: "GOOGLE ONBOARDING",
    title: "Complete your Customer account",
    description: "Google sign-in succeeded. Confirm your name and Ethiopian mobile number to create your HALLO Customer profile.",
    fullName: "Full name",
    phone: "Phone",
    submit: "COMPLETE CUSTOMER SETUP",
    saving: "COMPLETING SETUP…",
    failed: "The Customer profile could not be created. Check your details and try again.",
  },
  am: {
    eyebrow: "GOOGLE ምዝገባ",
    title: "የCustomer መለያዎን ያጠናቁ",
    description: "በGoogle መግባት ተሳክቷል። የHALLO Customer profile ለመፍጠር ሙሉ ስምዎን እና የኢትዮጵያ ሞባይል ቁጥርዎን ያረጋግጡ።",
    fullName: "ሙሉ ስም",
    phone: "ስልክ",
    submit: "ምዝገባ አጠናቅ",
    saving: "ምዝገባ በማጠናቀቅ ላይ…",
    failed: "የCustomer profile መፍጠር አልተቻለም። መረጃዎን ያረጋግጡና እንደገና ይሞክሩ።",
  },
} as const;

const panelStyle = {
  width: "min(100%, 430px)",
  border: "1px solid #e2e9f3",
  borderRadius: "28px",
  background: "#fff",
  padding: "24px",
  boxShadow: "0 24px 70px rgba(16,33,61,.12)",
} as const;

const inputStyle = {
  width: "100%",
  minHeight: "50px",
  boxSizing: "border-box",
  marginTop: "8px",
  border: "1px solid #d8e2ef",
  borderRadius: "16px",
  padding: "0 14px",
  background: "#fff",
  color: "#10213d",
  fontSize: "16px",
  outline: "none",
} as const;

const primaryButtonStyle = {
  width: "100%",
  minHeight: "52px",
  border: 0,
  borderRadius: "16px",
  background: "#0759c7",
  color: "#fff",
  fontWeight: 900,
  fontSize: "14px",
  cursor: "pointer",
} as const;

const modeLinkStyle = {
  border: 0,
  padding: "10px 14px",
  background: "transparent",
  color: "#0759c7",
  fontSize: "15px",
  fontWeight: 900,
  textDecoration: "underline",
  textUnderlineOffset: "3px",
  cursor: "pointer",
} as const;

function storedLanguage(): Language {
  const value = window.localStorage.getItem(LANGUAGE_KEY);
  return value === "en" || value === "am" || value === "om" ? value : "om";
}

function normalizeEthiopianPhone(value: string) {
  const compact = value.trim().replace(/[\s()-]/g, "");
  if (!/^(?:\+251|251|0)?[79]\d{8}$/.test(compact)) throw new Error("invalid-phone");
  if (compact.startsWith("+251")) return `0${compact.slice(4)}`;
  if (compact.startsWith("251")) return `0${compact.slice(3)}`;
  if (/^[79]/.test(compact)) return `0${compact}`;
  return compact;
}

function friendlyAuthError(message: string | undefined, language: Language) {
  const text = COPY[language];
  const value = message?.toLowerCase() ?? "";
  if (value.includes("invalid login credentials")) return text.invalidLogin;
  if (value.includes("email not confirmed")) return text.emailNotConfirmed;
  if (value.includes("already registered") || value.includes("already been registered")) return text.alreadyRegistered;
  if (value.includes("password") && value.includes("characters")) return text.weakPassword;
  if (value.includes("failed to fetch") || value.includes("network")) return text.network;
  return text.authUnavailable;
}

function Screen({ children }: { children: ReactNode }) {
  return <main className="customer-auth-screen">{children}</main>;
}

function Brand() {
  return <div className="customer-entry-brand" data-language-static="true"><strong>HALLO</strong><img src={wordmark} alt="HALLO" aria-label="HALLO logo" width="240" height="80" /><small>Smart Logistics</small></div>;
}

function AuthFooter() {
  return <footer className="customer-entry-footer" data-language-static="true"><img src={skyline} alt="" /><div><strong>HALLO Smart Logistics</strong><span>Move Anything. Anywhere.</span></div></footer>;
}

function LanguageSelect({ language, setLanguage, disabled = false }: { language: Language; setLanguage: (language: Language) => void; disabled?: boolean }) {
  return (
    <label className="customer-auth-language">
      <span className="customer-auth-language-label">{COPY[language].language}</span>
      <select value={language} disabled={disabled} onChange={(event) => setLanguage(event.target.value as Language)} aria-label={COPY[language].language}>
        <option value="en">EN</option>
        <option value="om">OR</option>
        <option value="am">አማ</option>
      </select>
    </label>
  );
}

function Splash({ onStart }: { onStart: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onStart, 4500);
    return () => window.clearTimeout(timer);
  }, [onStart]);
  return <main className="customer-welcome" style={{ backgroundImage: `url(${splashImage})` }}>
    <button type="button" className="customer-welcome-surface" onClick={onStart} aria-label="Continue to sign in">
      <div className="customer-welcome-heading"><Brand /><p>Move Anything. Anywhere.<br/>Safer. Faster. Together.</p></div>
      <div className="customer-welcome-bottom"><div className="customer-welcome-dots" aria-hidden="true"><i/><i/><i/></div><p>Reliable Trucking for a Stronger Ethiopia</p><small>People <span>|</span> Business <span>|</span> Progress</small></div>
    </button>
  </main>;
}

function AuthForm({ busy, error, notice, language, setLanguage, onSignIn, onSignUp, onGoogleSignIn }: {
  busy: boolean;
  error: string | null;
  notice: string | null;
  language: Language;
  setLanguage: (language: Language) => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (fullName: string, phone: string, email: string, password: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [touched, setTouched] = useState({ fullName: false, phone: false, email: false, password: false });
  const submitLock = useRef(false);
  const text = COPY[language];
  const emailValid = /^\S+@\S+\.\S+$/.test(email.trim());
  const pinValid = isValidSixDigitPin(password);
  const nameValid = isValidCustomerFullName(fullName);
  const phoneValid = normalizeEthiopianMobile(phone) !== null;
  const formReady = mode === "signup"
    ? nameValid && phoneValid && emailValid && pinValid && termsAccepted
    : emailValid && pinValid;

  async function resetPassword() {
    if (busy || resetBusy || !customerSupabase) return;
    if (!emailValid) { setTouched((current) => ({ ...current, email: true })); setResetFeedback({ message: text.emailInvalid, kind: "error" }); return; }
    setResetBusy(true);
    try {
      const { error: resetError } = await customerSupabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: isCustomerNative() ? "https://hamiltontruck.github.io/hallotruck/customer-mobile/" : new URL("../", window.location.href).href,
      });
      if (resetError) throw resetError;
      setResetFeedback({ message: language === "en" ? "If an account exists for this email, a reset link will arrive shortly." : language === "om" ? "Imeelii kanaan akkaawuntiin yoo jiraate, linkiin haaromsuu siif ergama." : "በዚህ ኢሜይል መለያ ካለ፣ የማደሻ አገናኝ ይደርሳል።", kind: "success" });
    } catch { setResetFeedback({ message: text.authUnavailable, kind: "error" }); }
    finally { setResetBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || submitLock.current || !formReady) {
      setTouched({ fullName: mode === "signup", phone: mode === "signup", email: true, password: true });
      return;
    }
    submitLock.current = true;
    try {
      if (mode === "signup") await onSignUp(fullName, phone, email, password);
      else await onSignIn(email.trim(), password);
    } finally {
      submitLock.current = false;
    }
  }

  function bringIntoView(event: FocusEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    window.setTimeout(() => input.scrollIntoView({ block: "center", behavior: "smooth" }), 180);
  }

  return (
    <main className="customer-entry">
      <div className="customer-entry-shell">
        <LanguageSelect language={language} setLanguage={setLanguage} disabled={busy} />
        <Brand />
        <section className={`customer-entry-card is-${mode}`}>
          <h1>{mode === "signup" ? text.createTitle : text.signInTitle}</h1>
          <p>{mode === "signup" ? text.createDescription : text.signInDescription}</p>
          {error && <div className="customer-entry-alert is-error" role="alert">{error}</div>}
          {notice && <div className="customer-entry-alert is-success" role="status">{notice}</div>}
          {resetFeedback && <div className={`customer-entry-alert is-${resetFeedback.kind}`} role={resetFeedback.kind === "error" ? "alert" : "status"}>{resetFeedback.message}</div>}
          <form className="customer-entry-form" onSubmit={submit} aria-busy={busy}>
            {mode === "signup" && <>
              <label><span>{text.fullName}</span><input type="text" autoComplete="name" maxLength={80} required disabled={busy} value={fullName} aria-invalid={touched.fullName && !nameValid} aria-describedby="customer-name-error" onFocus={bringIntoView} onBlur={() => setTouched((current) => ({ ...current, fullName: true }))} onChange={(event) => setFullName(sanitizeCustomerFullName(event.target.value))} />{touched.fullName && !nameValid && <small id="customer-name-error" className="customer-entry-field-error">{text.nameInvalid}</small>}</label>
              <label><span>{text.phone}</span><input type="tel" autoComplete="tel" inputMode="tel" maxLength={13} required disabled={busy} placeholder="09XXXXXXXX / 07XXXXXXXX / +2519XXXXXXXX / +2517XXXXXXXX" value={phone} aria-invalid={touched.phone && !phoneValid} aria-describedby="customer-phone-error" onFocus={bringIntoView} onBlur={() => setTouched((current) => ({ ...current, phone: true }))} onChange={(event) => setPhone(sanitizeEthiopianPhoneInput(event.target.value))} />{touched.phone && !phoneValid && <small id="customer-phone-error" className="customer-entry-field-error">{text.phoneInvalid}</small>}</label>
            </>}
            <label><span className="customer-entry-sr-only">{text.email}</span><div className="customer-entry-field"><Mail size={19} aria-hidden="true"/><input type="email" autoComplete="email" inputMode="email" required disabled={busy} placeholder={text.email} value={email} aria-invalid={touched.email && !emailValid} aria-describedby="customer-email-error" onFocus={bringIntoView} onBlur={() => setTouched((current) => ({ ...current, email: true }))} onChange={(event) => { setEmail(event.target.value.replace(/\s/g, "")); setResetFeedback(null); }} /></div>{touched.email && !emailValid && <small id="customer-email-error" className="customer-entry-field-error">{text.emailInvalid}</small>}</label>
            <label><span className="customer-entry-sr-only">{text.password}</span><div className="customer-entry-field"><LockKeyhole size={19} aria-hidden="true"/><input placeholder={text.password} type={passwordVisible ? "text" : "password"} autoComplete={mode === "signup" ? "new-password" : "current-password"} inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required disabled={busy} value={password} aria-invalid={touched.password && !pinValid} aria-describedby="customer-pin-error" onFocus={bringIntoView} onBlur={() => setTouched((current) => ({ ...current, password: true }))} onChange={(event) => setPassword(event.target.value.replace(/\D/g, "").slice(0, 6))} /><button type="button" onClick={() => setPasswordVisible((visible) => !visible)} aria-label={passwordVisible ? "Hide password" : "Show password"}>{passwordVisible ? <EyeOff size={19}/> : <Eye size={19}/>}</button></div>{touched.password && !pinValid && <small id="customer-pin-error" className="customer-entry-field-error">{text.passwordInvalid}</small>}</label>
            {mode === "login" && <button type="button" className="customer-entry-forgot" disabled={busy || resetBusy} onClick={() => void resetPassword()}>{language === "om" ? "Password dagattee?" : language === "am" ? "የይለፍ ቃል ረሱ?" : "Forgot Password?"}</button>}
            {mode === "signup" && <label className="customer-entry-terms"><input type="checkbox" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} disabled={busy}/><span>{language === "om" ? "Ulaagaa fi Haala irratti walii gala" : language === "am" ? "በውሎች እና ሁኔታዎች እስማማለሁ" : "I agree to the Terms & Conditions"}</span></label>}
            <button className="customer-entry-primary" type="submit" disabled={busy || !formReady}>{busy ? (mode === "signup" ? text.creating : text.verifying) : (mode === "signup" ? text.createAccount : text.signIn)}</button>
          </form>
          <CustomerInformationLinks/>
          {mode === "login" && <>
            <div className="customer-entry-divider">{language === "om" ? "ykn" : language === "am" ? "ወይም" : "or"}</div>
            <button type="button" className="customer-entry-google" disabled={busy} onClick={() => void onGoogleSignIn()}><img src={googleMark} width="20" height="20" alt=""/>{text.continueWithGoogle}</button>
          </>}
          <div className="customer-entry-mode">
            <span>{mode === "login" ? (language === "om" ? "Akkaawuntii hin qabduu?" : language === "am" ? "መለያ የለዎትም?" : "Don't have an account?") : (language === "om" ? "Akkaawuntii qabdaa?" : language === "am" ? "መለያ አለዎት?" : "Already have an account?")}</span>
            <button type="button" disabled={busy} onClick={() => { setMode(mode === "login" ? "signup" : "login"); setPassword(""); setTermsAccepted(false); setResetFeedback(null); setTouched({ fullName: false, phone: false, email: false, password: false }); }}>
              {mode === "login" ? (language === "om" ? "Galmaa'i" : language === "am" ? "ይመዝገቡ" : "Create Account") : text.signIn}
            </button>
          </div>
        </section>
      </div>
      <AuthFooter />
    </main>
  );
}

function AccessState({ language, setLanguage, eyebrow, title, description, onSignOut, onRetry }: {
  language: Language;
  setLanguage: (language: Language) => void;
  eyebrow: string;
  title: string;
  description: string;
  onSignOut: () => Promise<void>;
  onRetry?: () => Promise<void>;
}) {
  const text = COPY[language];
  return (
    <Screen>
      <section style={{ ...panelStyle, textAlign: "center" }}>
        <Brand />
        <LanguageSelect language={language} setLanguage={setLanguage} />
        <p style={{ margin: 0, color: "#0759c7", fontSize: "10px", fontWeight: 900, letterSpacing: ".14em" }}>{eyebrow}</p>
        <h1 style={{ margin: "10px 0 0", fontSize: "24px" }}>{title}</h1>
        <p style={{ margin: "10px 0 0", color: "#66758c", fontSize: "13px", lineHeight: 1.7 }}>{description}</p>
        {onRetry && <button type="button" onClick={() => void onRetry()} style={{ ...primaryButtonStyle, marginTop: "20px" }}>{text.retry}</button>}
        <button type="button" onClick={() => void onSignOut()} style={{ ...primaryButtonStyle, marginTop: "10px", background: "#fff", color: "#10213d", border: "1px solid #d8e2ef" }}>{text.signOut}</button>
      </section>
    </Screen>
  );
}

function CustomerProfileCompletion({ session, language, setLanguage, onCompleted, onSignOut }: {
  session: Session;
  language: Language;
  setLanguage: (language: Language) => void;
  onCompleted: () => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  const copy = PROFILE_COPY[language];
  const text = COPY[language];
  const initialName = String(session.user.user_metadata?.full_name ?? session.user.user_metadata?.name ?? session.user.email?.split("@")[0] ?? "");
  const [fullName, setFullName] = useState(initialName);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !customerSupabase) return;
    setBusy(true);
    setError("");
    try {
      const cleanName = fullName.trim().replace(/\s+/g, " ");
      if (cleanName.length < 2 || cleanName.length > 120) throw new Error(text.nameInvalid);
      let normalizedPhone: string;
      try { normalizedPhone = normalizeEthiopianPhone(phone); }
      catch { throw new Error(text.phoneInvalid); }
      const { error: profileError } = await customerSupabase.rpc("complete_public_mobile_profile", {
        p_role: "customer",
        p_full_name: cleanName,
        p_phone: normalizedPhone,
      });
      if (profileError) throw profileError;
      const { error: refreshError } = await customerSupabase.auth.refreshSession();
      if (refreshError) throw refreshError;
      await onCompleted();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      setError(message === text.nameInvalid || message === text.phoneInvalid ? message : copy.failed);
    } finally {
      setBusy(false);
    }
  }

  return <Screen>
    <section style={panelStyle}>
      <Brand />
      <LanguageSelect language={language} setLanguage={setLanguage} disabled={busy} />
      <p style={{ margin: 0, color: "#0759c7", fontSize: "10px", fontWeight: 900, letterSpacing: ".14em", textAlign: "center" }}>{copy.eyebrow}</p>
      <h1 style={{ margin: "10px 0 0", fontSize: "24px", textAlign: "center" }}>{copy.title}</h1>
      <p style={{ margin: "10px 0 18px", color: "#66758c", fontSize: "13px", lineHeight: 1.7, textAlign: "center" }}>{copy.description}</p>
      {error && <p role="alert" style={{ color: "#b42318", fontSize: "13px", lineHeight: 1.5 }}>{error}</p>}
      <form onSubmit={submit}>
        <label style={{ display: "block", fontSize: "12px", fontWeight: 800, color: "#34445c" }}>{copy.fullName}
          <input style={inputStyle} value={fullName} maxLength={120} autoComplete="name" disabled={busy} onChange={(event) => setFullName(event.target.value)} />
        </label>
        <label style={{ display: "block", marginTop: "14px", fontSize: "12px", fontWeight: 800, color: "#34445c" }}>{copy.phone}
          <input style={inputStyle} type="tel" inputMode="tel" autoComplete="tel" placeholder="09xxxxxxxx / 07xxxxxxxx" value={phone} maxLength={17} disabled={busy} onChange={(event) => setPhone(event.target.value)} />
        </label>
        <button type="submit" disabled={busy} style={{ ...primaryButtonStyle, marginTop: "20px", opacity: busy ? .65 : 1 }}>{busy ? copy.saving : copy.submit}</button>
      </form>
      <button type="button" disabled={busy} onClick={() => void onSignOut()} style={{ ...primaryButtonStyle, marginTop: "10px", background: "#fff", color: "#10213d", border: "1px solid #d8e2ef" }}>{text.signOut}</button>
    </section>
  </Screen>;
}

export function CustomerAuthBoundary({ children }: CustomerAuthBoundaryProps) {
  const [language, setLanguage] = useState<Language>(storedLanguage);
  const [state, setState] = useState<AuthState>(() => customerSupabaseConfigured ? { kind: "booting" } : { kind: "configuration-error" });
  const [authenticating, setAuthenticating] = useState(false);
  const [showSplash, setShowSplash] = useState(() => typeof window !== "undefined" && window.sessionStorage.getItem("hallo-customer-splash-seen") !== "1");
  const [idleKey, setIdleKey] = useState<string | null>(null);
  const idleSigningOutRef = useRef(false);
  const requestIdRef = useRef(0);
  const loginLockRef = useRef(false);
  const text = COPY[language];

  useEffect(() => {
    const syncLanguage = () => setLanguage(storedLanguage());
    window.addEventListener("hallo-customer-language-change", syncLanguage);
    window.addEventListener("storage", syncLanguage);
    return () => { window.removeEventListener("hallo-customer-language-change", syncLanguage); window.removeEventListener("storage", syncLanguage); };
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    window.localStorage.setItem(LANGUAGE_KEY, language);
    window.dispatchEvent(new Event("hallo-customer-language-change"));
    setState((current) => current.kind === "signed-out" ? { kind: "signed-out", error: null, notice: null } : current);
  }, [language]);

  const resolveSession = useCallback(async (session: Session | null) => {
    if (idleSigningOutRef.current) return;
    setIdleKey(session ? customerIdleSessionKey(session) : null);
    const client = customerSupabase;
    const requestId = ++requestIdRef.current;
    if (!client) { setState({ kind: "configuration-error" }); return; }
    if (!session) { setState({ kind: "signed-out", error: null, notice: null }); return; }

    setState({ kind: "booting" });
    try {
      const { data, error } = await client.from("profiles").select("role,full_name").eq("id", session.user.id).maybeSingle<CustomerProfileRow>();
      if (requestId !== requestIdRef.current) return;
      if (error) throw error;
      const access = classifyCustomerProfile(data);
      if (access.kind === "allowed") { setState({ kind: "allowed", identity: { userId: session.user.id, fullName: access.fullName } }); return; }
      if (access.kind === "unsupported-role") { setState({ kind: "unsupported-role", role: access.role }); return; }
      setState({ kind: "missing-profile", session });
    } catch {
      if (requestId !== requestIdRef.current) return;
      setState({ kind: "load-error", message: COPY[language].profileLoadError });
    }
  }, [language]);

  useEffect(() => {
    const client = customerSupabase;
    if (!client) return;
    let active = true;
    void client.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) { setState({ kind: "signed-out", error: friendlyAuthError(error.message, language), notice: null }); return; }
      void resolveSession(data.session);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => { if (active) void resolveSession(session); });
    return () => { active = false; ++requestIdRef.current; listener.subscription.unsubscribe(); };
  }, [language, resolveSession]);

  useEffect(() => {
    const failed = () => { loginLockRef.current = false; setAuthenticating(false); setState({kind:'signed-out',error:friendlyAuthError(undefined,language),notice:null}); };
    window.addEventListener('hallo-native-auth-error', failed);
    return () => window.removeEventListener('hallo-native-auth-error', failed);
  }, [language]);

  const idleEnabled = state.kind === "allowed";
  useEffect(() => {
    if (!idleEnabled || !idleKey) return;
    return startCustomerIdleSession({
      key: idleKey,
      storage: { getItem: key => window.localStorage.getItem(key), setItem: (key, value) => window.localStorage.setItem(key, value) },
      window,
      document,
      onExpire: () => {
        idleSigningOutRef.current = true;
        loginLockRef.current = true;
        ++requestIdRef.current;
        setIdleKey(null);
        setShowSplash(false);
        setAuthenticating(true);
        setState({ kind: "booting" });
        void customerSupabase?.auth.signOut({ scope: "local" }).catch(() => undefined).finally(() => {
          ++requestIdRef.current;
          idleSigningOutRef.current = false;
          loginLockRef.current = false;
          setAuthenticating(false);
          setState({ kind: "signed-out", error: null, notice: null });
        });
      },
    });
  }, [idleEnabled, idleKey]);

  async function signIn(email: string, password: string) {
    const client = customerSupabase;
    if (!client || loginLockRef.current) return;
    loginLockRef.current = true; setAuthenticating(true); setState({ kind: "signed-out", error: null, notice: null });
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("network");
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await resolveSession(data.session);
      captureAnalyticsEvent("login_succeeded", { outcome: "success", source: "email_login" });
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      const localValidation = message && [text.emailInvalid, text.passwordInvalid].includes(message as never);
      captureAnalyticsEvent("login_failed", { outcome: "failed", source: "email_login", reason_code: "login_unavailable" });
      setState({ kind: "signed-out", error: localValidation ? message! : friendlyAuthError(message, language), notice: null });
    } finally { loginLockRef.current = false; setAuthenticating(false); }
  }

  async function signUp(fullName: string, phone: string, email: string, password: string) {
    const client = customerSupabase;
    if (!client || loginLockRef.current) return;
    loginLockRef.current = true; setAuthenticating(true); setState({ kind: "signed-out", error: null, notice: null });
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("network");
      const cleanName = fullName.trim();
      const cleanEmail = email.trim().toLowerCase();
      if (!isValidCustomerFullName(cleanName)) throw new Error(text.nameInvalid);
      if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) throw new Error(text.emailInvalid);
      if (!isValidSixDigitPin(password)) throw new Error(text.passwordInvalid);
      const normalizedPhone = normalizeEthiopianMobile(phone);
      if (!normalizedPhone) throw new Error(text.phoneInvalid);

      const { data, error } = await client.auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { full_name: cleanName, phone: normalizedPhone, role: "customer" } },
      });
      if (error) throw error;
      if (data.session) await resolveSession(data.session);
      else setState({ kind: "signed-out", error: null, notice: language === "en" ? "Account created. Confirm your email, then sign in." : text.createdNotice });
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      const localValidation = message && [text.nameInvalid, text.emailInvalid, text.passwordInvalid, text.phoneInvalid].includes(message as never);
      setState({ kind: "signed-out", error: localValidation ? message! : friendlyAuthError(message, language), notice: null });
    } finally { loginLockRef.current = false; setAuthenticating(false); }
  }

  async function signInWithGoogle() {
    const client = customerSupabase;
    if (!client || loginLockRef.current) return;
    loginLockRef.current = true;
    setAuthenticating(true);
    setState({ kind: "signed-out", error: null, notice: null });
    try {
      if (await openNativeGoogleSignIn(client)) { setAuthenticating(false); loginLockRef.current = false; return; }
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const url = await beginCustomerGoogleSignIn(client, redirectTo);
      window.location.assign(url);
    } catch (error) {
      setState({ kind: "signed-out", error: nativeGoogleWasCancelled(error) ? null : friendlyAuthError(error instanceof Error ? error.message : undefined, language), notice: null });
      setAuthenticating(false);
      loginLockRef.current = false;
    }
  }

  async function signOut() {
    const client = customerSupabase;
    ++requestIdRef.current;
    try { await client?.auth.signOut(); } finally { setState({ kind: "signed-out", error: null, notice: null }); }
  }

  async function retryProfile() {
    const client = customerSupabase;
    if (!client) return;
    const { data, error } = await client.auth.getSession();
    if (error) { setState({ kind: "load-error", message: friendlyAuthError(error.message, language) }); return; }
    await resolveSession(data.session);
  }

  if (state.kind === "configuration-error") return <AccessState language={language} setLanguage={setLanguage} eyebrow={text.configurationEyebrow} title={text.configurationTitle} description={text.configurationDescription} onSignOut={async () => undefined} />;
  if (state.kind === "booting") return <Screen><section style={{ ...panelStyle, textAlign: "center" }}><Brand/><LanguageSelect language={language} setLanguage={setLanguage}/><div style={{ width: "38px", height: "38px", margin: "12px auto", border: "4px solid #e4edf8", borderTopColor: "#0759c7", borderRadius: "50%" }}/><strong role="status">{text.verifyingAccount}</strong></section></Screen>;
  if (state.kind === "signed-out" && showSplash) return <Splash onStart={() => { window.sessionStorage.setItem("hallo-customer-splash-seen", "1"); setShowSplash(false); }} />;
  if (state.kind === "signed-out") return <AuthForm busy={authenticating} error={state.error} notice={state.notice} language={language} setLanguage={setLanguage} onSignIn={signIn} onSignUp={signUp} onGoogleSignIn={signInWithGoogle} />;
  if (state.kind === "allowed") return <>{children(state.identity)}</>;
  if (state.kind === "unsupported-role") return <AccessState language={language} setLanguage={setLanguage} eyebrow={text.deniedEyebrow} title={text.deniedTitle} description={text.deniedDescription} onSignOut={signOut} />;
  if (state.kind === "missing-profile") return <CustomerProfileCompletion session={state.session} language={language} setLanguage={setLanguage} onCompleted={retryProfile} onSignOut={signOut} />;
  if (state.kind === "load-error") return <AccessState language={language} setLanguage={setLanguage} eyebrow={text.connectionEyebrow} title={text.connectionTitle} description={state.message} onSignOut={signOut} onRetry={retryProfile} />;
  return null;
}
