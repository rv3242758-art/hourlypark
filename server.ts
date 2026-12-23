import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

const COMMISSION_RATE = 0.25;
const HOST_PAYOUT_RATE = 0.75;
const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

type VehicleType = 'car' | 'bike' | 'truck';

const VEHICLE_RATES: Record<VehicleType, number> = {
  car: 50,
  bike: 20,
  truck: 100,
};

interface SlotCounts {
  car: number;
  bike: number;
  truck: number;
}

interface BankDetails {
  accountHolderName: string;
  accountNumber: string;
  ifscCode: string;
}

interface HostRecord {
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

interface BookingRecord {
  id: string;
  slipId: string;
  parkingId: string;
  parkingName: string;
  parkingLocation: string;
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

interface ReviewRecord {
  id: string;
  parkingId: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

interface SecuritySettings {
  rateLimitPerMin: number;
  trafficShieldEnabled: boolean;
  trafficShieldMessage: string;
}

interface SecurityEvent {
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

interface BlockedIpRecord {
  ip: string;
  reason: string;
  blockedAt: string;
  expiresAt: number | null;
  manual: boolean;
}

interface StoreData {
  brand: {
    companyName: string;
    logoUrl: string | null;
  };
  security: SecuritySettings;
  adminPasswordHash: string | null; // format: scrypt$<salt>$<hash>
  hosts: HostRecord[];
  bookings: BookingRecord[];
  reviews: ReviewRecord[];
}

interface SessionRecord {
  tokenHash: string;
  role: 'admin' | 'host';
  hostId?: string;
  expiresAt: number;
}

interface OtpRecord {
  mobile: string;
  hostId: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const DEFAULT_SECURITY: SecuritySettings = {
  rateLimitPerMin: 120,
  trafficShieldEnabled: false,
  trafficShieldMessage: 'High traffic protection active. New bookings are briefly paused while we stabilize service.',
};

const sessions = new Map<string, SessionRecord>();
const otpStore = new Map<string, OtpRecord>();
const rateBuckets = new Map<string, RateBucket>();
const blockedIps = new Map<string, BlockedIpRecord>();
const securityEvents: SecurityEvent[] = [];
const recentRequestTimestamps: number[] = [];
let totalRequestsHandled = 0;
let rateLimitedCount = 0;
let blockedThreatsCount = 0;
let publicStateCache: { payload: string; expiresAt: number } | null = null;
const SERVER_START_TIME = Date.now();

function maskIp(ip: string): string {
  const cleaned = cleanText(ip, 64);
  if (!cleaned) return 'unknown';
  return cleaned;
}

function logSecurityEvent(type: SecurityEvent['type'], ip: string, detail: string): void {
  securityEvents.unshift({
    id: `sec-${crypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
    type,
    ip: maskIp(ip),
    detail: cleanText(detail, 180),
  });
  if (securityEvents.length > 100) {
    securityEvents.length = 100;
  }
}

function blockIp(ip: string, reason: string, durationMs: number | null, manual = false): void {
  const cleanIp = cleanText(ip, 64);
  if (!cleanIp || cleanIp === 'unknown') return;
  blockedIps.set(cleanIp, {
    ip: cleanIp,
    reason: cleanText(reason, 120),
    blockedAt: new Date().toISOString(),
    expiresAt: durationMs === null ? null : Date.now() + durationMs,
    manual,
  });
  logSecurityEvent('ip_blocked', cleanIp, `IP blocked: ${reason}`);
}

function isIpBlocked(ip: string): BlockedIpRecord | null {
  const rec = blockedIps.get(ip);
  if (!rec) return null;
  if (rec.expiresAt !== null && Date.now() > rec.expiresAt) {
    blockedIps.delete(ip);
    return null;
  }
  return rec;
}

function containsSuspiciousPayload(value: unknown, depth = 0, keyName = ''): string | null {
  if (depth > 5) return 'Nested payload depth limit exceeded';
  if (keyName === 'photoDataUrl' || keyName === 'logoDataUrl') {
    return null;
  }
  if (typeof value === 'string') {
    if (value.includes('\u0000')) return 'Null byte detected in input';
    if (/<\s*script\b|javascript\s*:|on(error|load|click|mouseover)\s*=/i.test(value)) {
      return 'Potential script injection blocked';
    }
    if (/\$\s*(where|ne|gt|lt|gte|lte|regex)\b/i.test(value)) {
      return 'Suspicious query operator blocked';
    }
    return null;
  }
  if (Array.isArray(value)) {
    if (value.length > 100) return 'Array payload size limit exceeded';
    for (let i = 0; i < value.length; i++) {
      const hit = containsSuspiciousPayload(value[i], depth + 1, keyName);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>);
    if (keys.length > 60) return 'Object key count limit exceeded';
    for (const key of keys) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return 'Prototype pollution key blocked';
      }
      if (key.startsWith('$')) {
        return 'NoSQL operator key blocked';
      }
      const hit = containsSuspiciousPayload(
        (value as Record<string, unknown>)[key],
        depth + 1,
        key
      );
      if (hit) return hit;
    }
  }
  return null;
}

function pruneRuntimeCaches(): void {
  const now = Date.now();
  for (const [k, s] of sessions.entries()) {
    if (now > s.expiresAt) sessions.delete(k);
  }
  for (const [k, o] of otpStore.entries()) {
    if (now > o.expiresAt) otpStore.delete(k);
  }
  for (const [k, b] of rateBuckets.entries()) {
    if (now > b.resetAt) rateBuckets.delete(k);
  }
  for (const [k, ipRec] of blockedIps.entries()) {
    if (ipRec.expiresAt !== null && now > ipRec.expiresAt) blockedIps.delete(k);
  }
  while (recentRequestTimestamps.length > 0 && now - recentRequestTimestamps[0] > 60_000) {
    recentRequestTimestamps.shift();
  }
}

setInterval(pruneRuntimeCaches, 60_000).unref();

function ensureDirectories(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function cleanText(input: unknown, maxLength = 120): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function cleanMobile(input: unknown): string {
  if (typeof input !== 'string') return '';
  const digits = input.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits.slice(0, 10);
}

function cleanVehicleNumber(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
}

function cleanIfsc(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 11);
}

function cleanAccountNumber(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input.replace(/\D/g, '').slice(0, 20);
}

function cleanTime(input: unknown, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) return trimmed;
  return fallback;
}

function cleanPositiveInt(input: unknown, min: number, max: number, fallback: number): number {
  const num = Number(input);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function safeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createSession(role: 'admin' | 'host', hostId?: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  sessions.set(tokenHash, {
    tokenHash,
    role,
    hostId,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return rawToken;
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length >= 20 ? token : null;
}

function getValidSession(req: Request): SessionRecord | null {
  const rawToken = extractBearer(req);
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const session = sessions.get(tokenHash);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(tokenHash);
    return null;
  }
  return session;
}

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const current = rateBuckets.get(key);
  if (!current || now > current.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= maxRequests) {
    return false;
  }
  current.count += 1;
  return true;
}

function saveBase64Image(dataUrl: string): string | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const base64Data = match[2];
  const buffer = Buffer.from(base64Data, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) return null;

  // Verify magic bytes to block disguised HTML/SVG payloads
  let ext: string | null = null;
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    ext = 'png';
  } else if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    ext = 'jpg';
  } else if (buffer.length >= 6 && buffer.subarray(0, 6).toString('ascii').startsWith('GIF8')) {
    ext = 'gif';
  } else if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    ext = 'webp';
  }

  if (!ext) return null;
  if (rawExt === 'jpeg' && ext === 'jpg') {
    // valid
  }

  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) return null;
  fs.writeFileSync(targetPath, buffer);
  return `/api/uploads/${filename}`;
}

function isAllowedPhotoUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (
    trimmed.startsWith('/src/assets/images/') &&
    /^[a-zA-Z0-9_/-]+\.(jpg|jpeg|png|webp)$/.test(trimmed)
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('/api/uploads/') && /^\/api\/uploads\/[a-f0-9-]{36}\.(png|jpg|jpeg|webp|gif)$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

const ALLOWED_MAPS_HOSTS = new Set([
  'google.com',
  'www.google.com',
  'maps.google.com',
  'google.co.in',
  'www.google.co.in',
  'maps.google.co.in',
  'maps.app.goo.gl',
  'goo.gl',
]);

function cleanGoogleMapsUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    const isAllowed =
      ALLOWED_MAPS_HOSTS.has(host) ||
      host.endsWith('.google.com') ||
      host.endsWith('.google.co.in');
    if (!isAllowed) return null;
    if (host === 'goo.gl' && !parsed.pathname.startsWith('/maps')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function cleanCoord(input: unknown, min: number, max: number): number | null {
  if (input === null || input === undefined || input === '') return null;
  const num = Number(input);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 1_000_000) / 1_000_000;
}

function extractCoordsFromMapsUrl(url: string): { lat: number; lng: number } | null {
  const patterns = [
    /@(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/,
    /[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d{3,})(?:,|%2C)\s*(-?\d{1,3}\.\d{3,})/i,
    /!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/,
  ];
  for (const re of patterns) {
    const match = url.match(re);
    if (!match) continue;
    const lat = cleanCoord(match[1], -90, 90);
    const lng = cleanCoord(match[2], -180, 180);
    if (lat !== null && lng !== null) {
      return { lat, lng };
    }
  }
  return null;
}

const DEFAULT_PHOTOS = [
  '/src/assets/images/parking_connaught_plaza_1797844734277.jpg',
  '/src/assets/images/parking_metro_hub_1797844735142.jpg',
  '/src/assets/images/parking_tech_park_1797844735315.jpg',
  '/src/assets/images/parking_highway_commercial_1797844736042.jpg',
];

function buildInitialStore(): StoreData {
  const now = Date.now();
  const isoAgo = (minutes: number) => new Date(now - minutes * 60 * 1000).toISOString();

  const hosts: HostRecord[] = [
    {
      id: 'host-connaught-01',
      hostName: 'Rajesh Sharma',
      mobile: '9811001101',
      email: 'ops@connaughtpark.example',
      parkingName: 'Connaught Plaza Multi-Level',
      location: 'Block B, Connaught Place, New Delhi',
      openTime: '06:00',
      closeTime: '23:30',
      photoUrl: DEFAULT_PHOTOS[0],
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
      openTime: '05:30',
      closeTime: '23:59',
      photoUrl: DEFAULT_PHOTOS[1],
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
    {
      id: 'host-solar-03',
      hostName: 'Vikram Singh',
      mobile: '9811003303',
      email: 'manage@cyberhubsolar.example',
      parkingName: 'CyberHub Solar Parking Plaza',
      location: 'DLF Phase 2, Sector 24, Gurugram',
      openTime: '07:00',
      closeTime: '22:30',
      photoUrl: DEFAULT_PHOTOS[2],
      isOpen: true,
      isManuallyFull: false,
      totalSlots: { car: 32, bike: 25, truck: 4 },
      bankDetails: {
        accountHolderName: 'Vikram Singh',
        accountNumber: '918273645501',
        ifscCode: 'ICIC0000891',
      },
      createdAt: isoAgo(1440 * 6),
    },
    {
      id: 'host-highway-04',
      hostName: 'Suresh Patel',
      mobile: '9811004404',
      email: 'yard@nh48parking.example',
      parkingName: 'NH-48 Commercial Truck & Car Yard',
      location: 'Mahipalpur Bypass, NH-48, New Delhi',
      openTime: '00:00',
      closeTime: '23:59',
      photoUrl: DEFAULT_PHOTOS[3],
      isOpen: true,
      isManuallyFull: false,
      totalSlots: { car: 16, bike: 15, truck: 18 },
      bankDetails: {
        accountHolderName: 'Suresh Patel',
        accountNumber: '620911348820',
        ifscCode: 'BARB0MAHIPA',
      },
      createdAt: isoAgo(1440 * 4),
    },
  ];

  const bookings: BookingRecord[] = [
    {
      id: 'bk-seed-1',
      slipId: 'HP-801421',
      parkingId: 'host-connaught-01',
      parkingName: 'Connaught Plaza Multi-Level',
      parkingLocation: 'Block B, Connaught Place, New Delhi',
      customerName: 'Amit Kumar',
      customerMobile: '9876543210',
      vehicleType: 'car',
      vehicleNumber: 'DL 01 AB 4521',
      hours: 3,
      ratePerHour: 50,
      totalAmount: 150,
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
      customerName: 'Neha Joshi',
      customerMobile: '9810445566',
      vehicleType: 'bike',
      vehicleNumber: 'DL 04 CS 9082',
      hours: 4,
      ratePerHour: 20,
      totalAmount: 80,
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
      customerName: 'Rohan Malhotra',
      customerMobile: '9911223344',
      vehicleType: 'bike',
      vehicleNumber: 'UP 16 Z 3341',
      hours: 5,
      ratePerHour: 20,
      totalAmount: 100,
      inTime: isoAgo(85),
      outTime: null,
      status: 'in',
      paymentStatus: 'pending',
      paymentRef: null,
      paidAt: null,
      reminderCount: 0,
    },
    {
      id: 'bk-seed-4',
      slipId: 'HP-801424',
      parkingId: 'host-solar-03',
      parkingName: 'CyberHub Solar Parking Plaza',
      parkingLocation: 'DLF Phase 2, Sector 24, Gurugram',
      customerName: 'Kavita Rao',
      customerMobile: '9820112299',
      vehicleType: 'car',
      vehicleNumber: 'HR 26 DK 7710',
      hours: 2,
      ratePerHour: 50,
      totalAmount: 100,
      inTime: isoAgo(45),
      outTime: null,
      status: 'in',
      paymentStatus: 'paid',
      paymentRef: '431982004199',
      paidAt: isoAgo(44),
      reminderCount: 0,
    },
    {
      id: 'bk-seed-5',
      slipId: 'HP-801425',
      parkingId: 'host-highway-04',
      parkingName: 'NH-48 Commercial Truck & Car Yard',
      parkingLocation: 'Mahipalpur Bypass, NH-48, New Delhi',
      customerName: 'Harpreet Gill',
      customerMobile: '9815007788',
      vehicleType: 'truck',
      vehicleNumber: 'PB 10 HT 6012',
      hours: 6,
      ratePerHour: 100,
      totalAmount: 600,
      inTime: isoAgo(180),
      outTime: null,
      status: 'in',
      paymentStatus: 'paid',
      paymentRef: '431982004221',
      paidAt: isoAgo(178),
      reminderCount: 0,
    },
    {
      id: 'bk-seed-6',
      slipId: 'HP-801426',
      parkingId: 'host-highway-04',
      parkingName: 'NH-48 Commercial Truck & Car Yard',
      parkingLocation: 'Mahipalpur Bypass, NH-48, New Delhi',
      customerName: 'Mahesh Yadav',
      customerMobile: '9717008899',
      vehicleType: 'truck',
      vehicleNumber: 'RJ 14 GC 2289',
      hours: 4,
      ratePerHour: 100,
      totalAmount: 400,
      inTime: isoAgo(360),
      outTime: isoAgo(120),
      status: 'out',
      paymentStatus: 'paid',
      paymentRef: '431982004260',
      paidAt: isoAgo(355),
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
    {
      id: 'rev-seed-4',
      parkingId: 'host-solar-03',
      customerName: 'Kavita Rao',
      rating: 5,
      comment: 'Spacious shaded car slots under solar roofs and smooth entry/exit lanes.',
      createdAt: isoAgo(640),
    },
    {
      id: 'rev-seed-5',
      parkingId: 'host-highway-04',
      customerName: 'Harpreet Gill',
      rating: 4,
      comment: 'Wide turning space for trucks and buses with proper security gate near NH-48.',
      createdAt: isoAgo(800),
    },
  ];

  return {
    brand: {
      companyName: 'Hourly Parking',
      logoUrl: null,
    },
    security: { ...DEFAULT_SECURITY },
    adminPasswordHash: null,
    hosts,
    bookings,
    reviews,
  };
}

let store: StoreData = buildInitialStore();

function loadStore(): void {
  ensureDirectories();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as StoreData;
      if (parsed && parsed.brand && Array.isArray(parsed.hosts) && Array.isArray(parsed.bookings)) {
        if (!Array.isArray(parsed.reviews)) {
          parsed.reviews = buildInitialStore().reviews;
        }
        if (!parsed.security) {
          parsed.security = { ...DEFAULT_SECURITY };
        }
        store = parsed;
        return;
      }
    } catch {
      // Fall back to fresh initial store if unreadable
    }
  }
  store = buildInitialStore();
  saveStore();
}

function saveStore(): void {
  ensureDirectories();
  publicStateCache = null;
  const tempPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tempPath, STORE_PATH);
}

function computeOccupiedSlots(parkingId: string): SlotCounts {
  const occupied: SlotCounts = { car: 0, bike: 0, truck: 0 };
  for (const booking of store.bookings) {
    if (booking.parkingId === parkingId && booking.status === 'in') {
      occupied[booking.vehicleType] += 1;
    }
  }
  return occupied;
}

function computeRatingSummary(parkingId: string): { averageRating: number; reviewCount: number } {
  const list = store.reviews.filter((r) => r.parkingId === parkingId);
  if (list.length === 0) return { averageRating: 0, reviewCount: 0 };
  const sum = list.reduce((acc, r) => acc + r.rating, 0);
  return {
    averageRating: Math.round((sum / list.length) * 10) / 10,
    reviewCount: list.length,
  };
}

function attachParkingPhoto(booking: BookingRecord) {
  const host = store.hosts.find((h) => h.id === booking.parkingId);
  return {
    ...booking,
    parkingPhotoUrl: host ? host.photoUrl : DEFAULT_PHOTOS[0],
    parkingGoogleMapsUrl: host?.googleMapsUrl || null,
    parkingLatitude: typeof host?.latitude === 'number' ? host.latitude : null,
    parkingLongitude: typeof host?.longitude === 'number' ? host.longitude : null,
  };
}

function toPublicParking(host: HostRecord) {
  const occupied = computeOccupiedSlots(host.id);
  const available: SlotCounts = {
    car: Math.max(0, host.totalSlots.car - occupied.car),
    bike: Math.max(0, host.totalSlots.bike - occupied.bike),
    truck: Math.max(0, host.totalSlots.truck - occupied.truck),
  };
  const totalCapacity = host.totalSlots.car + host.totalSlots.bike + host.totalSlots.truck;
  const totalAvailable = available.car + available.bike + available.truck;
  const effectivelyFull = host.isManuallyFull || totalCapacity === 0 || totalAvailable === 0;
  const ratingSummary = computeRatingSummary(host.id);

  return {
    id: host.id,
    parkingName: host.parkingName,
    location: host.location,
    googleMapsUrl: host.googleMapsUrl || null,
    latitude: typeof host.latitude === 'number' ? host.latitude : null,
    longitude: typeof host.longitude === 'number' ? host.longitude : null,
    openTime: host.openTime,
    closeTime: host.closeTime,
    photoUrl: host.photoUrl,
    isOpen: host.isOpen,
    isManuallyFull: effectivelyFull,
    totalSlots: host.totalSlots,
    occupiedSlots: occupied,
    availableSlots: available,
    rates: VEHICLE_RATES,
    averageRating: ratingSummary.averageRating,
    reviewCount: ratingSummary.reviewCount,
    createdAt: host.createdAt,
  };
}

function computeHostMetrics(hostId: string) {
  const hostBookings = store.bookings.filter((b) => b.parkingId === hostId);
  const totalVehicles = hostBookings.length;
  const activeVehicles = hostBookings.filter((b) => b.status === 'in').length;
  const grossCollection = hostBookings.reduce((sum, b) => sum + b.totalAmount, 0);
  const platformCommission = Math.round(grossCollection * COMMISSION_RATE);
  const netHostEarning = Math.round(grossCollection * HOST_PAYOUT_RATE);
  return { totalVehicles, activeVehicles, grossCollection, platformCommission, netHostEarning };
}

function generateSlipId(): string {
  for (let i = 0; i < 10; i++) {
    const candidate = `HP-${crypto.randomInt(100000, 999999)}`;
    if (!store.bookings.some((b) => b.slipId === candidate)) return candidate;
  }
  return `HP-${Date.now().toString().slice(-6)}`;
}

function isEnvAdminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

function isAdminConfigured(): boolean {
  return isEnvAdminConfigured() || Boolean(store.adminPasswordHash);
}

function verifyAdminPassword(candidate: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && envPass.length > 0) {
    return safeEqualStrings(candidate, envPass);
  }
  if (!store.adminPasswordHash) return false;
  return verifyPasswordHash(candidate, store.adminPasswordHash);
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = getValidSession(req);
  if (!session || session.role !== 'admin') {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  next();
}

function requireHost(req: Request, res: Response, next: NextFunction): void {
  const session = getValidSession(req);
  if (!session || session.role !== 'host' || !session.hostId) {
    res.status(401).json({ error: 'Host authentication required.' });
    return;
  }
  const hostExists = store.hosts.some((h) => h.id === session.hostId);
  if (!hostExists) {
    res.status(401).json({ error: 'Host account no longer exists.' });
    return;
  }
  (req as Request & { hostId?: string }).hostId = session.hostId;
  next();
}

async function startServer(): Promise<void> {
  loadStore();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });

  app.use(express.json({ limit: '6mb' }));

  // Handle malformed JSON / oversized payload safely (never leak stack traces)
  app.use((err: Error & { type?: string; status?: number }, req: Request, res: Response, next: NextFunction) => {
    if (err?.type === 'entity.parse.failed') {
      blockedThreatsCount += 1;
      logSecurityEvent('blocked_threat', req.ip || 'unknown', 'Malformed JSON body rejected');
      res.status(400).json({ error: 'Invalid request format.' });
      return;
    }
    if (err?.type === 'entity.too.large') {
      blockedThreatsCount += 1;
      logSecurityEvent('blocked_threat', req.ip || 'unknown', 'Oversized payload blocked (>6MB)');
      res.status(413).json({ error: 'Payload too large. Max image size is 2 MB.' });
      return;
    }
    next(err);
  });

  // API Security Firewall: headers, IP ban check, global rate limit, same-origin check, anti-hacking payload scan
  app.use('/api', (req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    const ip = req.ip || 'unknown';
    const now = Date.now();

    totalRequestsHandled += 1;
    recentRequestTimestamps.push(now);
    if (recentRequestTimestamps.length > 5000) {
      recentRequestTimestamps.shift();
    }

    // Allow authenticated admin to inspect/unblock even if accidentally throttled
    const existingSession = getValidSession(req);
    const isAdminRoute = req.path.startsWith('/admin');
    const isAuthedAdmin = existingSession?.role === 'admin';

    if (!isAuthedAdmin) {
      const ban = isIpBlocked(ip);
      if (ban) {
        res.status(403).json({
          error: 'Access temporarily blocked for security protection. Try again later.',
        });
        return;
      }

      const limitPerMin = Math.max(30, Math.min(600, store.security.rateLimitPerMin || 120));
      if (!checkRateLimit(`global:${ip}`, limitPerMin, 60_000)) {
        rateLimitedCount += 1;
        res.setHeader('Retry-After', '60');
        if (checkRateLimit(`rate-log:${ip}`, 1, 30_000)) {
          logSecurityEvent('rate_limited', ip, `Exceeded ${limitPerMin} req/min limit`);
        }
        // Auto-ban severe flooders (> 3x rate limit in burst bucket)
        if (!checkRateLimit(`flood:${ip}`, limitPerMin * 3, 60_000)) {
          blockIp(ip, 'Severe traffic flood detected', 15 * 60 * 1000, false);
        }
        res.status(429).json({
          error: 'Too many requests. Traffic protection is active—please wait a moment.',
        });
        return;
      }
    }

    // Reverse-proxy-safe CSRF guard on mutating requests (no wildcard CORS is emitted)
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
      try {
        const originHost = new URL(String(req.headers.origin)).host.toLowerCase();
        const allowedHosts = new Set<string>();
        const forwardedHosts = String(req.headers['x-forwarded-host'] || '')
          .split(',')
          .map((h) => h.trim().toLowerCase())
          .filter(Boolean);
        for (const fh of forwardedHosts) allowedHosts.add(fh);
        const rawHost = String(req.headers.host || '').trim().toLowerCase();
        if (rawHost) allowedHosts.add(rawHost);
        if (process.env.APP_URL) {
          try {
            allowedHosts.add(new URL(process.env.APP_URL).host.toLowerCase());
          } catch {
            // ignore malformed APP_URL
          }
        }
        const hasSpaHeader =
          String(req.headers['x-requested-with'] || '').toLowerCase() === 'xmlhttprequest' &&
          String(req.headers['content-type'] || '').toLowerCase().includes('application/json');
        const isAiStudioPreview = originHost.endsWith('.run.app');

        if (!allowedHosts.has(originHost) && !hasSpaHeader && !isAiStudioPreview) {
          blockedThreatsCount += 1;
          logSecurityEvent('blocked_threat', ip, `Cross-origin ${req.method} blocked from ${originHost}`);
          res.status(403).json({ error: 'Cross-origin request blocked by security policy.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid Origin header.' });
        return;
      }
    }

    // Anti-hacking recursive body & query scan
    if (
      !isAdminRoute ||
      (req.path !== '/admin/login' &&
        req.path !== '/admin/setup' &&
        req.path !== '/admin/change-password')
    ) {
      const bodyThreat = containsSuspiciousPayload(req.body);
      const queryThreat = containsSuspiciousPayload(req.query);
      const threat = bodyThreat || queryThreat;
      if (threat) {
        blockedThreatsCount += 1;
        logSecurityEvent('blocked_threat', ip, `${threat} on ${req.method} ${req.path}`);
        res.status(400).json({ error: 'Request rejected by security filter.' });
        return;
      }
    }

    // Traffic Shield (Surge / Maintenance mode) — keeps reads, check-outs & admin working
    if (
      store.security.trafficShieldEnabled &&
      req.method === 'POST' &&
      (req.path === '/bookings' ||
        req.path === '/hosts/register' ||
        req.path.endsWith('/reviews'))
    ) {
      res.status(503).json({ error: store.security.trafficShieldMessage });
      return;
    }

    next();
  });

  // Serve validated uploaded images safely
  app.get('/api/uploads/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!/^[a-f0-9-]{36}\.(png|jpg|jpeg|webp|gif)$/.test(filename)) {
      res.status(404).end();
      return;
    }
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(targetPath);
  });

  // Public landing state with 2s RAM micro-cache to absorb traffic spikes cleanly
  app.get('/api/public/state', (_req, res) => {
    const now = Date.now();
    if (publicStateCache && now < publicStateCache.expiresAt) {
      res.setHeader('Content-Type', 'application/json');
      res.send(publicStateCache.payload);
      return;
    }
    const activeVehicles = store.bookings.filter((b) => b.status === 'in').length;
    const payload = JSON.stringify({
      brand: store.brand,
      stats: {
        totalParkings: store.hosts.length,
        activeVehicles,
      },
      trafficShield: {
        enabled: store.security.trafficShieldEnabled,
        message: store.security.trafficShieldMessage,
      },
      parkings: store.hosts.map(toPublicParking),
    });
    publicStateCache = { payload, expiresAt: now + 2000 };
    res.setHeader('Content-Type', 'application/json');
    res.send(payload);
  });

  // Public parking reviews (GET & POST)
  app.get('/api/parkings/:parkingId/reviews', (req, res) => {
    const parkingId = cleanText(req.params.parkingId, 80);
    const host = store.hosts.find((h) => h.id === parkingId);
    if (!host) {
      res.status(404).json({ error: 'Parking facility not found.' });
      return;
    }
    const reviews = store.reviews
      .filter((r) => r.parkingId === parkingId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const summary = computeRatingSummary(parkingId);
    res.json({
      parking: toPublicParking(host),
      averageRating: summary.averageRating,
      reviewCount: summary.reviewCount,
      reviews,
    });
  });

  app.post('/api/parkings/:parkingId/reviews', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`review:${ip}`, 20, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many reviews submitted. Please try again shortly.' });
      return;
    }

    const parkingId = cleanText(req.params.parkingId, 80);
    const host = store.hosts.find((h) => h.id === parkingId);
    if (!host) {
      res.status(404).json({ error: 'Parking facility not found.' });
      return;
    }

    const customerName = cleanText(req.body?.customerName, 60);
    const comment = cleanText(req.body?.comment, 400);
    const ratingNum = Number(req.body?.rating);

    if (!customerName || customerName.length < 2) {
      res.status(400).json({ error: 'Please enter your name.' });
      return;
    }
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      res.status(400).json({ error: 'Please select a star rating between 1 and 5.' });
      return;
    }
    if (!comment || comment.length < 3) {
      res.status(400).json({ error: 'Please write a short comment about the parking.' });
      return;
    }

    const review: ReviewRecord = {
      id: `rev-${crypto.randomUUID()}`,
      parkingId,
      customerName,
      rating: ratingNum,
      comment,
      createdAt: new Date().toISOString(),
    };

    store.reviews.unshift(review);
    saveStore();

    const summary = computeRatingSummary(parkingId);
    res.status(201).json({
      review,
      averageRating: summary.averageRating,
      reviewCount: summary.reviewCount,
    });
  });

  // Create customer booking
  app.post('/api/bookings', (req, res) => {
    const parkingId = cleanText(req.body?.parkingId, 80);
    const customerName = cleanText(req.body?.customerName, 80);
    const customerMobile = cleanMobile(req.body?.customerMobile);
    const vehicleTypeRaw = cleanText(req.body?.vehicleType, 16);
    const vehicleNumber = cleanVehicleNumber(req.body?.vehicleNumber);
    const hours = cleanPositiveInt(req.body?.hours, 1, 72, 1);

    if (!parkingId || !customerName || customerMobile.length !== 10) {
      res.status(400).json({ error: 'Please enter a valid name and 10-digit mobile number.' });
      return;
    }
    if (vehicleTypeRaw !== 'car' && vehicleTypeRaw !== 'bike' && vehicleTypeRaw !== 'truck') {
      res.status(400).json({ error: 'Please select a valid vehicle type.' });
      return;
    }
    if (vehicleNumber.length < 4) {
      res.status(400).json({ error: 'Please enter a valid vehicle number.' });
      return;
    }

    const vehicleType: VehicleType = vehicleTypeRaw;
    const host = store.hosts.find((h) => h.id === parkingId);
    if (!host) {
      res.status(404).json({ error: 'Selected parking facility was not found.' });
      return;
    }
    if (!host.isOpen) {
      res.status(409).json({ error: 'This parking facility is currently closed.' });
      return;
    }
    if (host.isManuallyFull) {
      res.status(409).json({ error: 'This parking facility is currently marked Slot Full.' });
      return;
    }

    const occupied = computeOccupiedSlots(host.id);
    if (occupied[vehicleType] >= host.totalSlots[vehicleType]) {
      res.status(409).json({ error: `No ${vehicleType} slots are currently available here.` });
      return;
    }

    const ratePerHour = VEHICLE_RATES[vehicleType];
    const totalAmount = ratePerHour * hours;
    const booking: BookingRecord = {
      id: `bk-${crypto.randomUUID()}`,
      slipId: generateSlipId(),
      parkingId: host.id,
      parkingName: host.parkingName,
      parkingLocation: host.location,
      customerName,
      customerMobile,
      vehicleType,
      vehicleNumber,
      hours,
      ratePerHour,
      totalAmount,
      inTime: new Date().toISOString(),
      outTime: null,
      status: 'in',
      paymentStatus: 'pending',
      paymentRef: null,
      paidAt: null,
      reminderCount: 0,
    };

    store.bookings.unshift(booking);
    saveStore();

    res.status(201).json({
      booking: attachParkingPhoto(booking),
      parking: toPublicParking(host),
    });
  });

  // Lookup customer bookings by slipIds (local browser slips) or mobile / single slipId
  app.get('/api/bookings/lookup', (req, res) => {
    const mobileQuery = cleanMobile(req.query.mobile);
    const slipQuery = cleanText(req.query.slipId, 24).toUpperCase();
    const slipIdsRaw = typeof req.query.slipIds === 'string' ? req.query.slipIds : '';
    const slipIdList = slipIdsRaw
      .split(',')
      .map((s) => cleanText(s, 24).toUpperCase())
      .filter((s) => /^HP-\d{6}$/.test(s))
      .slice(0, 20);

    if (slipQuery) {
      const matches = store.bookings.filter((b) => b.slipId === slipQuery).map(attachParkingPhoto);
      res.json({ bookings: matches });
      return;
    }

    if (mobileQuery.length === 10) {
      const matches = store.bookings
        .filter((b) => b.customerMobile === mobileQuery)
        .slice(0, 30)
        .map(attachParkingPhoto);
      res.json({ bookings: matches });
      return;
    }

    if (slipIdList.length > 0) {
      const set = new Set(slipIdList);
      const matches = store.bookings.filter((b) => set.has(b.slipId)).map(attachParkingPhoto);
      res.json({ bookings: matches });
      return;
    }

    res.json({ bookings: [] });
  });

  // Payment confirmation restricted to Admin after verifying receipt in Paytm/UPI
  app.post('/api/bookings/:slipId/pay', requireAdmin, (req, res) => {
    const slipId = cleanText(req.params.slipId, 24).toUpperCase();
    const paymentRef = cleanText(req.body?.paymentRef, 40).replace(/[^a-zA-Z0-9-]/g, '');
    const booking = store.bookings.find((b) => b.slipId === slipId);

    if (!booking) {
      res.status(404).json({ error: 'Booking slip not found.' });
      return;
    }

    if (booking.paymentStatus !== 'paid') {
      booking.paymentStatus = 'paid';
      booking.paidAt = new Date().toISOString();
      booking.paymentRef = paymentRef || `ADMIN-${crypto.randomInt(10000000, 99999999)}`;
      saveStore();
    }

    res.json({ booking: attachParkingPhoto(booking) });
  });

  // Customer check-out (strictly blocked with HTTP 402 until paid)
  app.post('/api/bookings/:slipId/checkout', (req, res) => {
    const slipId = cleanText(req.params.slipId, 24).toUpperCase();
    const booking = store.bookings.find((b) => b.slipId === slipId);

    if (!booking) {
      res.status(404).json({ error: 'Booking slip not found.' });
      return;
    }

    if (booking.status === 'out') {
      res.json({ booking: attachParkingPhoto(booking), alreadyOut: true });
      return;
    }

    if (booking.paymentStatus !== 'paid') {
      booking.reminderCount += 1;
      saveStore();
      res.status(402).json({
        error: `Payment Reminder #${booking.reminderCount}: Please complete your ₹${booking.totalAmount} Paytm / UPI payment to 7048967651@sbi before checking out.`,
        reminderCount: booking.reminderCount,
        booking: attachParkingPhoto(booking),
      });
      return;
    }

