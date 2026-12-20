import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { adToBs, bsToAd, getBsMonthInfo } from './nepaliDate';

export const cn = (...inputs) => twMerge(clsx(inputs));

export { adToBs, bsToAd, getBsMonthInfo };

/**
 * AD to BS Conversion
 */
export const toNepaliDate = (date) => {
  if (!date) return '—';
  if (typeof date === 'string' && date.length === 7) {
     // Handle YYYY-MM
     const [y, m] = date.split('-').map(Number);
     const bs = adToBs(new Date(y, m-1, 1));
     return bs ? `${bs.monthName} ${bs.year}` : date;
  }
  const bs = adToBs(date);
  return bs ? bs.formatted : '—';
};

export const toNepaliMonth = (dateStr) => {
  if (!dateStr || dateStr.length !== 7) return dateStr;
  const [y, m] = dateStr.split('-').map(Number);

  // If year is > 2070, it's likely already a BS year
  if (y >= 2070 && y <= 2100) {
    const months = ['Baisakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'];
    return `${months[m - 1]} ${y}`;
  }

  // Otherwise treat as AD and convert
  const bs = adToBs(new Date(y, m - 1, 1));
  return bs ? `${bs.monthName} ${bs.year}` : dateStr;
};

/**
 * Returns YYYY-MM-DD reliably for Asia/Kathmandu
 */
export const todayStr = (d = new Date()) => {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
};

export const formatMoney = (n, currency = 'NPR') =>
  `${currency} ${Number(n || 0).toLocaleString()}`;

export const formatDate = (d, format = 'AD') => {
  if (!d) return '—';
  if (format === 'BS') return toNepaliDate(d);
  const date = new Date(d);
  return date.toLocaleDateString('en-US', {
    timeZone: 'Asia/Kathmandu'
  });
};

/**
 * Returns a local date string (YYYY-MM-DD) for a given date,
 * respecting the Asia/Kathmandu timezone to prevent day-shifts.
 */
export const toLocalDateString = (d) => {
  if (!d) return '';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '';

  // Using Intl.DateTimeFormat to reliably get components in Nepal timezone
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const getPart = (type) => parts.find(p => p.type === type).value;
  return `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
};

export const formatTime = (d) => {
  if (!d) return '—';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kathmandu'
  });
};

export const formatDateTime = (d, format = 'AD') => {
  if (!d) return '—';
  const date = formatDate(d, format);
  const time = formatTime(d);
  return `${date} ${time}`;
};

export const fileToDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

/**
 * Fixes legacy or broken Cloudflare R2 URLs by routing them through the API proxy.
 * Also ensures relative paths are prefixed with the API base URL.
 */
export const fixFileUrl = (url) => {
  if (!url) return '/logo.png';
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  if (url === 'logo.png' || url === '/logo.png' || url === 'icon.jpg' || url === '/icon.jpg' || url === 'logo.jpeg' || url === '/logo.jpeg') {
    return '/logo.png';
  }

  const apiBase = import.meta.env.VITE_API_URL || '';

  if (url.startsWith('http://') || url.startsWith('https://')) {
    if (url.includes('r2.cloudflarestorage.com')) {
      try {
        const urlObj = new URL(url);
        const pathParts = urlObj.pathname.split('/').filter(Boolean);
        const key = pathParts.join('/');
        return `${apiBase}/api/v1/files/${key}`;
      } catch (e) {
        return url;
      }
    }
    return url;
  }

  if (url.startsWith('/') && !url.includes('api/v1/files') && (url.endsWith('.png') || url.endsWith('.jpg') || url.endsWith('.jpeg') || url.endsWith('.svg'))) {
    return url;
  }

  const cleanKey = url.startsWith('/') ? url.substring(1) : url;

  if (!cleanKey.includes('api/v1/files')) {
    return `${apiBase}/api/v1/files/${cleanKey}`;
  }

  return `${apiBase}/${cleanKey}`;
};


export const ROLE_LABELS = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN_EMPLOYEE: 'Admin Employee',
  COMPANY_OWNER: 'Company Owner',
  COMPANY_MANAGER: 'Company Manager',
  STAFF: 'Staff',
  STOCKIST: 'Stockist',
};

export const getRoleHome = (user) => {
  if (!user) return '/login';
  if (user.role === 'SUPER_ADMIN' || user.role === 'ADMIN_EMPLOYEE') return '/admin';
  if (user.role === 'STOCKIST' || user.role === 'COMPANY_OWNER') return '/stockist';
  if (user.stockist && user.role === 'STAFF') return '/stockist/dashboard';
  return '/staff';
};

export const ROLE_HOME = {
  SUPER_ADMIN: '/admin',
  ADMIN_EMPLOYEE: '/admin',
  COMPANY_OWNER: '/stockist',
  COMPANY_MANAGER: '/staff',
  STAFF: '/staff',
  STOCKIST: '/stockist',
};
