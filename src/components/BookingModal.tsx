import { FormEvent, useEffect, useState } from 'react';
import {
  Bike,
  Car,
  CheckCircle2,
  Copy,
  ExternalLink,
  MapPin,
  Navigation,
  Printer,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import {
  UPI_ID,
  UPI_MOBILE,
  UPI_PAYEE_NAME,
  VEHICLE_LABELS,
  VEHICLE_RATES,
  buildGoogleMapsUrl,
  buildPaytmIntentUri,
  buildPaytmUri,
  buildStaticQrUri,
  buildUpiChooserUri,
  formatCurrency,
  formatDateTime,
  sanitizeInputText,
  sanitizeUrlForDisplay,
  type BookingRecord,
  type PublicParking,
  type VehicleType,
} from '../types';
import { createBooking } from '../lib/api';
import { UpiQrCode } from './UpiQrCode';

interface BookingModalProps {
  parking: PublicParking | null;
  initialBooking?: BookingRecord | null;
  companyName: string;
  onClose: () => void;
  onBookingCreated: (booking: BookingRecord) => void;
  onBookingUpdated: (booking: BookingRecord) => void;
}

export function BookingModal({
  parking,
  initialBooking = null,
  onClose,
  onBookingCreated,
}: BookingModalProps) {
  const [step, setStep] = useState<'form' | 'slip'>(initialBooking ? 'slip' : 'form');
  const [activeBooking, setActiveBooking] = useState<BookingRecord | null>(initialBooking);

  const defaultType: VehicleType = parking
    ? parking.availableSlots.car > 0
      ? 'car'
      : parking.availableSlots.bike > 0
        ? 'bike'
        : 'truck'
    : 'car';

  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType>(defaultType);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [hours, setHours] = useState(2);

  const [copiedUpi, setCopiedUpi] = useState(false);
  const [copiedMobile, setCopiedMobile] = useState(false);
  const [appOpenHint, setAppOpenHint] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialBooking) {
      setActiveBooking(initialBooking);
      setStep('slip');
    } else if (parking) {
      setActiveBooking(null);
      setStep('form');
      setVehicleType(
        parking.availableSlots.car > 0
          ? 'car'
          : parking.availableSlots.bike > 0
            ? 'bike'
            : 'truck'
      );
    }
    setError(null);
  }, [initialBooking, parking]);

  if (!parking && !activeBooking) return null;

  const estimatedTotal = VEHICLE_RATES[vehicleType] * hours;
  const isAndroid =
    typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
  const isInsideIframe =
    typeof window !== 'undefined' && window.top !== window.self;
  const otherUpiHref = activeBooking
    ? buildUpiChooserUri(activeBooking.totalAmount, activeBooking.slipId, UPI_PAYEE_NAME, isAndroid)
    : buildUpiChooserUri(undefined, undefined, UPI_PAYEE_NAME, isAndroid);
  const qrUpiUri = buildStaticQrUri(UPI_PAYEE_NAME);
  const paytmHref = activeBooking
    ? isAndroid
      ? buildPaytmIntentUri(activeBooking.totalAmount, activeBooking.slipId, UPI_PAYEE_NAME)
      : buildPaytmUri(activeBooking.totalAmount, activeBooking.slipId, UPI_PAYEE_NAME)
    : buildPaytmUri(undefined, undefined, UPI_PAYEE_NAME);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!parking) return;
    setError(null);

    const cleanedName = sanitizeInputText(customerName, 80).trim();
    const digits = customerMobile.replace(/\D/g, '').slice(0, 10);
    const cleanedPlate = vehicleNumber.toUpperCase().replace(/[^A-Z0-9\s-]/g, '').trim();

    if (!cleanedName) {
      setError('Please enter your full name.');
      return;
    }
    if (digits.length !== 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (cleanedPlate.length < 4) {
      setError('Please enter a valid vehicle registration number.');
      return;
    }
    if (parking.availableSlots[vehicleType] <= 0) {
      setError(`No ${VEHICLE_LABELS[vehicleType]} slots are currently available.`);
      return;
    }

    setSubmitting(true);
    try {
      const result = await createBooking({
        parkingId: parking.id,
        customerName: cleanedName,
        customerMobile: digits,
        vehicleType,
        vehicleNumber: cleanedPlate,
        hours,
      });
      setActiveBooking(result.booking);
      setStep('slip');
      onBookingCreated(result.booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create booking.');
    } finally {
      setSubmitting(false);
    }
  }

  async function copyTextSafe(text: string): Promise<boolean> {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }

  async function handleCopyUpi() {
    const ok = await copyTextSafe(UPI_ID);
    setCopiedUpi(ok);
    if (ok) setTimeout(() => setCopiedUpi(false), 2000);
  }

  async function handleCopyMobile() {
    const ok = await copyTextSafe(UPI_MOBILE);
    setCopiedMobile(ok);
    if (ok) setTimeout(() => setCopiedMobile(false), 2200);
  }

  function handlePaymentLinkClick() {
    setAppOpenHint(false);
    void copyTextSafe(UPI_MOBILE);
    const start = Date.now();
    let appOpened = false;
    const onHide = () => {
      if (document.hidden) appOpened = true;
    };
    document.addEventListener('visibilitychange', onHide, { once: true });
    window.setTimeout(() => {
      document.removeEventListener('visibilitychange', onHide);
      if (!appOpened && Date.now() - start >= 1400) {
        setAppOpenHint(true);
      }
    }, 1600);
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-slate-950/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div className="flex min-h-full items-start justify-center p-3 pt-4 pb-8 sm:items-center sm:p-4">
        <div className="relative z-10 flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="min-w-0">
              <h2
                id="booking-modal-title"
                className="truncate font-display text-lg font-bold text-slate-900"
              >
                {step === 'form' ? 'Book Parking Slot' : 'Digital Booking Slip & Payment'}
              </h2>
              <p className="truncate text-sm text-slate-500">
                {activeBooking ? activeBooking.parkingName : parking?.parkingName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="p-5">
          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
              {error}
            </div>
          )}

          {step === 'form' && parking && (
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Parking photo & exact location preview */}
              <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center">
                {sanitizeUrlForDisplay(parking.photoUrl) && (
                  <img
                    src={sanitizeUrlForDisplay(parking.photoUrl)!}
                    alt={parking.parkingName}
                    referrerPolicy="no-referrer"
                    className="h-24 w-full shrink-0 rounded-xl border border-slate-200 object-cover sm:h-20 sm:w-28"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate font-display text-sm font-bold text-slate-900">
                    {parking.parkingName}
                  </p>
                  <p className="flex items-start gap-1.5 text-xs text-slate-600">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700" />
                    <span>{parking.location}</span>
                  </p>
                </div>
                <a
                  href={buildGoogleMapsUrl(parking.parkingName, parking.location, parking)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                >
                  <Navigation className="h-3.5 w-3.5 shrink-0" />
                  <span>Open in Maps</span>
                </a>
              </div>

              <div>
                <label className="mb-2 block text-sm font-semibold text-slate-800">
                  Select Vehicle Type
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {(['car', 'bike', 'truck'] as VehicleType[]).map((type) => {
                    const free = parking.availableSlots[type];
                    const selected = vehicleType === type;
                    const Icon = type === 'car' ? Car : type === 'bike' ? Bike : Truck;
                    return (
                      <button
                        key={type}
                        type="button"
                        disabled={free <= 0}
                        onClick={() => setVehicleType(type)}
                        className={`flex flex-col items-center rounded-xl border px-3 py-3 text-center transition-colors ${
                          free <= 0
                            ? 'cursor-not-allowed border-slate-100 bg-slate-50 text-slate-400'
                            : selected
                              ? 'cursor-pointer border-blue-700 bg-blue-50 text-blue-900'
                              : 'cursor-pointer border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className={`h-5 w-5 ${selected ? 'text-blue-700' : ''}`} />
                        <span className="mt-1.5 text-sm font-semibold whitespace-nowrap">
                          {VEHICLE_LABELS[type]}
                        </span>
                        <span className="mt-0.5 font-mono text-xs tabular-nums">
                          ₹{VEHICLE_RATES[type]}/hr
                        </span>
                        <span className="mt-1 text-xs text-slate-500 tabular-nums">
                          {free > 0 ? `${free} left` : 'Full'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="booking-name"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Customer Name
                  </label>
                  <input
                    id="booking-name"
                    type="text"
                    required
                    autoComplete="off"
                    enterKeyHint="next"
                    maxLength={80}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Rahul Verma"
                    className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="booking-mobile"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Mobile Number
                  </label>
                  <input
                    id="booking-mobile"
                    type="tel"
                    required
                    autoComplete="off"
                    inputMode="numeric"
                    enterKeyHint="next"
                    maxLength={10}
                    value={customerMobile}
                    onChange={(e) =>
                      setCustomerMobile(e.target.value.replace(/\D/g, '').slice(0, 10))
                    }
                    placeholder="10-digit mobile"
                    className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white px-3.5 font-mono text-base tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="booking-vehicle-no"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Vehicle Number
                  </label>
                  <input
                    id="booking-vehicle-no"
                    type="text"
                    required
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    enterKeyHint="done"
                    maxLength={18}
                    value={vehicleNumber}
                    onChange={(e) =>
                      setVehicleNumber(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9\s-]/g, '')
                      )
                    }
                    placeholder="DL 01 AB 1234"
                    className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white px-3.5 font-mono text-base font-semibold uppercase tracking-wide text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="booking-hours"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Parking Duration (Hours)
                  </label>
                  <div className="flex h-12 items-center rounded-xl border-2 border-slate-300 bg-white">
                    <button
                      type="button"
                      onClick={() => setHours((h) => Math.max(1, h - 1))}
                      className="flex h-full w-12 items-center justify-center rounded-l-xl text-lg font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      aria-label="Decrease hours"
                    >
                      −
                    </button>
                    <input
                      id="booking-hours"
                      type="number"
                      min={1}
                      max={72}
                      value={hours}
                      onChange={(e) =>
                        setHours(Math.max(1, Math.min(72, Number(e.target.value) || 1)))
                      }
                      className="h-full min-w-[60px] w-full border-x border-slate-200 bg-white text-center font-mono text-base font-semibold tabular-nums text-slate-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setHours((h) => Math.min(72, h + 1))}
                      className="flex h-full w-12 items-center justify-center text-lg font-semibold text-slate-700 hover:bg-slate-100 rounded-r-xl cursor-pointer"
                      aria-label="Increase hours"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 pt-4">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Total Payable ({hours} hr × ₹{VEHICLE_RATES[vehicleType]}/hr)
                  </p>
                  <p className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {formatCurrency(estimatedTotal)}
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[46px] items-center justify-center rounded-xl bg-blue-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  {submitting ? 'Generating Slip…' : 'Generate Slip & Pay'}
                </button>
              </div>
            </form>
          )}

          {step === 'slip' && activeBooking && (
            <div className="space-y-5">
              {/* Digital Slip */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3.5">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Slip ID</p>
                    <p className="font-mono text-xl font-bold tabular-nums text-slate-900">
                      {activeBooking.slipId}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-medium text-slate-500">Payment Status</p>
                    <p
                      className={`mt-0.5 inline-flex items-center gap-1.5 text-sm font-bold ${
                        activeBooking.paymentStatus === 'paid'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {activeBooking.paymentStatus === 'paid' ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Paid</span>
                        </>
                      ) : (
                        <span>Payment Pending</span>
                      )}
                    </p>
                  </div>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-slate-500">Customer Name</dt>
                    <dd className="font-semibold text-slate-900">{activeBooking.customerName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Mobile</dt>
                    <dd className="font-mono font-medium tabular-nums text-slate-900">
                      {activeBooking.customerMobile}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Vehicle Type</dt>
                    <dd className="font-semibold text-slate-900">
                      {VEHICLE_LABELS[activeBooking.vehicleType]}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Vehicle Number</dt>
                    <dd className="font-mono font-bold text-slate-900">
                      {activeBooking.vehicleNumber}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">IN Time</dt>
                    <dd className="font-mono text-xs font-medium tabular-nums text-slate-900">
                      {formatDateTime(activeBooking.inTime)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Duration / Total</dt>
                    <dd className="font-mono font-bold tabular-nums text-slate-900">
                      {activeBooking.hours}h · {formatCurrency(activeBooking.totalAmount)}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-3.5 sm:flex-row sm:items-center">
                  {sanitizeUrlForDisplay(activeBooking.parkingPhotoUrl || parking?.photoUrl) && (
                    <img
                      src={sanitizeUrlForDisplay(
                        activeBooking.parkingPhotoUrl || parking?.photoUrl
                      )!}
                      alt={activeBooking.parkingName}
                      referrerPolicy="no-referrer"
                      className="h-20 w-full shrink-0 rounded-xl border border-slate-200 object-cover sm:h-16 sm:w-24"
                    />
                  )}
                  <div className="min-w-0 flex-1 text-xs text-slate-600">
                    <p className="font-semibold text-slate-900">{activeBooking.parkingName}</p>
                    <p className="mt-0.5 flex items-start gap-1">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700" />
                      <span>{activeBooking.parkingLocation}</span>
                    </p>
                  </div>
                  <a
                    href={buildGoogleMapsUrl(
                      activeBooking.parkingName,
                      activeBooking.parkingLocation,
                      {
                        googleMapsUrl: activeBooking.parkingGoogleMapsUrl ?? parking?.googleMapsUrl,
                        latitude: activeBooking.parkingLatitude ?? parking?.latitude,
                        longitude: activeBooking.parkingLongitude ?? parking?.longitude,
                      }
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                  >
                    <Navigation className="h-3.5 w-3.5 shrink-0" />
                    <span>Google Maps</span>
                  </a>
                </div>
              </div>

              {/* Direct Paytm / UPI Payment Section */}
              {activeBooking.paymentStatus === 'pending' ? (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                  <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs text-emerald-950">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                    <div className="min-w-0">
                      <p className="font-bold">
                        Safety Payment Protection · Verified Payee: {UPI_PAYEE_NAME}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-emerald-900">
                        Slip <span className="font-mono font-semibold">{activeBooking.slipId}</span>{' '}
                        ke liye payment seedha aapke Paytm / UPI app me khulta hai — is website par
                        kabhi UPI PIN ya card details nahi maangi jaati.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 items-center gap-5 sm:grid-cols-[auto_1fr]">
                  <div className="flex flex-col items-center">
                    <UpiQrCode
                      value={qrUpiUri}
                      size={172}
                      showDownload
                      downloadFileName={`parking-qr-${activeBooking.slipId}.png`}
                    />
                    <span className="mt-2 text-center text-xs text-slate-500">
                      Scan with Paytm / GPay / PhonePe
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    <div>
                      <p className="text-xs font-medium text-slate-500">Direct UPI ID</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-bold text-slate-900">
                          {UPI_ID}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyUpi}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>{copiedUpi ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>
                          Mobile: <span className="font-mono font-semibold text-slate-800">{UPI_MOBILE}</span>{' '}
                          ({UPI_PAYEE_NAME})
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyMobile}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Copy className="h-3 w-3" />
                          <span>{copiedMobile ? 'Copied' : 'Copy No.'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <a
                        href={paytmHref}
                        target={isInsideIframe ? '_top' : undefined}
                        rel="noopener noreferrer"
                        onClick={handlePaymentLinkClick}
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800"
                      >
                        <span>Pay Now via Paytm App ({formatCurrency(activeBooking.totalAmount)})</span>
                        <ExternalLink className="h-4 w-4 shrink-0" />
                      </a>

                      <a
                        href={otherUpiHref}
                        target={isInsideIframe ? '_top' : undefined}
                        rel="noopener noreferrer"
                        onClick={handlePaymentLinkClick}
                        className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
                      >
                        <span>Pay via GPay / PhonePe / Other UPI</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </a>
                    </div>

                    {appOpenHint && (
                      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
                        Is browser se app automatic nahi khul paya. Kripya website ko{' '}
                        <span className="font-semibold">Chrome</span> me kholein, ya copy kiye gaye
                        number <span className="font-mono font-bold">{UPI_MOBILE}</span> /{' '}
                        <span className="font-semibold">Save QR</span> se Paytm me pay karein.
                      </p>
                    )}

                    <p className="text-[11px] leading-relaxed text-slate-500">
                      Paytm me alert aaye toh <span className="font-mono font-semibold text-slate-700">{UPI_MOBILE}</span>{' '}
                      copy karke ya <span className="font-semibold text-slate-700">Save QR</span> se pay karein.
                    </p>
                  </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
                  <div>
                    <p className="font-semibold">Payment confirmed</p>
                    <p className="mt-0.5 text-xs text-emerald-800">
                      Ref: <span className="font-mono">{activeBooking.paymentRef}</span> · You can
                      now check out smoothly anytime under My Booking / OUT.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print Slip</span>
                  </button>
                </div>
              )}

              {activeBooking.paymentStatus === 'paid' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-200 px-5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
