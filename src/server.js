import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 5000);
const uploadDir = path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads');
const maxUploadMb = Number(process.env.MAX_UPLOAD_MB || 8);
const mediaMtxApi = (process.env.MEDIAMTX_API_URL || '').replace(/\/$/, '');
const mediaMtxUser = process.env.MEDIAMTX_API_USER || '';
const mediaMtxPass = process.env.MEDIAMTX_API_PASSWORD || '';
const hlsPublicUrl = (process.env.MEDIAMTX_HLS_PUBLIC_URL || 'http://localhost:8888').replace(/\/$/, '');
const webrtcPublicUrl = (process.env.MEDIAMTX_WEBRTC_PUBLIC_URL || 'http://localhost:8889').replace(/\/$/, '');
const aiServiceToken = process.env.AI_SERVICE_TOKEN || '';
const notificationWebhookUrl = process.env.NOTIFICATION_WEBHOOK_URL || '';
const notificationWebhookToken = process.env.NOTIFICATION_WEBHOOK_TOKEN || '';
const jwtSecret = process.env.JWT_SECRET || '';
const bootstrapAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const bootstrapAdminPassword = process.env.ADMIN_PASSWORD || '';
const configuredFrontendOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173')
  .split(',').map(origin => origin.trim()).filter(Boolean).map(origin => new URL(origin).origin);
const frontendOrigins = new Set(configuredFrontendOrigins);
for (const origin of configuredFrontendOrigins) {
  const url = new URL(origin);
  if (url.hostname === 'localhost') {
    url.hostname = '127.0.0.1';
    frontendOrigins.add(url.origin);
  } else if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
    frontendOrigins.add(url.origin);
  }
}

async function configureMediaPath(pathName, sourceUrl) {
  if (!mediaMtxApi) return { configured: false, reason: 'MediaMTX API is not configured.' };
  const headers = { 'Content-Type': 'application/json' };
  if (mediaMtxUser || mediaMtxPass) headers.Authorization = `Basic ${Buffer.from(`${mediaMtxUser}:${mediaMtxPass}`).toString('base64')}`;
  const response = await fetch(`${mediaMtxApi}/v3/config/paths/add/${encodeURIComponent(pathName)}`, {
    method: 'POST', headers, body: JSON.stringify({ source: sourceUrl, sourceOnDemand: true })
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`MediaMTX could not configure this source (${response.status}). ${detail.slice(0, 240)}`);
  }
  return { configured: true };
}

fs.mkdirSync(uploadDir, { recursive: true });

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || frontendOrigins.has(origin))
}));
app.use(express.json({ limit: '7mb' }));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = file.mimetype === 'image/jpeg' ? '.jpg' : '.png';
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!['image/jpeg', 'image/png'].includes(file.mimetype)) {
      return cb(new Error('Only JPEG and PNG snapshots are allowed.'));
    }
    cb(null, true);
  }
});

const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, encodedHash) {
  const [scheme, salt, hash] = String(encodedHash || '').split('$');
  if (scheme !== 'scrypt' || !salt || !/^[a-f0-9]{128}$/i.test(hash || '')) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function createAuthToken(user) {
  if (!jwtSecret) throw new Error('JWT_SECRET is not configured.');
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    sub: Number(user.id),
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 8
  })).toString('base64url');
  const content = `${header}.${payload}`;
  const signature = crypto.createHmac('sha256', jwtSecret).update(content).digest('base64url');
  return `${content}.${signature}`;
}

function readAuthToken(token) {
  if (!jwtSecret || typeof token !== 'string') return null;
  const [header, payload, signature, extra] = token.split('.');
  if (!header || !payload || !signature || extra) return null;
  const content = `${header}.${payload}`;
  const expected = crypto.createHmac('sha256', jwtSecret).update(content).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!Number.isSafeInteger(claims.sub) || !Number.isInteger(claims.exp) || claims.exp <= Date.now() / 1000) return null;
    return claims;
  } catch {
    return null;
  }
}

async function ensureBootstrapAdmin() {
  if (!bootstrapAdminEmail || !bootstrapAdminPassword) return;
  const existing = await pool.query('SELECT id FROM users WHERE lower(email)=$1', [bootstrapAdminEmail]);
  if (existing.rowCount) return;
  await pool.query(`INSERT INTO users (full_name,email,password_hash,role)
    VALUES ('CleanCity Administrator',$1,$2,'admin') ON CONFLICT (email) DO NOTHING`,
    [bootstrapAdminEmail, hashPassword(bootstrapAdminPassword)]);
}

