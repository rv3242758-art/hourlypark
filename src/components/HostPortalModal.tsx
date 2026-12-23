import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Keyboard,
  Loader2,
  LocateFixed,
  Lock,
  LogOut,
  MapPin,
  Store,
  Upload,
  X,
} from 'lucide-react';
import {
  VEHICLE_LABELS,
  formatCurrency,
  formatDateTime,
  parseLatLngFromMapsUrl,
  sanitizeGoogleMapsUrl,
  sanitizeInputText,
  sanitizeUrlForDisplay,
  type HostDashboardData,
} from '../types';
import { OnScreenKeyboard } from './OnScreenKeyboard';
import {
  fetchHostDashboard,
  fileToBase64DataUrl,
  logoutHost,
  registerHost,
  requestHostOtp,
  updateHostParking,
  verifyHostOtp,
} from '../lib/api';

interface HostPortalModalProps {
  open: boolean;
  hostToken: string | null;
  onTokenChange: (token: string | null) => void;
  onClose: () => void;
  onDataChanged: () => void;
}

export function HostPortalModal({
  open,
  hostToken,
  onTokenChange,
  onClose,
  onDataChanged,
}: HostPortalModalProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [dashTab, setDashTab] = useState<'logs' | 'edit' | 'bank'>('logs');
  const [dashboard, setDashboard] = useState<HostDashboardData | null>(null);
  const [loadingDash, setLoadingDash] = useState(false);

  // OTP Login state
  const [loginMobile, setLoginMobile] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);

  // Registration state
  const [regHostName, setRegHostName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regParkingName, setRegParkingName] = useState('');
  const [regLocation, setRegLocation] = useState('');
  const [regGoogleMapsUrl, setRegGoogleMapsUrl] = useState('');
  const [regLatitude, setRegLatitude] = useState<number | null>(null);
  const [regLongitude, setRegLongitude] = useState<number | null>(null);
  const [regLocating, setRegLocating] = useState(false);
  const [regOpenTime, setRegOpenTime] = useState('06:00');
  const [regCloseTime, setRegCloseTime] = useState('23:00');
  const [regCarSlots, setRegCarSlots] = useState(15);
  const [regBikeSlots, setRegBikeSlots] = useState(25);
  const [regTruckSlots, setRegTruckSlots] = useState(2);
  const [regPhotoDataUrl, setRegPhotoDataUrl] = useState<string | undefined>(undefined);
  const [regBankHolder, setRegBankHolder] = useState('');
  const [regBankAccount, setRegBankAccount] = useState('');
  const [regIfsc, setRegIfsc] = useState('');
  const [showRegKeypad, setShowRegKeypad] = useState(false);
  const [activeRegField, setActiveRegField] = useState<
    | 'hostName'
    | 'mobile'
    | 'email'
    | 'parkingName'
    | 'location'
    | 'mapsUrl'
    | 'bankHolder'
    | 'bankAccount'
    | 'ifsc'
  >('hostName');

  // Edit parking state
  const [editName, setEditName] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editGoogleMapsUrl, setEditGoogleMapsUrl] = useState('');
  const [editLatitude, setEditLatitude] = useState<number | null>(null);
  const [editLongitude, setEditLongitude] = useState<number | null>(null);
  const [editLocating, setEditLocating] = useState(false);
  const [editOpenTime, setEditOpenTime] = useState('06:00');
  const [editCloseTime, setEditCloseTime] = useState('23:00');
  const [editCarSlots, setEditCarSlots] = useState(0);
  const [editBikeSlots, setEditBikeSlots] = useState(0);
  const [editTruckSlots, setEditTruckSlots] = useState(0);
  const [editPhotoDataUrl, setEditPhotoDataUrl] = useState<string | undefined>(undefined);

  const [showAccountNumber, setShowAccountNumber] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (token: string) => {
      setLoadingDash(true);
      setError(null);
      try {
        const data = await fetchHostDashboard(token);
        setDashboard(data);
        setEditName(data.parking.parkingName);
        setEditLocation(data.parking.location);
        setEditGoogleMapsUrl(data.parking.googleMapsUrl || '');
        setEditLatitude(typeof data.parking.latitude === 'number' ? data.parking.latitude : null);
        setEditLongitude(typeof data.parking.longitude === 'number' ? data.parking.longitude : null);
        setEditOpenTime(data.parking.openTime);
        setEditCloseTime(data.parking.closeTime);
        setEditCarSlots(data.parking.totalSlots.car);
        setEditBikeSlots(data.parking.totalSlots.bike);
        setEditTruckSlots(data.parking.totalSlots.truck);
        setEditPhotoDataUrl(undefined);
      } catch (err) {
        const apiErr = err as Error & { status?: number };
        if (apiErr.status === 401) {
          onTokenChange(null);
          setDashboard(null);
        } else {
          setError(apiErr.message || 'Unable to load host dashboard.');
        }
      } finally {
        setLoadingDash(false);
      }
    },
    [onTokenChange]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    if (hostToken) {
      loadDashboard(hostToken);
    } else {
      setDashboard(null);
    }
  }, [open, hostToken, loadDashboard]);

  if (!open) return null;

  async function handleSendOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const digits = loginMobile.replace(/\D/g, '').slice(0, 10);
    if (digits.length !== 10) {
      setError('Enter your 10-digit registered mobile number.');
      return;
    }
    setBusy(true);
    try {
      const res = await requestHostOtp(digits);
      setOtpSent(true);
      setPreviewOtp(res.previewOtp || null);
      setNotice('A 4-digit OTP has been generated and is valid for 5 minutes.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await verifyHostOtp(
        loginMobile.replace(/\D/g, '').slice(0, 10),
        otpInput.replace(/\D/g, '').slice(0, 4)
      );
      setOtpSent(false);
      setOtpInput('');
      setPreviewOtp(null);
      onTokenChange(res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegisterPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const url = await fileToBase64DataUrl(file);
      setRegPhotoDataUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid image file.');
    }
  }

  async function handleEditPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const url = await fileToBase64DataUrl(file);
      setEditPhotoDataUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid image file.');
    }
  }

  function captureGpsForForm(target: 'register' | 'edit') {
    setError(null);
    setNotice(null);
    if (!navigator.geolocation) {
      setError('Location tracking is not supported in this browser. Please paste a Google Maps link instead.');
      return;
    }
    const setLocating = target === 'register' ? setRegLocating : setEditLocating;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1_000_000) / 1_000_000;
        const lng = Math.round(pos.coords.longitude * 1_000_000) / 1_000_000;
        const pinUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
        if (target === 'register') {
          setRegLatitude(lat);
          setRegLongitude(lng);
          setRegGoogleMapsUrl(pinUrl);
        } else {
          setEditLatitude(lat);
          setEditLongitude(lng);
          setEditGoogleMapsUrl(pinUrl);
        }
        setLocating(false);
        setNotice('Exact GPS Google Maps pin captured! Verify it using Preview on Maps.');
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setError('Location permission blocked. Please allow GPS access or paste your Google Maps link manually.');
        } else {
          setError('Could not fetch GPS location right now. You can paste your Google Maps link manually.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedUrl = regGoogleMapsUrl.trim();
    if (trimmedUrl && !sanitizeGoogleMapsUrl(trimmedUrl)) {
      setError('Please enter a valid Google Maps link (e.g. https://maps.app.goo.gl/... or https://www.google.com/maps/...).');
      return;
    }
    const extracted = trimmedUrl ? parseLatLngFromMapsUrl(trimmedUrl) : null;

    setBusy(true);
    try {
      const res = await registerHost({
        hostName: sanitizeInputText(regHostName, 80).trim(),
        mobile: regMobile.replace(/\D/g, '').slice(0, 10),
        email: regEmail.trim(),
        parkingName: sanitizeInputText(regParkingName, 100).trim(),
        location: sanitizeInputText(regLocation, 160).trim(),
        googleMapsUrl: trimmedUrl || undefined,
        latitude: regLatitude ?? extracted?.lat ?? null,
        longitude: regLongitude ?? extracted?.lng ?? null,
        openTime: regOpenTime,
        closeTime: regCloseTime,
        carSlots: regCarSlots,
        bikeSlots: regBikeSlots,
        truckSlots: regTruckSlots,
        accountHolderName: sanitizeInputText(regBankHolder, 100).trim(),
        accountNumber: regBankAccount.replace(/\D/g, ''),
        ifscCode: regIfsc.toUpperCase().replace(/[^A-Z0-9]/g, ''),
        photoDataUrl: regPhotoDataUrl,
      });
      onTokenChange(res.token);
      onDataChanged();
      setNotice('Your parking is now live on the home screen.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleSlotFull() {
    if (!hostToken || !dashboard) return;
    setBusy(true);
    setError(null);
    try {
      await updateHostParking(hostToken, {
        isManuallyFull: !dashboard.parking.isManuallyFull,
      });
      await loadDashboard(hostToken);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdits(e: FormEvent) {
    e.preventDefault();
    if (!hostToken) return;
    setError(null);
    setNotice(null);

    const trimmedUrl = editGoogleMapsUrl.trim();
    if (trimmedUrl && !sanitizeGoogleMapsUrl(trimmedUrl)) {
      setError('Please enter a valid Google Maps link (e.g. https://maps.app.goo.gl/... or https://www.google.com/maps/...).');
      return;
    }
    const extracted = trimmedUrl ? parseLatLngFromMapsUrl(trimmedUrl) : null;

    setBusy(true);
    try {
      await updateHostParking(hostToken, {
        parkingName: sanitizeInputText(editName, 100).trim(),
        location: sanitizeInputText(editLocation, 160).trim(),
        googleMapsUrl: trimmedUrl || null,
        latitude: trimmedUrl ? (editLatitude ?? extracted?.lat ?? null) : null,
        longitude: trimmedUrl ? (editLongitude ?? extracted?.lng ?? null) : null,
        openTime: editOpenTime,
        closeTime: editCloseTime,
        carSlots: editCarSlots,
        bikeSlots: editBikeSlots,
        truckSlots: editTruckSlots,
        photoDataUrl: editPhotoDataUrl,
      });
      await loadDashboard(hostToken);
      onDataChanged();
      setNotice('Parking details, Google Maps location, and timings updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    if (hostToken) {
      await logoutHost(hostToken).catch(() => {});
    }
    onTokenChange(null);
    setDashboard(null);
    setOtpSent(false);
    setPreviewOtp(null);
    setOtpInput('');
  }

  const maskedAccount = dashboard
    ? showAccountNumber
      ? dashboard.host.bankDetails.accountNumber
      : `${'•'.repeat(Math.max(0, dashboard.host.bankDetails.accountNumber.length - 4))}${dashboard.host.bankDetails.accountNumber.slice(-4)}`
    : '';

  const regFieldMeta: Record<
    typeof activeRegField,
    { label: string; mode: 'text' | 'numeric'; get: () => string; set: (v: string) => void }
  > = {
    hostName: {
      label: 'Host Name',
      mode: 'text',
      get: () => regHostName,
      set: (v) => setRegHostName(v.slice(0, 80)),
    },
    mobile: {
      label: 'Mobile Number',
      mode: 'numeric',
      get: () => regMobile,
      set: (v) => setRegMobile(v.replace(/\D/g, '').slice(0, 10)),
    },
    email: {
      label: 'Email Address',
      mode: 'text',
      get: () => regEmail,
      set: (v) => setRegEmail(v.slice(0, 120)),
    },
    parkingName: {
      label: 'Parking Facility Name',
      mode: 'text',
      get: () => regParkingName,
      set: (v) => setRegParkingName(v.slice(0, 100)),
    },
    location: {
      label: 'Location / Area',
      mode: 'text',
      get: () => regLocation,
      set: (v) => setRegLocation(v.slice(0, 160)),
    },
    mapsUrl: {
      label: 'Google Maps Link',
      mode: 'text',
      get: () => regGoogleMapsUrl,
      set: (v) => {
        const next = v.slice(0, 500);
        setRegGoogleMapsUrl(next);
        const coords = parseLatLngFromMapsUrl(next);
        setRegLatitude(coords ? coords.lat : null);
        setRegLongitude(coords ? coords.lng : null);
      },
    },
    bankHolder: {
      label: 'Account Holder Name',
      mode: 'text',
      get: () => regBankHolder,
      set: (v) => setRegBankHolder(v.slice(0, 100)),
    },
    bankAccount: {
      label: 'Account Number',
      mode: 'numeric',
      get: () => regBankAccount,
      set: (v) => setRegBankAccount(v.replace(/\D/g, '').slice(0, 20)),
    },
    ifsc: {
      label: 'IFSC Code',
      mode: 'text',
      get: () => regIfsc,
      set: (v) => setRegIfsc(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11)),
    },
  };

  const activeMeta = regFieldMeta[activeRegField];

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-slate-950/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="host-portal-title"
    >
      <div className="flex min-h-full items-start justify-center p-3 pt-4 pb-8 sm:items-center sm:p-4">
        <div className="relative z-10 flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <Store className="h-5 w-5 shrink-0 text-blue-700" />
              <h2
                id="host-portal-title"
                className="truncate font-display text-lg font-bold text-slate-900"
              >
                {dashboard ? `${dashboard.parking.parkingName} — Host Portal` : 'Host Partner Portal'}
              </h2>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {dashboard && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close host portal"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="p-5">
          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{notice}</span>
            </div>
          )}

          {!hostToken ? (
            <div>
              <div className="mb-6 flex w-full max-w-md items-center gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setError(null);
                  }}
                  className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    authMode === 'login'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  OTP Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setError(null);
                  }}
                  className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    authMode === 'register'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Register Parking
                </button>
              </div>

              {authMode === 'login' ? (
                <div className="max-w-md space-y-5">
                  <div>
                    <h3 className="font-display text-xl font-bold text-slate-900">
                      Host OTP Verification
                    </h3>
                    <p className="mt-1 text-sm text-slate-600">
                      Sign in with your registered 10-digit mobile number and a 4-digit OTP to
                      manage slots, timings, vehicle logs, and earnings.
                    </p>
                  </div>

                  {!otpSent ? (
                    <form onSubmit={handleSendOtp} className="space-y-4">
                      <div>
                        <label
                          htmlFor="host-login-mobile"
                          className="mb-1.5 block text-sm font-medium text-slate-700"
                        >
                          Registered Mobile Number
                        </label>
                        <input
                          id="host-login-mobile"
                          type="tel"
                          required
                          inputMode="numeric"
                          maxLength={10}
                          value={loginMobile}
                          onChange={(e) =>
                            setLoginMobile(e.target.value.replace(/\D/g, '').slice(0, 10))
                          }
                          placeholder="Enter 10-digit mobile"
                          autoComplete="off"
                          className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white px-3.5 font-mono text-base tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                      >
                        {busy ? 'Sending OTP…' : 'Send 4-Digit OTP'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyOtp} className="space-y-4">
                      {previewOtp && (
                        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-center text-sm text-blue-900">
                          <span className="text-xs font-medium text-blue-800">OTP code: </span>
                          <span className="font-mono text-lg font-bold tracking-widest">
                            {previewOtp}
                          </span>
                        </div>
                      )}
                      <div>
                        <label
                          htmlFor="host-otp-input"
                          className="mb-1.5 block text-sm font-medium text-slate-700"
                        >
                          Enter 4-Digit OTP sent to{' '}
                          <span className="font-mono font-semibold">{loginMobile}</span>
                        </label>
                        <input
                          id="host-otp-input"
                          type="text"
                          required
                          autoComplete="off"
                          inputMode="numeric"
                          maxLength={4}
                          value={otpInput}
                          onChange={(e) =>
                            setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                          }
                          placeholder="Enter 4 digits"
                          className="h-13 w-full rounded-xl border-2 border-blue-600 bg-white px-4 text-center font-mono text-2xl font-bold tracking-[0.45em] text-slate-900 focus:border-blue-800 focus:ring-2 focus:ring-blue-700/20 focus:outline-none placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400"
                        />
                        <div className="mt-2 flex items-center justify-between text-xs">
                          <span className="text-slate-500">Valid for 5 minutes</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleSendOtp}
                            className="font-semibold text-blue-700 hover:underline cursor-pointer disabled:opacity-60"
                          >
                            Resend OTP
                          </button>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setOtpInput('');
                            setPreviewOtp(null);
                            setNotice(null);
                            setError(null);
                          }}
                          className="h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                        >
                          Change Mobile
                        </button>
                        <button
                          type="submit"
                          disabled={busy || otpInput.length !== 4}
                          className="flex-1 h-11 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                        >
                          {busy ? 'Verifying…' : 'Verify & Open Dashboard'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                <form onSubmit={handleRegister} className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                    <span className="text-xs font-medium text-slate-600">
                      Tap any field to type, or use the built-in keypad:
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowRegKeypad((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                    >
                      <Keyboard className="h-3.5 w-3.5 shrink-0" />
                      <span>{showRegKeypad ? 'Hide Keypad' : 'Open Keypad'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label htmlFor="host-reg-name" className="mb-1 block text-xs font-semibold text-slate-700">
                        Host Name
                      </label>
                      <input
                        id="host-reg-name"
                        type="text"
                        inputMode="text"
                        enterKeyHint="next"
                        autoComplete="off"
                        autoCapitalize="words"
                        required
                        maxLength={80}
                        value={regHostName}
                        onFocus={() => setActiveRegField('hostName')}
                        onChange={(e) => setRegHostName(e.target.value)}
                        placeholder="Tap to type full name"
                        className={`h-12 w-full rounded-xl border-2 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none ${
                          showRegKeypad && activeRegField === 'hostName'
                            ? 'border-blue-600 ring-2 ring-blue-600/20'
                            : 'border-slate-300'
                        }`}
                      />
                    </div>
                    <div>
                      <label htmlFor="host-reg-mobile" className="mb-1 block text-xs font-semibold text-slate-700">
                        Mobile Number
                      </label>
                      <input
                        id="host-reg-mobile"
                        type="tel"
                        required
                        autoComplete="off"
                        enterKeyHint="next"
                        maxLength={10}
                        inputMode="numeric"
                        value={regMobile}
                        onFocus={() => setActiveRegField('mobile')}
                        onChange={(e) =>
                          setRegMobile(e.target.value.replace(/\D/g, '').slice(0, 10))
                        }
                        placeholder="10-digit mobile"
                        className={`h-12 w-full rounded-xl border-2 bg-white px-3 font-mono text-base tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none ${
                          showRegKeypad && activeRegField === 'mobile'
                            ? 'border-blue-600 ring-2 ring-blue-600/20'
                            : 'border-slate-300'
                        }`}
                      />
                    </div>
                    <div>
                      <label htmlFor="host-reg-email" className="mb-1 block text-xs font-semibold text-slate-700">
                        Email Address
                      </label>
                      <input
                        id="host-reg-email"
                        type="email"
                        inputMode="email"
                        autoComplete="off"
                        enterKeyHint="next"
                        required
                        maxLength={120}
                        value={regEmail}
                        onFocus={() => setActiveRegField('email')}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="you@example.com"
                        className={`h-12 w-full rounded-xl border-2 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none ${
                          showRegKeypad && activeRegField === 'email'
                            ? 'border-blue-600 ring-2 ring-blue-600/20'
                            : 'border-slate-300'
                        }`}
                      />
                    </div>
                  </div>

                  {showRegKeypad && (
                    <OnScreenKeyboard
                      activeLabel={activeMeta.label}
                      mode={activeMeta.mode}
                      onInput={(ch) => activeMeta.set(activeMeta.get() + ch)}
                      onBackspace={() => activeMeta.set(activeMeta.get().slice(0, -1))}
                      onClear={() => activeMeta.set('')}
                      onClose={() => setShowRegKeypad(false)}
                    />
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="host-reg-parking-name" className="mb-1 block text-xs font-semibold text-slate-700">
                        Parking Facility Name
                      </label>
                      <input
                        id="host-reg-parking-name"
                        type="text"
                        inputMode="text"
                        enterKeyHint="next"
                        autoComplete="off"
                        required
                        maxLength={100}
                        value={regParkingName}
                        onFocus={() => setActiveRegField('parkingName')}
                        onChange={(e) => setRegParkingName(e.target.value)}
                        placeholder="e.g. City Center Safe Parking"
                        className={`h-12 w-full rounded-xl border-2 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none ${
                          showRegKeypad && activeRegField === 'parkingName'
                            ? 'border-blue-600 ring-2 ring-blue-600/20'
                            : 'border-slate-300'
                        }`}
                      />
                    </div>
                    <div>
                      <label htmlFor="host-reg-location" className="mb-1 block text-xs font-semibold text-slate-700">
                        Location / Area
                      </label>
                      <input
                        id="host-reg-location"
                        type="text"
                        inputMode="text"
                        enterKeyHint="next"
                        autoComplete="off"
                        required
                        maxLength={160}
                        value={regLocation}
                        onFocus={() => setActiveRegField('location')}
                        onChange={(e) => setRegLocation(e.target.value)}
                        placeholder="Street, area, city"
                        className={`h-12 w-full rounded-xl border-2 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none ${
                          showRegKeypad && activeRegField === 'location'
                            ? 'border-blue-600 ring-2 ring-blue-600/20'
                            : 'border-slate-300'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Google Maps Location Pin / Link */}
                  <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="host-reg-maps-url"
                        className="flex items-center gap-1.5 text-xs font-bold text-slate-900"
                      >
                        <MapPin className="h-4 w-4 shrink-0 text-blue-700" />
                        <span>Google Maps Location Link (for exact customer directions)</span>
                      </label>
                      <button
                        type="button"
                        disabled={regLocating}
                        onClick={() => captureGpsForForm('register')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                      >
                        {regLocating ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                            <span>Getting GPS…</span>
                          </>
                        ) : (
                          <>
                            <LocateFixed className="h-3.5 w-3.5 shrink-0" />
                            <span>Use Live GPS</span>
                          </>
                        )}
                      </button>
                    </div>

                    <input
                      id="host-reg-maps-url"
                      type="text"
                      inputMode="url"
                      enterKeyHint="next"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={500}
                      value={regGoogleMapsUrl}
                      onFocus={() => setActiveRegField('mapsUrl')}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRegGoogleMapsUrl(val);
                        const coords = parseLatLngFromMapsUrl(val);
                        setRegLatitude(coords ? coords.lat : null);
                        setRegLongitude(coords ? coords.lng : null);
                      }}
                      placeholder="Paste Google Maps link (e.g. https://maps.app.goo.gl/...)"
                      className={`h-12 w-full rounded-xl border-2 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none ${
                        showRegKeypad && activeRegField === 'mapsUrl'
                          ? 'border-blue-600 ring-2 ring-blue-600/20'
                          : 'border-slate-300'
                      }`}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      {regGoogleMapsUrl.trim() ? (
                        sanitizeGoogleMapsUrl(regGoogleMapsUrl) ? (
                          <div className="flex flex-wrap items-center gap-2 text-emerald-800 font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            <span>
                              Valid Google Maps link ready
                              {regLatitude !== null && regLongitude !== null
                                ? ` (${regLatitude.toFixed(5)}, ${regLongitude.toFixed(5)})`
                                : ''}
                            </span>
                            <a
                              href={sanitizeGoogleMapsUrl(regGoogleMapsUrl)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-blue-700 underline hover:text-blue-800"
                            >
                              <span>Preview on Maps</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                setRegGoogleMapsUrl('');
                                setRegLatitude(null);
                                setRegLongitude(null);
                              }}
                              className="font-semibold text-slate-600 underline hover:text-red-700 cursor-pointer"
                            >
                              Clear
                            </button>
                          </div>
                        ) : (
                          <span className="font-medium text-red-700">
                            Please paste a valid Google Maps link (maps.app.goo.gl or google.com/maps).
                          </span>
                        )
                      ) : (
                        <span className="text-slate-600">
                          Google Maps me apni parking open karein → Share → Copy Link paste karein, ya
                          parking par khade hokar <strong>Use Live GPS</strong> dabayein.
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                    <div>
                      <label htmlFor="host-reg-open" className="mb-1 block text-xs font-semibold text-slate-700">
                        Open Time
                      </label>
                      <input
                        id="host-reg-open"
                        type="time"
                        required
                        value={regOpenTime}
                        onChange={(e) => setRegOpenTime(e.target.value)}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="host-reg-close" className="mb-1 block text-xs font-semibold text-slate-700">
                        Close Time
                      </label>
                      <input
                        id="host-reg-close"
                        type="time"
                        required
                        value={regCloseTime}
                        onChange={(e) => setRegCloseTime(e.target.value)}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="host-reg-car" className="mb-1 block text-xs font-semibold text-slate-700">
                        Car Slots
                      </label>
                      <input
                        id="host-reg-car"
                        type="number"
                        min={0}
                        max={500}
                        value={regCarSlots}
                        onChange={(e) => setRegCarSlots(Math.max(0, Number(e.target.value) || 0))}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base tabular-nums text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="host-reg-bike" className="mb-1 block text-xs font-semibold text-slate-700">
                        Bike Slots
                      </label>
                      <input
                        id="host-reg-bike"
                        type="number"
                        min={0}
                        max={1000}
                        value={regBikeSlots}
                        onChange={(e) => setRegBikeSlots(Math.max(0, Number(e.target.value) || 0))}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base tabular-nums text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="host-reg-truck" className="mb-1 block text-xs font-semibold text-slate-700">
                        Truck/Bus
                      </label>
                      <input
                        id="host-reg-truck"
                        type="number"
                        min={0}
                        max={200}
                        value={regTruckSlots}
                        onChange={(e) => setRegTruckSlots(Math.max(0, Number(e.target.value) || 0))}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base tabular-nums text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Parking Photo (PNG, JPG, WebP, or GIF — max 2 MB)
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
                      <Upload className="h-4 w-4" />
                      <span>{regPhotoDataUrl ? 'Photo selected (change)' : 'Upload Parking Photo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={handleRegisterPhoto}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <div className="border-t border-slate-200 pt-5">
                    <div className="mb-3 flex items-center gap-2">
                      <Lock className="h-4 w-4 text-slate-600" />
                      <h3 className="font-display text-sm font-bold text-slate-900">
                        Private Bank Details (visible only to you and Admin)
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label htmlFor="host-reg-bank-holder" className="mb-1 block text-xs font-semibold text-slate-700">
                          Account Holder Name
                        </label>
                        <input
                          id="host-reg-bank-holder"
                          type="text"
                          inputMode="text"
                          enterKeyHint="next"
                          autoComplete="off"
                          required
                          maxLength={100}
                          value={regBankHolder}
                          onFocus={() => setActiveRegField('bankHolder')}
                          onChange={(e) => setRegBankHolder(e.target.value)}
                          placeholder="Name as per bank"
                          className={`h-12 w-full rounded-xl border-2 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none ${
                            showRegKeypad && activeRegField === 'bankHolder'
                              ? 'border-blue-600 ring-2 ring-blue-600/20'
                              : 'border-slate-300'
                          }`}
                        />
                      </div>
                      <div>
                        <label htmlFor="host-reg-bank-account" className="mb-1 block text-xs font-semibold text-slate-700">
                          Account Number
                        </label>
                        <input
                          id="host-reg-bank-account"
                          type="text"
                          required
                          autoComplete="off"
                          enterKeyHint="next"
                          inputMode="numeric"
                          maxLength={20}
                          value={regBankAccount}
                          onFocus={() => setActiveRegField('bankAccount')}
                          onChange={(e) =>
                            setRegBankAccount(e.target.value.replace(/\D/g, '').slice(0, 20))
                          }
                          placeholder="Account digits"
                          className={`h-12 w-full rounded-xl border-2 bg-white px-3 font-mono text-base tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none ${
                            showRegKeypad && activeRegField === 'bankAccount'
                              ? 'border-blue-600 ring-2 ring-blue-600/20'
                              : 'border-slate-300'
                          }`}
                        />
                      </div>
                      <div>
                        <label htmlFor="host-reg-ifsc" className="mb-1 block text-xs font-semibold text-slate-700">
                          IFSC Code
                        </label>
                        <input
                          id="host-reg-ifsc"
                          type="text"
                          required
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="characters"
                          spellCheck={false}
                          enterKeyHint="done"
                          maxLength={11}
                          value={regIfsc}
                          onFocus={() => setActiveRegField('ifsc')}
                          onChange={(e) =>
                            setRegIfsc(
                              e.target.value
                                .toUpperCase()
                                .replace(/[^A-Z0-9]/g, '')
                                .slice(0, 11)
                            )
                          }
                          placeholder="SBIN0001234"
                          className={`h-12 w-full rounded-xl border-2 bg-white px-3 font-mono text-base uppercase text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none ${
                            showRegKeypad && activeRegField === 'ifsc'
                              ? 'border-blue-600 ring-2 ring-blue-600/20'
                              : 'border-slate-300'
                          }`}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex min-h-[46px] items-center justify-center rounded-xl bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                    >
                      {busy ? 'Registering…' : 'Publish Parking & Open Dashboard'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : loadingDash && !dashboard ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading dashboard…</div>
          ) : dashboard ? (
            <div className="space-y-6">
              {/* Status toggle & KPI strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {dashboard.host.hostName} · {dashboard.parking.location}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                    Status:{' '}
                    <span
                      className={
                        !dashboard.parking.isOpen
                          ? 'text-slate-600'
                          : dashboard.parking.isManuallyFull
                            ? 'text-red-700'
                            : 'text-emerald-700'
                      }
                    >
                      {!dashboard.parking.isOpen
                        ? 'Closed by Admin'
                        : dashboard.parking.isManuallyFull
                          ? 'Slot Full'
                          : 'Open for Booking'}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleToggleSlotFull}
                  className={`inline-flex min-h-[42px] items-center justify-center rounded-xl px-4 text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-60 ${
                    dashboard.parking.isManuallyFull
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {dashboard.parking.isManuallyFull ? 'Switch to Open' : 'Mark Slot Full'}
                </button>
              </div>

              {/* Earning Calculator */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-500">Total Vehicles</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {dashboard.earnings.totalVehicles}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    {dashboard.earnings.activeVehicles} parked now
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-500">Gross Collection</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {formatCurrency(dashboard.earnings.grossCollection)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-500">Platform Fee (25%)</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-700">
                    −{formatCurrency(dashboard.earnings.platformCommission)}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                  <p className="text-xs font-semibold text-emerald-800">Net Host Earning (75%)</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-900">
                    {formatCurrency(dashboard.earnings.netHostEarning)}
                  </p>
                </div>
              </div>

              {/* Dashboard tabs */}
              <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 w-fit">
                {(
                  [
                    ['logs', 'Vehicle IN/OUT Log'],
                    ['edit', 'Edit Parking & Timing'],
                    ['bank', 'Private Bank Details'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDashTab(id)}
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      dashTab === id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {dashTab === 'logs' && (
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Slip ID</th>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Vehicle</th>
                        <th className="px-4 py-3">IN Time</th>
                        <th className="px-4 py-3">OUT Time</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dashboard.bookings.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                            No vehicles have parked at this facility yet.
                          </td>
                        </tr>
                      ) : (
                        dashboard.bookings.map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                              {b.slipId}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-slate-900">{b.customerName}</div>
                              <div className="font-mono text-xs text-slate-500 tabular-nums">
                                {b.customerMobile}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-mono text-xs font-semibold text-slate-900">
                                {b.vehicleNumber}
                              </div>
                              <div className="text-xs text-slate-500">
                                {VEHICLE_LABELS[b.vehicleType]}
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700">
                              {formatDateTime(b.inTime)}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700">
                              {formatDateTime(b.outTime)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                              {formatCurrency(b.totalAmount)}
                            </td>
                            <td className="px-4 py-3 text-xs font-semibold">
                              <span
                                className={
                                  b.status === 'in' ? 'text-blue-700' : 'text-slate-600'
                                }
                              >
                                {b.status === 'in' ? 'Parked IN' : 'OUT'}
                              </span>
                              <span className="mx-1 text-slate-300">·</span>
                              <span
                                className={
                                  b.paymentStatus === 'paid'
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                                }
                              >
                                {b.paymentStatus === 'paid' ? 'Paid' : 'Pending'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {dashTab === 'edit' && (
                <form onSubmit={handleSaveEdits} className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="host-edit-name" className="mb-1 block text-xs font-semibold text-slate-700">
                        Parking Name
                      </label>
                      <input
                        id="host-edit-name"
                        type="text"
                        required
                        maxLength={100}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="host-edit-location" className="mb-1 block text-xs font-semibold text-slate-700">
                        Location
                      </label>
                      <input
                        id="host-edit-location"
                        type="text"
                        required
                        maxLength={160}
                        value={editLocation}
                        onChange={(e) => setEditLocation(e.target.value)}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Edit Google Maps Location Pin / Link */}
                  <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="host-edit-maps-url"
                        className="flex items-center gap-1.5 text-xs font-bold text-slate-900"
                      >
                        <MapPin className="h-4 w-4 shrink-0 text-blue-700" />
                        <span>Google Maps Location Link</span>
                      </label>
                      <button
                        type="button"
                        disabled={editLocating}
                        onClick={() => captureGpsForForm('edit')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                      >
                        {editLocating ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                            <span>Getting GPS…</span>
                          </>
                        ) : (
                          <>
                            <LocateFixed className="h-3.5 w-3.5 shrink-0" />
                            <span>Use Live GPS</span>
                          </>
                        )}
                      </button>
                    </div>
                    <input
                      id="host-edit-maps-url"
                      type="text"
                      inputMode="url"
                      autoComplete="off"
                      maxLength={500}
                      value={editGoogleMapsUrl}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditGoogleMapsUrl(val);
                        const coords = parseLatLngFromMapsUrl(val);
                        setEditLatitude(coords ? coords.lat : null);
                        setEditLongitude(coords ? coords.lng : null);
                      }}
                      placeholder="Paste Google Maps link (e.g. https://maps.app.goo.gl/...)"
                      className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {editGoogleMapsUrl.trim() ? (
                        sanitizeGoogleMapsUrl(editGoogleMapsUrl) ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            <span className="font-medium text-emerald-800">
                              Exact Google Maps pin saved
                              {editLatitude !== null && editLongitude !== null
                                ? ` (${editLatitude.toFixed(5)}, ${editLongitude.toFixed(5)})`
                                : ''}
                            </span>
                            <a
                              href={sanitizeGoogleMapsUrl(editGoogleMapsUrl)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-blue-700 underline hover:text-blue-800"
                            >
                              <span>Preview</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                setEditGoogleMapsUrl('');
                                setEditLatitude(null);
                                setEditLongitude(null);
                              }}
                              className="font-semibold text-slate-600 underline hover:text-red-700 cursor-pointer"
                            >
                              Clear
                            </button>
                          </>
                        ) : (
                          <span className="font-medium text-red-700">
                            Please paste a valid Google Maps link.
                          </span>
                        )
                      ) : (
                        <span className="text-slate-600">
                          Paste your parking&apos;s Google Maps share link or tap Use Live GPS so
                          customers can navigate right to your gate.
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                    <div>
                      <label htmlFor="host-edit-open" className="mb-1 block text-xs font-semibold text-slate-700">
                        Open Time
                      </label>
                      <input
                        id="host-edit-open"
                        type="time"
                        value={editOpenTime}
                        onChange={(e) => setEditOpenTime(e.target.value)}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="host-edit-close" className="mb-1 block text-xs font-semibold text-slate-700">
                        Close Time
                      </label>
                      <input
                        id="host-edit-close"
                        type="time"
                        value={editCloseTime}
                        onChange={(e) => setEditCloseTime(e.target.value)}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="host-edit-car" className="mb-1 block text-xs font-semibold text-slate-700">
                        Car Slots
                      </label>
                      <input
                        id="host-edit-car"
                        type="number"
                        min={dashboard.parking.occupiedSlots.car}
                        max={500}
                        value={editCarSlots}
                        onChange={(e) => setEditCarSlots(Number(e.target.value) || 0)}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base tabular-nums text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="host-edit-bike" className="mb-1 block text-xs font-semibold text-slate-700">
                        Bike Slots
                      </label>
                      <input
                        id="host-edit-bike"
                        type="number"
                        min={dashboard.parking.occupiedSlots.bike}
                        max={1000}
                        value={editBikeSlots}
                        onChange={(e) => setEditBikeSlots(Number(e.target.value) || 0)}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base tabular-nums text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="host-edit-truck" className="mb-1 block text-xs font-semibold text-slate-700">
                        Truck/Bus
                      </label>
                      <input
                        id="host-edit-truck"
                        type="number"
                        min={dashboard.parking.occupiedSlots.truck}
                        max={200}
                        value={editTruckSlots}
                        onChange={(e) => setEditTruckSlots(Number(e.target.value) || 0)}
                        className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base tabular-nums text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    {sanitizeUrlForDisplay(editPhotoDataUrl || dashboard.parking.photoUrl) && (
                      <img
                        src={editPhotoDataUrl || dashboard.parking.photoUrl}
                        alt="Parking preview"
                        referrerPolicy="no-referrer"
                        className="h-16 w-24 rounded-xl border border-slate-200 object-cover"
                      />
                    )}
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <Upload className="h-4 w-4" />
                      <span>Replace Parking Photo</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={handleEditPhoto}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex h-11 items-center justify-center rounded-xl bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                    >
                      {busy ? 'Saving…' : 'Save Parking Details'}
                    </button>
                  </div>
                </form>
              )}

              {dashTab === 'bank' && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Lock className="h-4 w-4 text-slate-600" />
                      <span>Protected Settlement Account</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAccountNumber((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {showAccountNumber ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          <span>Hide</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          <span>Reveal</span>
                        </>
                      )}
                    </button>
                  </div>
                  <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-slate-500">Account Holder Name</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-slate-900">
                        {dashboard.host.bankDetails.accountHolderName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Account Number</dt>
                      <dd className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900">
                        {maskedAccount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">IFSC Code</dt>
                      <dd className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                        {dashboard.host.bankDetails.ifscCode}
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-4 text-xs text-slate-500">
                    Your bank details are strictly hidden from public customer pages and visible
                    only to your authenticated host session and the Admin Lock Panel.
                  </p>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
      </div>
    </div>
  );
}
