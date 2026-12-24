import parkingConnaughtImg from '../assets/images/parking_connaught_plaza_1797844734277.jpg';
import parkingMetroImg from '../assets/images/parking_metro_hub_1797844735142.jpg';
import {
  HOST_PAYOUT_RATE,
  PLATFORM_COMMISSION_RATE,
  UPI_ID,
  VEHICLE_RATES,
  parseLatLngFromMapsUrl,
  sanitizeGoogleMapsUrl,
  sanitizeInputText,
  sanitizeUrlForDisplay,
  type AdminDashboardData,
  type AdminHostRow,
  type BankDetails,
  type BlockedIpEntry,
  type BookingRecord,
  type BrandSettings,
  type HostDashboardData,
  type PublicParking,
  type PublicStateResponse,
  type ReviewRecord,
  type SecurityEvent,
  type SecuritySettings,
  type SecurityStatusResponse,
  type SlotCounts,
  type VehicleType,
} from '../types';

const DB_STORAGE_KEY = 'hp_local_db_v1';
const APP_BOOT_TIME = Date.now();
const ENV_ADMIN_PASSWORD_HASH = (import.meta.env.VITE_ADMIN_PASSWORD_HASH || '')
  .trim()
  .toLowerCase();
const HAS_ENV_ADMIN_LOCK = /^[a-f0-9]{64}$/.test(ENV_ADMIN_PASSWORD_HASH);

interface StoredHost {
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
  photoUrl: string;
  isOpen: boolean;
  isManuallyFull: boolean;
  totalSlots: SlotCounts;
  bankDetails: BankDetails;
  createdAt: string;
}

interface LocalDatabase {
  brand: BrandSettings;
  security: SecuritySettings;
  adminPasswordSalt: string | null;
  adminPasswordHash: string | null;
  hosts: StoredHost[];
  bookings: BookingRecord[];
  reviews: ReviewRecord[];
  blockedIps: BlockedIpEntry[];
  events: SecurityEvent[];
}

interface SessionEntry {
  token: string;
  role: 'admin' | 'host';
  hostId?: string;
  createdAt: number;
}

interface OtpEntry {
  mobile: string;
  otp: string;
  expiresAt: number;
  attempts: number;
}

const DEFAULT_SECURITY: SecuritySettings = {
  rateLimitPerMin: 120,
  trafficShieldEnabled: false,
  trafficShieldMessage: 'High traffic protection is active. Essential slip & check-out access remains open.',
};

// Keep auth sessions and pending OTPs strictly in memory (never persisted in localStorage)
const sessions = new Map<string, SessionEntry>();
const pendingOtps = new Map<string, OtpEntry>();

type ApiError = Error & {
  status?: number;
  payload?: unknown;
};

function createApiError(message: string, status: number, payload?: unknown): ApiError {
  const err = new Error(message) as ApiError;
  err.status = status;
  if (payload !== undefined) err.payload = payload;
  return err;
}

function randomHex(byteCount = 16): string {
  const bytes = new Uint8Array(byteCount);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteCount; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomDigits(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String(bytes[i] % 10);
  }
  return out;
}

function generateSlipId(existing: BookingRecord[]): string {
  const used = new Set(existing.map((b) => b.slipId));
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = `HP-${randomDigits(6)}`;
    if (!used.has(candidate)) return candidate;
  }
  return `HP-${String(Date.now()).slice(-6)}`;
}

export async function sha256Hex(value: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(value);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  throw createApiError('Secure hashing requires HTTPS or localhost.', 400);
}