    booking.status = 'out';
    booking.outTime = new Date().toISOString();
    saveStore();

    const host = store.hosts.find((h) => h.id === booking.parkingId);
    res.json({
      booking: attachParkingPhoto(booking),
      parking: host ? toPublicParking(host) : null,
    });
  });

  // Host registration
  app.post('/api/hosts/register', (req, res) => {
    const hostName = cleanText(req.body?.hostName, 80);
    const mobile = cleanMobile(req.body?.mobile);
    const email = cleanText(req.body?.email, 120).toLowerCase();
    const parkingName = cleanText(req.body?.parkingName, 100);
    const location = cleanText(req.body?.location, 160);
    const rawMapsUrl = typeof req.body?.googleMapsUrl === 'string' ? req.body.googleMapsUrl.trim() : '';
    let googleMapsUrl: string | null = null;
    if (rawMapsUrl) {
      googleMapsUrl = cleanGoogleMapsUrl(rawMapsUrl);
      if (!googleMapsUrl) {
        res.status(400).json({
          error: 'Please enter a valid Google Maps link (e.g. https://maps.app.goo.gl/... or https://www.google.com/maps/...).',
        });
        return;
      }
    }
    let latitude = cleanCoord(req.body?.latitude, -90, 90);
    let longitude = cleanCoord(req.body?.longitude, -180, 180);
    if ((latitude === null || longitude === null) && googleMapsUrl) {
      const parsed = extractCoordsFromMapsUrl(googleMapsUrl);
      if (parsed) {
        latitude = parsed.lat;
        longitude = parsed.lng;
      }
    }
    if ((latitude === null) !== (longitude === null)) {
      latitude = null;
      longitude = null;
    }
    if (!googleMapsUrl && latitude !== null && longitude !== null) {
      googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
    }

    const openTime = cleanTime(req.body?.openTime, '06:00');
    const closeTime = cleanTime(req.body?.closeTime, '23:00');
    const carSlots = cleanPositiveInt(req.body?.carSlots, 0, 500, 0);
    const bikeSlots = cleanPositiveInt(req.body?.bikeSlots, 0, 1000, 0);
    const truckSlots = cleanPositiveInt(req.body?.truckSlots, 0, 200, 0);
    const accountHolderName = cleanText(req.body?.accountHolderName, 100);
    const accountNumber = cleanAccountNumber(req.body?.accountNumber);
    const ifscCode = cleanIfsc(req.body?.ifscCode);

    if (!hostName || mobile.length !== 10 || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide valid host name, 10-digit mobile, and email.' });
      return;
    }
    if (!parkingName || !location) {
      res.status(400).json({ error: 'Parking name and location are required.' });
      return;
    }
    if (carSlots + bikeSlots + truckSlots <= 0) {
      res.status(400).json({ error: 'Add at least one Car, Bike, or Truck/Bus parking slot.' });
      return;
    }
    if (!accountHolderName || accountNumber.length < 8 || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode)) {
      res.status(400).json({ error: 'Please provide valid bank holder name, account number, and 11-character IFSC code.' });
      return;
    }
    if (store.hosts.some((h) => h.mobile === mobile)) {
      res.status(409).json({ error: 'A host account with this mobile number already exists. Please use OTP Login.' });
      return;
    }

    let photoUrl = DEFAULT_PHOTOS[store.hosts.length % DEFAULT_PHOTOS.length];
    if (typeof req.body?.photoDataUrl === 'string' && req.body.photoDataUrl.startsWith('data:image/')) {
      const saved = saveBase64Image(req.body.photoDataUrl);
      if (!saved) {
        res.status(400).json({ error: 'Invalid photo format or file exceeds 2 MB. Use PNG, JPG, WebP, or GIF.' });
        return;
      }
      photoUrl = saved;
    } else if (req.body?.presetPhotoUrl) {
      const validPreset = isAllowedPhotoUrl(req.body.presetPhotoUrl);
      if (validPreset) photoUrl = validPreset;
    }

    const host: HostRecord = {
      id: `host-${crypto.randomUUID()}`,
      hostName,
      mobile,
      email,
      parkingName,
      location,
      googleMapsUrl,
      latitude,
      longitude,
      openTime,
      closeTime,
      photoUrl,
      isOpen: true,
      isManuallyFull: false,
      totalSlots: { car: carSlots, bike: bikeSlots, truck: truckSlots },
      bankDetails: {
        accountHolderName,
        accountNumber,
        ifscCode,
      },
      createdAt: new Date().toISOString(),
    };

    store.hosts.unshift(host);
    saveStore();

    const token = createSession('host', host.id);
    res.status(201).json({
      token,
      parking: toPublicParking(host),
    });
  });

