import { FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Delete,
  Keyboard,
  LogOut,
  MapPin,
  Navigation,
  Search,
  TicketCheck,
  X,
} from 'lucide-react';
import {
  UPI_ID,
  VEHICLE_LABELS,
  buildGoogleMapsUrl,
  formatCurrency,
  formatDateTime,
  sanitizeUrlForDisplay,
  type BookingRecord,
} from '../types';
import { checkoutBooking, lookupBookings } from '../lib/api';

interface MyBookingsModalProps {
  open: boolean;
  savedSlipIds: string[];
  onClose: () => void;
  onOpenPaymentSlip: (booking: BookingRecord) => void;
  onCheckoutSuccess: (booking: BookingRecord) => void;
}

export function MyBookingsModal({
  open,
  savedSlipIds,
  onClose,
  onOpenPaymentSlip,
  onCheckoutSuccess,
}: MyBookingsModalProps) {
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [lookupMode, setLookupMode] = useState<'mobile' | 'slip'>('mobile');
  const [showKeypad, setShowKeypad] = useState(false);
  const [reminderAlert, setReminderAlert] = useState<{
    slipId: string;
    message: string;
    count: number;
    seq: number;
  } | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setReminderAlert(null);
    setSuccessMsg(null);
    setShowKeypad(false);
    if (savedSlipIds.length > 0) {
      setLoading(true);
      lookupBookings({ slipIds: savedSlipIds })
        .then((res) => setBookings(res.bookings))
        .catch(() => {})
        .finally(() => setLoading(false));
    } else {
      setBookings([]);
    }
  }, [open, savedSlipIds]);

  if (!open) return null;

  async function runLookup(rawValue: string) {
    const raw = rawValue.trim();
    if (!raw) return;
    setLoading(true);
    setSuccessMsg(null);
    try {
      const upper = raw.toUpperCase();
      if (lookupMode === 'slip' || upper.startsWith('HP-')) {
        const slip = upper.startsWith('HP-') ? upper : `HP-${raw.replace(/\D/g, '')}`;
        const res = await lookupBookings({ slipId: slip });
        setBookings(res.bookings);
      } else {
        const res = await lookupBookings({ mobile: raw.replace(/\D/g, '') });
        setBookings(res.bookings);
      }
    } catch {
      setBookings([]);
    } finally {
      setLoading(false);
    }
  }

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    await runLookup(searchInput);
  }

  function handleKeypadDigit(digit: string) {
    setSearchInput((prev) => {
      if (lookupMode === 'mobile') {
        const onlyDigits = prev.replace(/\D/g, '');
        if (onlyDigits.length >= 10) return onlyDigits;
        return onlyDigits + digit;
      }
      const normalized = prev.toUpperCase().startsWith('HP-')
        ? prev.toUpperCase()
        : prev.replace(/\D/g, '')
          ? `HP-${prev.replace(/\D/g, '')}`
          : 'HP-';
      const suffix = normalized.slice(3).replace(/\D/g, '');
      if (suffix.length >= 6) return `HP-${suffix}`;
      return `HP-${suffix}${digit}`;
    });
  }

  function handleKeypadBackspace() {
    setSearchInput((prev) => {
      if (!prev) return '';
      if (lookupMode === 'slip' && prev.toUpperCase() === 'HP-') return '';
      return prev.slice(0, -1);
    });
  }

  async function handleOut(booking: BookingRecord) {
    setProcessingId(booking.slipId);
    setSuccessMsg(null);
    try {
      const res = await checkoutBooking(booking.slipId);
      setBookings((prev) =>
        prev.map((b) => (b.slipId === booking.slipId ? res.booking : b))
      );
      setReminderAlert(null);
      setSuccessMsg(
        `Checked OUT ${res.booking.vehicleNumber}. The parking slot has been released.`
      );
      onCheckoutSuccess(res.booking);
    } catch (err) {
      const apiErr = err as Error & {
        status?: number;
        payload?: { reminderCount?: number; booking?: BookingRecord };
      };
      if (apiErr.status === 402) {
        const count = apiErr.payload?.reminderCount || booking.reminderCount + 1;
        setReminderAlert({
          slipId: booking.slipId,
          message: apiErr.message,
          count,
          seq: Date.now(),
        });
        if (apiErr.payload?.booking) {
          const updated = apiErr.payload.booking;
          setBookings((prev) =>
            prev.map((b) => (b.slipId === booking.slipId ? updated : b))
          );
        }
      }
    } finally {
      setProcessingId(null);
    }
  }

  const reminderBooking = reminderAlert
    ? bookings.find((b) => b.slipId === reminderAlert.slipId)
    : undefined;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-slate-950/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="my-bookings-title"
    >
      <div className="flex min-h-full items-start justify-center p-3 pt-4 pb-8 sm:items-center sm:p-4">
        <div className="relative z-10 flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <TicketCheck className="h-5 w-5 text-blue-700" />
              <h2 id="my-bookings-title" className="font-display text-lg font-bold text-slate-900">
                My Booking / OUT
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close my bookings"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="p-5">
            {/* Lookup bar */}
            <form onSubmit={handleLookup} className="mb-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="my-booking-search"
                  className="text-xs font-semibold text-slate-700"
                >
                  {lookupMode === 'mobile'
                    ? 'Enter 10-digit Mobile Number'
                    : 'Enter Slip ID (e.g. HP-801423)'}
                </label>

                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLookupMode('mobile');
                      setSearchInput((prev) => prev.replace(/\D/g, '').slice(0, 10));
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      lookupMode === 'mobile'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Mobile No.
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLookupMode('slip');
                      setSearchInput((prev) => {
                        const clean = prev.trim().toUpperCase();
                        if (!clean) return 'HP-';
                        return clean.startsWith('HP-') ? clean : `HP-${clean.replace(/\D/g, '').slice(0, 6)}`;
                      });
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      lookupMode === 'slip'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Slip ID
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="my-booking-search"
                    type={lookupMode === 'mobile' ? 'tel' : 'text'}
                    inputMode={lookupMode === 'mobile' ? 'numeric' : 'text'}
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize={lookupMode === 'slip' ? 'characters' : 'none'}
                    spellCheck={false}
                    maxLength={lookupMode === 'mobile' ? 10 : 12}
                    value={searchInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (lookupMode === 'mobile') {
                        setSearchInput(val.replace(/\D/g, '').slice(0, 10));
                      } else {
                        setSearchInput(val.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12));
                      }
                    }}
                    placeholder={
                      lookupMode === 'mobile'
                        ? 'Tap to type 10-digit mobile number'
                        : 'Tap to type Slip ID (HP-123456)'
                    }
                    aria-label="Find booking by mobile number or slip ID"
                    className="h-13 w-full rounded-xl border-2 border-slate-300 bg-white pl-10 pr-10 font-mono text-base font-medium text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput('')}
                      aria-label="Clear search input"
                      className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="inline-flex h-13 items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  Find Slip
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  Mobile keypad auto-opens on tap.
                </span>
                <button
                  type="button"
                  onClick={() => setShowKeypad((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                >
                  <Keyboard className="h-3.5 w-3.5 shrink-0" />
                  <span>{showKeypad ? 'Hide Keypad' : 'Open Keypad'}</span>
                </button>
              </div>

              {showKeypad && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <div className="grid grid-cols-3 gap-2">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => handleKeypadDigit(digit)}
                        className="flex h-12 items-center justify-center rounded-xl border border-slate-200 bg-white font-mono text-lg font-bold text-slate-900 shadow-2xs active:scale-[0.98] active:bg-blue-50 cursor-pointer"
                      >
                        {digit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setSearchInput(lookupMode === 'slip' ? 'HP-' : '')
                      }
                      className="flex h-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 active:bg-slate-100 cursor-pointer"
                    >
                      {lookupMode === 'slip' ? 'HP-' : 'Clear'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleKeypadDigit('0')}
                      className="flex h-12 items-center justify-center rounded-xl border border-slate-200 bg-white font-mono text-lg font-bold text-slate-900 shadow-2xs active:scale-[0.98] active:bg-blue-50 cursor-pointer"
                    >
                      0
                    </button>
                    <button
                      type="button"
                      onClick={handleKeypadBackspace}
                      aria-label="Backspace"
                      className="flex h-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 active:bg-red-50 active:text-red-700 cursor-pointer"
                    >
                      <Delete className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              )}
            </form>

          {/* Repeated Payment Reminder Alert */}
          {reminderAlert && (
            <div
              key={reminderAlert.seq}
              role="alert"
              className="animate-shake mb-5 rounded-2xl border border-red-300 bg-red-50 p-4 text-red-900"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <div className="flex-1">
                  <p className="font-display text-sm font-bold text-red-900">
                    Check-out Blocked — Payment Reminder #{reminderAlert.count}
                  </p>
                  <p className="mt-1 text-sm text-red-800">{reminderAlert.message}</p>
                  <p className="mt-1 text-xs text-red-700">
                    UPI ID: <span className="font-mono font-semibold">{UPI_ID}</span>
                  </p>
                  {reminderBooking && (
                    <button
                      type="button"
                      onClick={() => onOpenPaymentSlip(reminderBooking)}
                      className="mt-3 inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
                    >
                      <CreditCard className="h-4 w-4" />
                      <span>Complete Payment Now ({formatCurrency(reminderBooking.totalAmount)})</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {successMsg && (
            <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
              ))}
            </div>
          ) : bookings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
              <p className="text-sm font-semibold text-slate-800">No bookings found yet</p>
              <p className="mt-1 text-sm text-slate-500">
                Book a parking slot from the home screen, or search above using your 10-digit mobile
                number or Slip ID (for example <span className="font-mono">HP-801423</span>).
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {bookings.map((booking) => (
                <div
                  key={booking.slipId}
                  className="rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                    {sanitizeUrlForDisplay(booking.parkingPhotoUrl) && (
                      <img
                        src={sanitizeUrlForDisplay(booking.parkingPhotoUrl)!}
                        alt={booking.parkingName}
                        referrerPolicy="no-referrer"
                        className="h-28 w-full shrink-0 rounded-xl border border-slate-200 object-cover sm:h-20 sm:w-24"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span className="font-mono font-semibold text-slate-900">
                              {booking.slipId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{VEHICLE_LABELS[booking.vehicleType]}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-semibold text-slate-800">
                              {booking.vehicleNumber}
                            </span>
                          </div>
                          <h3 className="mt-1 truncate font-display text-base font-bold text-slate-900">
                            {booking.parkingName}
                          </h3>
                          <p className="mt-0.5 flex items-start gap-1 text-xs text-slate-600">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700" />
                            <span>{booking.parkingLocation}</span>
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            IN:{' '}
                            <span className="font-mono tabular-nums">
                              {formatDateTime(booking.inTime)}
                            </span>
                            {booking.outTime && (
                              <>
                                <span className="mx-1.5">·</span>
                                OUT:{' '}
                                <span className="font-mono tabular-nums">
                                  {formatDateTime(booking.outTime)}
                                </span>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="text-left sm:text-right">
                          <p className="font-mono text-lg font-bold tabular-nums text-slate-900">
                            {formatCurrency(booking.totalAmount)}
                          </p>
                          <p
                            className={`text-xs font-semibold ${
                              booking.paymentStatus === 'paid'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {booking.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenPaymentSlip(booking)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        <span>
                          {booking.paymentStatus === 'paid' ? 'View Slip' : 'Pay Now (UPI)'}
                        </span>
                      </button>
                      <a
                        href={buildGoogleMapsUrl(booking.parkingName, booking.parkingLocation, {
                          googleMapsUrl: booking.parkingGoogleMapsUrl,
                          latitude: booking.parkingLatitude,
                          longitude: booking.parkingLongitude,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                      >
                        <Navigation className="h-3.5 w-3.5 shrink-0" />
                        <span>Directions</span>
                      </a>
                    </div>

                    {booking.status === 'in' ? (
                      <button
                        type="button"
                        disabled={processingId === booking.slipId}
                        onClick={() => handleOut(booking)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-60 ${
                          booking.paymentStatus === 'paid'
                            ? 'bg-slate-900 hover:bg-slate-800'
                            : 'bg-amber-600 hover:bg-amber-700'
                        }`}
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>{processingId === booking.slipId ? 'Checking OUT…' : 'OUT'}</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Checked OUT</span>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