async function hashPasswordWithSalt(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    return sha256Hex(input);
  }
  // Lightweight deterministic fallback for non-HTTPS contexts where crypto.subtle is unavailable
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function buildSeedDatabase(): LocalDatabase {
  const now = Date.now();
  const isoAgo = (minutes: number) => new Date(now - minutes * 60 * 1000).toISOString();

  const hosts: StoredHost[] = [
    {
      id: 'host-connaught-01',
      hostName: 'Rajesh Sharma',
      mobile: '9811001101',
      email: 'ops@connaughtpark.example',
      parkingName: 'Connaught Plaza Multi-Level',
      location: 'Block B, Connaught Place, New Delhi',
      googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=28.6315,77.2167',
      latitude: 28.6315,
      longitude: 77.2167,
      openTime: '06:00',
      closeTime: '23:30',
      photoUrl: parkingConnaughtImg,
      isOpen: true,
      isManuallyFull: false,
      totalSlots: { car: 24, bike: 40, truck: 2 },
      bankDetails: {
        accountHolderName: 'Rajesh Sharma',
        accountNumber: '382910045612',
        ifscCode: 'SBIN0001234',
      },
      createdAt: isoAgo(1440 * 12),
    },
    {
      id: 'host-metro-02',
      hostName: 'Priya Verma',
      mobile: '9811002202',
      email: 'desk@metrohubpark.example',
      parkingName: 'Rajiv Chowk Metro Canopy',
      location: 'Gate 4, Metro Station Road, Central Delhi',
      googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=28.6328,77.2197',
      latitude: 28.6328,
      longitude: 77.2197,
      openTime: '05:30',
      closeTime: '23:59',
      photoUrl: parkingMetroImg,
      isOpen: true,
      isManuallyFull: false,
      totalSlots: { car: 18, bike: 60, truck: 0 },
      bankDetails: {
        accountHolderName: 'Priya Verma',
        accountNumber: '501004892103',
        ifscCode: 'HDFC0000412',
      },
      createdAt: isoAgo(1440 * 9),
    },
  ];

  const bookings: BookingRecord[] = [
    {
      id: 'bk-seed-1',
      slipId: 'HP-801421',
      parkingId: 'host-connaught-01',
      parkingName: 'Connaught Plaza Multi-Level',
      parkingLocation: 'Block B, Connaught Place, New Delhi',
      parkingGoogleMapsUrl: hosts[0].googleMapsUrl,
      parkingLatitude: hosts[0].latitude,
      parkingLongitude: hosts[0].longitude,
      customerName: 'Amit Kumar',
      customerMobile: '9876543210',
      vehicleType: 'car',
      vehicleNumber: 'DL 01 AB 4521',
      hours: 3,
      ratePerHour: VEHICLE_RATES.car,
      totalAmount: VEHICLE_RATES.car * 3,
      inTime: isoAgo(110),
      outTime: null,
      status: 'in',
      paymentStatus: 'paid',
      paymentRef: '431982004122',
      paidAt: isoAgo(108),
      reminderCount: 0,
    },
    {
      id: 'bk-seed-2',
      slipId: 'HP-801422',
      parkingId: 'host-connaught-01',
      parkingName: 'Connaught Plaza Multi-Level',
      parkingLocation: 'Block B, Connaught Place, New Delhi',
      parkingGoogleMapsUrl: hosts[0].googleMapsUrl,
      parkingLatitude: hosts[0].latitude,
      parkingLongitude: hosts[0].longitude,
      customerName: 'Neha Joshi',
      customerMobile: '9810445566',
      vehicleType: 'bike',
      vehicleNumber: 'DL 04 CS 9082',
      hours: 4,
      ratePerHour: VEHICLE_RATES.bike,
      totalAmount: VEHICLE_RATES.bike * 4,
      inTime: isoAgo(240),
      outTime: isoAgo(30),
      status: 'out',
      paymentStatus: 'paid',
      paymentRef: '431982004155',
      paidAt: isoAgo(238),
      reminderCount: 0,
    },
    {
      id: 'bk-seed-3',
      slipId: 'HP-801423',
      parkingId: 'host-metro-02',
      parkingName: 'Rajiv Chowk Metro Canopy',
      parkingLocation: 'Gate 4, Metro Station Road, Central Delhi',
      parkingGoogleMapsUrl: hosts[1].googleMapsUrl,
      parkingLatitude: hosts[1].latitude,
      parkingLongitude: hosts[1].longitude,
      customerName: 'Rohan Malhotra',
      customerMobile: '9911223344',
      vehicleType: 'bike',
      vehicleNumber: 'UP 16 Z 3341',
      hours: 5,
      ratePerHour: VEHICLE_RATES.bike,
      totalAmount: VEHICLE_RATES.bike * 5,
      inTime: isoAgo(85),
      outTime: null,
      status: 'in',
      paymentStatus: 'pending',
      paymentRef: null,
      paidAt: null,
      reminderCount: 0,
    },
  ];

  const reviews: ReviewRecord[] = [
    {
      id: 'rev-seed-1',
      parkingId: 'host-connaught-01',
      customerName: 'Amit Kumar',
      rating: 5,
      comment: 'Very clean multi-level bays and clear yellow signage. Easy to spot from Block B gate.',
      createdAt: isoAgo(180),
    },
    {
      id: 'rev-seed-2',
      parkingId: 'host-connaught-01',
      customerName: 'Neha Joshi',
      rating: 4,
      comment: 'Separate two-wheeler lane saved time during office hours. Quick UPI slip verification.',
      createdAt: isoAgo(950),
    },
    {
      id: 'rev-seed-3',
      parkingId: 'host-metro-02',
      customerName: 'Rohan Malhotra',
      rating: 5,
      comment: 'Right next to Metro Gate 4, covered canopy protects bikes from sun and rain.',
      createdAt: isoAgo(420),
    },
  ];

  return {
    brand: {
      companyName: 'Hourly Parking',
      logoUrl: null,
    },
    security: { ...DEFAULT_SECURITY },
    adminPasswordSalt: null,
    adminPasswordHash: null,
    hosts,
    bookings,
    reviews,
    blockedIps: [],
    events: [],
  };
}

let cachedDb: LocalDatabase | null = null;

function readDb(): LocalDatabase {
  if (typeof window === 'undefined' || !window.localStorage) {
    if (!cachedDb) cachedDb = buildSeedDatabase();
    return cachedDb;
  }

  try {
    const raw = window.localStorage.getItem(DB_STORAGE_KEY);
    if (!raw) {
      const seeded = buildSeedDatabase();
      window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(seeded));
      cachedDb = seeded;
      return seeded;
    }

    const parsed = JSON.parse(raw) as Partial<LocalDatabase>;
    if (!parsed || !Array.isArray(parsed.hosts) || parsed.hosts.length === 0) {
      const seeded = buildSeedDatabase();
      window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(seeded));
      cachedDb = seeded;
      return seeded;
    }

    const db: LocalDatabase = {
      brand: parsed.brand || { companyName: 'Hourly Parking', logoUrl: null },
      security: { ...DEFAULT_SECURITY, ...(parsed.security || {}) },
      adminPasswordSalt: typeof parsed.adminPasswordSalt === 'string' ? parsed.adminPasswordSalt : null,
      adminPasswordHash: typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : null,
      hosts: parsed.hosts,
      bookings: Array.isArray(parsed.bookings) ? parsed.bookings : [],
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
      blockedIps: Array.isArray(parsed.blockedIps) ? parsed.blockedIps : [],
      events: Array.isArray(parsed.events) ? parsed.events : [],
    };
    cachedDb = db;
    return db;
  } catch {
    const seeded = buildSeedDatabase();
    try {
      window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(seeded));
    } catch {
      // Ignore quota errors
    }
    cachedDb = seeded;
    return seeded;
  }
}

function writeDb(db: LocalDatabase): void {
  cachedDb = db;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
  } catch {
    throw createApiError(
      'Browser storage limit reached. Please use a smaller parking photo or logo image.',
      507
    );
  }
}

function logEvent(db: LocalDatabase, type: SecurityEvent['type'], detail: string, ip = 'local'): void {
  db.events.unshift({
    id: `evt-${randomHex(6)}`,
    timestamp: new Date().toISOString(),
    type,
    ip,
    detail: sanitizeInputText(detail, 180),
  });
  if (db.events.length > 80) {
    db.events = db.events.slice(0, 80);
  }
}

function cleanCoord(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 1_000_000) / 1_000_000;
}

function resolveDefaultPhoto(hostId: string): string {
  return hostId.includes('metro') ? parkingMetroImg : parkingConnaughtImg;
}

