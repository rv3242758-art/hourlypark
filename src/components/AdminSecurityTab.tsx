import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserX,
} from 'lucide-react';
import { formatDateTime, type SecurityStatusResponse } from '../types';
import {
  blockAdminIp,
  changeAdminPassword,
  clearAdminSecurityLogs,
  fetchAdminSecurity,
  revokeAllHostSessions,
  unblockAdminIp,
  updateAdminSecurity,
} from '../lib/api';

interface AdminSecurityTabProps {
  adminToken: string;
  usingEnv: boolean;
  onTokenChange: (token: string) => void;
  onDataChanged: () => void;
}

const EVENT_LABELS: Record<string, { label: string; className: string }> = {
  blocked_threat: { label: 'Threat Blocked', className: 'text-red-700' },
  rate_limited: { label: 'Rate Limited', className: 'text-amber-700' },
  ip_blocked: { label: 'IP Blocked', className: 'text-red-800' },
  auth_failure: { label: 'Login Failed', className: 'text-red-700' },
  admin_login: { label: 'Admin Unlock', className: 'text-blue-700' },
  admin_password_changed: { label: 'Password Changed', className: 'text-blue-800' },
  host_login: { label: 'Host OTP Login', className: 'text-emerald-700' },
  shield_toggle: { label: 'Traffic Shield', className: 'text-amber-800' },
  sessions_revoked: { label: 'Sessions Revoked', className: 'text-slate-700' },
};

