import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowRight, Camera as CameraIcon, Check, ChevronRight, CircleHelp,
  ClipboardList, Cloud, Database, Eye, EyeOff, LockKeyhole, LogOut, MapPin,
  Monitor, Plus, RefreshCw, BarChart3, ShieldCheck, Smartphone, Volume2, X
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { api, Analytics, AuthUser, Camera, Incident, Ward } from './api';

type Page = 'overview' | 'cameras' | 'mobile' | 'incidents' | 'analytics';

const navItems: { id: Page; label: string; icon: typeof Activity }[] = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'cameras', label: 'CCTV cameras', icon: Monitor },
  { id: 'mobile', label: 'Mobile monitoring', icon: Smartphone },
  { id: 'incidents', label: 'Incidents', icon: ClipboardList },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 }
];

function App() {
  const [page, setPage] = useState<Page>('overview');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [apiStatus, setApiStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [notice, setNotice] = useState('');
  const [pageLoading, setPageLoading] = useState(false);
  const pageLoadingTimer = useRef<number | undefined>(undefined);

  const navigate = (nextPage: Page) => {
    if (nextPage === page) return;
    setPage(nextPage);
    setPageLoading(true);
    if (pageLoadingTimer.current !== undefined) window.clearTimeout(pageLoadingTimer.current);
    pageLoadingTimer.current = window.setTimeout(() => setPageLoading(false), 350);
  };

  useEffect(() => {
    let active = true;
    const expireSession = () => { setUser(null); setPage('overview'); setPageLoading(false); };
    window.addEventListener('cleancity:session-expired', expireSession);
    if (!api.getAuthToken()) {
      setAuthReady(true);
      return () => {
        active = false;
        if (pageLoadingTimer.current !== undefined) window.clearTimeout(pageLoadingTimer.current);
        window.removeEventListener('cleancity:session-expired', expireSession);
      };
    }
    api.currentUser().then(setUser).catch(() => api.clearAuthToken()).finally(() => {
      if (active) setAuthReady(true);
    });
    return () => {
      active = false;
      window.removeEventListener('cleancity:session-expired', expireSession);
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const [cameraRows, incidentRows] = await Promise.all([api.cameras(), api.incidents()]);
      const liveRows = await Promise.all(cameraRows.map(async camera => {
        if (!camera.webrtc_url) return camera;
        try { return { ...camera, ...(await api.cameraStreamStatus(camera.id)) }; } catch { return camera; }
      }));
      setCameras(liveRows);
      setIncidents(incidentRows);
      setApiStatus('online');
    } catch (error) {
      setApiStatus('offline');
      setNotice(error instanceof Error ? error.message : 'Could not connect to API.');
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    refresh();
    const timer = window.setInterval(refresh, 10000);
    return () => window.clearInterval(timer);
  }, [refresh, user]);

  const login = async (email: string, password: string, remember: boolean) => {
    setLoginError('');
    try { setUser(await api.login(email, password, remember)); }
    catch (error) { setLoginError(error instanceof Error ? error.message : 'Could not sign in.'); }
  };

  const logout = () => {
    api.clearAuthToken();
    setUser(null);
    setPage('overview');
    setPageLoading(false);
  };

  const handleSaved = async (message: string) => {
    setNotice(message);
    await refresh();
    window.setTimeout(() => setNotice(''), 5000);
  };

  const newIncidents = incidents.filter(item => item.status === 'new').length;
  const mobileSources = cameras.filter(item => item.source_type === 'mobile').length;
  const visibleNav = navItems.filter(item => item.id !== 'mobile' || user?.role !== 'viewer');

  if (!authReady) return <LoginLoading />;
  if (!user) return <LoginScreen onLogin={login} error={loginError} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark logo-mark"><img src="/cleancity-logo.png" alt="CleanCity logo" /></div>
          <div><strong>CleanCity</strong><span>SMART WASTE MONITORING</span></div>
        </div>
        <div className="nav-caption">WORKSPACE</div>
        <nav>
          {visibleNav.map(item => {
            const Icon = item.icon;
            return <button key={item.id} className={`nav-link ${page === item.id ? 'active' : ''}`}
              onClick={() => navigate(item.id)}>
              <Icon size={18} /><span>{item.label}</span>
              {item.id === 'incidents' && newIncidents > 0 && <em>{newIncidents}</em>}
            </button>;
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="secure-note"><ShieldCheck size={17} /><div><b>Privacy-first monitoring</b><small>No face identification is used.</small></div></div>
          <div className="profile"><div className="avatar">{user.full_name.slice(0, 2).toUpperCase()}</div><div><b>{user.full_name}</b><small>{user.role} workspace</small></div></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="mobile-brand"><div className="brand-mark logo-mark"><img src="/cleancity-logo.png" alt="" /></div><b>CleanCity</b></div>
          <div className="breadcrumb"><button className="breadcrumb-home" onClick={() => navigate('overview')}>Workspace</button> <ChevronRight size={14} /> <strong>{navItems.find(x => x.id === page)?.label}</strong></div>
          <div className="top-actions">
            <span className={`connection ${apiStatus}`}><i />{apiStatus === 'online' ? 'API connected' : apiStatus === 'offline' ? 'API offline' : 'Checking API'}</span>
            <button className="icon-button" title="Refresh data" onClick={refresh}><RefreshCw size={17} /></button>
            <button className="icon-button" title="Sign out" onClick={logout}><LogOut size={17} /></button>
          </div>
        </header>

        {pageLoading && <div className="page-transition-loader" role="status" aria-label="Loading page">
          <div className="auth-loading-mark"><img src="/cleancity-logo.png" alt="" /><span /></div>
        </div>}
        {notice && <div className="toast"><Check size={16} />{notice}<button onClick={() => setNotice('')}><X size={15} /></button></div>}

        {page === 'overview' && <Overview cameras={cameras} incidents={incidents} mobileSources={mobileSources}
          newIncidents={newIncidents} onNavigate={navigate} role={user.role} />}
        {page === 'cameras' && <CameraManagement cameras={cameras} onSaved={handleSaved} canManage={user.role === 'admin'} />}
        {page === 'mobile' && user.role !== 'viewer' && <MobileMonitoring onSaved={handleSaved} canReport />}
        {page === 'incidents' && <IncidentManagement incidents={incidents} onRefresh={refresh} onSaved={handleSaved} canManage={user.role !== 'viewer'} />}
        {page === 'analytics' && <AnalyticsDashboard />}
      </main>
    </div>
  );
}

function LoginLoading() {
  return <main className="auth-shell auth-login-loader grid min-h-screen place-items-center text-white" role="status">
    <div className="auth-loading-mark"><img src="/cleancity-logo.png" alt="" /><span /></div>
    <span className="sr-only">Checking your session</span>
  </main>;
}

function LoginScreen({ onLogin, error }: {
  onLogin: (email: string, password: string, remember: boolean) => Promise<void>; error: string
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const reduceMotion = useReducedMotion();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try { await onLogin(email, password, remember); }
    finally { setSubmitting(false); }
  };

  return <main className="sw-login">
    <section className="sw-showcase" aria-label="Chanakya Smart City waste monitoring">
      <div className="sw-showcase-grid" aria-hidden="true" />
      <div className="sw-brand">
        <span className="sw-brand-icon"><img src="/cleancity-logo.png" alt="" /></span>
        <span>CHANAKYA <span className="sw-brand-highlight">SMART CITY</span><small>SMART WASTE INTELLIGENCE</small></span>
      </div>
      <div className="sw-showcase-body">
        <div className="sw-eyebrow"><span className="sw-live-dot" /> CITY OPERATIONS PLATFORM <span className="sw-eyebrow-line" /></div>
        <h1>Smarter cities.<br /><span>Cleaner tomorrow.</span></h1>
        <p></p>
        <div className="sw-visual sw-visual-photo" role="img" aria-label="Illustration of smart waste collection monitored by a city camera">
          <img className="sw-scene-image" src="/face-detection-garbage.png" alt="" />
          <div className="sw-scene-status">
            <span className="sw-live-dot" /> LIVE WASTE MONITORING
            <span className="sw-scene-status-check"><ShieldCheck size={14} /> Waste event detected</span>
          </div>
        </div>
        <div className="sw-showcase-footer">
          <div><ShieldCheck size={18} /><span>Privacy-first monitoring</span></div>
          <div className="sw-footer-divider" />
          <div><span className="sw-mini-dot" /> No face identification</div>
        </div>
      </div>
      <div className="sw-showcase-bottom">INTELLIGENT CITY OPERATIONS <span>CHANAKYA · INDIA</span></div>
    </section>

    <section className="sw-auth-panel" aria-labelledby="login-title">
      <div className="sw-auth-content">
        <div className="sw-auth-mark"><LockKeyhole size={23} /></div>
        <div className="sw-auth-intro">
          <div className="sw-auth-kicker">WELCOME BACK</div>
          <h2 id="login-title">Sign in to your account<span>.</span></h2>
          <p>Enter your credentials to access your monitoring dashboard.</p>
        </div>
        <form onSubmit={submit}>
          <div className="sw-field">
            <label htmlFor="login-email">Email address</label>
            <input id="login-email" type="email" name="email" autoComplete="username"
              placeholder="Enter your email address" value={email}
              onChange={event => setEmail(event.target.value)} required />
          </div>
          <div className="sw-field">
            <div className="sw-label-row"><label htmlFor="login-password">Password</label></div>
            <div className="sw-password-wrap">
              <input id="login-password" name="password" type={showPassword ? 'text' : 'password'}
                autoComplete="current-password" placeholder="Enter your password" value={password}
                onChange={event => setPassword(event.target.value)} required />
              <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(value => !value)}>
                {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
          </div>
          <div className="sw-form-options">
            <label className="sw-remember"><input type="checkbox" checked={remember}
              onChange={event => setRemember(event.target.checked)} /><span>Remember me</span></label>
            <span className="sw-help-text">Contact your administrator for access</span>
          </div>
          <AnimatePresence initial={false}>
            {error && <motion.p className="sw-error" role="alert" initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>{error}</motion.p>}
          </AnimatePresence>
          <motion.button className="sw-submit" type="submit" disabled={submitting}
            whileHover={submitting || reduceMotion ? undefined : { y: -2 }}
            whileTap={submitting || reduceMotion ? undefined : { scale: .99 }}>
            {submitting ? 'Signing in…' : 'Sign in to dashboard'}
            {submitting ? <motion.span className="sw-spinner" animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: 'linear' }} /> : <ArrowRight size={19} />}
          </motion.button>
        </form>
        <div className="sw-secure-note"><ShieldCheck size={17} /><span>Protected access · Authorized personnel only</span></div>
      </div>
      <footer className="sw-auth-footer"><span>© {new Date().getFullYear()} Chanakya Smart City</span><span>Privacy-first monitoring</span></footer>
    </section>
  </main>;
}

function PageHeading({ eyebrow, title, description, action }: {
  eyebrow: string; title: string; description: string; action?: React.ReactNode
}) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

function Overview({ cameras, incidents, mobileSources, newIncidents, onNavigate, role }: {
  cameras: Camera[]; incidents: Incident[]; mobileSources: number; newIncidents: number;
  onNavigate: (page: Page) => void;
  role: AuthUser['role'];
}) {
  return <div className="content">
    <PageHeading eyebrow="CITY OPERATIONS / OVERVIEW" title="Good morning, team"
      description="Monitor registered sources, review reported incidents and manage field devices."
      action={role !== 'viewer' && <button className="primary-button" onClick={() => onNavigate('mobile')}><Smartphone size={17} /> Open mobile monitor</button>} />
    <div className="stat-grid">
      <StatCard label="Registered cameras" value={cameras.length} helper="CCTV + mobile devices" icon={<CameraIcon />} tone="blue" />
      <StatCard label="Mobile sources" value={mobileSources} helper="Registered field devices" icon={<Smartphone />} tone="violet" />
      <StatCard label="Incidents logged" value={incidents.length} helper="All recorded events" icon={<ClipboardList />} tone="mint" />
      <StatCard label="Awaiting review" value={newIncidents} helper="New incidents" icon={<AlertTriangle />} tone="amber" />
    </div>
    <div className="overview-grid">
      <section className="panel">
        <div className="panel-heading"><div><h2>Recent incidents</h2><p>Latest activity from registered sources</p></div>
          <button className="text-button" onClick={() => onNavigate('incidents')}>View all <ChevronRight size={15} /></button></div>
        {incidents.length === 0 ? <EmptyState title="No incidents yet" text="A manually captured mobile test incident will appear here." /> :
          <div className="incident-list">{incidents.slice(0, 5).map(item => <IncidentRow key={item.id} item={item} />)}</div>}
      </section>
      <section className="panel quick-panel">
        <div className="panel-heading"><div><h2>Quick actions</h2><p>Continue your monitoring setup</p></div></div>
        {role !== 'viewer' && <button className="quick-action" onClick={() => onNavigate('mobile')}><span className="quick-icon blue"><Smartphone /></span><span><b>Test mobile monitoring</b><small>Camera, GPS and phone speaker</small></span><ChevronRight /></button>}
        {role === 'admin' && <button className="quick-action" onClick={() => onNavigate('cameras')}><span className="quick-icon violet"><CameraIcon /></span><span><b>Register a CCTV camera</b><small>Add a fixed camera and location</small></span><ChevronRight /></button>}
        <div className="phase-note"><div className="phase-pill">PHASE 1</div><b>Manual monitoring is ready to test</b><p>AI-based garbage and throwing-action detection is planned for Phase 2.</p></div>
      </section>
    </div>
  </div>;
}

function StatCard({ label, value, helper, icon, tone }: {
  label: string; value: number; helper: string; icon: React.ReactNode; tone: string
}) {
  return <div className="stat-card"><div className={`stat-icon ${tone}`}>{icon}</div><div className="stat-label">{label}</div>
    <div className="stat-value">{value}</div><div className="stat-helper">{helper}</div></div>;
}

function CameraManagement({ cameras, onSaved, canManage }: { cameras: Camera[]; onSaved: (message: string) => void; canManage: boolean }) {
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [wards, setWards] = useState<Ward[]>([]);
  const [form, setForm] = useState({ camera_name: '', camera_code: '', source_type: 'wifi_cctv', ward_id: '', area_description: '', latitude: '', longitude: '', stream_url: '' });
  useEffect(() => { api.wards().then(setWards).catch(() => setWards([])); }, []);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    try {
      await api.createCamera(form);
      setForm({ camera_name: '', camera_code: '', source_type: 'wifi_cctv', ward_id: '', area_description: '', latitude: '', longitude: '', stream_url: '' });
      setShowForm(false); onSaved('Camera registered successfully.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save camera.'); }
  };
  return <div className="content">
    <PageHeading eyebrow="DEVICE MANAGEMENT" title="Camera sources" description="View and manage RTSP or RTMP camera streams and source locations."
      action={canManage && <button className="primary-button" onClick={() => setShowForm(!showForm)}><Plus size={17} /> Add camera</button>} />
    {canManage && showForm && <section className="panel form-panel"><div className="panel-heading"><div><h2>Register camera</h2><p>Enter the source details and installation location.</p></div><button className="icon-button" onClick={() => setShowForm(false)}><X /></button></div>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Camera name (optional)"><input value={form.camera_name} onChange={e => setForm({ ...form, camera_name: e.target.value })} placeholder="e.g. Market Road Camera" /></Field>
        <Field label="Camera code (optional)"><input value={form.camera_code} onChange={e => setForm({ ...form, camera_code: e.target.value })} placeholder="e.g. CCTV-W01-01" /></Field>
        <Field label="Ward (for automatic incident assignment)"><select value={form.ward_id} onChange={e => setForm({ ...form, ward_id: e.target.value })}><option value="">Select ward</option>{wards.map(ward => <option key={ward.id} value={ward.id}>{ward.ward_name}</option>)}</select></Field>
        <Field label="Source type"><select value={form.source_type} onChange={e => setForm({ ...form, source_type: e.target.value })}><option value="wifi_cctv">Wi-Fi CCTV</option><option value="mobile">Mobile device</option></select></Field>
        <Field label="Area description"><input value={form.area_description} onChange={e => setForm({ ...form, area_description: e.target.value })} placeholder="Ward, road or landmark" /></Field>
        <Field label="Latitude"><input value={form.latitude} onChange={e => setForm({ ...form, latitude: e.target.value })} placeholder="Optional" /></Field>
        <Field label="Longitude"><input value={form.longitude} onChange={e => setForm({ ...form, longitude: e.target.value })} placeholder="Optional" /></Field>
        <Field label="RTSP / RTMP stream URL (required)"><input required className="wide" value={form.stream_url} onChange={e => setForm({ ...form, stream_url: e.target.value })} placeholder="rtsp://user:password@192.168.1.20:554/stream1 or rtmp://host/live/camera" /></Field>
        <p className="field-hint wide">Paste the full source URL (including stream ID/path). Credentials stay on the backend; use trusted camera networks.</p>
        {error && <div className="form-error wide">{error}</div>}
        <div className="form-actions wide"><button className="primary-button" type="submit">Save camera</button></div>
      </form>
    </section>}
    <section className="panel"><div className="panel-heading"><div><h2>Live camera wall</h2><p>WebRTC playback from registered RTSP / RTMP sources</p></div></div>
      {cameras.filter(c => c.webrtc_url).length === 0 ? <EmptyState title="No stream is configured yet" text="Add a camera with its RTSP or RTMP URL. Install and run MediaMTX natively (no Docker) to enable browser playback." /> :
        <div className="stream-grid">{cameras.filter(c => c.webrtc_url).map(c => <article className="stream-card" key={c.id}><div className="stream-frame"><iframe src={`${c.webrtc_url}?autoplay=true&muted=true`} title={`${c.camera_name} live stream`} allow="autoplay; fullscreen; picture-in-picture" loading="lazy" /><span className={`stream-live ${c.stream_status}`}>{c.stream_status}</span></div><div className="stream-meta"><b>{c.camera_name}</b><small>{c.camera_code} · {c.stream_protocol || 'Stream'}</small></div></article>)}</div>}
    </section>
    <section className="panel"><div className="panel-heading"><div><h2>Registered sources</h2><p>{cameras.length} source(s) configured</p></div></div>
      {cameras.length === 0 ? <EmptyState title="No cameras registered" text="Add a fixed CCTV source or use Mobile Monitoring to register a phone automatically." /> :
        <div className="table-wrap"><table><thead><tr><th>Source</th><th>Code</th><th>Protocol</th><th>Ward / area</th><th>Status</th><th>Live view</th></tr></thead><tbody>
          {cameras.map(c => <tr key={c.id}><td><b>{c.camera_name}</b></td><td>{c.camera_code}</td><td><span className="type-chip">{c.stream_protocol || (c.source_type === 'mobile' ? 'Mobile' : 'CCTV')}</span></td><td><b>{c.ward_name || 'Unassigned'}</b><small className="cell-sub">{c.area_description || '—'}</small></td><td><span className={`status ${c.stream_status}`}>{c.stream_status}</span></td><td>{c.webrtc_url ? <a className="evidence-link" href={c.webrtc_url} target="_blank" rel="noreferrer">Open stream</a> : '—'}</td></tr>)}
        </tbody></table></div>}
    </section>
  </div>;
}

function MobileMonitoring({ onSaved, canReport }: { onSaved: (message: string) => void; canReport: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [location, setLocation] = useState<{ latitude: number; longitude: number; accuracy?: number } | null>(null);
  const [locationMessage, setLocationMessage] = useState('Location has not been requested.');
  const [cameraMessage, setCameraMessage] = useState('');
  const [speakerMessage, setSpeakerMessage] = useState('');
  const [description, setDescription] = useState('Manual mobile monitoring test incident');
  const [snapshot, setSnapshot] = useState<Blob | null>(null);
  const [snapshotPreview, setSnapshotPreview] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deviceId] = useState(() => {
    const key = 'cleancity-mobile-device-id';
    let id = localStorage.getItem(key);
    if (!id) { id = `phone-${crypto.randomUUID()}`; localStorage.setItem(key, id); }
    return id;
  });

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStreaming(false);
  }, []);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (snapshotPreview) URL.revokeObjectURL(snapshotPreview);
  }, [snapshotPreview]);

  const startCamera = async (mode = facingMode) => {
    setError(''); setCameraMessage('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is unavailable. Use a supported browser and HTTPS (or localhost).');
      return;
    }
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setFacingMode(mode); setStreaming(true); setCameraMessage('Camera is active. Preview only; AI detection is not running.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to start camera. Check browser permissions.');
    }
  };

  const switchCamera = async () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    await startCamera(next);
  };

  const getLocation = () => {
    setError('');
    if (!navigator.geolocation) { setLocationMessage('Geolocation is not supported by this browser.'); return; }
    setLocationMessage('Requesting location permission…');
    navigator.geolocation.getCurrentPosition(
      position => {
        const coords = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy };
        setLocation(coords);
        setLocationMessage(`Location received · accuracy about ${Math.round(coords.accuracy || 0)} m`);
      },
      err => setLocationMessage(err.code === 1 ? 'Location permission was denied.' : 'Could not get location. Check GPS and try again.'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
    );
  };

  const testSpeaker = () => {
    setSpeakerMessage('');
    if (!('speechSynthesis' in window)) { setSpeakerMessage('Speech synthesis is not supported in this browser.'); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance('Please do not throw garbage. Keep our city clean.');
    utterance.lang = 'en-IN';
    utterance.rate = 0.92;
    utterance.onend = () => setSpeakerMessage('Voice warning playback finished.');
    utterance.onerror = () => setSpeakerMessage('Voice playback failed. Check phone volume and browser audio settings.');
    window.speechSynthesis.speak(utterance);
    setSpeakerMessage('Playing test warning through this device’s speaker…');
  };

  const captureSnapshot = () => {
    const video = videoRef.current;
    if (!video || !streaming || !video.videoWidth) { setError('Start the camera and wait for the preview before capturing.'); return; }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) { setError('Could not capture the camera frame.'); return; }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) { setError('Could not create snapshot.'); return; }
      setSnapshot(blob);
      setSnapshotPreview(old => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
      setError('');
    }, 'image/jpeg', 0.86);
  };

  const saveIncident = async () => {
    if (!snapshot) { setError('Capture a snapshot before saving the test incident.'); return; }
    setSaving(true); setError('');
    const form = new FormData();
    form.append('snapshot', snapshot, 'mobile-snapshot.jpg');
    form.append('description', description);
    form.append('device_identifier', deviceId);
    form.append('camera_name', 'CleanCity mobile device');
    if (location) {
      form.append('latitude', String(location.latitude));
      form.append('longitude', String(location.longitude));
    }
    try {
      await api.saveMobileIncident(form);
      setSnapshot(null);
      if (snapshotPreview) URL.revokeObjectURL(snapshotPreview);
      setSnapshotPreview('');
      onSaved('Mobile test incident and snapshot saved to PostgreSQL.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save incident.');
    } finally { setSaving(false); }
  };

  return <div className="content">
    <PageHeading eyebrow="FIELD DEVICE / PHASE 1" title="Mobile monitoring" description="Use this phone or computer camera to preview, capture a test incident, and test GPS and voice output." />
    <div className="phase-banner"><div className="phase-banner-icon"><CircleHelp /></div><div><b>Phase 1 · Manual testing</b><p>Camera preview, GPS, speaker test and manual incident upload are available. Automatic garbage or throwing-action detection is a Phase 2 AI feature.</p></div></div>
    <div className="mobile-layout">
      <section className="panel camera-panel">
        <div className="panel-heading"><div><h2><CameraIcon size={18} /> Live camera preview</h2><p>{streaming ? 'Camera stream is active on this device' : 'Camera is currently stopped'}</p></div><span className={`live-pill ${streaming ? 'on' : ''}`}><i />{streaming ? 'LIVE PREVIEW' : 'OFFLINE'}</span></div>
        <div className="video-stage">
          <video ref={videoRef} autoPlay playsInline muted />
          {!streaming && <div className="video-placeholder"><div className="placeholder-icon"><CameraIcon size={30} /></div><b>Camera preview is off</b><span>Start the camera to view this device.</span></div>}
          {streaming && <div className="camera-overlay"><span><i /> PREVIEW ONLY</span><span>{facingMode === 'environment' ? 'REAR CAMERA' : 'FRONT CAMERA'}</span></div>}
        </div>
        <div className="camera-controls">
          {!streaming ? <button className="primary-button" onClick={() => startCamera()}><CameraIcon size={17} /> Start camera</button> :
            <button className="danger-button" onClick={stopCamera}><X size={17} /> Stop camera</button>}
          <button className="secondary-button" onClick={switchCamera} disabled={!streaming}><RefreshCw size={16} /> Switch camera</button>
          <button className="secondary-button" onClick={captureSnapshot} disabled={!streaming}><CameraIcon size={16} /> Capture snapshot</button>
        </div>
        {cameraMessage && <div className="inline-success"><Check size={15} />{cameraMessage}</div>}
        {snapshotPreview && <div className="snapshot-preview"><img src={snapshotPreview} alt="Captured mobile camera snapshot" /><div><b>Snapshot ready</b><small>Review the captured frame below before saving.</small></div><button className="icon-button" onClick={() => { setSnapshot(null); URL.revokeObjectURL(snapshotPreview); setSnapshotPreview(''); }}><X size={16} /></button></div>}
      </section>

      <div className="mobile-side">
        <section className="panel tool-card"><div className="tool-heading"><span className="tool-icon mint"><MapPin /></span><div><h2>Phone GPS location</h2><p>Uses this device’s location permission</p></div></div>
          <button className="secondary-button full-button" onClick={getLocation}><MapPin size={16} /> Get phone location</button>
          <div className="tool-result">{locationMessage}</div>
          {location && <div className="coordinate-grid"><div><small>LATITUDE</small><b>{location.latitude.toFixed(6)}</b></div><div><small>LONGITUDE</small><b>{location.longitude.toFixed(6)}</b></div></div>}
        </section>
        <section className="panel tool-card"><div className="tool-heading"><span className="tool-icon violet"><Volume2 /></span><div><h2>Phone speaker</h2><p>Test the spoken warning message</p></div></div>
          <div className="voice-quote">“Please do not throw garbage. Keep our city clean.”</div>
          <button className="secondary-button full-button" onClick={testSpeaker}><Volume2 size={16} /> Test phone speaker</button>
          {speakerMessage && <div className="tool-result">{speakerMessage}</div>}
        </section>
        {canReport && <section className="panel tool-card"><div className="tool-heading"><span className="tool-icon blue"><Database /></span><div><h2>Save test incident</h2><p>Upload snapshot and optional GPS to API</p></div></div>
          <label className="field-label">Incident description</label>
          <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} />
          <div className="save-meta"><span>{snapshot ? 'Snapshot attached' : 'Snapshot required'}</span><span>{location ? 'GPS attached' : 'GPS optional'}</span></div>
          <button className="primary-button full-button" onClick={saveIncident} disabled={!snapshot || saving}><Cloud size={17} />{saving ? 'Saving incident…' : 'Capture & save test incident'}</button>
          {error && <div className="form-error">{error}</div>}
        </section>}
      </div>
    </div>
    <div className="privacy-footnote"><ShieldCheck size={16} /><span>Privacy note: this app records an operator-captured snapshot only. It does not identify people or run face recognition.</span></div>
  </div>;
}