function getSafePhotoUrl(raw: string | null | undefined, hostId: string): string {
  const safe = sanitizeUrlForDisplay(raw);
  if (!safe || safe.startsWith('/api/uploads/')) {
    return resolveDefaultPhoto(hostId);
  }
  return safe;
}

function computeOccupiedSlots(db: LocalDatabase, hostId: string): SlotCounts {
  const occupied: SlotCounts = { car: 0, bike: 0, truck: 0 };
  for (const b of db.bookings) {
    if (b.parkingId === hostId && b.status === 'in') {
      occupied[b.vehicleType] = (occupied[b.vehicleType] || 0) + 1;
    }
  }
  return occupied;
}

function computeRatingStats(db: LocalDatabase, hostId: string): { averageRating: number; reviewCount: number } {
  const matching = db.reviews.filter((r) => r.parkingId === hostId);
  if (matching.length === 0) return { averageRating: 0, reviewCount: 0 };
  const sum = matching.reduce((acc, r) => acc + r.rating, 0);
  return {
    averageRating: Math.round((sum / matching.length) * 10) / 10,
    reviewCount: matching.length,
  };
}

function toPublicParking(db: LocalDatabase, host: StoredHost): PublicParking {
  const occupiedSlots = computeOccupiedSlots(db, host.id);
  const availableSlots: SlotCounts = {
    car: Math.max(0, host.totalSlots.car - occupiedSlots.car),
    bike: Math.max(0, host.totalSlots.bike - occupiedSlots.bike),
    truck: Math.max(0, host.totalSlots.truck - occupiedSlots.truck),
  };
  const { averageRating, reviewCount } = computeRatingStats(db, host.id);
  return {
    id: host.id,
    parkingName: host.parkingName,
    location: host.location,
    googleMapsUrl: sanitizeGoogleMapsUrl(host.googleMapsUrl),
    latitude: cleanCoord(host.latitude, -90, 90),
    longitude: cleanCoord(host.longitude, -180, 180),
    openTime: host.openTime,
    closeTime: host.closeTime,
    photoUrl: getSafePhotoUrl(host.photoUrl, host.id),
    isOpen: host.isOpen,
    isManuallyFull: host.isManuallyFull,
    totalSlots: { ...host.totalSlots },
    occupiedSlots,
    availableSlots,
    rates: { ...VEHICLE_RATES },
    averageRating,
    reviewCount,
    createdAt: host.createdAt,
  };
}

function attachParkingDetails(db: LocalDatabase, booking: BookingRecord): BookingRecord {
  const host = db.hosts.find((h) => h.id === booking.parkingId);
  return {
    ...booking,
    parkingPhotoUrl: host ? getSafePhotoUrl(host.photoUrl, host.id) : parkingConnaughtImg,
    parkingGoogleMapsUrl: host
      ? sanitizeGoogleMapsUrl(host.googleMapsUrl)
      : sanitizeGoogleMapsUrl(booking.parkingGoogleMapsUrl),
    parkingLatitude: host ? cleanCoord(host.latitude, -90, 90) : cleanCoord(booking.parkingLatitude, -90, 90),
    parkingLongitude: host ? cleanCoord(host.longitude, -180, 180) : cleanCoord(booking.parkingLongitude, -180, 180),
  };
}

function computeEarnings(db: LocalDatabase, hostId: string) {
  const list = db.bookings.filter((b) => b.parkingId === hostId);
  const grossCollection = list.reduce((sum, b) => sum + b.totalAmount, 0);
  const platformCommission = Math.round(grossCollection * PLATFORM_COMMISSION_RATE);
  const netHostEarning = Math.round(grossCollection * HOST_PAYOUT_RATE);
  return {
    totalVehicles: list.length,
    activeVehicles: list.filter((b) => b.status === 'in').length,
    grossCollection,
    platformCommission,
    netHostEarning,
  };
}

function requireHostSession(token: string | null | undefined): SessionEntry {
  if (!token) throw createApiError('Please log in to your host account.', 401);
  const entry = sessions.get(token);
  if (!entry || entry.role !== 'host' || !entry.hostId) {
    throw createApiError('Your host session expired. Please log in again.', 401);
  }
  return entry;
}

function requireAdminSession(token: string | null | undefined): SessionEntry {
  if (!token) throw createApiError('Admin authentication required.', 401);
  const entry = sessions.get(token);
  if (!entry || entry.role !== 'admin') {
    throw createApiError('Admin session expired. Please unlock the panel again.', 401);
  }
  return entry;
}

function createSession(role: 'admin' | 'host', hostId?: string): string {
  const token = `${role}_${randomHex(18)}`;
  sessions.set(token, { token, role, hostId, createdAt: Date.now() });
  return token;
}

function cleanTime(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed) ? trimmed : fallback;
}

function cleanSlotCount(val: unknown, fallback = 0): number {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(500, n));
}

function cleanMobile(val: unknown): string {
  return String(val || '').replace(/\D/g, '').slice(0, 10);
}

// ============================================================
// Public API (100% client-side localStorage, zero network fetch)
// ============================================================

export async function fetchPublicState(): Promise<PublicStateResponse> {
  const db = readDb();
  const activeVehicles = db.bookings.filter((b) => b.status === 'in').length;
  return {
    brand: { ...db.brand },
    stats: {
      totalParkings: db.hosts.length,
      activeVehicles,
    },
    trafficShield: {
      enabled: db.security.trafficShieldEnabled,
      message: db.security.trafficShieldMessage,
    },
    parkings: db.hosts.map((h) => toPublicParking(db, h)),
  };
}

