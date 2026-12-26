import React, { useEffect, useState } from 'react';
import './HALLOWebV2PremiumLogisticsLanding.css';
type Lang = 'EN' | 'OR' | 'AM';
type Role = 'Shippers' | 'Drivers' | 'Partners' | 'Admin';
const words = {
  EN: {
    eyebrow: 'ETHIOPIA • SMART FREIGHT NETWORK',
    title: 'Logistics that moves',
    accent: 'business forward.',
    sub: 'Book freight, coordinate trusted drivers, and follow every delivery in one connected logistics experience.',
    cta: 'Explore our services',
    secondary: 'See how it works'
  },
  OR: {
    eyebrow: 'ITOOPHIYAA • GEEJJIBA AMMAYYAA',
    title: 'Geejjiba hojii kee',
    accent: 'gara fuulduraatti.',
    sub: 'Fe’umsa ajaji, konkolaachiftoota waliin hojjedhu, geejjiba kee iddoo tokko irraa hordofi.',
    cta: 'Tajaajila keenya ilaali',
    secondary: 'Akkaataa itti hojjetu'
  },
  AM: {
    eyebrow: 'ኢትዮጵያ • ዘመናዊ የጭነት አገልግሎት',
    title: 'ንግድዎን ወደ ፊት',
    accent: 'የሚያንቀሳቅስ ሎጂስቲክስ።',
    sub: 'ጭነት ይዘዙ፣ ከአሽከርካሪዎች ጋር ይስሩ እና ጉዞዎችን በአንድ ቦታ ይከታተሉ።',
    cta: 'አገልግሎቶችን ይመልከቱ',
    secondary: 'እንዴት እንደሚሰራ'
  }
};
const portals = {
  Shippers: 'https://hamiltontruck.github.io/hallotruck/customer-mobile/',
  Drivers: 'https://hamiltontruck.github.io/hallotruck/driver-mobile/',
  Partners: 'https://hamiltontruck.github.io/hallotruck/#/partner/login',
  Tracking: 'https://hamiltontruck.github.io/hallotruck/#/customer/track',
};
const portalText = {
  EN: { title: 'Open your HALLO app', Shippers: 'Customer app', Drivers: 'Driver app', Partners: 'Partner portal', Tracking: 'Track a shipment', signIn: 'Sign in', menu: 'Menu' },
  OR: { title: 'App HALLO kee bani', Shippers: 'App maamilaa', Drivers: 'App konkolaachisaa', Partners: 'Poortaalii michootaa', Tracking: 'Fe’umsa hordofi', signIn: 'Seeni', menu: 'Menu' },
  AM: { title: 'የHALLO መተግበሪያዎን ይክፈቱ', Shippers: 'የደንበኛ መተግበሪያ', Drivers: 'የአሽከርካሪ መተግበሪያ', Partners: 'የአጋር መግቢያ', Tracking: 'ጭነት ይከታተሉ', signIn: 'ይግቡ', menu: 'ማውጫ' },
};
const slideTopics = {
  EN: ['Plan freight', 'Coordinate drivers', 'Track delivery'],
  OR: ['Fe’umsa karoorsi', 'Konkolaachiftoota qindeessi', 'Geessummaa hordofi'],
  AM: ['ጭነት ያቅዱ', 'አሽከርካሪዎችን ያስተባብሩ', 'ደረሰኝዎን ይከታተሉ']
};
const slideCopy = {
  EN: [['Prepare your next shipment', 'Review the route and cargo before sending a freight request.'], ['Keep dispatch organized', 'Open the driver and partner tools for jobs and trip updates.'], ['From pickup to delivery', 'Open the customer app to see updates for your shipment.']],
  OR: [['Fe’umsa itti aanu qopheessi', 'Gaaffii erguun dura daandii fi odeeffannoo fe’umsaa ilaali.'], ['Ramaddii imalaa qindeessi', 'Hojii fi odeeffannoo imalaaf app driver fi poortaalii michootaa bani.'], ['Bakka fe’umsaa irraa hanga geessummaatti', 'Odeeffannoo fe’umsaa ilaaluuf app maamilaa bani.']],
  AM: [['ቀጣዩን ጭነት ያዘጋጁ', 'ጥያቄ ከመላክዎ በፊት መስመሩን እና ጭነቱን ይመልከቱ።'], ['የጉዞ ምደባን ያደራጁ', 'ስራዎችን እና የጉዞ መረጃን በአሽከርካሪና በአጋር መተግበሪያዎች ያግኙ።'], ['ከመነሻ እስከ መድረሻ', 'የጭነት መረጃዎን ለማየት የደንበኛ መተግበሪያውን ይክፈቱ።']]
};
const slideIcons = ['route', 'truck', 'pin'];