function IncidentManagement({ incidents, onRefresh, onSaved, canManage }: {
  incidents: Incident[]; onRefresh: () => Promise<void>; onSaved: (message: string) => void; canManage: boolean
}) {
  const [updating, setUpdating] = useState<number | null>(null);
  const update = async (id: number, status: string) => {
    setUpdating(id);
    try { await api.updateIncidentStatus(id, status); await onRefresh(); onSaved('Incident status updated.'); }
    catch (e) { onSaved(e instanceof Error ? e.message : 'Could not update incident.'); }
    finally { setUpdating(null); }
  };
  const completeCleanup = async (id: number) => {
    const notes = window.prompt('Add cleanup / verification notes (optional):');
    if (notes === null) return;
    setUpdating(id);
    try { await api.recordCleanup(id, notes); await onRefresh(); onSaved('Cleanup recorded and incident resolved.'); }
    catch (e) { onSaved(e instanceof Error ? e.message : 'Could not record cleanup.'); }
    finally { setUpdating(null); }
  };
  return <div className="content">
    <PageHeading eyebrow="OPERATIONS / REVIEW" title="Incident management" description="Review AI-generated and manually captured incidents, verify evidence, and track ward response." />
    <section className="panel"><div className="panel-heading"><div><h2>Incident register</h2><p>{incidents.length} latest incident(s)</p></div></div>
      {incidents.length === 0 ? <EmptyState title="No incidents recorded" text="AI detections and manual field reports will appear here for operator verification." /> :
        <div className="table-wrap"><table><thead><tr><th>Evidence</th><th>Incident</th><th>Source</th><th>Ward / priority</th><th>Location</th><th>Time</th><th>Status</th><th>Update / cleanup</th></tr></thead><tbody>
          {incidents.map(item => <tr key={item.id}>
            <td>{item.snapshot_path ? <EvidenceLink path={item.snapshot_path} /> : '—'}</td>
            <td><b>#{item.id} · {item.incident_type.replaceAll('_', ' ')}</b><small className="cell-sub">{item.description}</small></td>
            <td><span className="type-chip">{item.source_type === 'mobile' ? 'Mobile' : 'Wi-Fi CCTV'}</span></td>
            <td><b>{item.ward_name || 'Unassigned'}</b><small className="cell-sub">{item.priority || 'medium'} priority · {item.assignment_status || 'awaiting assignment'}</small></td>
            <td>{item.latitude && item.longitude ? `${Number(item.latitude).toFixed(4)}, ${Number(item.longitude).toFixed(4)}` : 'Not available'}</td>
            <td>{new Date(item.detected_at).toLocaleString()}</td>
            <td><span className={`status ${item.status}`}>{item.status.replaceAll('_', ' ')}</span></td>
            <td>{canManage ? <select disabled={updating === item.id} value={item.status} onChange={e => update(item.id, e.target.value)}>
              <option value="new">New</option><option value="reviewing">Reviewing</option><option value="verified">Verified</option><option value="false_alarm">False alarm</option><option value="resolved">Resolved</option>
            </select> : <span className={`status ${item.status}`}>{item.status.replaceAll('_', ' ')}</span>}{canManage && item.status !== 'resolved' && <button className="secondary-button" disabled={updating === item.id} onClick={() => completeCleanup(item.id)}>Record cleanup</button>}</td>
          </tr>)}
        </tbody></table></div>}
    </section>
  </div>;
}

