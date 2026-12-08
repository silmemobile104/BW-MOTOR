export class ApiError extends Error {
  constructor(message, status, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function request(url, options = {}) {
  const config = {
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {}),
    },
  };

  const res = await fetch(url, config);
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = { success: false, message: `HTTP ${res.status}` };
  }

  if (!res.ok) {
    if (res.status === 401 && !url.includes('/api/auth/login') && !url.includes('/api/auth/me')) {
      window.dispatchEvent(new CustomEvent('bw:unauthorized'));
    }
    throw new ApiError(
      json?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อระบบ',
      res.status,
      json?.details || null
    );
  }

  return json;
}

export const api = {
  get(url, params = null) {
    let fullUrl = url;
    if (params) {
      const qs = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
      });
      const str = qs.toString();
      if (str) fullUrl += (url.includes('?') ? '&' : '?') + str;
    }
    return request(fullUrl, { method: 'GET' });
  },
  post(url, body = {}) {
    return request(url, { method: 'POST', body: JSON.stringify(body) });
  },
  put(url, body = {}) {
    return request(url, { method: 'PUT', body: JSON.stringify(body) });
  },
  delete(url) {
    return request(url, { method: 'DELETE' });
  },
  async upload(files, category = 'General', entityKey = '', caption = '', subFolder = '') {
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append('files', f));
    fd.append('category', category);
    fd.append('entityKey', entityKey);
    fd.append('caption', caption);
    fd.append('subFolder', subFolder || caption);
    return request('/api/files/upload', { method: 'POST', body: fd });
  },
};