export async function fetchParkingReviews(parkingId: string): Promise<{
  parking: PublicParking;
  averageRating: number;
  reviewCount: number;
  reviews: ReviewRecord[];
}> {
  const db = readDb();
  const host = db.hosts.find((h) => h.id === parkingId);
  if (!host) throw createApiError('Parking listing not found.', 404);
  const reviews = db.reviews
    .filter((r) => r.parkingId === parkingId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const { averageRating, reviewCount } = computeRatingStats(db, parkingId);
  return {
    parking: toPublicParking(db, host),
    averageRating,
    reviewCount,
    reviews,
  };
}

export async function submitParkingReview(
  parkingId: string,
  payload: { customerName: string; rating: number; comment: string }
): Promise<{ review: ReviewRecord; averageRating: number; reviewCount: number }> {
  const db = readDb();
  const host = db.hosts.find((h) => h.id === parkingId);
  if (!host) throw createApiError('Parking listing not found.', 404);

  const customerName = sanitizeInputText(payload.customerName, 80).trim();
  const comment = sanitizeInputText(payload.comment, 500).trim();
  const rating = Math.max(1, Math.min(5, Math.round(Number(payload.rating))));
  if (!customerName) throw createApiError('Please enter your name.', 400);
  if (comment.length < 3) throw createApiError('Please write a short review comment.', 400);

  const review: ReviewRecord = {
    id: `rev-${randomHex(6)}`,
    parkingId,
    customerName,
    rating,
    comment,
    createdAt: new Date().toISOString(),
  };
  db.reviews.unshift(review);
  writeDb(db);

  const stats = computeRatingStats(db, parkingId);
  return { review, averageRating: stats.averageRating, reviewCount: stats.reviewCount };
}

export async function createBooking(payload: {
  parkingId: string;
  customerName: string;
  customerMobile: string;
  vehicleType: VehicleType;
  vehicleNumber: string;
  hours: number;
}): Promise<{ booking: BookingRecord; parking: PublicParking }> {
  const db = readDb();
  const host = db.hosts.find((h) => h.id === payload.parkingId);
  if (!host) throw createApiError('Selected parking facility not found.', 404);
  if (!host.isOpen || host.isManuallyFull) {
    throw createApiError('This parking facility is currently closed or full.', 409);
  }

  const customerName = sanitizeInputText(payload.customerName, 80).trim();
  const customerMobile = cleanMobile(payload.customerMobile);
  const vehicleNumber = String(payload.vehicleNumber || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, '')
    .trim()
    .slice(0, 18);
  const hours = Math.max(1, Math.min(72, Math.floor(Number(payload.hours) || 1)));
  const vehicleType: VehicleType =
    payload.vehicleType === 'bike' || payload.vehicleType === 'truck' ? payload.vehicleType : 'car';

  if (!customerName) throw createApiError('Please enter customer name.', 400);
  if (customerMobile.length !== 10) throw createApiError('Please enter a valid 10-digit mobile number.', 400);
  if (vehicleNumber.length < 4) throw createApiError('Please enter a valid vehicle number.', 400);

  const occupied = computeOccupiedSlots(db, host.id);
  const available = host.totalSlots[vehicleType] - occupied[vehicleType];
  if (available <= 0) {
    throw createApiError(`No ${vehicleType} slots are currently available at this parking.`, 409);
  }

  const ratePerHour = VEHICLE_RATES[vehicleType];
  const booking: BookingRecord = {
    id: `bk-${randomHex(8)}`,
    slipId: generateSlipId(db.bookings),
    parkingId: host.id,
    parkingName: host.parkingName,
    parkingLocation: host.location,
    parkingGoogleMapsUrl: sanitizeGoogleMapsUrl(host.googleMapsUrl),
    parkingLatitude: cleanCoord(host.latitude, -90, 90),
    parkingLongitude: cleanCoord(host.longitude, -180, 180),
    customerName,
    customerMobile,
    vehicleType,
    vehicleNumber,
    hours,
    ratePerHour,
    totalAmount: ratePerHour * hours,
    inTime: new Date().toISOString(),
    outTime: null,
    status: 'in',
    paymentStatus: 'pending',
    paymentRef: null,
    paidAt: null,
    reminderCount: 0,
  };

  db.bookings.unshift(booking);
  writeDb(db);

  return {
    booking: attachParkingDetails(db, booking),
    parking: toPublicParking(db, host),
  };
}

export async function lookupBookings(params: {
  mobile?: string;
  slipId?: string;
  slipIds?: string[];
}): Promise<{ bookings: BookingRecord[] }> {
  const db = readDb();
  const mobile = cleanMobile(params.mobile);
  const slipId = sanitizeInputText(params.slipId || '', 24).trim().toUpperCase();
  const slipIds = Array.isArray(params.slipIds)
    ? new Set(params.slipIds.map((s) => s.trim().toUpperCase()).filter(Boolean))
    : null;

  let matches: BookingRecord[] = [];
  if (slipId) {
    matches = db.bookings.filter((b) => b.slipId.toUpperCase() === slipId);
  } else if (mobile.length === 10) {
    matches = db.bookings.filter((b) => b.customerMobile === mobile);
  } else if (slipIds && slipIds.size > 0) {
    matches = db.bookings.filter((b) => slipIds.has(b.slipId.toUpperCase()));
  }

  matches.sort((a, b) => new Date(b.inTime).getTime() - new Date(a.inTime).getTime());
  return { bookings: matches.map((b) => attachParkingDetails(db, b)) };
}

export async function checkoutBooking(
  slipId: string
): Promise<{ booking: BookingRecord; parking: PublicParking | null }> {
  const db = readDb();
  const cleanedSlip = sanitizeInputText(slipId, 24).trim().toUpperCase();
  const booking = db.bookings.find((b) => b.slipId.toUpperCase() === cleanedSlip);
  if (!booking) throw createApiError('Booking slip not found.', 404);

  if (booking.status === 'out') {
    const host = db.hosts.find((h) => h.id === booking.parkingId);
    return {
      booking: attachParkingDetails(db, booking),
      parking: host ? toPublicParking(db, host) : null,
    };
  }

  if (booking.paymentStatus !== 'paid') {
    booking.reminderCount += 1;
    writeDb(db);
    const enriched = attachParkingDetails(db, booking);
    throw createApiError(
      `Payment Reminder #${booking.reminderCount}: Please complete your ₹${booking.totalAmount} Paytm / UPI payment to ${UPI_ID} before checking out.`,
      402,
      {
        reminderCount: booking.reminderCount,
        booking: enriched,
      }
    );
  }

  booking.status = 'out';
  booking.outTime = new Date().toISOString();
  writeDb(db);

  const host = db.hosts.find((h) => h.id === booking.parkingId);
  return {
    booking: attachParkingDetails(db, booking),
    parking: host ? toPublicParking(db, host) : null,
  };
}

export async function registerHost(payload: {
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
  const db = readDb();

  const hostName = sanitizeInputText(payload.hostName, 80).trim();
  const mobile = cleanMobile(payload.mobile);
  const email = sanitizeInputText(payload.email, 120).trim().toLowerCase();
  const parkingName = sanitizeInputText(payload.parkingName, 100).trim();
  const location = sanitizeInputText(payload.location, 180).trim();
  const accountHolderName = sanitizeInputText(payload.accountHolderName, 80).trim();
  const accountNumber = String(payload.accountNumber || '').replace(/\D/g, '').slice(0, 20);
  const ifscCode = String(payload.ifscCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);

  if (!hostName) throw createApiError('Please enter host name.', 400);
  if (mobile.length !== 10) throw createApiError('Please enter a valid 10-digit mobile number.', 400);
  if (!email.includes('@')) throw createApiError('Please enter a valid email address.', 400);
  if (!parkingName) throw createApiError('Please enter parking facility name.', 400);
  if (!location) throw createApiError('Please enter parking location or area.', 400);
  if (!accountHolderName) throw createApiError('Please enter bank account holder name.', 400);
  if (accountNumber.length < 6) throw createApiError('Please enter a valid bank account number.', 400);
  if (ifscCode.length < 6) throw createApiError('Please enter a valid IFSC code.', 400);

  if (db.hosts.some((h) => h.mobile === mobile)) {
    throw createApiError('This mobile number is already registered. Please use OTP Login.', 409);
  }

  const rawMapsUrl = typeof payload.googleMapsUrl === 'string' ? payload.googleMapsUrl.trim() : '';
  let googleMapsUrl = rawMapsUrl ? sanitizeGoogleMapsUrl(rawMapsUrl) : null;
  if (rawMapsUrl && !googleMapsUrl) {
    throw createApiError('Please enter a valid Google Maps link (google.com/maps or maps.app.goo.gl).', 400);
  }

  let latitude = cleanCoord(payload.latitude, -90, 90);
  let longitude = cleanCoord(payload.longitude, -180, 180);
  if ((latitude === null || longitude === null) && googleMapsUrl) {
    const extracted = parseLatLngFromMapsUrl(googleMapsUrl);
    if (extracted) {
      latitude = extracted.lat;
      longitude = extracted.lng;
    }
  }
  if (!googleMapsUrl && latitude !== null && longitude !== null) {
    googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
  }

  const safePhoto = payload.photoDataUrl ? sanitizeUrlForDisplay(payload.photoDataUrl) : null;
  const hostId = `host-${randomHex(6)}`;
  const newHost: StoredHost = {
    id: hostId,
    hostName,
    mobile,
    email,
    parkingName,
    location,
    googleMapsUrl,
    latitude,
    longitude,
    openTime: cleanTime(payload.openTime, '06:00'),
    closeTime: cleanTime(payload.closeTime, '23:00'),
    photoUrl: safePhoto || parkingConnaughtImg,
    isOpen: true,
    isManuallyFull: false,
    totalSlots: {
      car: cleanSlotCount(payload.carSlots, 0),
      bike: cleanSlotCount(payload.bikeSlots, 0),
      truck: cleanSlotCount(payload.truckSlots, 0),
    },
    bankDetails: {
      accountHolderName,
      accountNumber,
      ifscCode,
    },
    createdAt: new Date().toISOString(),
  };

  if (newHost.totalSlots.car + newHost.totalSlots.bike + newHost.totalSlots.truck === 0) {
    throw createApiError('Please add at least 1 parking slot (Car, Bike, or Truck/Bus).', 400);
  }

  db.hosts.unshift(newHost);
  logEvent(db, 'host_login', `New host registered: ${hostName} (${parkingName})`);
  writeDb(db);

  const token = createSession('host', newHost.id);
  return {
    token,
    parking: toPublicParking(db, newHost),
  };
}

export async function requestHostOtp(
  mobileInput: string
): Promise<{ sent: boolean; expiresInSeconds: number; previewOtp?: string }> {
  const db = readDb();
  const mobile = cleanMobile(mobileInput);
  if (mobile.length !== 10) {
    throw createApiError('Please enter a valid 10-digit registered mobile number.', 400);
  }
  const host = db.hosts.find((h) => h.mobile === mobile);
  if (!host) {
    throw createApiError('No host account found for this mobile number. Please register first.', 404);
  }

  const otp = randomDigits(4);
  pendingOtps.set(mobile, {
    mobile,
    otp,
    expiresAt: Date.now() + 5 * 60 * 1000,
    attempts: 0,
  });

  return {
    sent: true,
    expiresInSeconds: 300,
    previewOtp: otp,
  };
}

export async function verifyHostOtp(
  mobileInput: string,
  otpInput: string
): Promise<{ token: string }> {
  const db = readDb();
  const mobile = cleanMobile(mobileInput);
  const otp = String(otpInput || '').replace(/\D/g, '').slice(0, 4);
  if (mobile.length !== 10 || otp.length !== 4) {
    throw createApiError('Please enter your 10-digit mobile number and 4-digit OTP.', 400);
  }

  const entry = pendingOtps.get(mobile);
  if (!entry || Date.now() > entry.expiresAt) {
    pendingOtps.delete(mobile);
    throw createApiError('OTP expired or not requested. Please tap Send 4-Digit OTP again.', 400);
  }

  entry.attempts += 1;
  if (entry.attempts > 5) {
    pendingOtps.delete(mobile);
    throw createApiError('Too many wrong OTP attempts. Please request a new OTP.', 429);
  }

  if (entry.otp !== otp) {
    logEvent(db, 'auth_failure', `Invalid host OTP attempt for ${mobile}`);
    writeDb(db);
    throw createApiError('Incorrect OTP. Please check the 4-digit code and try again.', 401);
  }

  const host = db.hosts.find((h) => h.mobile === mobile);
  if (!host) throw createApiError('Host account not found.', 404);

  pendingOtps.delete(mobile);
  logEvent(db, 'host_login', `Host OTP login: ${host.hostName} (${mobile})`);
  writeDb(db);

  return { token: createSession('host', host.id) };
}

export async function fetchHostDashboard(token: string): Promise<HostDashboardData> {
  const session = requireHostSession(token);
  const db = readDb();
  const host = db.hosts.find((h) => h.id === session.hostId);
  if (!host) {
    sessions.delete(token);
    throw createApiError('Host account no longer exists.', 401);
  }

  const bookings = db.bookings
    .filter((b) => b.parkingId === host.id)
    .sort((a, b) => new Date(b.inTime).getTime() - new Date(a.inTime).getTime())
    .map((b) => attachParkingDetails(db, b));

  return {
    host: {
      id: host.id,
      hostName: host.hostName,
      mobile: host.mobile,
      email: host.email,
      bankDetails: { ...host.bankDetails },
    },
    parking: toPublicParking(db, host),
    earnings: computeEarnings(db, host.id),
    bookings,
  };
}

export async function updateHostParking(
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
  const session = requireHostSession(token);
  const db = readDb();
  const host = db.hosts.find((h) => h.id === session.hostId);
  if (!host) throw createApiError('Host account not found.', 404);

  if (typeof payload.isManuallyFull === 'boolean') {
    host.isManuallyFull = payload.isManuallyFull;
  }
  if (typeof payload.parkingName === 'string' && payload.parkingName.trim()) {
    host.parkingName = sanitizeInputText(payload.parkingName, 100).trim();
  }
  if (typeof payload.location === 'string' && payload.location.trim()) {
    host.location = sanitizeInputText(payload.location, 180).trim();
  }
  if (payload.googleMapsUrl !== undefined) {
    if (payload.googleMapsUrl === null || payload.googleMapsUrl.trim() === '') {
      host.googleMapsUrl = null;
    } else {
      const cleaned = sanitizeGoogleMapsUrl(payload.googleMapsUrl);
      if (!cleaned) {
        throw createApiError('Please enter a valid Google Maps link (google.com/maps or maps.app.goo.gl).', 400);
      }
      host.googleMapsUrl = cleaned;
    }
  }
  if (payload.latitude !== undefined) {
    host.latitude = cleanCoord(payload.latitude, -90, 90);
  }
  if (payload.longitude !== undefined) {
    host.longitude = cleanCoord(payload.longitude, -180, 180);
  }
  if (host.googleMapsUrl && (host.latitude === null || host.longitude === null)) {
    const parsed = parseLatLngFromMapsUrl(host.googleMapsUrl);
    if (parsed) {
      host.latitude = parsed.lat;
      host.longitude = parsed.lng;
    }
  }
  if (typeof payload.openTime === 'string') {
    host.openTime = cleanTime(payload.openTime, host.openTime);
  }
  if (typeof payload.closeTime === 'string') {
    host.closeTime = cleanTime(payload.closeTime, host.closeTime);
  }
  if (payload.carSlots !== undefined) {
    host.totalSlots.car = cleanSlotCount(payload.carSlots, host.totalSlots.car);
  }
  if (payload.bikeSlots !== undefined) {
    host.totalSlots.bike = cleanSlotCount(payload.bikeSlots, host.totalSlots.bike);
  }
  if (payload.truckSlots !== undefined) {
    host.totalSlots.truck = cleanSlotCount(payload.truckSlots, host.totalSlots.truck);
  }
  if (payload.photoDataUrl) {
    const safePhoto = sanitizeUrlForDisplay(payload.photoDataUrl);
    if (safePhoto) host.photoUrl = safePhoto;
  }

  writeDb(db);
  return { parking: toPublicParking(db, host) };
}

export async function logoutHost(token: string): Promise<{ ok: boolean }> {
  if (token) sessions.delete(token);
  return { ok: true };
}

// ============================================================
// Admin Lock Panel (client-side hashed password + memory session)
// ============================================================

export async function fetchAdminStatus(
  token?: string | null
): Promise<{ configured: boolean; usingEnv: boolean; authenticated: boolean }> {
  const db = readDb();
  const entry = token ? sessions.get(token) : undefined;
  return {
    configured: HAS_ENV_ADMIN_LOCK || Boolean(db.adminPasswordHash && db.adminPasswordSalt),
    usingEnv: HAS_ENV_ADMIN_LOCK,
    authenticated: Boolean(entry && entry.role === 'admin'),
  };
}

export async function setupAdminPassword(password: string): Promise<{ token: string }> {
  if (HAS_ENV_ADMIN_LOCK) {
    throw createApiError(
      'Admin password is permanently locked by the website owner. Nobody can create or reset it here.',
      403
    );
  }
  const db = readDb();
  if (db.adminPasswordHash && db.adminPasswordSalt) {
    throw createApiError('Admin password is already configured. Please unlock with your password.', 409);
  }
  const clean = String(password || '').trim();
  if (clean.length < 6) {
    throw createApiError('Password must be at least 6 characters.', 400);
  }
  const salt = randomHex(16);
  db.adminPasswordSalt = salt;
  db.adminPasswordHash = await hashPasswordWithSalt(clean, salt);
  logEvent(db, 'admin_password_changed', 'Admin password initialized.');
  writeDb(db);

  return { token: createSession('admin') };
}

export async function loginAdmin(password: string): Promise<{ token: string }> {
  const db = readDb();
  if (HAS_ENV_ADMIN_LOCK) {
    const candidateEnv = await sha256Hex(String(password || '').trim());
    if (candidateEnv !== ENV_ADMIN_PASSWORD_HASH) {
      logEvent(db, 'auth_failure', 'Failed owner admin login attempt.');
      writeDb(db);
      throw createApiError('Incorrect owner password.', 401);
    }
    logEvent(db, 'admin_login', 'Secret Owner Panel unlocked.');
    writeDb(db);
    return { token: createSession('admin') };
  }

  if (!db.adminPasswordHash || !db.adminPasswordSalt) {
    throw createApiError('Admin password is not configured yet.', 409, { needsSetup: true });
  }
  const candidate = await hashPasswordWithSalt(String(password || ''), db.adminPasswordSalt);
  if (candidate !== db.adminPasswordHash) {
    logEvent(db, 'auth_failure', 'Failed admin password login attempt.');
    writeDb(db);
    throw createApiError('Incorrect admin password.', 401);
  }

  logEvent(db, 'admin_login', 'Admin Lock Panel unlocked.');
  writeDb(db);
  return { token: createSession('admin') };
}

export async function logoutAdmin(token: string): Promise<{ ok: boolean }> {
  if (token) sessions.delete(token);
  return { ok: true };
}

export async function changeAdminPassword(
  token: string,
  payload: { currentPassword: string; newPassword: string; confirmPassword: string }
): Promise<{ ok: boolean; token: string; revokedAdminSessions: number }> {
  requireAdminSession(token);
  if (HAS_ENV_ADMIN_LOCK) {
    throw createApiError(
      'Password is locked by VITE_ADMIN_PASSWORD_HASH. Only the website owner can update it in Vercel Settings.',
      403
    );
  }
  const db = readDb();
  if (!db.adminPasswordHash || !db.adminPasswordSalt) {
    throw createApiError('Admin password is not configured yet.', 400);
  }
  const currentHash = await hashPasswordWithSalt(
    String(payload.currentPassword || ''),
    db.adminPasswordSalt
  );
  if (currentHash !== db.adminPasswordHash) {
    logEvent(db, 'auth_failure', 'Admin password change denied: wrong current password.');
    writeDb(db);
    throw createApiError('Current password is incorrect.', 401);
  }
  const next = String(payload.newPassword || '').trim();
  if (next.length < 6) {
    throw createApiError('New password must be at least 6 characters.', 400);
  }
  if (next !== String(payload.confirmPassword || '').trim()) {
    throw createApiError('New password and confirmation do not match.', 400);
  }

  const nextSalt = randomHex(16);
  db.adminPasswordSalt = nextSalt;
  db.adminPasswordHash = await hashPasswordWithSalt(next, nextSalt);

  let revokedAdminSessions = 0;
  for (const [k, s] of sessions.entries()) {
    if (s.role === 'admin') {
      sessions.delete(k);
      revokedAdminSessions += 1;
    }
  }

  logEvent(db, 'admin_password_changed', 'Admin password updated and old admin sessions revoked.');
  writeDb(db);

  return { ok: true, token: createSession('admin'), revokedAdminSessions };
}

export async function fetchAdminDashboard(token: string): Promise<AdminDashboardData> {
  requireAdminSession(token);
  const db = readDb();

  const hosts: AdminHostRow[] = db.hosts.map((h) => {
    const occupiedSlots = computeOccupiedSlots(db, h.id);
    const earnings = computeEarnings(db, h.id);
    return {
      id: h.id,
      hostName: h.hostName,
      mobile: h.mobile,
      email: h.email,
      parkingName: h.parkingName,
      location: h.location,
      googleMapsUrl: sanitizeGoogleMapsUrl(h.googleMapsUrl),
      latitude: cleanCoord(h.latitude, -90, 90),
      longitude: cleanCoord(h.longitude, -180, 180),
      openTime: h.openTime,
      closeTime: h.closeTime,
      isOpen: h.isOpen,
      isManuallyFull: h.isManuallyFull,
      photoUrl: getSafePhotoUrl(h.photoUrl, h.id),
      totalSlots: { ...h.totalSlots },
      occupiedSlots,
      bankDetails: { ...h.bankDetails },
      ...earnings,
      createdAt: h.createdAt,
    };
  });

  const totalBookingVolume = db.bookings.reduce((sum, b) => sum + b.totalAmount, 0);
  const adminNetProfit = Math.round(totalBookingVolume * PLATFORM_COMMISSION_RATE);
  const totalHostPayout = Math.round(totalBookingVolume * HOST_PAYOUT_RATE);

  const bookings = [...db.bookings]
    .sort((a, b) => new Date(b.inTime).getTime() - new Date(a.inTime).getTime())
    .map((b) => attachParkingDetails(db, b));

  return {
    brand: { ...db.brand },
    summary: {
      totalParkings: db.hosts.length,
      totalVehiclesParked: db.bookings.length,
      activeVehicles: db.bookings.filter((b) => b.status === 'in').length,
      totalBookingVolume,
      adminNetProfit,
      totalHostPayout,
    },
    hosts,
    bookings,
  };
}

export async function updateAdminBrand(
  token: string,
  payload: { companyName?: string; logoDataUrl?: string; resetLogo?: boolean }
): Promise<{ brand: BrandSettings }> {
  requireAdminSession(token);
  const db = readDb();

  if (typeof payload.companyName === 'string' && payload.companyName.trim()) {
    db.brand.companyName = sanitizeInputText(payload.companyName, 60).trim();
  }
  if (payload.resetLogo) {
    db.brand.logoUrl = null;
  } else if (payload.logoDataUrl) {
    const safeLogo = sanitizeUrlForDisplay(payload.logoDataUrl);
    if (safeLogo) db.brand.logoUrl = safeLogo;
  }

  writeDb(db);
  return { brand: { ...db.brand } };
}

export async function updateAdminHostStatus(
  token: string,
  hostId: string,
  payload: { isOpen?: boolean; isManuallyFull?: boolean }
): Promise<{ ok: boolean }> {
  requireAdminSession(token);
  const db = readDb();
  const host = db.hosts.find((h) => h.id === hostId);
  if (!host) throw createApiError('Host not found.', 404);
  if (typeof payload.isOpen === 'boolean') host.isOpen = payload.isOpen;
  if (typeof payload.isManuallyFull === 'boolean') host.isManuallyFull = payload.isManuallyFull;
  writeDb(db);
  return { ok: true };
}

export async function deleteAdminHost(token: string, hostId: string): Promise<{ ok: boolean }> {
  requireAdminSession(token);
  const db = readDb();
  const idx = db.hosts.findIndex((h) => h.id === hostId);
  if (idx === -1) throw createApiError('Host not found.', 404);
  db.hosts.splice(idx, 1);
  for (const [k, s] of sessions.entries()) {
    if (s.hostId === hostId) sessions.delete(k);
  }
  writeDb(db);
  return { ok: true };
}

export async function adminForceOutBooking(
  token: string,
  bookingId: string
): Promise<{ ok: boolean; booking: BookingRecord }> {
  requireAdminSession(token);
  const db = readDb();
  const booking = db.bookings.find((b) => b.id === bookingId || b.slipId === bookingId);
  if (!booking) throw createApiError('Booking not found.', 404);
  booking.status = 'out';
  booking.outTime = new Date().toISOString();
  writeDb(db);
  return { ok: true, booking: attachParkingDetails(db, booking) };
}

export async function adminMarkBookingPaid(
  token: string,
  bookingId: string,
  paymentRef?: string
): Promise<{ ok: boolean; booking: BookingRecord }> {
  requireAdminSession(token);
  const db = readDb();
  const booking = db.bookings.find((b) => b.id === bookingId || b.slipId === bookingId);
  if (!booking) throw createApiError('Booking not found.', 404);
  if (booking.paymentStatus !== 'paid') {
    booking.paymentStatus = 'paid';
    booking.paidAt = new Date().toISOString();
    const cleanedRef = String(paymentRef || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40);
    booking.paymentRef = cleanedRef || `ADMIN-${randomDigits(8)}`;
    writeDb(db);
  }
  return { ok: true, booking: attachParkingDetails(db, booking) };
}

export async function fetchAdminSecurity(token: string): Promise<SecurityStatusResponse> {
  requireAdminSession(token);
  const db = readDb();
  let activeAdminSessions = 0;
  let activeHostSessions = 0;
  for (const s of sessions.values()) {
    if (s.role === 'admin') activeAdminSessions += 1;
    else activeHostSessions += 1;
  }

  return {
    settings: { ...db.security },
    metrics: {
      requestsPerMin: 1,
      totalRequests: db.events.length + db.bookings.length,
      rateLimitedCount: db.events.filter((e) => e.type === 'rate_limited').length,
      blockedThreatsCount: db.events.filter((e) => e.type === 'blocked_threat').length,
      activeBlockedIps: db.blockedIps.length,
      activeAdminSessions,
      activeHostSessions,
      memoryUsedMb: 0,
      uptimeSeconds: Math.floor((Date.now() - APP_BOOT_TIME) / 1000),
    },
    blockedIps: [...db.blockedIps],
    events: [...db.events],
  };
}

export async function updateAdminSecurity(
  token: string,
  payload: Partial<SecuritySettings>
): Promise<{ settings: SecuritySettings }> {
  requireAdminSession(token);
  const db = readDb();

  if (typeof payload.rateLimitPerMin === 'number' && Number.isFinite(payload.rateLimitPerMin)) {
    db.security.rateLimitPerMin = Math.max(20, Math.min(600, Math.round(payload.rateLimitPerMin)));
  }
  if (typeof payload.trafficShieldEnabled === 'boolean') {
    db.security.trafficShieldEnabled = payload.trafficShieldEnabled;
    logEvent(
      db,
      'shield_toggle',
      payload.trafficShieldEnabled ? 'Traffic Shield enabled.' : 'Traffic Shield disabled.'
    );
  }
  if (typeof payload.trafficShieldMessage === 'string') {
    db.security.trafficShieldMessage = sanitizeInputText(payload.trafficShieldMessage, 180).trim();
  }

  writeDb(db);
  return { settings: { ...db.security } };
}

export async function blockAdminIp(
  token: string,
  ip: string,
  reason: string
): Promise<{ ok: boolean }> {
  requireAdminSession(token);
  const db = readDb();
  const cleanedIp = sanitizeInputText(ip, 64).trim();
  if (!cleanedIp) throw createApiError('Please enter a valid IP address.', 400);

  db.blockedIps = db.blockedIps.filter((entry) => entry.ip !== cleanedIp);
  db.blockedIps.unshift({
    ip: cleanedIp,
    reason: sanitizeInputText(reason || 'Manual admin block', 140),
    blockedAt: new Date().toISOString(),
    expiresAt: null,
    manual: true,
  });
  logEvent(db, 'ip_blocked', `Blocked IP ${cleanedIp}: ${reason || 'Manual admin block'}`, cleanedIp);
  writeDb(db);
  return { ok: true };
}

export async function unblockAdminIp(token: string, ip: string): Promise<{ ok: boolean }> {
  requireAdminSession(token);
  const db = readDb();
  const cleanedIp = sanitizeInputText(ip, 64).trim();
  db.blockedIps = db.blockedIps.filter((entry) => entry.ip !== cleanedIp);
  writeDb(db);
  return { ok: true };
}

export async function revokeAllHostSessions(
  token: string
): Promise<{ ok: boolean; revoked: number }> {
  requireAdminSession(token);
  const db = readDb();
  let revoked = 0;
  for (const [k, s] of sessions.entries()) {
    if (s.role === 'host') {
      sessions.delete(k);
      revoked += 1;
    }
  }
  pendingOtps.clear();
  logEvent(db, 'sessions_revoked', `Revoked ${revoked} active host sessions.`);
  writeDb(db);
  return { ok: true, revoked };
}

export async function clearAdminSecurityLogs(token: string): Promise<{ ok: boolean }> {
  requireAdminSession(token);
  const db = readDb();
  db.events = [];
  writeDb(db);
  return { ok: true };
}

export function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Please select a PNG, JPG, WebP, or GIF image.'));
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      reject(new Error('Image size must be 4 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      // Compress large raster photos client-side so they fit smoothly in localStorage
      if (dataUrl.length <= 220_000 || file.type === 'image/gif') {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxWidth = 960;
          const scale = img.width > maxWidth ? maxWidth / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}
