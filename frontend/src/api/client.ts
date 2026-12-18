/**
 * Gọi API máy chủ VCCONS HCNS (cùng origin; lúc dev Vite chuyển tiếp /api sang máy chủ Node).
 * Phiên đăng nhập là cookie HttpOnly do máy chủ đặt, nên chỉ cần gửi kèm cookie (credentials: same-origin).
 * Gặp 401 ở API không phải /auth thì báo hết phiên để AuthProvider đưa về trang đăng nhập.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export const SESSION_EXPIRED = 'vhr:session-expired';

type Query = Record<string, string | number | boolean | null | undefined>;

export function qs(q?: Query) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q || {})) if (v !== '' && v != null) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

async function request<T>(method: string, url: string, body?: unknown, isForm = false): Promise<T> {
  const headers: Record<string, string> = { 'X-Requested-With': 'vhr' };
  const init: RequestInit = { method, headers, credentials: 'same-origin' };
  if (body !== undefined) {
    if (isForm) init.body = body as FormData;
    else {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
  }
  setInflight(+1);
  try {
    const r = await fetch(url, init);
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await r.json() : null;
    if (!r.ok) {
      if (r.status === 401 && !url.includes('/api/auth/')) window.dispatchEvent(new CustomEvent(SESSION_EXPIRED));
      throw new ApiError((data as { error?: string } | null)?.error || `Lỗi ${r.status}`, r.status, data);
    }
    return data as T;
  } finally {
    setInflight(-1);
  }
}

/* Số yêu cầu đang chờ máy chủ – thanh tiến trình ở mép trên (components/TopProgress.tsx) dựa vào đây. */
let inflight = 0;
const inflightListeners = new Set<() => void>();
function setInflight(delta: number) {
  inflight = Math.max(0, inflight + delta);
  inflightListeners.forEach((fn) => fn());
}
export const inflightStore = {
  subscribe(fn: () => void) {
    inflightListeners.add(fn);
    return () => void inflightListeners.delete(fn);
  },
  get: () => inflight,
};

export const api = {
  get: <T>(url: string, q?: Query) => request<T>('GET', url + qs(q)),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  patch: <T>(url: string, body?: unknown) => request<T>('PATCH', url, body ?? {}),
  del: <T>(url: string) => request<T>('DELETE', url),
  form: <T>(url: string, fd: FormData) => request<T>('POST', url, fd, true),
};

/** Mở file tải về (Excel, PDF...) – trình duyệt tự gửi cookie phiên. */
export function download(url: string, q?: Query) {
  window.location.href = url + qs(q);
}

/** Thông báo lỗi để hiện cho người dùng (lỗi API, lỗi mạng...). */
export function errorMessage(e: unknown, fallback = 'Đã xảy ra lỗi.'): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof TypeError) return 'Không kết nối được máy chủ.';
  return (e as Error)?.message || fallback;
}
