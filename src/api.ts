const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
const AUTH_TOKEN_KEY = 'cleancity-auth-token';

export type Ward = { id: number; ward_name: string };
export type Role = 'admin' | 'operator' | 'viewer';
export type AuthUser = { id: number; full_name: string; email: string; role: Role };

export type Camera = {
  id: number;
  camera_name: string;
  camera_code: string;
  source_type: 'wifi_cctv' | 'mobile';
  stream_status: string;
  stream_url?: string | null;
  stream_protocol?: string | null;
  playback_url?: string | null;
  webrtc_url?: string | null;
  area_description?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  ward_name?: string | null;
  device_identifier?: string | null;
  last_seen?: string | null;
};

export type Analytics = {
  days: number;
  summary: { total: number; active: number; resolved: number; false_alarms: number; avg_resolution_minutes: number | null };
  daily: { day: string; total: number; resolved: number }[];
  by_type: { incident_type: string; total: number }[];
  by_ward: { ward_name: string; total: number; resolved: number }[];
  by_status: { status: string; total: number }[];
};

export type Incident = {
  id: number;
  incident_type: string;
  description?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  source_type: 'wifi_cctv' | 'mobile';
  status: string;
  detected_at: string;
  snapshot_path?: string | null;
  snapshot_url?: string | null;
  camera_name?: string | null;
  priority?: string;
  ward_name?: string | null;
  assignment_status?: string | null;
};

function getStoredAuthToken() {
  return localStorage.getItem(AUTH_TOKEN_KEY) || sessionStorage.getItem(AUTH_TOKEN_KEY);
}

function storeAuthToken(token: string, remember: boolean) {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
  (remember ? localStorage : sessionStorage).setItem(AUTH_TOKEN_KEY, token);
}

function clearStoredAuthToken() {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const token = getStoredAuthToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== '/api/auth/login') {
    clearStoredAuthToken();
    window.dispatchEvent(new Event('cleancity:session-expired'));
  }
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`);
  return data as T;
}

export const api = {
  getAuthToken: getStoredAuthToken,
  clearAuthToken: clearStoredAuthToken,
  login: async (email: string, password: string, remember = true) => {
    const result = await request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    storeAuthToken(result.token, remember);
    return result.user;
  },
  currentUser: () => request<AuthUser>('/api/auth/me'),
  health: () => request<{ status: string; database: string }>('/api/health'),
  wards: () => request<Ward[]>('/api/wards'),
  cameras: () => request<Camera[]>('/api/cameras'),
  cameraStreamStatus: (id: number) => request<Partial<Camera>>(`/api/cameras/${id}/stream-status`),
  incidents: () => request<Incident[]>('/api/incidents'),
  analytics: (days: number) => request<Analytics>(`/api/analytics?days=${days}`),
  createCamera: (body: Record<string, unknown>) => request<Camera>('/api/cameras', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }),
  saveMobileIncident: (form: FormData) => request<Incident>('/api/incidents/mobile', {
    method: 'POST', body: form
  }),
  updateIncidentStatus: (id: number, status: string) => request<Incident>(`/api/incidents/${id}/status`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status })
  }),
  recordCleanup: (id: number, notes: string) => request(`/api/incidents/${id}/cleanup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notes })
  }),
  openMedia: async (path: string) => {
    const popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    try {
      const token = getStoredAuthToken();
      const response = await fetch(`${API_BASE}${path}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!response.ok) {
        if (response.status === 401) {
          clearStoredAuthToken();
          window.dispatchEvent(new Event('cleancity:session-expired'));
        }
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || `Could not open evidence (${response.status}).`);
      }
      const url = URL.createObjectURL(await response.blob());
      if (popup) popup.location.href = url;
      else {
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      popup?.close();
      throw error;
    }
  }
};

export const mediaUrl = (path?: string | null) =>
  path ? (path.startsWith('http') ? path : `${API_BASE}${path}`) : '';
