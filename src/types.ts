export type VehicleType = 'car' | 'bike' | 'truck';

export const VEHICLE_RATES: Record<VehicleType, number> = {
  car: 50,
  bike: 20,
  truck: 100,
};

export const VEHICLE_LABELS: Record<VehicleType, string> = {
  car: 'Car',
  bike: 'Bike',
  truck: 'Truck / Bus',
};

export const PLATFORM_COMMISSION_RATE = 0.25;
export const HOST_PAYOUT_RATE = 0.75;
export const UPI_ID = '7048967651@sbi';
export const UPI_MOBILE = '7048967651';
export const UPI_PAYEE_NAME = 'Rahul Verma';
export const WHATSAPP_URL = 'https://wa.me/917048967651';

export interface BrandSettings {
  companyName: string;
  logoUrl: string | null;
}

export interface SlotCounts {
  car: number;
  bike: number;
  truck: number;
}

export interface ReviewRecord {
  id: string;
  parkingId: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface PublicParking {
  id: string;
  parkingName: string;
  location: string;
  googleMapsUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  openTime: string;
  closeTime: string;
  photoUrl: string;
  isOpen: boolean;
  isManuallyFull: boolean;
  totalSlots: SlotCounts;
  occupiedSlots: SlotCounts;
  availableSlots: SlotCounts;
  rates: Record<VehicleType, number>;
  averageRating: number;
  reviewCount: number;
  createdAt: string;
}

export interface PublicStateResponse {
  brand: BrandSettings;
  stats: {
    totalParkings: number;
    activeVehicles: number;
  };
  trafficShield?: {
    enabled: boolean;
    message: string;
  };
  parkings: PublicParking[];
}

export interface SecuritySettings {
  rateLimitPerMin: number;
  trafficShieldEnabled: boolean;
  trafficShieldMessage: string;
}

export interface SecurityEvent {
  id: string;
  timestamp: string;
  type:
    | 'blocked_threat'
    | 'rate_limited'
    | 'ip_blocked'
    | 'auth_failure'
    | 'admin_login'
    | 'host_login'
    | 'shield_toggle'
    | 'sessions_revoked'
    | 'admin_password_changed';
  ip: string;
  detail: string;
}

export interface BlockedIpEntry {
  ip: string;
  reason: string;
  blockedAt: string;
  expiresAt: string | null;
  manual: boolean;
}

export interface SecurityStatusResponse {
  settings: SecuritySettings;
  metrics: {
    requestsPerMin: number;
    totalRequests: number;
    rateLimitedCount: number;
    blockedThreatsCount: number;
    activeBlockedIps: number;
    activeAdminSessions: number;
    activeHostSessions: number;
    memoryUsedMb: number;
    uptimeSeconds: number;
  };
  blockedIps: BlockedIpEntry[];
  events: SecurityEvent[];
}

export interface BankDetails {
  accountHolderName: string;
  accountNumber: string;
  ifscCode: string;
}

export interface BookingRecord {
  id: string;
  slipId: string;
  parkingId: string;
  parkingName: string;
  parkingLocation: string;
  parkingGoogleMapsUrl?: string | null;
  parkingLatitude?: number | null;
  parkingLongitude?: number | null;
  parkingPhotoUrl?: string;
  customerName: string;
  customerMobile: string;
  vehicleType: VehicleType;
  vehicleNumber: string;
  hours: number;
  ratePerHour: number;
  totalAmount: number;
  inTime: string;
  outTime: string | null;
  status: 'in' | 'out';
  paymentStatus: 'pending' | 'paid';
  paymentRef: string | null;
  paidAt: string | null;
  reminderCount: number;
}

export interface HostDashboardData {
  host: {
    id: string;
    hostName: string;
    mobile: string;
    email: string;
    bankDetails: BankDetails;
  };
  parking: PublicParking;
  earnings: {
    totalVehicles: number;
    activeVehicles: number;
    grossCollection: number;
    platformCommission: number;
    netHostEarning: number;
  };
  bookings: BookingRecord[];
}

export interface AdminHostRow {
  id: string;
  hostName: string;
  mobile: string;
  email: string;
  parkingName: string;
  location: string;
  googleMapsUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  openTime: string;
  closeTime: string;
  isOpen: boolean;
  isManuallyFull: boolean;
  photoUrl: string;
  totalSlots: SlotCounts;
  occupiedSlots: SlotCounts;
  bankDetails: BankDetails;
  totalVehicles: number;
  activeVehicles: number;
  grossCollection: number;
  platformCommission: number;
  netHostEarning: number;
  createdAt: string;
}

export interface AdminDashboardData {
  brand: BrandSettings;
  summary: {
    totalParkings: number;
    totalVehiclesParked: number;
    activeVehicles: number;
    totalBookingVolume: number;
    adminNetProfit: number;
    totalHostPayout: number;
  };
  hosts: AdminHostRow[];
  bookings: BookingRecord[];
}

function encodeUpiField(value: string): string {
  return encodeURIComponent(value.trim()).replace(/%40/g, '@');
}

function buildUpiQueryString(
  amount?: number,
  slipId?: string,
  payeeName = UPI_PAYEE_NAME,
  includeNote = false
): string {
  const parts: string[] = [
    `pa=${encodeUpiField(UPI_ID)}`,
    `pn=${encodeUpiField((payeeName || UPI_PAYEE_NAME).slice(0, 40))}`,
  ];
  if (typeof amount === 'number' && amount > 0) {
    parts.push(`am=${Math.round(amount)}`);
  }
  if (includeNote && slipId) {
    parts.push(`tn=${encodeUpiField(`Parking ${slipId}`)}`);
  }
  parts.push('cu=INR');
  return parts.join('&');
}

function getSafeBrowserFallbackUrl(): string {
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    return window.location.href;
  }
  return 'https://paytm.com/';
}