const requireAuth = asyncRoute(async (req, res, next) => {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '') || '';
  const claims = readAuthToken(token);
  if (!claims) return res.status(401).json({ message: 'Please sign in again.' });
  const result = await pool.query(`SELECT id, full_name, email, role FROM users
    WHERE id=$1 AND is_active=TRUE`, [claims.sub]);
  if (!result.rowCount) return res.status(401).json({ message: 'This account is inactive or no longer exists.' });
  req.user = { ...result.rows[0], id: Number(result.rows[0].id) };
  next();
});

const allowRoles = (...allowedRoles) => (req, res, next) => {
  if (!req.user || !allowedRoles.includes(req.user.role)) {
    return res.status(403).json({ message: 'Your account does not have permission to perform this action.' });
  }
  next();
};

app.use('/uploads', requireAuth, express.static(uploadDir, { fallthrough: false, maxAge: '1h' }));

const nullableNumber = (value) =>
  value === undefined || value === null || value === '' ? null : Number(value);

// Never send source URLs (which can contain camera passwords) to browser clients.
const publicCamera = (row) => { const { stream_url: _privateSourceUrl, ...safe } = row; return safe; };

app.get('/api/health', asyncRoute(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok', database: 'connected', service: 'CleanCity API' });
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  if (!jwtSecret || Buffer.byteLength(jwtSecret) < 32) {
    return res.status(503).json({ message: 'Authentication is not configured. Set a JWT_SECRET of at least 32 characters.' });
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password || password.length > 1024) {
    return res.status(400).json({ message: 'Enter a valid email address and password.' });
  }
  await ensureBootstrapAdmin();
  const result = await pool.query(`SELECT id, full_name, email, password_hash, role
    FROM users WHERE lower(email)=$1 AND is_active=TRUE`, [email]);
  const user = result.rows[0];
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ message: 'Invalid email or password.' });
  }
  if (!['admin', 'operator', 'viewer'].includes(user.role)) {
    return res.status(403).json({ message: 'This account has an unsupported role.' });
  }
  const { password_hash: _passwordHash, ...safeUser } = user;
  safeUser.id = Number(safeUser.id);
  res.json({ token: createAuthToken(user), user: safeUser });
}));

app.get('/api/auth/me', requireAuth, (req, res) => res.json(req.user));

app.get('/api/wards', requireAuth, asyncRoute(async (_req, res) => {
  const result = await pool.query('SELECT id, ward_name FROM wards ORDER BY ward_name');
  res.json(result.rows);
}));

app.get('/api/cameras', requireAuth, asyncRoute(async (_req, res) => {
  const result = await pool.query(`
    SELECT c.id, c.camera_name, c.camera_code, c.ward_id, c.area_description, c.latitude, c.longitude,
           c.source_type, c.device_identifier, c.stream_status, c.last_seen, c.is_active, c.created_at, c.updated_at,
           c.stream_protocol, c.media_path, c.playback_url, c.webrtc_url, w.ward_name
    FROM cameras c LEFT JOIN wards w ON w.id = c.ward_id
    ORDER BY c.created_at DESC
  `);
  res.json(result.rows);
}));

