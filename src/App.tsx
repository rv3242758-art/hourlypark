import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bike,
  Car,
  ChevronLeft,
  ChevronRight,
  Keyboard,
  LocateFixed,
  MessageCircle,
  Search,
  ShieldAlert,
  Truck,
  X,
} from 'lucide-react';
import {
  UPI_ID,
  VEHICLE_RATES,
  WHATSAPP_URL,
  type BookingRecord,
  type BrandSettings,
  type PublicParking,
} from './types';
import { fetchPublicState, lookupBookings } from './lib/api';
import { Header } from './components/Header';
import { ParkingCard } from './components/ParkingCard';
import { NearbyParkingSection } from './components/NearbyParkingSection';
import { OnScreenKeyboard } from './components/OnScreenKeyboard';
import { BookingModal } from './components/BookingModal';
import { MyBookingsModal } from './components/MyBookingsModal';
import { HostPortalModal } from './components/HostPortalModal';
import { AdminPanelModal } from './components/AdminPanelModal';
import { ParkingReviewsModal } from './components/ParkingReviewsModal';

const SLIP_STORAGE_KEY = 'hp_customer_slips';

function loadSavedSlipIds(): string[] {
  try {
    const raw = localStorage.getItem(SLIP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is string => typeof s === 'string' && /^HP-\d{6}$/.test(s))
      .slice(0, 20);
  } catch {
    return [];
  }
}