export function buildStaticQrUri(payeeName = UPI_PAYEE_NAME): string {
  return `upi://pay?${buildUpiQueryString(undefined, undefined, payeeName, false)}`;
}

export function buildOpenPaytmAppUri(isAndroid: boolean): string {
  if (isAndroid) {
    const fallback = encodeURIComponent(getSafeBrowserFallbackUrl());
    return `intent://#Intent;scheme=paytmmp;package=net.one97.paytm;S.browser_fallback_url=${fallback};end`;
  }
  return 'paytmmp://';
}

export function buildUpiUri(amount?: number, slipId?: string, payeeName = UPI_PAYEE_NAME): string {
  return `upi://pay?${buildUpiQueryString(amount, slipId, payeeName, false)}`;
}

export function buildUpiChooserUri(
  amount?: number,
  slipId?: string,
  payeeName = UPI_PAYEE_NAME,
  isAndroid = false
): string {
  const query = buildUpiQueryString(amount, slipId, payeeName, false);
  if (isAndroid) {
    const fallback = encodeURIComponent(getSafeBrowserFallbackUrl());
    return `intent://pay?${query}#Intent;scheme=upi;S.browser_fallback_url=${fallback};end`;
  }
  return `upi://pay?${query}`;
}

export function buildPaytmUri(amount?: number, slipId?: string, payeeName = UPI_PAYEE_NAME): string {
  return `paytmmp://pay?${buildUpiQueryString(amount, slipId, payeeName, false)}`;
}

export function buildPaytmIntentUri(
  amount?: number,
  slipId?: string,
  payeeName = UPI_PAYEE_NAME
): string {
  const query = buildUpiQueryString(amount, slipId, payeeName, false);
  const fallback = encodeURIComponent(getSafeBrowserFallbackUrl());
  return `intent://pay?${query}#Intent;scheme=paytmmp;package=net.one97.paytm;S.browser_fallback_url=${fallback};end`;
}

export function formatCurrency(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function sanitizeUrlForDisplay(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/api/uploads/')
  ) {
    return trimmed;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeInputText(value: string, maxLength = 120): string {
  return value.replace(/[<>]/g, '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, maxLength);
}

const ALLOWED_MAPS_HOSTS = [
  'google.com',
  'www.google.com',
  'maps.google.com',
  'google.co.in',
  'www.google.co.in',
  'maps.google.co.in',
  'maps.app.goo.gl',
  'goo.gl',
];

export function sanitizeGoogleMapsUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    const isAllowed =
      ALLOWED_MAPS_HOSTS.includes(host) ||
      host.endsWith('.google.com') ||
      host.endsWith('.google.co.in');
    if (!isAllowed) return null;
    if (host === 'goo.gl' && !parsed.pathname.startsWith('/maps')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function parseLatLngFromMapsUrl(url: string): { lat: number; lng: number } | null {
  const trimmed = (url || '').trim();
  if (!trimmed) return null;
  // Matches @lat,lng or q=lat,lng or ll=lat,lng or destination=lat,lng or !3dlat!4dlng
  const patterns = [
    /@(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/,
    /[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d{3,})(?:,|%2C)\s*(-?\d{1,3}\.\d{3,})/i,
    /!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/,
  ];
  for (const re of patterns) {
    const match = trimmed.match(re);
    if (!match) continue;
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return {
        lat: Math.round(lat * 1_000_000) / 1_000_000,
        lng: Math.round(lng * 1_000_000) / 1_000_000,
      };
    }
  }
  return null;
}

export function buildGoogleMapsUrl(
  parkingName: string,
  location: string,
  options?: {
    googleMapsUrl?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  }
): string {
  const customUrl = sanitizeGoogleMapsUrl(options?.googleMapsUrl);
  if (customUrl) return customUrl;

  if (
    typeof options?.latitude === 'number' &&
    typeof options?.longitude === 'number' &&
    Number.isFinite(options.latitude) &&
    Number.isFinite(options.longitude) &&
    options.latitude >= -90 &&
    options.latitude <= 90 &&
    options.longitude >= -180 &&
    options.longitude <= 180
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${options.latitude},${options.longitude}`;
  }

  const query = `${parkingName}, ${location}`.trim().slice(0, 200);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function hasExactGoogleLocation(options?: {
  googleMapsUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}): boolean {
  if (!options) return false;
  if (sanitizeGoogleMapsUrl(options.googleMapsUrl)) return true;
  return (
    typeof options.latitude === 'number' &&
    typeof options.longitude === 'number' &&
    Number.isFinite(options.latitude) &&
    Number.isFinite(options.longitude)
  );
}
