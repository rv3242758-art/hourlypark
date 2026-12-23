import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  VEHICLE_LABELS,
  formatCurrency,
  formatDateTime,
  sanitizeInputText,
  sanitizeUrlForDisplay,
  type AdminDashboardData,
  type BrandSettings,
} from '../types';
import {
  adminForceOutBooking,
  adminMarkBookingPaid,
  deleteAdminHost,
  fetchAdminDashboard,
  fetchAdminStatus,
  fileToBase64DataUrl,
  loginAdmin,
  logoutAdmin,
  setupAdminPassword,
  updateAdminBrand,
  updateAdminHostStatus,
} from '../lib/api';
import { AdminSecurityTab } from './AdminSecurityTab';

interface AdminPanelModalProps {
  open: boolean;
  adminToken: string | null;
  onTokenChange: (token: string | null) => void;
  onBrandUpdated: (brand: BrandSettings) => void;
  onDataChanged: () => void;
  onClose: () => void;
}

export function AdminPanelModal({
  open,
  adminToken,
  onTokenChange,
  onBrandUpdated,
  onDataChanged,
  onClose,
}: AdminPanelModalProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [usingEnv, setUsingEnv] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [activeTab, setActiveTab] = useState<'hosts' | 'customers' | 'brand' | 'security'>('hosts');

  // Brand control state
  const [companyName, setCompanyName] = useState('');
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoDataUrl, setLogoDataUrl] = useState<string | undefined>(undefined);

  // Confirm delete host id inline (no window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDashboard = useCallback(
    async (token: string) => {
      setBusy(true);
      setError(null);
      try {
        const data = await fetchAdminDashboard(token);
        setDashboard(data);
        setCompanyName(data.brand.companyName);
        setLogoPreview(data.brand.logoUrl);
        setLogoDataUrl(undefined);
      } catch (err) {
        const apiErr = err as Error & { status?: number };
        if (apiErr.status === 401) {
          onTokenChange(null);
          setDashboard(null);
        } else {
          setError(apiErr.message || 'Unable to load admin dashboard.');
        }
      } finally {
        setBusy(false);
      }
    },
    [onTokenChange]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    setConfirmDeleteId(null);
    setShowPassword(false);
    setShowConfirmPassword(false);
    setStatusLoading(true);

    let active = true;
    fetchAdminStatus(adminToken)
      .then((status) => {
        if (!active) return;
        setConfigured(status.configured);
        setUsingEnv(Boolean(status.usingEnv));
        if (status.authenticated && adminToken) {
          loadDashboard(adminToken);
        } else if (!status.authenticated && adminToken) {
          onTokenChange(null);
          setDashboard(null);
        }
      })
      .catch(() => {
        if (!active) return;
        setConfigured((prev) => (prev === null ? true : prev));
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, adminToken, loadDashboard, onTokenChange]);

  if (!open) return null;

  async function handleSetup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.trim().length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await setupAdminPassword(password.trim());
      setConfigured(true);
      setPassword('');
      setConfirmPassword('');
      onTokenChange(res.token);
      setNotice('Admin password set and panel unlocked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await loginAdmin(password);
      setPassword('');
      onTokenChange(res.token);
    } catch (err) {
      const apiErr = err as Error & { payload?: { needsSetup?: boolean } };
      if (apiErr.payload?.needsSetup) {
        setConfigured(false);
        setError('Please set your admin password first to unlock the panel.');
      } else {
        setError(apiErr.message || 'Incorrect admin password.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    if (adminToken) {
      await logoutAdmin(adminToken).catch(() => {});
    }
    onTokenChange(null);
    setDashboard(null);
  }

  async function handleToggleHostOpen(hostId: string, currentlyOpen: boolean) {
    if (!adminToken) return;
    setError(null);
    try {
      await updateAdminHostStatus(adminToken, hostId, { isOpen: !currentlyOpen });
      await loadDashboard(adminToken);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update host status.');
    }
  }

  async function handleDeleteHost(hostId: string) {
    if (!adminToken) return;
    setError(null);
    try {
      await deleteAdminHost(adminToken, hostId);
      setConfirmDeleteId(null);
      await loadDashboard(adminToken);
      onDataChanged();
      setNotice('Host and parking listing deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete host.');
    }
  }

  async function handleForceOut(bookingId: string) {
    if (!adminToken) return;
    setError(null);
    try {
      await adminForceOutBooking(adminToken, bookingId);
      await loadDashboard(adminToken);
      onDataChanged();
      setNotice('Vehicle forced OUT and parking slot released.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not force check-out.');
    }
  }

  async function handleMarkPaid(bookingId: string) {
    if (!adminToken) return;
    setError(null);
    try {
      await adminMarkBookingPaid(adminToken, bookingId);
      await loadDashboard(adminToken);
      onDataChanged();
      setNotice('Booking payment marked as Paid.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not mark booking as paid.');
    }
  }

  async function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await fileToBase64DataUrl(file);
      setLogoDataUrl(dataUrl);
      setLogoPreview(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid logo image.');
    }
  }

  async function handleSaveBrand(e: FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateAdminBrand(adminToken, {
        companyName: sanitizeInputText(companyName, 50).trim(),
        logoDataUrl,
      });
      onBrandUpdated(res.brand);
      setLogoDataUrl(undefined);
      setNotice('Brand name and logo updated live across the site.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save brand settings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetLogo() {
    if (!adminToken) return;
    setBusy(true);
    setError(null);
    try {
      const res = await updateAdminBrand(adminToken, { resetLogo: true });
      setLogoPreview(null);
      setLogoDataUrl(undefined);
      onBrandUpdated(res.brand);
      setNotice('Logo reverted to default P mark.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset logo.');
    } finally {
      setBusy(false);
    }
  }

  const isLockedView = !adminToken || !dashboard;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-slate-950/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-panel-title"
    >
      <div className="flex min-h-full items-start justify-center p-3 pt-4 pb-8 sm:items-center sm:p-4">
        <div
          className={`relative z-10 flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ${
            isLockedView ? 'max-w-md' : 'max-w-6xl'
          }`}
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-slate-900" />
              <h2 id="admin-panel-title" className="font-display text-lg font-bold text-slate-900">
                Admin Lock Panel
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {dashboard && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Lock Panel</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close admin panel"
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

          {isLockedView ? (
            <div className="mx-auto max-w-sm py-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white">
                <Lock className="h-6 w-6" />
              </div>

              {statusLoading && configured === null ? (
                <div className="mt-5 flex flex-col items-center gap-2 py-6 text-center">
                  <Loader2 className="h-6 w-6 animate-spin text-blue-700" />
                  <p className="text-sm font-medium text-slate-600">Opening Admin Lock Panel…</p>
                </div>
              ) : configured === false ? (
                <form onSubmit={handleSetup} className="mt-5 space-y-4">
                  <div className="text-center">
                    <h3 className="font-display text-xl font-bold text-slate-900">
                      Set Admin Password
                    </h3>
                    <p className="mt-1 text-sm text-slate-600">
                      First-time setup: create a strong admin password (at least 6 characters). Once
                      set, only the signed-in admin can change it.
                    </p>
                  </div>
                  <div>
                    <label
                      htmlFor="admin-setup-pass"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      New Admin Password
                    </label>
                    <div className="relative">
                      <input
                        id="admin-setup-pass"
                        name="adminNewPassword"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="off"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Type password (min 6 characters)"
                        className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white pl-3.5 pr-11 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="admin-setup-confirm"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Confirm Password
                    </label>
                    <div className="relative">
                      <input
                        id="admin-setup-confirm"
                        name="adminConfirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="off"
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white pl-3.5 pr-11 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? 'Setting Password…' : 'Set Password & Unlock'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="mt-5 space-y-4">
                  <div className="text-center">
                    <h3 className="font-display text-xl font-bold text-slate-900">
                      Panel Locked
                    </h3>
                    <p className="mt-1 text-sm text-slate-600">
                      Enter your administrator password to manage brand settings, hosts, bank
                      payouts, and customer check-outs.
                    </p>
                  </div>
                  <div>
                    <label
                      htmlFor="admin-login-pass"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Admin Password
                    </label>
                    <div className="relative">
                      <input
                        id="admin-login-pass"
                        name="adminPassword"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="off"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Type admin password"
                        className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white pl-3.5 pr-11 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? 'Verifying…' : 'Unlock Admin Panel'}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {/* Platform Earning Calculator */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-500">Total Parkings</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {dashboard.summary.totalParkings}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-500">Vehicles Parked</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {dashboard.summary.totalVehiclesParked}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {dashboard.summary.activeVehicles} active now
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-500">Booking Volume</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {formatCurrency(dashboard.summary.totalBookingVolume)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-medium text-slate-500">Host Payout (75%)</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-800">
                    {formatCurrency(dashboard.summary.totalHostPayout)}
                  </p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5">
                  <p className="text-xs font-semibold text-blue-800">Admin Profit (25%)</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-900">
                    {formatCurrency(dashboard.summary.adminNetProfit)}
                  </p>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="flex w-fit flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
                {(
                  [
                    ['hosts', `Hosts & Bank (${dashboard.hosts.length})`],
                    ['customers', `Customer Control (${dashboard.bookings.length})`],
                    ['brand', 'Brand Control'],
                    ['security', 'Security & Traffic'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {activeTab === 'hosts' && (
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <tr>
                        <th className="px-3.5 py-3">Host Name</th>
                        <th className="px-3.5 py-3">Mobile</th>
                        <th className="px-3.5 py-3">Parking Location</th>
                        <th className="px-3.5 py-3">Bank Holder Name</th>
                        <th className="px-3.5 py-3">Account Number</th>
                        <th className="px-3.5 py-3">IFSC Code</th>
                        <th className="px-3.5 py-3 text-right">Vehicles</th>
                        <th className="px-3.5 py-3 text-right">75% / 25% Split</th>
                        <th className="px-3.5 py-3">Status</th>
                        <th className="px-3.5 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dashboard.hosts.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="px-4 py-8 text-center text-sm text-slate-500">
                            No hosts registered yet.
                          </td>
                        </tr>
                      ) : (
                        dashboard.hosts.map((host) => (
                          <tr key={host.id} className="hover:bg-slate-50/70">
                            <td className="px-3.5 py-3 font-semibold text-slate-900">
                              {host.hostName}
                            </td>
                            <td className="px-3.5 py-3 font-mono tabular-nums text-slate-700">
                              {host.mobile}
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="font-semibold text-slate-900">{host.parkingName}</div>
                              <div className="max-w-[200px] truncate text-slate-500">
                                {host.location}
                              </div>
                            </td>
                            <td className="px-3.5 py-3 text-slate-800">
                              {host.bankDetails.accountHolderName}
                            </td>
                            <td className="px-3.5 py-3 font-mono font-medium tabular-nums text-slate-900">
                              {host.bankDetails.accountNumber}
                            </td>
                            <td className="px-3.5 py-3 font-mono font-semibold text-slate-900">
                              {host.bankDetails.ifscCode}
                            </td>
                            <td className="px-3.5 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                              {host.totalVehicles}
                            </td>
                            <td className="px-3.5 py-3 text-right font-mono tabular-nums">
                              <span className="font-semibold text-emerald-700">
                                {formatCurrency(host.netHostEarning)}
                              </span>
                              <span className="mx-1 text-slate-300">/</span>
                              <span className="font-semibold text-blue-700">
                                {formatCurrency(host.platformCommission)}
                              </span>
                            </td>
                            <td className="px-3.5 py-3 font-semibold">
                              {!host.isOpen ? (
                                <span className="text-red-700">Closed</span>
                              ) : host.isManuallyFull ? (
                                <span className="text-amber-700">Slot Full</span>
                              ) : (
                                <span className="text-emerald-700">Open</span>
                              )}
                            </td>
                            <td className="px-3.5 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggleHostOpen(host.id, host.isOpen)}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                                >
                                  {host.isOpen ? 'Close' : 'Open'}
                                </button>
                                {confirmDeleteId === host.id ? (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteHost(host.id)}
                                    className="rounded-lg bg-red-600 px-2.5 py-1.5 font-semibold text-white hover:bg-red-700 cursor-pointer whitespace-nowrap"
                                  >
                                    Confirm
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(host.id)}
                                    aria-label={`Delete ${host.hostName}`}
                                    className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {activeTab === 'customers' && (
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full min-w-[880px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <tr>
                        <th className="px-3.5 py-3">Slip ID</th>
                        <th className="px-3.5 py-3">Customer</th>
                        <th className="px-3.5 py-3">Parking</th>
                        <th className="px-3.5 py-3">Vehicle</th>
                        <th className="px-3.5 py-3">IN Time</th>
                        <th className="px-3.5 py-3">OUT Time</th>
                        <th className="px-3.5 py-3 text-right">Amount</th>
                        <th className="px-3.5 py-3">Payment</th>
                        <th className="px-3.5 py-3 text-right">Control</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dashboard.bookings.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-4 py-8 text-center text-sm text-slate-500">
                            No customer bookings recorded yet.
                          </td>
                        </tr>
                      ) : (
                        dashboard.bookings.map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50/70">
                            <td className="px-3.5 py-3 font-mono font-semibold text-slate-900">
                              {b.slipId}
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="font-semibold text-slate-900">{b.customerName}</div>
                              <div className="font-mono text-slate-500 tabular-nums">
                                {b.customerMobile}
                              </div>
                            </td>
                            <td className="max-w-[180px] truncate px-3.5 py-3 text-slate-800">
                              {b.parkingName}
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="font-mono font-semibold text-slate-900">
                                {b.vehicleNumber}
                              </div>
                              <div className="text-slate-500">{VEHICLE_LABELS[b.vehicleType]}</div>
                            </td>
                            <td className="px-3.5 py-3 font-mono tabular-nums text-slate-700">
                              {formatDateTime(b.inTime)}
                            </td>
                            <td className="px-3.5 py-3 font-mono tabular-nums text-slate-700">
                              {formatDateTime(b.outTime)}
                            </td>
                            <td className="px-3.5 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                              {formatCurrency(b.totalAmount)}
                            </td>
                            <td className="px-3.5 py-3 font-semibold">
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
                            <td className="px-3.5 py-3 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {b.paymentStatus === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() => handleMarkPaid(b.id)}
                                    className="rounded-lg bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800 cursor-pointer whitespace-nowrap"
                                  >
                                    Mark Paid
                                  </button>
                                )}
                                {b.status === 'in' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleForceOut(b.id)}
                                    className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 cursor-pointer whitespace-nowrap"
                                  >
                                    Force OUT
                                  </button>
                                ) : (
                                  <span className="font-semibold text-slate-500">Checked OUT</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {activeTab === 'brand' && (
                <form
                  onSubmit={handleSaveBrand}
                  className="max-w-lg space-y-5 rounded-2xl border border-slate-200 bg-slate-50 p-5"
                >
                  <div>
                    <label
                      htmlFor="admin-brand-name"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Company Name (updates header &amp; footer live)
                    </label>
                    <input
                      id="admin-brand-name"
                      type="text"
                      required
                      maxLength={50}
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white px-3.5 text-base font-semibold text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                    />
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold text-slate-700">Website Logo</p>
                    <div className="flex flex-wrap items-center gap-4">
                      {(sanitizeUrlForDisplay(logoPreview) ||
                        /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(
                          logoPreview || ''
                        )) ? (
                        <img
                          src={logoPreview!}
                          alt="Brand logo preview"
                          referrerPolicy="no-referrer"
                          className="h-14 w-14 rounded-xl border border-slate-200 bg-white object-cover"
                        />
                      ) : (
                        <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-blue-700 font-display text-2xl font-extrabold text-white">
                          P
                        </span>
                      )}

                      <div className="flex flex-wrap gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                          <Upload className="h-3.5 w-3.5" />
                          <span>Upload Logo</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            onChange={handleLogoUpload}
                            className="sr-only"
                          />
                        </label>

                        {logoPreview && (
                          <button
                            type="button"
                            onClick={handleResetLogo}
                            disabled={busy}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Reset to P</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex h-11 items-center justify-center rounded-xl bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? 'Saving…' : 'Save Brand Changes'}
                  </button>
                </form>
              )}

              {activeTab === 'security' && (
                <AdminSecurityTab
                  adminToken={adminToken}
                  usingEnv={usingEnv}
                  onTokenChange={onTokenChange}
                  onDataChanged={onDataChanged}
                />
              )}
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