app.post('/api/cameras', requireAuth, allowRoles('admin'), asyncRoute(async (req, res) => {
  const {
    camera_name, camera_code, ward_id, area_description, latitude, longitude,
    stream_url, source_type = 'wifi_cctv', device_identifier
  } = req.body;

  const resolvedCameraName = camera_name?.trim() || `Camera ${new Date().toLocaleString('en-IN')}`;
  const resolvedCameraCode = camera_code?.trim() || `CAM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  if (!['wifi_cctv', 'mobile'].includes(source_type)) {
    return res.status(400).json({ message: 'Invalid source type.' });
  }
  let parsedStream = null;
  if (stream_url?.trim()) {
    try { parsedStream = new URL(stream_url.trim()); } catch { return res.status(400).json({ message: 'Enter a valid RTSP or RTMP stream URL.' }); }
    if (!['rtsp:', 'rtsps:', 'rtmp:', 'rtmps:'].includes(parsedStream.protocol)) {
      return res.status(400).json({ message: 'Only RTSP, RTSPS, RTMP and RTMPS source URLs are supported.' });
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`
      INSERT INTO cameras
        (camera_name, camera_code, ward_id, area_description, latitude, longitude,
         stream_url, source_type, device_identifier, stream_status, last_seen, stream_protocol)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULL,$11)
      RETURNING *
    `, [
      resolvedCameraName, resolvedCameraCode, ward_id || null, area_description || null,
      nullableNumber(latitude), nullableNumber(longitude), stream_url?.trim() || null,
      source_type, device_identifier || null, parsedStream ? 'connecting' : 'offline',
      parsedStream ? parsedStream.protocol.replace(':', '').toUpperCase() : null
    ]);
    const camera = result.rows[0];
    await client.query('COMMIT');

    if (parsedStream) {
      const pathName = `cleancity-${camera.id}`;
      try {
        const configured = await configureMediaPath(pathName, stream_url.trim());
        const playbackUrl = configured.configured ? `${hlsPublicUrl}/${pathName}/index.m3u8` : null;
        const webrtcUrl = configured.configured ? `${webrtcPublicUrl}/${pathName}` : null;
        const updated = await pool.query(`UPDATE cameras SET media_path=$1, playback_url=$2, webrtc_url=$3, stream_status=$4, last_seen=NOW() WHERE id=$5 RETURNING *`,
          [pathName, playbackUrl, webrtcUrl, configured.configured ? 'connecting' : 'pending_setup', camera.id]);
        return res.status(201).json({ ...publicCamera(updated.rows[0]), stream_setup: configured });
      } catch (error) {
        await pool.query(`UPDATE cameras SET stream_status='error' WHERE id=$1`, [camera.id]);
        return res.status(201).json({ ...publicCamera(camera), stream_status: 'error', stream_setup_error: error.message });
      }
    }
    res.status(201).json(publicCamera(camera));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}));

app.get('/api/cameras/:id/stream-status', requireAuth, asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT id, stream_status, playback_url, webrtc_url, stream_protocol FROM cameras WHERE id=$1', [req.params.id]);
  if (!result.rowCount) return res.status(404).json({ message: 'Camera not found.' });
  const camera = result.rows[0];
  if (camera.media_path && mediaMtxApi) {
    const headers = {};
    if (mediaMtxUser || mediaMtxPass) headers.Authorization = `Basic ${Buffer.from(`${mediaMtxUser}:${mediaMtxPass}`).toString('base64')}`;
    try {
      const response = await fetch(`${mediaMtxApi}/v3/paths/get/${encodeURIComponent(camera.media_path)}`, { headers, signal: AbortSignal.timeout(2500) });
      if (response.ok) {
        const data = await response.json();
        const online = Boolean(data.ready);
        await pool.query("UPDATE cameras SET stream_status=$1, last_seen=CASE WHEN $1='online' THEN NOW() ELSE last_seen END WHERE id=$2", [online ? 'online' : 'connecting', camera.id]);
        camera.stream_status = online ? 'online' : 'connecting';
      }
    } catch { /* retain last known stream state when MediaMTX is unreachable */ }
  }
  res.json(camera);
}));


// Private service-to-service endpoints. The AI token is never sent to the browser.
function requireAiService(req, res, next) {
  const supplied = req.headers.authorization?.replace(/^Bearer\s+/i, '') || '';
  if (!aiServiceToken || supplied !== aiServiceToken) return res.status(401).json({ message: 'AI service is not authorized.' });
  next();
}

app.get('/api/internal/ai/cameras', requireAiService, asyncRoute(async (_req, res) => {
  const result = await pool.query(`SELECT id, camera_name, camera_code, stream_url, ward_id, latitude, longitude
    FROM cameras WHERE is_active=TRUE AND stream_url IS NOT NULL ORDER BY id`);
  res.json(result.rows);
}));

app.post('/api/internal/ai/events', requireAiService, asyncRoute(async (req, res) => {
  const { camera_id, incident_type, description, confidence, snapshot_base64, detected_at, fingerprint } = req.body;
  const allowedTypes = ['garbage_detected', 'bin_overflow', 'suspected_throwing', 'waste_accumulation'];
  if (!allowedTypes.includes(incident_type)) return res.status(400).json({ message: 'Unsupported AI incident type.' });
  if (!Number.isFinite(Number(confidence)) || Number(confidence) < 0 || Number(confidence) > 1) return res.status(400).json({ message: 'Confidence must be between 0 and 1.' });
  const cam = await pool.query('SELECT id, ward_id, latitude, longitude FROM cameras WHERE id=$1', [camera_id]);
  if (!cam.rowCount) return res.status(404).json({ message: 'Camera not found.' });
  // Deduplicate repeated detections from adjacent frames using a short fingerprint window.
  if (fingerprint) {
    const dupe = await pool.query(`SELECT id FROM incidents WHERE event_fingerprint=$1 AND detected_at > NOW() - INTERVAL '90 seconds' LIMIT 1`, [fingerprint]);
    if (dupe.rowCount) return res.json({ duplicate: true, incident_id: dupe.rows[0].id });
  }
  let snapshotPath = null;
  if (snapshot_base64) {
    const raw = String(snapshot_base64).replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(raw, 'base64');
    if (buffer.length > 5 * 1024 * 1024) return res.status(413).json({ message: 'AI evidence image exceeds 5 MB.' });
    const filename = `ai-${Date.now()}-${crypto.randomUUID()}.jpg`;
    await fs.promises.writeFile(path.join(uploadDir, filename), buffer);
    snapshotPath = `/uploads/${filename}`;
  }
  const priority = incident_type === 'suspected_throwing' ? 'high' : incident_type === 'bin_overflow' ? 'medium' : 'medium';
  const result = await pool.query(`INSERT INTO incidents
    (camera_id, incident_type, description, latitude, longitude, confidence, source_type, snapshot_path, detected_at, priority, event_fingerprint)
    VALUES ($1,$2,$3,$4,$5,$6,'wifi_cctv',$7,COALESCE($8::timestamptz,NOW()),$9,$10) RETURNING *`,
    [camera_id, incident_type, description || 'AI detection requires operator verification', cam.rows[0].latitude, cam.rows[0].longitude, Number(confidence), snapshotPath, detected_at || null, priority, fingerprint || null]);
  const incident = result.rows[0];
  if (snapshotPath) await pool.query("INSERT INTO incident_media (incident_id,media_type,storage_path) VALUES ($1,'image',$2)", [incident.id, snapshotPath]);
  await pool.query(`INSERT INTO ai_detection_events (camera_id,model_name,model_version,detection_class,confidence,incident_id,event_at) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::timestamptz,NOW()))`, [camera_id, req.body.model_name || 'custom-yolo', req.body.model_version || null, incident_type, Number(confidence), incident.id, detected_at || null]);
  if (cam.rows[0].ward_id) await pool.query(`INSERT INTO incident_assignments (incident_id, ward_id, assignment_status) VALUES ($1,$2,'assigned') ON CONFLICT (incident_id) DO NOTHING`, [incident.id, cam.rows[0].ward_id]);
  await pool.query(`INSERT INTO alerts (incident_id,message,channel,playback_status) VALUES ($1,$2,'webhook','queued')`, [incident.id, `New ${incident_type.replaceAll('_',' ')} incident #${incident.id}`]);
  if (notificationWebhookUrl) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (notificationWebhookToken) headers.Authorization = `Bearer ${notificationWebhookToken}`;
      const response = await fetch(notificationWebhookUrl, { method: 'POST', headers, body: JSON.stringify({ event: 'cleancity.incident.created', incident, ward_id: cam.rows[0].ward_id }) , signal: AbortSignal.timeout(5000) });
      await pool.query("UPDATE alerts SET playback_status=$1 WHERE incident_id=$2 AND channel='webhook'", [response.ok ? 'sent' : 'failed', incident.id]);
    } catch (error) {
      await pool.query("UPDATE alerts SET playback_status='failed' WHERE incident_id=$1 AND channel='webhook'", [incident.id]);
      console.error('Notification webhook failed:', error.message);
    }
  }
  res.status(201).json({ ...incident, snapshot_url: snapshotPath, assigned_ward_id: cam.rows[0].ward_id });
}));