function saveSlipIds(ids: string[]): void {
  try {
    localStorage.setItem(SLIP_STORAGE_KEY, JSON.stringify(ids.slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

export default function App() {
  const [brand, setBrand] = useState<BrandSettings>({
    companyName: 'Hourly Parking',
    logoUrl: null,
  });
  const [stats, setStats] = useState({ totalParkings: 0, activeVehicles: 0 });
  const [trafficShield, setTrafficShield] = useState<{ enabled: boolean; message: string }>({
    enabled: false,
    message: '',
  });
  const [parkings, setParkings] = useState<PublicParking[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [savedSlipIds, setSavedSlipIds] = useState<string[]>(() => loadSavedSlipIds());
  const [activeCustomerBookingCount, setActiveCustomerBookingCount] = useState(0);

  // Modal states
  const [bookingParking, setBookingParking] = useState<PublicParking | null>(null);
  const [detailsParking, setDetailsParking] = useState<PublicParking | null>(null);
  const [viewingSlip, setViewingSlip] = useState<BookingRecord | null>(null);
  const [myBookingsOpen, setMyBookingsOpen] = useState(false);
  const [hostPortalOpen, setHostPortalOpen] = useState(false);
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);
  const [nearbyTriggerSeq, setNearbyTriggerSeq] = useState(0);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [showSearchKeypad, setShowSearchKeypad] = useState(false);

  // Auth tokens kept strictly in React memory (never localStorage)
  const [hostToken, setHostToken] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const secretTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });

  const refreshPublicState = useCallback(async () => {
    try {
      const data = await fetchPublicState();
      setBrand(data.brand);
      setStats(data.stats);
      setTrafficShield(data.trafficShield || { enabled: false, message: '' });
      setParkings(data.parkings);
      setLoadError(null);
      document.title = `${data.brand.companyName} — Instant Slot Booking`;
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load parking availability right now.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshCustomerBadgeCount = useCallback(async (slipIds: string[]) => {
    if (slipIds.length === 0) {
      setActiveCustomerBookingCount(0);
      return;
    }
    try {
      const res = await lookupBookings({ slipIds });
      const activeCount = res.bookings.filter((b) => b.status === 'in').length;
      setActiveCustomerBookingCount(activeCount);
    } catch {
      // Keep previous count
    }
  }, []);

  useEffect(() => {
    refreshPublicState();
    refreshCustomerBadgeCount(savedSlipIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  // Secret owner-only access: #owner-gate URL hash, ?panel=owner-gate, or Ctrl/Cmd+Shift+A
  useEffect(() => {
    const checkSecretRoute = () => {
      const hash = window.location.hash.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      if (hash === '#owner-gate' || params.get('panel') === 'owner-gate') {
        setAdminPanelOpen(true);
        window.history.replaceState(null, '', window.location.pathname);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setAdminPanelOpen(true);
      }
    };
    checkSecretRoute();
    window.addEventListener('hashchange', checkSecretRoute);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('hashchange', checkSecretRoute);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  function handleSecretFooterTap() {
    const now = Date.now();
    if (now - secretTapRef.current.lastAt > 2500) {
      secretTapRef.current = { count: 1, lastAt: now };
      return;
    }
    const nextCount = secretTapRef.current.count + 1;
    secretTapRef.current = { count: nextCount, lastAt: now };
    if (nextCount >= 5) {
      secretTapRef.current = { count: 0, lastAt: 0 };
      setAdminPanelOpen(true);
    }
  }

  const filteredParkings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return parkings;
    return parkings.filter(
      (p) =>
        p.parkingName.toLowerCase().includes(q) ||
        p.location.toLowerCase().includes(q)
    );
  }, [parkings, searchQuery]);

  function handleBookingCreated(booking: BookingRecord) {
    const nextIds = [booking.slipId, ...savedSlipIds.filter((id) => id !== booking.slipId)].slice(
      0,
      20
    );
    setSavedSlipIds(nextIds);
    saveSlipIds(nextIds);
    refreshPublicState();
    refreshCustomerBadgeCount(nextIds);
  }

  function handleBookingUpdated() {
    refreshPublicState();
    refreshCustomerBadgeCount(savedSlipIds);
  }

  function handleScroll(direction: 'left' | 'right') {
    if (!scrollRef.current) return;
    const distance = direction === 'left' ? -380 : 380;
    scrollRef.current.scrollBy({ left: distance, behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <Header
        brand={brand}
        activeBookingCount={activeCustomerBookingCount}
        onOpenMyBookings={() => setMyBookingsOpen(true)}
        onOpenHostPortal={() => setHostPortalOpen(true)}
        onGoHome={() => {
          setBookingParking(null);
          setViewingSlip(null);
          setMyBookingsOpen(false);
          setHostPortalOpen(false);
          setAdminPanelOpen(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      <main className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6 lg:px-8 lg:pt-12">
        {trafficShield.enabled && (
          <div
            role="status"
            className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-sm text-amber-900"
          >
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Traffic Protection Active</p>
              <p className="text-xs text-amber-800">{trafficShield.message}</p>
            </div>
          </div>
        )}

        {/* Hero + Live Stats Counter Bar + Search */}
        <section className="space-y-6">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <h1 className="text-balance font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
                Find and reserve hourly parking in seconds
              </h1>
              <p className="mt-3 max-w-xl text-base leading-relaxed text-slate-600">
                Check real-time slot availability for cars, bikes, and commercial vehicles, get an
                instant digital slip, and pay directly via Paytm or UPI.
              </p>
            </div>

            {/* Live Stats Counter Bar */}
            <div className="grid shrink-0 grid-cols-2 divide-x divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white lg:min-w-[340px]">
              <div className="px-5 py-4">
                <p className="text-xs font-medium text-slate-500">Total Listed Parkings</p>
                <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-slate-900">
                  {loading ? '—' : stats.totalParkings}
                </p>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs font-medium text-slate-500">Active Parked Vehicles</p>
                <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-blue-700">
                  {loading ? '—' : stats.activeVehicles}
                </p>
              </div>
            </div>
          </div>

          {/* Search Box + Nearby Parking Trigger */}
          <div className="max-w-3xl space-y-2.5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <form
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  searchInputRef.current?.blur();
                  document
                    .getElementById('available-parkings-heading')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="relative flex-1"
              >
                <label htmlFor="home-parking-search" className="sr-only">
                  Search by Parking
                </label>
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  id="home-parking-search"
                  name="parkingSearch"
                  type="search"
                  inputMode="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by Parking (location, area, or parking name)"
                  aria-label="Search by Parking"
                  className="h-13 w-full rounded-2xl border-2 border-slate-300 bg-white pl-12 pr-11 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </form>

              <button
                type="button"
                onClick={() => setNearbyTriggerSeq((n) => n + 1)}
                className="inline-flex h-13 shrink-0 items-center justify-center gap-2 rounded-2xl bg-blue-700 px-5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <LocateFixed className="h-4 w-4 shrink-0" />
                <span>Nearby Parking</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs text-slate-500">
                Tap search box for mobile keyboard, or use built-in keypad.
              </span>
              <button
                type="button"
                onClick={() => setShowSearchKeypad((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
              >
                <Keyboard className="h-3.5 w-3.5 shrink-0" />
                <span>{showSearchKeypad ? 'Hide Keypad' : 'Open Keypad'}</span>
              </button>
            </div>

            {showSearchKeypad && (
              <OnScreenKeyboard
                activeLabel="Search by Parking"
                mode="text"
                onInput={(ch) => setSearchQuery((prev) => (prev + ch).slice(0, 80))}
                onBackspace={() => setSearchQuery((prev) => prev.slice(0, -1))}
                onClear={() => setSearchQuery('')}
                onClose={() => {
                  setShowSearchKeypad(false);
                  document
                    .getElementById('available-parkings-heading')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              />
            )}
          </div>
        </section>

        {/* Live GPS Nearby Parking Map & Direct Google Maps Links */}
        <NearbyParkingSection triggerSeq={nearbyTriggerSeq} parkings={parkings} />

        {/* Horizontal Floating Parking Bar */}
        <section className="mt-10" aria-labelledby="available-parkings-heading">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2
                id="available-parkings-heading"
                className="font-display text-xl font-bold text-slate-900 sm:text-2xl"
              >
                Available Parking Locations
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Swipe or scroll horizontally to compare open slots, timings, and hourly rates.
              </p>
            </div>

            {filteredParkings.length > 1 && (
              <div className="hidden items-center gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => handleScroll('left')}
                  aria-label="Scroll parkings left"
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleScroll('right')}
                  aria-label="Scroll parkings right"
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>

          {loadError ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-6 text-sm text-red-800">
              {loadError}
            </div>
          ) : loading ? (
            <div className="flex gap-5 overflow-hidden pb-2">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-[420px] w-[320px] shrink-0 animate-pulse rounded-2xl border border-slate-200 bg-white sm:w-[356px]"
                />
              ))}
            </div>
          ) : filteredParkings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
              <p className="font-display text-base font-bold text-slate-900">
                No parking facilities match “{searchQuery}”
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Try another neighborhood, landmark, or clear your search filter.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Show All Parkings
              </button>
            </div>
          ) : (
            <div
              ref={scrollRef}
              className="parking-scroll -mx-4 flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-5 sm:mx-0 sm:px-0"
            >
              {filteredParkings.map((parking) => (
                <ParkingCard
                  key={parking.id}
                  parking={parking}
                  onBook={(selected) => {
                    setViewingSlip(null);
                    setBookingParking(selected);
                  }}
                  onOpenDetails={(selected) => setDetailsParking(selected)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Transparent Standard Rates */}
        <section className="mt-14 border-t border-slate-200 pt-10">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                Standard Hourly Rates
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Uniform pricing across all listed partner facilities. Pay directly via Paytm / UPI
                ID <span className="font-mono font-semibold text-slate-900">{UPI_ID}</span>.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 sm:gap-4">
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-center">
                <Car className="mx-auto h-5 w-5 text-blue-700" />
                <p className="mt-1 text-xs font-medium text-slate-600">Car</p>
                <p className="font-mono text-base font-bold tabular-nums text-slate-900">
                  ₹{VEHICLE_RATES.car}/hr
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-center">
                <Bike className="mx-auto h-5 w-5 text-blue-700" />
                <p className="mt-1 text-xs font-medium text-slate-600">Bike</p>
                <p className="font-mono text-base font-bold tabular-nums text-slate-900">
                  ₹{VEHICLE_RATES.bike}/hr
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-center">
                <Truck className="mx-auto h-5 w-5 text-blue-700" />
                <p className="mt-1 text-xs font-medium text-slate-600">Truck / Bus</p>
                <p className="font-mono text-base font-bold tabular-nums text-slate-900">
                  ₹{VEHICLE_RATES.truck}/hr
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Open Terms & Conditions (directly visible, no popup/tab) */}
        <section
          id="terms-and-conditions"
          className="mt-14 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8"
        >
          <h2 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">
            Terms &amp; Conditions
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Please review these booking, payment, check-out, and partner settlement rules before
            reserving a parking slot on {brand.companyName}.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-6 border-t border-slate-100 pt-6 md:grid-cols-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                1. Standard Hourly Rates &amp; Billing
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Parking charges are calculated strictly per hour based on vehicle class: Car at
                ₹50/hour, Bike at ₹20/hour, and Truck/Bus at ₹100/hour. Every booking generates a
                unique digital Slip ID showing your exact IN Time, vehicle registration number, and
                total payable amount.
              </p>
            </div>

            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                2. Advance Payment Protection
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                All payments are routed transparently to the official platform UPI ID ({UPI_ID}) via
                dynamic QR code or direct Paytm / UPI deep link. Retain your digital booking slip
                and transaction UTR reference until check-out for full advance payment protection
                and dispute resolution.
              </p>
            </div>

            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                3. Check-Out Rules &amp; Slot Release
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                When departing, open “My Booking / OUT” and tap OUT to log your departure time and
                automatically release the parking slot for other drivers. Check-out is strictly
                blocked with payment reminder alerts until your booking balance is marked paid.
                Administrators retain the ability to Force OUT overdue or completed vehicles.
              </p>
            </div>

            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                4. 25% Platform Commission &amp; Host Settlements
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Partner parking hosts receive 75% of gross booking collections as their net payout,
                while {brand.companyName} deducts a flat 25% platform commission to cover digital
                booking slips, payment routing, listing management, and 24/7 customer support. Host
                bank details (account holder name, account number, and IFSC) are kept strictly
                private and accessible only to that host and the website owner.
              </p>
            </div>

            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                5. Security, Privacy &amp; Traffic Protection
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                All requests are scanned and sanitized against script or payload attacks, host and
                admin sessions stay server-verified without exposing sensitive data in browser
                storage, and automatic rate limiting with emergency Traffic Shield protection guards
                the website against sudden traffic surges or abuse. Existing customers can always
                access their booking slips and check OUT safely.
              </p>
            </div>

            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                6. Google Maps &amp; Location Terms
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                The Nearby Parking feature uses Google Maps Platform services to locate nearby
                parking areas around you. GPS location access is requested strictly when you tap
                Nearby Parking and can be turned off at any time with the Turn Off button. Map and
                place results are subject to the{' '}
                <a
                  href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-blue-700 underline hover:text-blue-800"
                >
                  Google Maps End User Additional Terms of Service
                </a>
                .
              </p>
            </div>

            <div className="md:col-span-2 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <h3 className="font-display text-base font-bold text-slate-900">
                7. Vehicle Safety, Valuables &amp; Liability
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                {brand.companyName} is not responsible for any valuable or important items left
                inside parked vehicles, nor for any dent, scratch, damage, or theft involving a
                parked vehicle. Owners are advised to lock their vehicles properly and carry all
                valuables with them.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <p
            onClick={handleSecretFooterTap}
            className="select-none"
          >
            © {new Date().getFullYear()} {brand.companyName}. All rights reserved.
          </p>
          <div className="flex items-center gap-4">
            <a href="#terms-and-conditions" className="hover:text-slate-900 hover:underline">
              Terms &amp; Conditions
            </a>
            <span aria-hidden="true">·</span>
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900 hover:underline"
            >
              WhatsApp Support
            </a>
          </div>
        </div>
      </footer>

      {/* Floating WhatsApp Button (bottom-right) */}
      <a
        href={WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Chat on WhatsApp Support"
        className="fixed bottom-5 right-5 z-40 inline-flex h-14 items-center gap-2 rounded-full bg-emerald-600 px-5 text-sm font-semibold text-white shadow-lg shadow-emerald-900/20 transition-transform duration-150 hover:scale-105 hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
      >
        <MessageCircle className="h-5 w-5 shrink-0" />
        <span className="hidden sm:inline">WhatsApp</span>
      </a>

      {/* Modals */}
      {(bookingParking || viewingSlip) && (
        <BookingModal
          parking={bookingParking}
          initialBooking={viewingSlip}
          companyName={brand.companyName}
          onClose={() => {
            setBookingParking(null);
            setViewingSlip(null);
          }}
          onBookingCreated={handleBookingCreated}
          onBookingUpdated={handleBookingUpdated}
        />
      )}

      <MyBookingsModal
        open={myBookingsOpen}
        savedSlipIds={savedSlipIds}
        onClose={() => setMyBookingsOpen(false)}
        onOpenPaymentSlip={(booking) => {
          setMyBookingsOpen(false);
          setBookingParking(null);
          setViewingSlip(booking);
        }}
        onCheckoutSuccess={handleBookingUpdated}
      />

      <HostPortalModal
        open={hostPortalOpen}
        hostToken={hostToken}
        onTokenChange={setHostToken}
        onClose={() => setHostPortalOpen(false)}
        onDataChanged={refreshPublicState}
      />

      <AdminPanelModal
        open={adminPanelOpen}
        adminToken={adminToken}
        onTokenChange={setAdminToken}
        onBrandUpdated={(nextBrand) => {
          setBrand(nextBrand);
          document.title = `${nextBrand.companyName} — Instant Slot Booking`;
        }}
        onDataChanged={() => {
          refreshPublicState();
          refreshCustomerBadgeCount(savedSlipIds);
        }}
        onClose={() => setAdminPanelOpen(false)}
      />

      <ParkingReviewsModal
        parking={detailsParking}
        onClose={() => setDetailsParking(null)}
        onBookSlot={(selected) => {
          setDetailsParking(null);
          setViewingSlip(null);
          setBookingParking(selected);
        }}
        onReviewSubmitted={refreshPublicState}
      />
    </div>
  );
}
