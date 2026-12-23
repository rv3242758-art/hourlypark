import type {
  AdminDashboardData,
  BookingRecord,
  BrandSettings,
  HostDashboardData,
  PublicParking,
  PublicStateResponse,
  ReviewRecord,
  SecuritySettings,
  SecurityStatusResponse,
  VehicleType,
} from '../types';

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(url, { ...options, headers });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const err = new Error(data.error || `Request failed (${response.status})`) as Error & {
      status?: number;
      payload?: unknown;
    };
    err.status = response.status;
    err.payload = data;
    throw err;
  }

  return data as T;
}

export function fetchPublicState(): Promise<PublicStateResponse> {
  return requestJson<PublicStateResponse>('/api/public/state');
}

export function fetchParkingReviews(parkingId: string): Promise<{
  parking: PublicParking;
  averageRating: number;
  reviewCount: number;
  reviews: ReviewRecord[];
}> {
  return requestJson(`/api/parkings/${encodeURIComponent(parkingId)}/reviews`);
}

export function submitParkingReview(
  parkingId: string,
  payload: { customerName: string; rating: number; comment: string }
): Promise<{ review: ReviewRecord; averageRating: number; reviewCount: number }> {
  return requestJson(`/api/parkings/${encodeURIComponent(parkingId)}/reviews`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createBooking(payload: {
  parkingId: string;
  customerName: string;
  customerMobile: string;
  vehicleType: VehicleType;
  vehicleNumber: string;
  hours: number;
}): Promise<{ booking: BookingRecord; parking: PublicParking }> {
  return requestJson('/api/bookings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function lookupBookings(params: {
  mobile?: string;
  slipId?: string;
  slipIds?: string[];
}): Promise<{ bookings: BookingRecord[] }> {
  const qs = new URLSearchParams();
  if (params.mobile) qs.set('mobile', params.mobile);
  if (params.slipId) qs.set('slipId', params.slipId);
  if (params.slipIds && params.slipIds.length > 0) {
    qs.set('slipIds', params.slipIds.join(','));
  }
  return requestJson(`/api/bookings/lookup?${qs.toString()}`);
}

export function checkoutBooking(
  slipId: string
): Promise<{ booking: BookingRecord; parking: PublicParking | null }> {
  return requestJson(`/api/bookings/${encodeURIComponent(slipId)}/checkout`, {
    method: 'POST',
  });
}

export function registerHost(payload: {
  hostName: string;
  mobile: string;
  email: string;
  parkingName: string;
  location: string;
  googleMapsUrl?: string;
  latitude?: number | null;
  longitude?: number | null;
  openTime: string;
  closeTime: string;
  carSlots: number;
  bikeSlots: number;
  truckSlots: number;
  accountHolderName: string;
  accountNumber: string;
  ifscCode: string;
  photoDataUrl?: string;
}): Promise<{ token: string; parking: PublicParking }> {
  return requestJson('/api/hosts/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function requestHostOtp(
  mobile: string
): Promise<{ sent: boolean; expiresInSeconds: number; previewOtp?: string }> {
  return requestJson('/api/hosts/request-otp', {
    method: 'POST',
    body: JSON.stringify({ mobile }),
  });
}

export function verifyHostOtp(
  mobile: string,
  otp: string
): Promise<{ token: string }> {
  return requestJson('/api/hosts/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ mobile, otp }),
  });
}

export function fetchHostDashboard(token: string): Promise<HostDashboardData> {
  return requestJson('/api/host/dashboard', {}, token);
}

export function updateHostParking(
  token: string,
  payload: {
    isManuallyFull?: boolean;
    parkingName?: string;
    location?: string;
    googleMapsUrl?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    openTime?: string;
    closeTime?: string;
    carSlots?: number;
    bikeSlots?: number;
    truckSlots?: number;
    photoDataUrl?: string;
  }
): Promise<{ parking: PublicParking }> {
  return requestJson(
    '/api/host/parking',
    { method: 'PATCH', body: JSON.stringify(payload) },
    token
  );
}

export function logoutHost(token: string): Promise<{ ok: boolean }> {
  return requestJson('/api/host/logout', { method: 'POST' }, token);
}

export function fetchAdminStatus(
  token?: string | null
): Promise<{ configured: boolean; usingEnv: boolean; authenticated: boolean }> {
  return requestJson('/api/admin/status', {}, token);
}

export function setupAdminPassword(password: string): Promise<{ token: string }> {
  return requestJson('/api/admin/setup', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export function loginAdmin(password: string): Promise<{ token: string }> {
  return requestJson('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export function logoutAdmin(token: string): Promise<{ ok: boolean }> {
  return requestJson('/api/admin/logout', { method: 'POST' }, token);
}

export function changeAdminPassword(
  token: string,
  payload: { currentPassword: string; newPassword: string; confirmPassword: string }
): Promise<{ ok: boolean; token: string; revokedAdminSessions: number }> {
  return requestJson(
    '/api/admin/change-password',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export function fetchAdminDashboard(token: string): Promise<AdminDashboardData> {
  return requestJson('/api/admin/dashboard', {}, token);
}

export function updateAdminBrand(
  token: string,
  payload: { companyName?: string; logoDataUrl?: string; resetLogo?: boolean }
): Promise<{ brand: BrandSettings }> {
  return requestJson(
    '/api/admin/brand',
    { method: 'PATCH', body: JSON.stringify(payload) },
    token
  );
}

export function updateAdminHostStatus(
  token: string,
  hostId: string,
  payload: { isOpen?: boolean; isManuallyFull?: boolean }
): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/admin/hosts/${encodeURIComponent(hostId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    token
  );
}

export function deleteAdminHost(token: string, hostId: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/admin/hosts/${encodeURIComponent(hostId)}`,
    { method: 'DELETE' },
    token
  );
}

export function adminForceOutBooking(
  token: string,
  bookingId: string
): Promise<{ ok: boolean; booking: BookingRecord }> {
  return requestJson(
    `/api/admin/bookings/${encodeURIComponent(bookingId)}/force-out`,
    { method: 'POST' },
    token
  );
}

export function adminMarkBookingPaid(
  token: string,
  bookingId: string,
  paymentRef?: string
): Promise<{ ok: boolean; booking: BookingRecord }> {
  return requestJson(
    `/api/admin/bookings/${encodeURIComponent(bookingId)}/mark-paid`,
    { method: 'POST', body: JSON.stringify({ paymentRef: paymentRef || '' }) },
    token
  );
}

export function fetchAdminSecurity(token: string): Promise<SecurityStatusResponse> {
  return requestJson('/api/admin/security', {}, token);
}

export function updateAdminSecurity(
  token: string,
  payload: Partial<SecuritySettings>
): Promise<{ settings: SecuritySettings }> {
  return requestJson(
    '/api/admin/security',
    { method: 'PATCH', body: JSON.stringify(payload) },
    token
  );
}

export function blockAdminIp(
  token: string,
  ip: string,
  reason: string
): Promise<{ ok: boolean }> {
  return requestJson(
    '/api/admin/security/block-ip',
    { method: 'POST', body: JSON.stringify({ ip, reason }) },
    token
  );
}

export function unblockAdminIp(token: string, ip: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/admin/security/block-ip/${encodeURIComponent(ip)}`,
    { method: 'DELETE' },
    token
  );
}

export function revokeAllHostSessions(
  token: string
): Promise<{ ok: boolean; revoked: number }> {
  return requestJson(
    '/api/admin/security/revoke-hosts',
    { method: 'POST' },
    token
  );
}

export function clearAdminSecurityLogs(token: string): Promise<{ ok: boolean }> {
  return requestJson(
    '/api/admin/security/logs',
    { method: 'DELETE' },
    token
  );
}

export function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Please select a PNG, JPG, WebP, or GIF image.'));
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      reject(new Error('Image size must be 2 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}