app.get('/api/analytics', requireAuth, asyncRoute(async (req, res) => {
  const allowed = new Set(['7', '30', '90']);
  const days = allowed.has(String(req.query.days || '30')) ? Number(req.query.days || 30) : 30;
  const [summary, daily, types, wards, statuses] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status IN ('new','reviewing','verified'))::int AS active,
      COUNT(*) FILTER (WHERE status='resolved')::int AS resolved,
      COUNT(*) FILTER (WHERE status='false_alarm')::int AS false_alarms,
      ROUND(AVG(EXTRACT(EPOCH FROM (cr.completed_at-i.detected_at))/60)
        FILTER (WHERE cr.completed_at IS NOT NULL), 1) AS avg_resolution_minutes
      FROM incidents i LEFT JOIN cleanup_records cr ON cr.incident_id=i.id
      WHERE i.detected_at >= NOW() - ($1::int * INTERVAL '1 day')`, [days]),
    pool.query(`SELECT TO_CHAR(day,'YYYY-MM-DD') AS day, COUNT(i.id)::int AS total,
      COUNT(i.id) FILTER (WHERE i.status='resolved')::int AS resolved
      FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, INTERVAL '1 day') AS days(day)
      LEFT JOIN incidents i ON i.detected_at >= day AND i.detected_at < day + INTERVAL '1 day'
      GROUP BY day ORDER BY day`, [days]),
    pool.query(`SELECT incident_type, COUNT(*)::int AS total FROM incidents
      WHERE detected_at >= NOW() - ($1::int * INTERVAL '1 day')
      GROUP BY incident_type ORDER BY total DESC LIMIT 8`, [days]),
    pool.query(`SELECT COALESCE(w.ward_name,'Unassigned') AS ward_name, COUNT(i.id)::int AS total,
      COUNT(i.id) FILTER (WHERE i.status='resolved')::int AS resolved
      FROM incidents i LEFT JOIN incident_assignments ia ON ia.incident_id=i.id
      LEFT JOIN wards w ON w.id=ia.ward_id
      WHERE i.detected_at >= NOW() - ($1::int * INTERVAL '1 day')
      GROUP BY w.ward_name ORDER BY total DESC LIMIT 10`, [days]),
    pool.query(`SELECT status, COUNT(*)::int AS total FROM incidents
      WHERE detected_at >= NOW() - ($1::int * INTERVAL '1 day')
      GROUP BY status ORDER BY total DESC`, [days])
  ]);
  res.json({ days, summary: summary.rows[0], daily: daily.rows, by_type: types.rows, by_ward: wards.rows, by_status: statuses.rows });
}));

app.get('/api/incidents', requireAuth, asyncRoute(async (_req, res) => {
  const result = await pool.query(`
    SELECT i.*, c.camera_name, c.camera_code, w.ward_name, ia.assignment_status, ia.assigned_at
    FROM incidents i LEFT JOIN cameras c ON c.id = i.camera_id
    LEFT JOIN incident_assignments ia ON ia.incident_id=i.id LEFT JOIN wards w ON w.id=ia.ward_id
    ORDER BY i.detected_at DESC
    LIMIT 200
  `);
  res.json(result.rows);
}));

app.post('/api/incidents', requireAuth, allowRoles('admin', 'operator'), asyncRoute(async (req, res) => {
  const {
    camera_id, incident_type = 'manual_test', description, latitude, longitude,
    confidence, source_type = 'wifi_cctv', detected_at
  } = req.body;

  if (!['wifi_cctv', 'mobile'].includes(source_type)) {
    return res.status(400).json({ message: 'Invalid source type.' });
  }

  const result = await pool.query(`
    INSERT INTO incidents
      (camera_id, incident_type, description, latitude, longitude, confidence, source_type, detected_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz, NOW()))
    RETURNING *
  `, [
    camera_id || null, incident_type, description || null,
    nullableNumber(latitude), nullableNumber(longitude), nullableNumber(confidence),
    source_type, detected_at || null
  ]);
  res.status(201).json(result.rows[0]);
}));


app.patch('/api/incidents/:id/assignment', requireAuth, allowRoles('admin', 'operator'), asyncRoute(async (req, res) => {
  const { ward_id, assigned_to } = req.body;
  if (!ward_id) return res.status(400).json({ message: 'Select a ward to assign this incident.' });
  const result = await pool.query(`INSERT INTO incident_assignments (incident_id,ward_id,assigned_to,assignment_status)
    VALUES ($1,$2,$3,'assigned') ON CONFLICT (incident_id) DO UPDATE SET ward_id=EXCLUDED.ward_id, assigned_to=EXCLUDED.assigned_to, assignment_status='assigned', assigned_at=NOW() RETURNING *`, [req.params.id, ward_id, assigned_to || null]);
  if (!result.rowCount) return res.status(404).json({ message: 'Incident not found.' });
  res.json(result.rows[0]);
}));

app.post('/api/incidents/:id/cleanup', requireAuth, allowRoles('admin', 'operator'), asyncRoute(async (req, res) => {
  const { notes, before_photo, after_photo, verified_by } = req.body;
  const result = await pool.query(`INSERT INTO cleanup_records (incident_id,notes,before_photo,after_photo,verified_by)
    VALUES ($1,$2,$3,$4,$5) RETURNING *`, [req.params.id, notes || null, before_photo || null, after_photo || null, verified_by || null]);
  await pool.query("UPDATE incidents SET status='resolved' WHERE id=$1", [req.params.id]);
  await pool.query("UPDATE incident_assignments SET assignment_status='completed', completed_at=NOW() WHERE incident_id=$1", [req.params.id]);
  res.status(201).json(result.rows[0]);
}));

app.post('/api/incidents/mobile', requireAuth, allowRoles('admin', 'operator'), upload.single('snapshot'), asyncRoute(async (req, res) => {
  const {
    description, latitude, longitude, device_identifier, camera_name = 'Mobile device',
    detected_at
  } = req.body;

  if (!req.file) {
    return res.status(400).json({ message: 'A snapshot image is required.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Reuse a registered mobile camera for this device, or create one automatically.
    const deviceId = device_identifier?.trim() || 'mobile-browser';
    let camera = await client.query(
      'SELECT id FROM cameras WHERE source_type = $1 AND device_identifier = $2 ORDER BY id LIMIT 1',
      ['mobile', deviceId]
    );

    if (camera.rowCount === 0) {
      const cameraCode = `MOB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      camera = await client.query(`
        INSERT INTO cameras
          (camera_name, camera_code, latitude, longitude, source_type, device_identifier, stream_status, last_seen)
        VALUES ($1,$2,$3,$4,'mobile',$5,'online',NOW())
        RETURNING id
      `, [
        camera_name, cameraCode, nullableNumber(latitude), nullableNumber(longitude), deviceId
      ]);
    } else {
      await client.query(`
        UPDATE cameras SET latitude = COALESCE($1, latitude),
          longitude = COALESCE($2, longitude), stream_status = 'online', last_seen = NOW(),
          updated_at = NOW() WHERE id = $3
      `, [nullableNumber(latitude), nullableNumber(longitude), camera.rows[0].id]);
    }

    const snapshotPath = `/uploads/${req.file.filename}`;
    const incident = await client.query(`
      INSERT INTO incidents
        (camera_id, incident_type, description, latitude, longitude, source_type, snapshot_path, detected_at)
      VALUES ($1,'manual_test',$2,$3,$4,'mobile',$5,COALESCE($6::timestamptz,NOW()))
      RETURNING *
    `, [
      camera.rows[0].id, description || 'Manual mobile monitoring test incident',
      nullableNumber(latitude), nullableNumber(longitude), snapshotPath, detected_at || null
    ]);

    await client.query(`
      INSERT INTO incident_media (incident_id, media_type, storage_path)
      VALUES ($1,'image',$2)
    `, [incident.rows[0].id, snapshotPath]);

    await client.query('COMMIT');
    res.status(201).json({ ...incident.rows[0], snapshot_url: snapshotPath });
  } catch (error) {
    await client.query('ROLLBACK');
    // Remove the uploaded file if its DB transaction failed.
    fs.promises.unlink(req.file.path).catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}));

app.patch('/api/incidents/:id/status', requireAuth, allowRoles('admin', 'operator'), asyncRoute(async (req, res) => {
  const allowed = ['new', 'reviewing', 'verified', 'false_alarm', 'resolved'];
  const { status } = req.body;
  if (!allowed.includes(status)) {
    return res.status(400).json({ message: 'Invalid incident status.' });
  }
  const result = await pool.query(
    'UPDATE incidents SET status = $1 WHERE id = $2 RETURNING *',
    [status, req.params.id]
  );
  if (!result.rowCount) return res.status(404).json({ message: 'Incident not found.' });
  res.json(result.rows[0]);
}));

app.use((error, _req, res, _next) => {
  console.error(error);
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ message: error.code === 'LIMIT_FILE_SIZE'
      ? `Snapshot is too large. Maximum size is ${maxUploadMb} MB.`
      : error.message });
  }
  res.status(error.status || 500).json({ message: error.message || 'Internal server error.' });
});

app.listen(PORT, () => console.log(`CleanCity API running at http://localhost:${PORT}`));