function EvidenceLink({ path }: { path: string }) {
  const [error, setError] = useState('');
  return <><button className="text-button evidence-button" onClick={async () => {
    setError('');
    try { await api.openMedia(path); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open snapshot.'); }
  }}>View snapshot</button>{error && <small className="cell-sub">{error}</small>}</>;
}

function AnalyticsDashboard() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await api.analytics(days)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load analytics.'); }
    finally { setLoading(false); }
  }, [days]);
  useEffect(() => { load(); }, [load]);
  const maxDaily = Math.max(1, ...(data?.daily.map(x => x.total) || [1]));
  const maxType = Math.max(1, ...(data?.by_type.map(x => x.total) || [1]));
  const maxWard = Math.max(1, ...(data?.by_ward.map(x => x.total) || [1]));
  return <div className="content">
    <PageHeading eyebrow="INSIGHTS / PHASE 4" title="Analytics & performance" description="Understand incident patterns, ward-level workload and cleanup response over time."
      action={<div className="range-control"><select value={days} onChange={e => setDays(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select><button className="secondary-button" onClick={load} disabled={loading}><RefreshCw size={14}/> Refresh</button></div>} />
    {error && <div className="form-error">{error}</div>}
    {!data && loading ? <section className="panel">Loading analytics…</section> : data && <>
      <div className="stat-grid analytics-stats">
        <StatCard label="Total incidents" value={Number(data.summary.total)} helper={`Within ${days} days`} icon={<ClipboardList/>} tone="blue" />
        <StatCard label="Active incidents" value={Number(data.summary.active)} helper="New, reviewing or verified" icon={<Activity/>} tone="amber" />
        <StatCard label="Resolved" value={Number(data.summary.resolved)} helper="Marked as resolved" icon={<Check/>} tone="mint" />
        <StatCard label="False alarms" value={Number(data.summary.false_alarms)} helper="Operator-marked false alarms" icon={<ShieldCheck/>} tone="violet" />
      </div>
      <div className="analytics-grid">
        <section className="panel analytics-wide"><div className="panel-heading"><div><h2>Daily incident trend</h2><p>Detected incidents and resolved cases per day</p></div></div>
          {data.daily.every(x => !x.total) ? <EmptyState title="No incident activity" text="Daily trends will appear when incidents are recorded."/> : <div className="trend-chart">{data.daily.map(row => <div className="trend-column" key={row.day} title={`${row.day}: ${row.total} total, ${row.resolved} resolved`}><div className="trend-bars"><i style={{height:`${Math.max(row.total ? 5 : 0, row.total/maxDaily*100)}%`}}/><b style={{height:`${Math.max(row.resolved ? 5 : 0, row.resolved/maxDaily*100)}%`}}/></div><small>{new Date(`${row.day}T00:00:00`).toLocaleDateString(undefined,{day:'numeric',month: days===7?'short':undefined})}</small></div>)}</div>}
          <div className="chart-legend"><span><i/> Detected</span><span><i/> Resolved</span></div>
        </section>
        <section className="panel"><div className="panel-heading"><div><h2>Incident categories</h2><p>Most frequent detection types</p></div></div>
          {data.by_type.length===0 ? <EmptyState title="No categories yet" text="Incident types will be ranked here."/> : <div className="rank-list">{data.by_type.map(row=><div className="rank-row" key={row.incident_type}><div><b>{row.incident_type.replaceAll('_',' ')}</b><strong>{row.total}</strong></div><span><i style={{width:`${row.total/maxType*100}%`}}/></span></div>)}</div>}
        </section>
        <section className="panel"><div className="panel-heading"><div><h2>Ward performance</h2><p>Incident volume and completed cleanups</p></div></div>
          {data.by_ward.length===0 ? <EmptyState title="No ward data yet" text="Assign cameras to wards to make this breakdown more useful."/> : <div className="rank-list">{data.by_ward.map(row=><div className="rank-row" key={row.ward_name}><div><b>{row.ward_name}</b><strong>{row.resolved}/{row.total} resolved</strong></div><span><i style={{width:`${row.total/maxWard*100}%`}}/></span></div>)}</div>}
        </section>
        <section className="panel"><div className="panel-heading"><div><h2>Response snapshot</h2><p>Operational resolution indicators</p></div></div>
          <div className="response-metric"><span>Average time to cleanup</span><b>{data.summary.avg_resolution_minutes == null ? '—' : `${Math.round(Number(data.summary.avg_resolution_minutes))} min`}</b><small>Based on recorded cleanup completion times</small></div>
          <div className="status-breakdown">{data.by_status.map(row=><div key={row.status}><span className={`status ${row.status}`}>{row.status.replaceAll('_',' ')}</span><b>{row.total}</b></div>)}</div>
        </section>
      </div>
      <p className="analytics-footnote"><ShieldCheck size={14}/> Analytics are calculated from saved incidents and cleanup records. Empty charts mean there is no matching data in this period.</p>
    </>}
  </div>;
}

function IncidentRow({ item }: { item: Incident }) {
  return <div className="incident-row"><div className="incident-symbol"><AlertTriangle size={17} /></div><div className="incident-main"><b>#{item.id} · {item.incident_type.replaceAll('_', ' ')}</b><small>{item.description || 'No description'} · {item.source_type === 'mobile' ? 'Mobile' : 'Wi-Fi CCTV'}</small></div><span className={`status ${item.status}`}>{item.status}</span></div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><div className="empty-icon"><ClipboardList size={22} /></div><b>{title}</b><p>{text}</p></div>;
}

export default App;