const roles: Record<Role, {
  label: string;
  desc: string;
  points: string[];
  number: string;
}> = {
  Shippers: {
    label: 'Move freight with clarity.',
    desc: 'A straightforward journey from route planning to delivery confirmation.',
    points: ['Smart booking workflow', 'Transparent quote review', 'Order updates and live tracking'],
    number: '01'
  },
  Drivers: {
    label: 'Every job, in one place.',
    desc: 'Purpose-built tools for verified drivers on the road.',
    points: ['Job offers and trip workflow', 'Documents and approval status', 'GPS-based trip updates'],
    number: '02'
  },
  Partners: {
    label: 'Grow your fleet network.',
    desc: 'Coordinate trucks, orders, and operations from a single partner workspace.',
    points: ['Fleet and driver oversight', 'Smart order management', 'Trip and settlement visibility'],
    number: '03'
  },
  Admin: {label: 'Executive design.', desc: 'Illustrative overview.', points: ['Fleet', 'Finance', 'Reports'], number: '04'}
};
const siteTranslations = {"EN":{"top":"A connected freight experience for Ethiopia","nav":["Solutions","How it works","Our network","Contact"],"start":"Get started","trust":"BUILT AROUND REAL-WORLD OPERATIONS","networkMap":"NETWORK OVERVIEW","illus":"ILLUSTRATIVE — NOT LIVE GPS","origin":"ORIGIN","destination":"DESTINATION","eco":"THE HALLO ECOSYSTEM","ecoTitle":"Made for every move.","ecoAccent":"Built for every role.","ecoDesc":"Explore the people and tools that keep freight moving.","process":"HOW IT COMES TOGETHER","processTitle":"From first mile","processAccent":"to final delivery.","processDesc":"An illustrated journey — no real booking or GPS in this preview.","netTitle":"Technology with","netAccent":"the road in mind.","netDesc":"Freight planning, driver operations, fleet management and delivery visibility.","netKicker":"A BETTER CONNECTED NETWORK","contactKicker":"LET'S MOVE FORWARD","contactTitle":"Ready for a smarter","contactAccent":"way to move?","contactDesc":"Design preview only. Live bookings and contact tools are not enabled.","footer":"HALLO Smart Logistics · Web V2 design concept","back":"Back to top","explore":"Explore the workflows","foot":"ONE PLATFORM. MULTIPLE POSSIBILITIES.","below":"EXPLORE BELOW","more":"How it works","admin":"View Admin design","roles":["Customer","Driver","Partner","Admin / CEO"],"roleData":[["Move freight with clarity.","Plan routes, review quotes and track delivery.",["Booking concept","Quote review","Trip updates"]],["Every job, in one place.","Tools for verified drivers on the road.",["Jobs and trips","Document status","GPS updates"]],["Grow your fleet network.","Coordinate trucks, orders and settlements.",["Fleet oversight","Order management","Trip visibility"]],["Executive design preview.","Illustrative operations dashboard; no live data.",["Fleet & orders","Finance & reports","Sample dashboard"]]],"steps":[["Plan your shipment","Route and cargo concept."],["Connect the right truck","Match eligible fleet capacity."],["Stay in the loop","GPS requires live authentication."],["Confirm delivery","Delivery records in the live app."]],"cards":[["Smart planning","Routes and cargo"],["Trusted operations","Role-based tools"],["Delivery visibility","GPS integration later"],["Clear oversight","Operations and finance"]]},"OR":{"top":"Geejjiba ammayyaa Itoophiyaaf","nav":["Tajaajiloota","Akkaataa hojii","Network keenya","Nu qunnamaa"],"start":"Jalqabi","trust":"HOJII GEEJJIBAA IRRATTI HUNDAA'E","networkMap":"NETWORK FAKKEENYAA","illus":"FAKKEENYA — GPS DHUGAA MITI","origin":"KA'UMSA","destination":"GA'UMSA","eco":"SIRNA HALLO","ecoTitle":"Geejjiba hundumaaf.","ecoAccent":"Gahee hundaaf ijaarame.","ecoDesc":"Hojii fe'umsaa namoota waliin hidhu ilaali.","process":"AKKAATAA HOJII","processTitle":"Ka'umsa irraa","processAccent":"hanga geessummaatti.","processDesc":"Adeemsa fakkeenyaa; ajajni fi GPS dhugaan hin banamne.","netTitle":"Teeknooloojii","netAccent":"daandii irratti xiyyeeffate.","netDesc":"Karoora fe'umsaa, driver, fleetii fi hordoffii geejjibaa.","netKicker":"NETWORK WALITTI HIDHAME","contactKicker":"GARA FUULDURAATTI","contactTitle":"Geejjiba","contactAccent":"caalaa ammayyaa?","contactDesc":"Kun fakkeenya dizaayinii dha. Ajajni live amma hin banamne.","footer":"HALLO Smart Logistics · Fakkeenya Web V2","back":"Gara gubbaatti","explore":"Adeemsa hojii ilaali","foot":"SIRNA TOKKO. CARRAA HEDDUU.","below":"GADITTI ILAALI","more":"Akkaataa hojii","admin":"Dizaayinii Admin ilaali","roles":["Maamilaa","Konkolaachisaa","Partner","Admin / CEO"],"roleData":[["Fe'umsa sirnaan qindeessi.","Daandii, gatii fi geessummaa ilaali.",["Ajaja fe'umsaa","Gatii ilaali","Imala hordofi"]],["Hojii hunda bakka tokko.","Konkolaachiftootaaf hojii qindaa'e.",["Hojii fi imala","Ragaa driver","GPS"]],["Network fleetii guddisi.","Konkolaataa fi ajaja qindeessi.",["Fleetii","Ajaja","Herrega"]],["Dizaayinii Admin ilaali.","Lakkoofsi dashboard fakkeenya qofa.",["Fleetii fi ajaja","Faayinaansii","Fakkeenya dashboard"]]],"steps":[["Fe'umsa karoorsi","Daandii fi fe'umsa ilaali."],["Konkolaataa filadhu","Dandeettii barbaadame ilaali."],["Imala hordofi","GPS dhugaan hayyama barbaada."],["Geessummaa mirkaneessi","Ragaa geessummaa ilaali."]],"cards":[["Karoora ammayyaa","Daandii fi fe'umsa"],["Hojii amanamaa","Seensa adda addaa"],["Hordoffii geejjibaa","GPS booda"],["To'annoo ifaa","Hojii fi faayinaansii"]]},"AM":{"top":"ለኢትዮጵያ የተገናኘ የጭነት አገልግሎት","nav":["አገልግሎቶች","አሰራሩ","አውታረ መረባችን","አግኙን"],"start":"ይጀምሩ","trust":"በተግባራዊ የጭነት ሥራ ላይ የተመሠረተ","networkMap":"የአውታረ መረብ ምሳሌ","illus":"ምሳሌ — ቀጥታ GPS አይደለም","origin":"መነሻ","destination":"መድረሻ","eco":"የHALLO አሰራር","ecoTitle":"ለሁሉም ጉዞ።","ecoAccent":"ለሁሉም ሚና።","ecoDesc":"የጭነት ሥራ ሂደቶችን ይመልከቱ።","process":"የአሰራር ደረጃዎች","processTitle":"ከመነሻ","processAccent":"እስከ መድረሻ።","processDesc":"ምሳሌ ብቻ ነው፤ እውነተኛ ትዕዛዝና GPS አልተገናኙም።","netTitle":"ለመንገድ","netAccent":"የተዘጋጀ ቴክኖሎጂ።","netDesc":"የጭነት ዕቅድ፣ የአሽከርካሪ፣ የተሽከርካሪ እና ክትትል ንድፍ።","netKicker":"የተገናኘ አውታረ መረብ","contactKicker":"ወደ ፊት","contactTitle":"ለተሻለ","contactAccent":"የጭነት አገልግሎት?","contactDesc":"ይህ የንድፍ ምሳሌ ነው፤ ቀጥታ ትዕዛዝ የለም።","footer":"HALLO Smart Logistics · የWeb V2 ንድፍ","back":"ወደ ላይ","explore":"የሥራ ሂደት ይመልከቱ","foot":"አንድ መድረክ፣ ብዙ እድሎች።","below":"ከታች ይመልከቱ","more":"አሰራሩ","admin":"የአስተዳዳሪ ንድፍ","roles":["ደንበኛ","አሽከርካሪ","አጋር","አስተዳዳሪ / CEO"],"roleData":[["ጭነትዎን ያቅዱ።","መስመር፣ ዋጋና ክትትል።",["የጭነት ንድፍ","ዋጋ","ክትትል"]],["ሁሉም ጉዞ በአንድ ቦታ።","ለአሽከርካሪዎች የሥራ ንድፍ።",["ሥራና ጉዞ","ሰነድ","GPS"]],["የተሽከርካሪ መረብ።","የአጋር ሥራን ያቀናብሩ።",["ተሽከርካሪ","ትዕዛዝ","ክፍያ"]],["የአስተዳደር ንድፍ።","አኃዞች የምሳሌ መረጃ ብቻ ናቸው።",["ሥራና ተሽከርካሪ","ፋይናንስ","የንድፍ ምሳሌ"]]],"steps":[["ጭነት ያቅዱ","መስመርና ጭነት ምሳሌ።"],["ተሽከርካሪ ይምረጡ","የአቅም ምሳሌ።"],["ጉዞን ይከታተሉ","GPS ማረጋገጫ ይፈልጋል።"],["መድረስን ያረጋግጡ","የመድረስ መዝገቦች።"]],"cards":[["ብልህ ዕቅድ","መስመርና ጭነት"],["አስተማማኝ ሥራ","የሚና መዳረሻ"],["የጭነት ክትትል","GPS በኋላ"],["ግልጽ ቁጥጥር","ሥራና ፋይናንስ"]]}} as const;
const roleOrder: Role[] = ['Shippers','Drivers','Partners'];
function Icon({
  name,
  size = 20
}: {
  name: string;
  size?: number;
}) {
  const paths: Record<string, React.ReactNode> = {
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    truck: <><path d="M3 6h11v11H3zM14 10h4l3 4v3h-7z" /><circle cx="7" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></>,
    pin: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    shield: <><path d="m12 2 9 4v6c0 6-4 9-9 11-5-2-9-5-9-11V6z" /><path d="m8 12 3 3 5-6" /></>,
    chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20V8" /></>,
    globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18" /></>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
    close: <><path d="M5 5l14 14M19 5 5 19" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    route: <><circle cx="5" cy="5" r="2" /><circle cx="19" cy="19" r="2" /><path d="M7 5h6a5 5 0 0 1 0 10h-2a4 4 0 0 0 0 8h6" /></>
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
export const HALLOWebV2PremiumLogisticsLanding = () => {
  const [lang, setLang] = useState<Lang>('EN');
  const [menuOpen, setMenuOpen] = useState(false);
  const [slide, setSlide] = useState(0);
  const slides = slideTopics[lang];
  const changeSlide = (step: number) => setSlide(current => (current + step + slides.length) % slides.length);
  const [role, setRole] = useState<Role>('Shippers');
  const t = words[lang];
  const access = portalText[lang];
  useEffect(() => { document.documentElement.lang = lang === 'OR' ? 'om' : lang.toLowerCase(); }, [lang]);
  const ui = siteTranslations[lang];
  const roleIndex = roleOrder.indexOf(role);
  const roleCopy = ui.roleData[roleIndex];
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if(event.key === 'Escape') setMenuOpen(false); }; document.addEventListener('keydown',onKey); return () => document.removeEventListener('keydown',onKey); }, []);
  const scroll = (id: string) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
    setMenuOpen(false);
  };
  return <div className="hallo-v2" lang={lang === 'OR' ? 'om' : lang === 'AM' ? 'am' : 'en'}>
   <div className="hallo-topline"><div className="hallo-wrap"><span><span className="hallo-pulse" /> {ui.top}</span><span className="hallo-top-right">{lang === 'OR' ? 'FAKKEENYA DIZAAYINII' : lang === 'AM' ? 'የንድፍ ምሳሌ' : 'DESIGN CONCEPT'} <span className="hallo-sep">/</span> WEB V2</span></div></div>
   <header className="hallo-header"><div className="hallo-wrap hallo-header-inner">
    <button className="hallo-brand" onClick={() => scroll('top')} aria-label="HALLO home"><span className="hallo-mark"><span>H</span><i /></span><span className="hallo-brand-name"><b>HALLO<span>TRUCK</span></b><small>SMART LOGISTICS</small></span></button>
    <nav className={'hallo-nav ' + (menuOpen ? 'hallo-nav-open' : '')} aria-label={lang === 'OR' ? 'Menuu guddaa' : lang === 'AM' ? 'ዋና ምናሌ' : 'Main navigation'}>
     <button onClick={() => scroll('services')} >{ui.nav[0]}</button><button onClick={() => scroll('how')} >{ui.nav[1]}</button><button onClick={() => scroll('network')} >{ui.nav[2]}</button><button onClick={() => scroll('contact')} >{ui.nav[3]}</button>
    </nav>
    <div className="hallo-actions"><label className="hallo-language"><Icon name="globe" size={17} /><select value={lang} onChange={e => setLang(e.target.value as Lang)} aria-label={lang === 'OR' ? 'Afaan' : lang === 'AM' ? 'ቋንቋ' : 'Language'}><option value="EN">EN</option><option value="OR">OR</option><option value="AM">አማ</option></select></label><button className="hallo-header-cta" onClick={() => scroll('services')}>{ui.start} <Icon name="arrow" size={17} /></button><button className="hallo-menu" aria-label={menuOpen ? (lang === 'OR' ? 'Menuu cufi' : lang === 'AM' ? 'ምናሌ ዝጋ' : 'Close menu') : (lang === 'OR' ? 'Menuu bani' : lang === 'AM' ? 'ምናሌ ክፈት' : 'Open menu')} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Icon name={menuOpen ? 'close' : 'menu'} size={23} /></button></div>
   </div></header>
   <main id="top">
    <section className="hallo-hero"><div className="hallo-wrap hallo-hero-grid">
     <div className="hallo-hero-copy"><div className="hallo-eyebrow"><span className="hallo-eyebrow-line" />{t.eyebrow}</div><h1>{t.title}<br /><em>{t.accent}</em></h1><p>{t.sub}</p><div className="hallo-hero-buttons"><a className="hallo-primary" href={portals.Shippers}>{lang === 'OR' ? 'Konkolaataa ajaji' : lang === 'AM' ? 'ተሽከርካሪ ይዘዙ' : 'Book a truck'}<Icon name="truck" size={20} /></a><a className="hallo-ghost" href={portals.Tracking}><Icon name="pin" size={20}/>{access.Tracking}</a></div><div className="hallo-hero-trust"><span className="hallo-trust-line" /><span>{ui.trust}</span></div></div>
     <div className="hallo-visual"><div className="hallo-map-grid" /><div className="hallo-map-caption"><span className="hallo-caption-dot" /> {ui.networkMap} <span>{ui.illus}</span></div>
       <svg className="hallo-map-route" viewBox="0 0 620 490" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path className="hallo-map-street" d="M0 125Q155 80 265 185T620 220M10 390Q190 315 335 350T620 285M100 0Q135 140 105 230T230 490M490 0Q450 140 495 230T470 490" /><path className="hallo-route-shadow" d="M125 345C165 310 165 230 265 238S385 195 475 115" /><path className="hallo-route" d="M125 345C165 310 165 230 265 238S385 195 475 115" /><circle cx="125" cy="345" r="10" fill="#f0ad48" stroke="#172d3b" strokeWidth="6" /><circle cx="475" cy="115" r="10" fill="#f0ad48" stroke="#172d3b" strokeWidth="6" /><circle cx="300" cy="231" r="22" fill="#e4a542" opacity=".14" /></svg>
       <div className="hallo-city hallo-city-a"><small>{ui.origin}</small><strong>Adama</strong><span>ETHIOPIA</span></div><div className="hallo-city hallo-city-b"><small>{ui.destination}</small><strong>Addis Ababa</strong><span>ETHIOPIA</span></div>
       <div className="hallo-truck-badge"><Icon name="truck" size={27} /></div>
       <div className="hallo-floating-card" aria-live="polite" aria-atomic="true"><span className="hallo-floating-icon"><Icon name={slideIcons[slide]} size={21} /></span><div><small>{slides[slide]}</small><b>{slideCopy[lang][slide][0]}</b><span>{slideCopy[lang][slide][1]}</span></div></div>
       <div className="hallo-visual-foot hallo-slide-controls" role="group" aria-label={lang === 'OR' ? 'Slayidii geejjibaa' : lang === 'AM' ? 'የጭነት ስላይዶች' : 'Logistics slides'} onKeyDown={event => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                changeSlide(event.key === 'ArrowLeft' ? -1 : 1);
              }
            }}>
        <button type="button" className="hallo-slide-arrow" aria-label={lang === 'OR' ? 'Slayidii duraa' : lang === 'AM' ? 'የቀድሞ ስላይድ' : 'Previous slide'} onClick={() => changeSlide(-1)}>‹</button>
        {slides.map((topic, index) => <button type="button" key={index} aria-pressed={index === slide} onClick={() => setSlide(index)}>{topic}</button>)}
        <button type="button" className="hallo-slide-arrow" aria-label={lang === 'OR' ? 'Slayidii itti aanu' : lang === 'AM' ? 'ቀጣይ ስላይድ' : 'Next slide'} onClick={() => changeSlide(1)}>›</button>
      </div>
     </div>
    </div><div className="hallo-wrap hallo-hero-bottom"><span>{ui.foot}</span><span className="hallo-scroll-indicator">{ui.below} <span>↓</span></span></div></section>
    <section className="hallo-features" id="services"><div className="hallo-wrap"><div className="hallo-section-heading"><div><div className="hallo-kicker">{ui.eco}</div><h2>{ui.ecoTitle}<br /><span>{ui.ecoAccent}</span></h2></div><p>{ui.ecoDesc}</p></div><div className="hallo-role-tabs" role="tablist" aria-label={lang === 'OR' ? 'Gahee filadhu' : lang === 'AM' ? 'ሚና ይምረጡ' : 'Choose logistics role'}>{roleOrder.map((r, i) => <button key={r} type="button" role="tab" id={`role-tab-${r}`} aria-controls="hallo-role-panel" aria-selected={role === r} tabIndex={role === r ? 0 : -1} onKeyDown={event => { if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); const next = (i + (event.key === 'ArrowRight' ? 1 : -1) + roleOrder.length) % roleOrder.length; setRole(roleOrder[next]); requestAnimationFrame(() => document.getElementById(`role-tab-${roleOrder[next]}`)?.focus()); } }} className={role === r ? 'selected' : ''} onClick={() => setRole(r)}><span>0{i + 1}</span>{ui.roles[i]}<Icon name="arrow" size={18} /></button>)}</div><div className="hallo-role-panel" role="tabpanel" id="hallo-role-panel" aria-labelledby={`role-tab-${role}`}><div className="hallo-role-art"><div className="hallo-role-art-ring" /><span className="hallo-role-art-index">{roles[role].number}</span><span className="hallo-role-art-symbol"><Icon name={role === 'Shippers' ? 'truck' : role === 'Drivers' ? 'pin' : 'chart'} size={65} /></span><div className="hallo-role-art-caption">HALLO / {role.toUpperCase()}</div></div><div className="hallo-role-detail"><span className="hallo-kicker">{ui.roles[roleIndex]}</span><h3>{roleCopy[0]}</h3><p>{roleCopy[1]}</p><ul>{roleCopy[2].map(x => <li key={x}><span><Icon name="check" size={15} /></span>{x}</li>)}</ul>{role !== 'Admin' && <a className="hallo-link" href={portals[role]}>{access[role]} <Icon name="arrow" size={19} /></a>}</div></div></div></section>
    <section className="hallo-process" id="how"><div className="hallo-wrap"><div className="hallo-kicker">{ui.process}</div><div className="hallo-process-head"><h2>{ui.processTitle}<br />{ui.processAccent}</h2><p>{ui.processDesc}</p></div><div className="hallo-steps">{ui.steps.map((step,i) => ({n: String(i+1).padStart(2,'0'),t:step[0],d:step[1],icon:['route','truck','pin','shield'][i]})).map(s => <div className="hallo-step" key={s.n}><span className="hallo-step-num">{s.n}</span><div className="hallo-step-icon"><Icon name={s.icon} size={30} /></div><h3>{s.t}</h3><p>{s.d}</p></div>)}</div></div></section>
    <section className="hallo-network" id="network"><div className="hallo-wrap hallo-network-inner"><div><span className="hallo-kicker">{ui.netKicker}</span><h2>{ui.netTitle}<br /><em>{ui.netAccent}</em></h2><p>{ui.netDesc}</p><button className="hallo-primary hallo-primary-light" onClick={() => scroll('services')}>{ui.explore} <Icon name="arrow" size={19} /></button></div><div className="hallo-network-cards">{ui.cards.map((card,i) => <div key={i}><Icon name={['route','shield','pin','chart'][i]} size={27}/><b>{card[0]}</b><span>{card[1]}</span></div>)}</div></div></section>
    <section className="hallo-customer-hub" id="customer-hub"><div className="hallo-wrap"><h2>{lang === 'OR' ? 'Poortaalii maamilaa' : lang === 'AM' ? 'የደንበኛ ፖርታል' : 'Customer portal'}</h2><p>{lang === 'OR' ? 'Tajaajila kanaaf app maamilaa HALLO bani.' : lang === 'AM' ? 'ለእነዚህ አገልግሎቶች የHALLO ደንበኛ መተግበሪያን ይክፈቱ።' : 'Open the existing HALLO customer app to access these services.'}</p><div className="hallo-hub-grid">{({EN:['Book a truck','Price calculator','Login & registration','My orders','Payments','Customer support'],OR:['Konkolaataa ajaji','Shallaggii gatii','Seensa fi galmee','Ajajoota koo','Kaffaltii','Deeggarsa maamilaa'],AM:['ተሽከርካሪ ይዘዙ','ዋጋ ማስያ','መግቢያና ምዝገባ','ትዕዛዞቼ','ክፍያዎች','የደንበኛ ድጋፍ']}[lang]).map((label,i)=><a key={i} href={portals.Shippers}><Icon name={['truck','chart','shield','route','chart','globe'][i]} size={25}/><strong>{label}</strong><span>{access.Shippers} <Icon name="arrow" size={16}/></span></a>)}</div></div></section>
    <section className="hallo-contact" id="contact"><div className="hallo-wrap hallo-contact-inner"><div><span className="hallo-kicker">{ui.contactKicker}</span><h2>{access.title}</h2></div><div className="hallo-portal-links">{(Object.keys(portals) as (keyof typeof portals)[]).map(key => <a key={key} href={portals[key]} className={key === 'Shippers' ? 'hallo-primary' : 'hallo-ghost'}>{access[key]}<Icon name="arrow" size={19} /></a>)}</div></div></section>
   </main><footer className="hallo-footer"><div className="hallo-wrap hallo-footer-inner"><div className="hallo-footer-brand">HALLO<span>TRUCK</span><small>SMART LOGISTICS</small></div><span>© {ui.footer}</span><span>EN · OR · AM</span></div></footer>
 </div>;
};