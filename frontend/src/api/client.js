import axios from 'axios';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { FileOpener } from '@capacitor-community/file-opener';
import { Capacitor } from '@capacitor/core';

let rawBaseURL = (typeof window !== 'undefined' && localStorage.getItem('BS_API_URL')) || import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || 'https://laxikaent.onrender.com';

// Safety for mobile: If running on native and URL is localhost or empty, force production API
if (!rawBaseURL || (Capacitor.isNativePlatform() && (rawBaseURL.includes('localhost') || rawBaseURL.includes('127.0.0.1')))) {
  rawBaseURL = 'https://laxikaent.onrender.com';
}

if (rawBaseURL && !rawBaseURL.startsWith('http')) {
  rawBaseURL = `https://${rawBaseURL}`;
}

// Normalize root URL by stripping trailing slashes and trailing /api or /api/v1
const cleanRoot = rawBaseURL.replace(/\/api(\/v1)?\/?$/i, '').replace(/\/$/, '');

export const getSocketBaseURL = () => cleanRoot;

const baseURL = `${cleanRoot}/api/v1`;

console.log('[Laxika Enterprises API] Configured baseURL:', baseURL);

export const api = axios.create({
  baseURL,
  withCredentials: true,
  timeout: 120000 // Increased to 120s for slow connections and large payloads
});

// ---------- automatic retry logic ----------
const MAX_RETRIES = 2;
api.interceptors.response.use(null, async (error) => {
  const { config, response } = error;

  // Only retry on network errors or 5xx server errors, and ONLY for safe HTTP methods
  const isSafeMethod = ['get', 'head', 'options'].includes(config.method?.toLowerCase());
  const shouldRetry = isSafeMethod && (!response || (response.status >= 500 && response.status <= 599));

  if (shouldRetry && (!config._retryCount || config._retryCount < MAX_RETRIES)) {
    config._retryCount = (config._retryCount || 0) + 1;
    // Exponential backoff: 1s, 2s
    const delay = config._retryCount * 1000;
    await new Promise(resolve => setTimeout(resolve, delay));
    console.warn(`[RETRY] Attempt ${config._retryCount} for ${config.url}`);
    return api(config);
  }
  return Promise.reject(error);
});

// ---------- token storage ----------
let accessToken = localStorage.getItem('bs_access') || null;
export const getAccessToken = () => accessToken;
export const setAccessToken = (t) => {
  accessToken = t;
  if (t) localStorage.setItem('bs_access', t);
  else localStorage.removeItem('bs_access');
};

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;

  // Automatically add an idempotency key for unsafe methods
  const isUnsafeMethod = ['post', 'put', 'patch', 'delete'].includes(config.method?.toLowerCase());

  // To avoid generating a new idempotency key for an automatic retry (which would defeat the purpose),
  // we only generate it once and store it on the config object. If the config is cloned during a retry,
  // the key is preserved.
  if (isUnsafeMethod && !config._idempotencyKeyGenerated) {
    const generateUUID = () => {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID();
      }
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      });
    };

    // Only set header if it wasn't already manually provided
    if (!config.headers['x-idempotency-key']) {
      config.headers['x-idempotency-key'] = generateUUID();
    }
    config._idempotencyKeyGenerated = true;
  }

  return config;
});

// ---------- auto refresh on 401 ----------
let refreshPromise = null;

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original._retry && !original.url.includes('/auth/')) {
      original._retry = true;
      try {
        refreshPromise =
          refreshPromise ||
          axios.post(`${baseURL}/auth/refresh`, { refreshToken: localStorage.getItem('bs_refresh') }, { withCredentials: true });
        const { data } = await refreshPromise;
        refreshPromise = null;
        setAccessToken(data.data.accessToken);
        if (data.data.refreshToken) localStorage.setItem('bs_refresh', data.data.refreshToken);
        original.headers.Authorization = `Bearer ${data.data.accessToken}`;
        return api(original);
      } catch (e) {
        refreshPromise = null;
        setAccessToken(null);
        localStorage.removeItem('bs_refresh');

        // Safety for mobile: avoid window.location reload if possible
        if (!Capacitor.isNativePlatform()) {
           window.location.href = '/login';
        }
        return Promise.reject(e);
      }
    }
    return Promise.reject(error);
  }
);

/** Download helper for Excel / PDF report endpoints */
export async function downloadFile(url, filename) {
  const isNative = Capacitor.isNativePlatform();

  if (isNative) {
    try {
      // Request permission first
      const perm = await Filesystem.checkPermissions();
      if (perm.publicStorage !== 'granted') {
        await Filesystem.requestPermissions();
      }

      const res = await api.get(url, { responseType: 'blob' });
      const reader = new FileReader();

      const base64 = await new Promise((resolve, reject) => {
        reader.onloadend = () => {
          const result = reader.result;
          resolve(result.split(',')[1]);
        };
        reader.onerror = reject;
        reader.readAsDataURL(res.data);
      });

      const savedFile = await Filesystem.writeFile({
        path: filename,
        data: base64,
        directory: Directory.Documents,
        recursive: true
      });

      if (confirm(`File saved to Documents!\nPath: ${savedFile.uri}\n\nWould you like to open it?`)) {
        await FileOpener.open({
          filePath: savedFile.uri,
          contentType: filename.endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
      }
    } catch (err) {
      console.error('Mobile download error:', err);
      alert(`Download failed: ${err.message || 'Unknown error'}. Please check if the app has Storage permission.`);
    }
  } else {
    // Web version
    const res = await api.get(url, { responseType: 'blob' });
    const blobUrl = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(blobUrl);
  }
}