  // Host OTP request
  app.post('/api/hosts/request-otp', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`otp-req:${ip}`, 15, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many OTP requests. Please wait a few minutes.' });
      return;
    }

    const mobile = cleanMobile(req.body?.mobile);
    if (mobile.length !== 10) {
      res.status(400).json({ error: 'Enter a valid 10-digit registered mobile number.' });
      return;
    }

    const host = store.hosts.find((h) => h.mobile === mobile);
    if (!host) {
      res.status(404).json({ error: 'No host account found for this mobile number. Please register first.' });
      return;
    }

    const otp = String(crypto.randomInt(1000, 10000));
    otpStore.set(mobile, {
      mobile,
      hostId: host.id,
      otpHash: hashToken(`${mobile}:${otp}`),
      expiresAt: Date.now() + OTP_TTL_MS,
      attempts: 0,
    });

    const smsConfigured = Boolean(process.env.SMS_API_KEY);
    res.json({
      sent: true,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      ...(smsConfigured ? {} : { previewOtp: otp }),
    });
  });

  // Host OTP verification
  app.post('/api/hosts/verify-otp', (req, res) => {
    const mobile = cleanMobile(req.body?.mobile);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.replace(/\D/g, '').slice(0, 4) : '';

    if (mobile.length !== 10 || otp.length !== 4) {
      res.status(400).json({ error: 'Enter your 10-digit mobile and 4-digit OTP.' });
      return;
    }

    const record = otpStore.get(mobile);
    if (!record || Date.now() > record.expiresAt) {
      otpStore.delete(mobile);
      res.status(401).json({ error: 'OTP expired or not requested. Please request a new OTP.' });
      return;
    }

    if (record.attempts >= 5) {
      otpStore.delete(mobile);
      res.status(429).json({ error: 'Too many invalid attempts. Request a fresh OTP.' });
      return;
    }

    const expectedHash = record.otpHash;
    const candidateHash = hashToken(`${mobile}:${otp}`);
    if (!safeEqualStrings(candidateHash, expectedHash)) {
      record.attempts += 1;
      res.status(401).json({ error: 'Incorrect 4-digit OTP. Please try again.' });
      return;
    }

    otpStore.delete(mobile);
    const token = createSession('host', record.hostId);
    logSecurityEvent('host_login', req.ip || 'unknown', `Host OTP login verified for mobile ending ${mobile.slice(-4)}`);
    res.json({ token });
  });

  // Host logout
  app.post('/api/host/logout', requireHost, (req, res) => {
    const token = extractBearer(req);
    if (token) sessions.delete(hashToken(token));
    res.json({ ok: true });
  });

  // Host dashboard (private: strictly scoped to authenticated host)
  app.get('/api/host/dashboard', requireHost, (req, res) => {
    const hostId = (req as Request & { hostId?: string }).hostId!;
    const host = store.hosts.find((h) => h.id === hostId);
    if (!host) {
      res.status(404).json({ error: 'Host not found.' });
      return;
    }

    const bookings = store.bookings.filter((b) => b.parkingId === host.id);
    const earnings = computeHostMetrics(host.id);

    res.json({
      host: {
        id: host.id,
        hostName: host.hostName,
        mobile: host.mobile,
        email: host.email,
        bankDetails: host.bankDetails,
      },
      parking: toPublicParking(host),
      earnings,
      bookings,
    });
  });

  // Host update parking details, timings, slot counts, status, and photo
  app.patch('/api/host/parking', requireHost, (req, res) => {
    const hostId = (req as Request & { hostId?: string }).hostId!;
    const host = store.hosts.find((h) => h.id === hostId);
    if (!host) {
      res.status(404).json({ error: 'Host not found.' });
      return;
    }

    const occupied = computeOccupiedSlots(host.id);

    if (typeof req.body?.isManuallyFull === 'boolean') {
      host.isManuallyFull = req.body.isManuallyFull;
    }
    if (typeof req.body?.parkingName === 'string') {
      const cleaned = cleanText(req.body.parkingName, 100);
      if (cleaned) host.parkingName = cleaned;
    }
    if (typeof req.body?.location === 'string') {
      const cleaned = cleanText(req.body.location, 160);
      if (cleaned) host.location = cleaned;
    }
    if (req.body?.googleMapsUrl !== undefined) {
      const rawMapsUrl = typeof req.body.googleMapsUrl === 'string' ? req.body.googleMapsUrl.trim() : '';
      if (!rawMapsUrl) {
        host.googleMapsUrl = null;
      } else {
        const cleanedUrl = cleanGoogleMapsUrl(rawMapsUrl);
        if (!cleanedUrl) {
          res.status(400).json({
            error: 'Please enter a valid Google Maps link (e.g. https://maps.app.goo.gl/... or https://www.google.com/maps/...).',
          });
          return;
        }
        host.googleMapsUrl = cleanedUrl;
      }
    }
    if (req.body?.latitude !== undefined || req.body?.longitude !== undefined) {
      const lat = cleanCoord(req.body?.latitude, -90, 90);
      const lng = cleanCoord(req.body?.longitude, -180, 180);
      if (lat !== null && lng !== null) {
        host.latitude = lat;
        host.longitude = lng;
        if (!host.googleMapsUrl) {
          host.googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
        }
      } else if (req.body?.latitude === null || req.body?.longitude === null) {
        host.latitude = null;
        host.longitude = null;
      }
    } else if (host.googleMapsUrl) {
      const parsed = extractCoordsFromMapsUrl(host.googleMapsUrl);
      if (parsed) {
        host.latitude = parsed.lat;
        host.longitude = parsed.lng;
      }
    }
    if (typeof req.body?.openTime === 'string') {
      host.openTime = cleanTime(req.body.openTime, host.openTime);
    }
    if (typeof req.body?.closeTime === 'string') {
      host.closeTime = cleanTime(req.body.closeTime, host.closeTime);
    }
    if (req.body?.carSlots !== undefined) {
      host.totalSlots.car = Math.max(occupied.car, cleanPositiveInt(req.body.carSlots, 0, 500, host.totalSlots.car));
    }
    if (req.body?.bikeSlots !== undefined) {
      host.totalSlots.bike = Math.max(occupied.bike, cleanPositiveInt(req.body.bikeSlots, 0, 1000, host.totalSlots.bike));
    }
    if (req.body?.truckSlots !== undefined) {
      host.totalSlots.truck = Math.max(occupied.truck, cleanPositiveInt(req.body.truckSlots, 0, 200, host.totalSlots.truck));
    }
    if (typeof req.body?.photoDataUrl === 'string' && req.body.photoDataUrl.startsWith('data:image/')) {
      const saved = saveBase64Image(req.body.photoDataUrl);
      if (!saved) {
        res.status(400).json({ error: 'Invalid photo format or file exceeds 2 MB.' });
        return;
      }
      host.photoUrl = saved;
    }

    // Sync parking name/location on existing active slips for consistency
    for (const booking of store.bookings) {
      if (booking.parkingId === host.id) {
        booking.parkingName = host.parkingName;
        booking.parkingLocation = host.location;
      }
    }

    saveStore();
    res.json({ parking: toPublicParking(host) });
  });

  // Admin auth status
  app.get('/api/admin/status', (req, res) => {
    const session = getValidSession(req);
    res.json({
      configured: isAdminConfigured(),
      usingEnv: isEnvAdminConfigured(),
      authenticated: Boolean(session && session.role === 'admin'),
    });
  });

  // One-time first-run admin password setup (locked once claimed or env set)
  app.post('/api/admin/setup', (req, res) => {
    if (isAdminConfigured()) {
      res.status(403).json({ error: 'Admin password is already configured.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 6 || password.length > 64) {
      res.status(400).json({ error: 'Password must be between 6 and 64 characters.' });
      return;
    }
    store.adminPasswordHash = hashPassword(password);
    saveStore();

    const token = createSession('admin');
    res.status(201).json({ token });
  });

  // Admin login
  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`admin-login:${ip}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes.' });
      return;
    }

    if (!isAdminConfigured()) {
      res.status(409).json({ error: 'Admin password has not been set up yet.', needsSetup: true });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyAdminPassword(password)) {
      logSecurityEvent('auth_failure', ip, 'Failed Admin Lock Panel login attempt');
      if (!checkRateLimit(`admin-ban:${ip}`, 8, 15 * 60 * 1000)) {
        blockIp(ip, 'Repeated failed admin password attempts', 15 * 60 * 1000, false);
      }
      res.status(401).json({ error: 'Incorrect admin password.' });
      return;
    }

    const token = createSession('admin');
    logSecurityEvent('admin_login', ip, 'Admin Lock Panel unlocked');
    res.json({ token });
  });

  // Admin logout
  app.post('/api/admin/logout', requireAdmin, (req, res) => {
    const token = extractBearer(req);
    if (token) sessions.delete(hashToken(token));
    res.json({ ok: true });
  });

  // Admin-only password change (requires active admin session + current password verification)
  app.post('/api/admin/change-password', requireAdmin, (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`admin-pw-change:${ip}`, 6, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many password change attempts. Please wait 15 minutes.' });
      return;
    }

    if (isEnvAdminConfigured()) {
      res.status(409).json({
        error:
          'Admin password is managed by the ADMIN_PASSCODE environment secret. Update it in Settings → Secrets.',
      });
      return;
    }

    if (!store.adminPasswordHash) {
      res.status(409).json({ error: 'Admin password has not been set up yet.' });
      return;
    }

    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword.trim() : '';

    if (!currentPassword || !verifyAdminPassword(currentPassword)) {
      logSecurityEvent('auth_failure', ip, 'Failed current-password check on admin password change');
      res.status(401).json({ error: 'Current admin password is incorrect.' });
      return;
    }

    if (newPassword.length < 6 || newPassword.length > 64) {
      res.status(400).json({ error: 'New password must be between 6 and 64 characters.' });
      return;
    }

    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New password and confirmation do not match.' });
      return;
    }

    if (safeEqualStrings(newPassword, currentPassword)) {
      res.status(400).json({ error: 'New password must be different from your current password.' });
      return;
    }

    store.adminPasswordHash = hashPassword(newPassword);
    saveStore();

    // Revoke every existing admin session so old/shared tokens stop working immediately
    let revokedAdminSessions = 0;
    for (const [k, s] of sessions.entries()) {
      if (s.role === 'admin') {
        sessions.delete(k);
        revokedAdminSessions += 1;
      }
    }

    const freshToken = createSession('admin');
    logSecurityEvent(
      'admin_password_changed',
      ip,
      `Admin password updated (${revokedAdminSessions} previous admin session(s) revoked)`
    );
    res.json({ ok: true, token: freshToken, revokedAdminSessions });
  });

  // Admin full dashboard (includes host bank details & all customer records)
  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    const hostRows = store.hosts.map((host) => {
      const occupied = computeOccupiedSlots(host.id);
      const metrics = computeHostMetrics(host.id);
      return {
        id: host.id,
        hostName: host.hostName,
        mobile: host.mobile,
        email: host.email,
        parkingName: host.parkingName,
        location: host.location,
        openTime: host.openTime,
        closeTime: host.closeTime,
        isOpen: host.isOpen,
        isManuallyFull: host.isManuallyFull,
        photoUrl: host.photoUrl,
        totalSlots: host.totalSlots,
        occupiedSlots: occupied,
        bankDetails: host.bankDetails,
        ...metrics,
        createdAt: host.createdAt,
      };
    });

    const totalBookingVolume = store.bookings.reduce((sum, b) => sum + b.totalAmount, 0);
    const adminNetProfit = Math.round(totalBookingVolume * COMMISSION_RATE);
    const totalHostPayout = Math.round(totalBookingVolume * HOST_PAYOUT_RATE);
    const activeVehicles = store.bookings.filter((b) => b.status === 'in').length;

    res.json({
      brand: store.brand,
      summary: {
        totalParkings: store.hosts.length,
        totalVehiclesParked: store.bookings.length,
        activeVehicles,
        totalBookingVolume,
        adminNetProfit,
        totalHostPayout,
      },
      hosts: hostRows,
      bookings: store.bookings,
    });
  });

  // Admin Brand Control (edit company name & logo live)
  app.patch('/api/admin/brand', requireAdmin, (req, res) => {
    if (typeof req.body?.companyName === 'string') {
      const name = cleanText(req.body.companyName, 50);
      if (!name) {
        res.status(400).json({ error: 'Company name cannot be empty.' });
        return;
      }
      store.brand.companyName = name;
    }

    if (req.body?.resetLogo === true) {
      store.brand.logoUrl = null;
    } else if (typeof req.body?.logoDataUrl === 'string' && req.body.logoDataUrl.startsWith('data:image/')) {
      const saved = saveBase64Image(req.body.logoDataUrl);
      if (!saved) {
        res.status(400).json({ error: 'Invalid logo format or file exceeds 2 MB. Use PNG, JPG, WebP, or GIF.' });
        return;
      }
      store.brand.logoUrl = saved;
    }

    saveStore();
    res.json({ brand: store.brand });
  });

  // Admin Open/Close host parking
  app.patch('/api/admin/hosts/:id', requireAdmin, (req, res) => {
    const hostId = cleanText(req.params.id, 80);
    const host = store.hosts.find((h) => h.id === hostId);
    if (!host) {
      res.status(404).json({ error: 'Host not found.' });
      return;
    }
    if (typeof req.body?.isOpen === 'boolean') {
      host.isOpen = req.body.isOpen;
    }
    if (typeof req.body?.isManuallyFull === 'boolean') {
      host.isManuallyFull = req.body.isManuallyFull;
    }
    saveStore();
    res.json({ ok: true, host: toPublicParking(host) });
  });

  // Admin Delete host parking
  app.delete('/api/admin/hosts/:id', requireAdmin, (req, res) => {
    const hostId = cleanText(req.params.id, 80);
    const idx = store.hosts.findIndex((h) => h.id === hostId);
    if (idx === -1) {
      res.status(404).json({ error: 'Host not found.' });
      return;
    }
    store.hosts.splice(idx, 1);
    // Invalidate sessions belonging to deleted host
    for (const [k, s] of sessions.entries()) {
      if (s.hostId === hostId) sessions.delete(k);
    }
    saveStore();
    res.json({ ok: true });
  });

  // Admin Force OUT a customer booking
  app.post('/api/admin/bookings/:id/force-out', requireAdmin, (req, res) => {
    const bookingId = cleanText(req.params.id, 80);
    const booking = store.bookings.find((b) => b.id === bookingId || b.slipId === bookingId);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    booking.status = 'out';
    booking.outTime = new Date().toISOString();
    saveStore();
    res.json({ ok: true, booking });
  });

  // Admin Marks a customer booking as Paid after verifying Paytm/UPI receipt
  app.post('/api/admin/bookings/:id/mark-paid', requireAdmin, (req, res) => {
    const bookingId = cleanText(req.params.id, 80);
    const paymentRef = cleanText(req.body?.paymentRef, 40).replace(/[^a-zA-Z0-9-]/g, '');
    const booking = store.bookings.find((b) => b.id === bookingId || b.slipId === bookingId);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    if (booking.paymentStatus !== 'paid') {
      booking.paymentStatus = 'paid';
      booking.paidAt = new Date().toISOString();
      booking.paymentRef = paymentRef || `ADMIN-${crypto.randomInt(10000000, 99999999)}`;
      saveStore();
    }
    res.json({ ok: true, booking: attachParkingPhoto(booking) });
  });

  // Admin Security & Traffic Crash Control endpoints
  app.get('/api/admin/security', requireAdmin, (_req, res) => {
    pruneRuntimeCaches();
    let activeAdminSessions = 0;
    let activeHostSessions = 0;
    for (const s of sessions.values()) {
      if (s.role === 'admin') activeAdminSessions += 1;
      else activeHostSessions += 1;
    }
    const mem = process.memoryUsage();
    const blockedList = Array.from(blockedIps.values()).map((b) => ({
      ip: b.ip,
      reason: b.reason,
      blockedAt: b.blockedAt,
      expiresAt: b.expiresAt === null ? null : new Date(b.expiresAt).toISOString(),
      manual: b.manual,
    }));

    res.json({
      settings: store.security,
      metrics: {
        requestsPerMin: recentRequestTimestamps.length,
        totalRequests: totalRequestsHandled,
        rateLimitedCount,
        blockedThreatsCount,
        activeBlockedIps: blockedList.length,
        activeAdminSessions,
        activeHostSessions,
        memoryUsedMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
        uptimeSeconds: Math.floor((Date.now() - SERVER_START_TIME) / 1000),
      },
      blockedIps: blockedList,
      events: securityEvents,
    });
  });

  app.patch('/api/admin/security', requireAdmin, (req, res) => {
    const ip = req.ip || 'unknown';
    if (req.body?.rateLimitPerMin !== undefined) {
      store.security.rateLimitPerMin = cleanPositiveInt(
        req.body.rateLimitPerMin,
        30,
        600,
        store.security.rateLimitPerMin
      );
    }
    if (typeof req.body?.trafficShieldEnabled === 'boolean') {
      const prev = store.security.trafficShieldEnabled;
      store.security.trafficShieldEnabled = req.body.trafficShieldEnabled;
      if (prev !== req.body.trafficShieldEnabled) {
        logSecurityEvent(
          'shield_toggle',
          ip,
          req.body.trafficShieldEnabled
            ? 'Traffic Shield enabled (new bookings paused)'
            : 'Traffic Shield disabled (normal operation resumed)'
        );
      }
    }
    if (typeof req.body?.trafficShieldMessage === 'string') {
      const cleaned = cleanText(req.body.trafficShieldMessage, 200);
      if (cleaned) store.security.trafficShieldMessage = cleaned;
    }
    saveStore();
    res.json({ settings: store.security });
  });

  app.post('/api/admin/security/block-ip', requireAdmin, (req, res) => {
    const targetIp = cleanText(req.body?.ip, 64);
    const reason = cleanText(req.body?.reason, 120) || 'Manually blocked by Admin';
    if (!targetIp || !/^[a-fA-F0-9.:]{3,45}$/.test(targetIp)) {
      res.status(400).json({ error: 'Enter a valid IPv4 or IPv6 address.' });
      return;
    }
    blockIp(targetIp, reason, null, true);
    res.json({ ok: true });
  });

  app.delete('/api/admin/security/block-ip/:ip', requireAdmin, (req, res) => {
    const targetIp = decodeURIComponent(req.params.ip);
    blockedIps.delete(targetIp);
    res.json({ ok: true });
  });

  app.post('/api/admin/security/revoke-hosts', requireAdmin, (req, res) => {
    let revoked = 0;
    for (const [k, s] of sessions.entries()) {
      if (s.role === 'host') {
        sessions.delete(k);
        revoked += 1;
      }
    }
    logSecurityEvent(
      'sessions_revoked',
      req.ip || 'unknown',
      `Revoked ${revoked} active host session(s)`
    );
    res.json({ ok: true, revoked });
  });

  app.delete('/api/admin/security/logs', requireAdmin, (_req, res) => {
    securityEvents.length = 0;
    res.json({ ok: true });
  });

  // Final API error guard (never expose internal stack traces to clients)
  app.use('/api', (err: Error, req: Request, res: Response, _next: NextFunction) => {
    console.error('API Error:', req.method, req.path, err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Server error occurred safely. Please try again.' });
    }
  });

  // Dev Vite middleware vs production static serve
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hourly Parking server listening on http://localhost:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('Handled unhandledRejection safely:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