function formatUptime(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function AdminSecurityTab({
  adminToken,
  usingEnv,
  onTokenChange,
  onDataChanged,
}: AdminSecurityTabProps) {
  const [data, setData] = useState<SecurityStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rateInput, setRateInput] = useState(120);
  const [shieldMsgInput, setShieldMsgInput] = useState('');
  const [blockIpInput, setBlockIpInput] = useState('');
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSecurity = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminSecurity(adminToken);
      setData(res);
      setRateInput(res.settings.rateLimitPerMin);
      setShieldMsgInput(res.settings.trafficShieldMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load security status.');
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    loadSecurity();
  }, [loadSecurity]);

  async function handleToggleShield() {
    if (!data) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = !data.settings.trafficShieldEnabled;
      await updateAdminSecurity(adminToken, { trafficShieldEnabled: next });
      await loadSecurity();
      onDataChanged();
      setNotice(
        next
          ? 'Traffic Shield enabled — new bookings are temporarily paused.'
          : 'Traffic Shield disabled — normal bookings resumed.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle Traffic Shield.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await updateAdminSecurity(adminToken, {
        rateLimitPerMin: Math.max(30, Math.min(600, Number(rateInput) || 120)),
        trafficShieldMessage: shieldMsgInput.trim(),
      });
      await loadSecurity();
      onDataChanged();
      setNotice('Rate limit and surge message saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleBlockIp(e: FormEvent) {
    e.preventDefault();
    if (!blockIpInput.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await blockAdminIp(
        adminToken,
        blockIpInput.trim(),
        blockReasonInput.trim() || 'Blocked manually by Admin'
      );
      setBlockIpInput('');
      setBlockReasonInput('');
      await loadSecurity();
      setNotice('IP address added to blocklist.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not block IP address.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUnblockIp(ip: string) {
    setBusy(true);
    setError(null);
    try {
      await unblockAdminIp(adminToken, ip);
      await loadSecurity();
      setNotice(`Unblocked ${ip}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unblock IP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeHosts() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await revokeAllHostSessions(adminToken);
      await loadSecurity();
      setNotice(`Logged out ${res.revoked} active host session(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke host sessions.');
    } finally {
      setBusy(false);
    }
  }

  async function handleClearLogs() {
    setBusy(true);
    setError(null);
    try {
      await clearAdminSecurityLogs(adminToken);
      await loadSecurity();
      setNotice('Security log cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear security log.');
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmedNew = newPassword.trim();
    const trimmedConfirm = confirmNewPassword.trim();

    if (!currentPassword) {
      setError('Enter your current admin password.');
      return;
    }
    if (trimmedNew.length < 6 || trimmedNew.length > 64) {
      setError('New password must be between 6 and 64 characters.');
      return;
    }
    if (trimmedNew !== trimmedConfirm) {
      setError('New password and confirm password do not match.');
      return;
    }
    if (trimmedNew === currentPassword) {
      setError('New password must be different from your current password.');
      return;
    }

    setPwBusy(true);
    try {
      const res = await changeAdminPassword(adminToken, {
        currentPassword,
        newPassword: trimmedNew,
        confirmPassword: trimmedConfirm,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowCurrentPw(false);
      setShowNewPw(false);
      onTokenChange(res.token);
      setNotice(
        `Admin password updated successfully. ${res.revokedAdminSessions} previous admin session(s) signed out.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change admin password.');
    } finally {
      setPwBusy(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="py-10 text-center text-sm text-slate-500">
        Loading real-time security &amp; traffic metrics…
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        {error || 'Unable to load security panel.'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {/* Live Measured Security & Server Health Metrics */}
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-base font-bold text-slate-900">
          Firewall, Privacy &amp; Traffic Protection
        </h3>
        <button
          type="button"
          onClick={loadSecurity}
          disabled={busy}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium text-slate-500">Requests / Min</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {data.metrics.requestsPerMin}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium text-slate-500">Total Requests</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {data.metrics.totalRequests}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium text-slate-500">Threats Blocked</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-red-700">
            {data.metrics.blockedThreatsCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium text-slate-500">Rate Limited</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-700">
            {data.metrics.rateLimitedCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium text-slate-500">Blocked IPs</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {data.metrics.activeBlockedIps}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium text-slate-500">Memory / Uptime</p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
            {data.metrics.memoryUsedMb} MB
          </p>
          <p className="font-mono text-[11px] text-slate-500 tabular-nums">
            {formatUptime(data.metrics.uptimeSeconds)}
          </p>
        </div>
      </div>

      {/* Traffic Shield + Session Kill Switch */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div
          className={`rounded-2xl border p-4 ${
            data.settings.trafficShieldEnabled
              ? 'border-amber-300 bg-amber-50'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {data.settings.trafficShieldEnabled ? (
                  <ShieldAlert className="h-5 w-5 shrink-0 text-amber-700" />
                ) : (
                  <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-700" />
                )}
                <h4 className="font-display text-sm font-bold text-slate-900">
                  Emergency Traffic Shield (Crash Protection)
                </h4>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                When enabled during a sudden traffic spike, new bookings, host signups, and reviews
                are paused cleanly (HTTP 503) while existing customers can still view slips and
                check OUT.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleShield}
              className={`inline-flex h-10 shrink-0 items-center justify-center rounded-xl px-4 text-xs font-semibold text-white cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                data.settings.trafficShieldEnabled
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {data.settings.trafficShieldEnabled ? 'Disable Shield' : 'Enable Shield'}
            </button>
          </div>

          <form onSubmit={handleSaveSettings} className="mt-4 space-y-3 border-t border-slate-200/80 pt-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[140px_1fr]">
              <div>
                <label
                  htmlFor="sec-rate-limit"
                  className="mb-1 block text-[11px] font-semibold text-slate-700"
                >
                  Limit (req/min/IP)
                </label>
                <input
                  id="sec-rate-limit"
                  type="number"
                  min={30}
                  max={600}
                  value={rateInput}
                  onChange={(e) => setRateInput(Number(e.target.value) || 120)}
                  className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base tabular-nums text-slate-900 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="sec-shield-msg"
                  className="mb-1 block text-[11px] font-semibold text-slate-700"
                >
                  Shield Banner Message
                </label>
                <input
                  id="sec-shield-msg"
                  type="text"
                  maxLength={200}
                  value={shieldMsgInput}
                  onChange={(e) => setShieldMsgInput(e.target.value)}
                  className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                Active sessions: <span className="font-mono font-semibold">{data.metrics.activeAdminSessions}</span> admin ·{' '}
                <span className="font-mono font-semibold">{data.metrics.activeHostSessions}</span> host
              </p>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex h-9 items-center justify-center rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                Save Settings
              </button>
            </div>
          </form>
        </div>

        {/* Manual IP Blocklist + Host Session Kill Switch */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ban className="h-4 w-4 text-red-700" />
              <h4 className="font-display text-sm font-bold text-slate-900">
                IP Blocklist &amp; Session Control
              </h4>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleRevokeHosts}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-800 hover:bg-red-100 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <UserX className="h-3.5 w-3.5" />
              <span>Revoke All Host Logins</span>
            </button>
          </div>

          <form onSubmit={handleBlockIp} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input
              id="sec-block-ip"
              type="text"
              value={blockIpInput}
              onChange={(e) => setBlockIpInput(e.target.value)}
              placeholder="IP address (e.g. 203.0.113.5)"
              aria-label="IP address to block"
              className="h-11 rounded-xl border-2 border-slate-300 bg-white px-3 font-mono text-base text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
            />
            <input
              id="sec-block-reason"
              type="text"
              value={blockReasonInput}
              onChange={(e) => setBlockReasonInput(e.target.value)}
              placeholder="Reason (optional)"
              aria-label="Block reason"
              className="h-11 rounded-xl border-2 border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-sm placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-11 items-center justify-center rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              Block IP
            </button>
          </form>

          {data.blockedIps.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
              No IPs are currently blocked. Severe flooders and repeated failed admin logins are
              blocked automatically for 15 minutes.
            </p>
          ) : (
            <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
              {data.blockedIps.map((entry) => (
                <div
                  key={entry.ip}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-slate-900">{entry.ip}</p>
                    <p className="truncate text-[11px] text-slate-500">
                      {entry.reason} · {entry.manual ? 'Manual' : `Until ${formatDateTime(entry.expiresAt)}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleUnblockIp(entry.ip)}
                    className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Admin-Only Password Control */}
      <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 sm:p-5">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
            <KeyRound className="h-4 w-4" />
          </span>
          <div>
            <h4 className="font-display text-sm font-bold text-slate-900">
              Admin Password Control (Admin Only)
            </h4>
            <p className="mt-0.5 text-xs text-slate-600">
              Only the signed-in admin can change this password after confirming the current
              password. All other admin sessions are automatically logged out after a change.
            </p>
          </div>
        </div>

        {usingEnv ? (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
            Your admin password is locked by the <span className="font-mono font-bold">ADMIN_PASSCODE</span>{' '}
            environment secret. Only the project owner can change it in <strong>Settings → Secrets</strong>.
          </div>
        ) : (
          <form onSubmit={handleChangePassword} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="admin-current-pw"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Current Password
              </label>
              <div className="relative">
                <input
                  id="admin-current-pw"
                  type={showCurrentPw ? 'text' : 'password'}
                  autoComplete="off"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white pl-3 pr-10 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((v) => !v)}
                  aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  {showCurrentPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-new-pw"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                New Password
              </label>
              <div className="relative">
                <input
                  id="admin-new-pw"
                  type={showNewPw ? 'text' : 'password'}
                  autoComplete="off"
                  required
                  minLength={6}
                  maxLength={64}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white pl-3 pr-10 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-confirm-new-pw"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Confirm New Password
              </label>
              <input
                id="admin-confirm-new-pw"
                type={showNewPw ? 'text' : 'password'}
                autoComplete="off"
                required
                minLength={6}
                maxLength={64}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="h-11 w-full rounded-xl border-2 border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3 flex justify-end pt-1">
              <button
                type="submit"
                disabled={pwBusy}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                <KeyRound className="h-4 w-4 shrink-0" />
                <span>{pwBusy ? 'Updating Password…' : 'Change Admin Password'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Real Security Audit Log */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-display text-sm font-bold text-slate-900">
            Recent Security &amp; Access Log ({data.events.length})
          </h4>
          {data.events.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleClearLogs}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Log</span>
            </button>
          )}
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Time</th>
                <th className="px-3.5 py-2.5">Event</th>
                <th className="px-3.5 py-2.5">IP Address</th>
                <th className="px-3.5 py-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.events.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                    No security events logged yet. Blocked attacks, rate limits, and logins appear
                    here automatically.
                  </td>
                </tr>
              ) : (
                data.events.map((ev) => {
                  const meta = EVENT_LABELS[ev.type] || {
                    label: ev.type,
                    className: 'text-slate-700',
                  };
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateTime(ev.timestamp)}
                      </td>
                      <td className={`px-3.5 py-2.5 font-semibold whitespace-nowrap ${meta.className}`}>
                        {meta.label}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-slate-800 whitespace-nowrap">
                        {ev.ip}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-700">{ev.detail}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
