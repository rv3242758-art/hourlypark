import { useEffect, useRef, useState } from 'react';
import { MoreVertical, ShieldCheck, Store, TicketCheck } from 'lucide-react';
import { sanitizeUrlForDisplay, type BrandSettings } from '../types';

interface HeaderProps {
  brand: BrandSettings;
  activeBookingCount: number;
  onOpenMyBookings: () => void;
  onOpenHostPortal: () => void;
  onOpenAdminPanel: () => void;
  onGoHome: () => void;
}

export function Header({
  brand,
  activeBookingCount,
  onOpenMyBookings,
  onOpenHostPortal,
  onOpenAdminPanel,
  onGoHome,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const safeLogoUrl = sanitizeUrlForDisplay(brand.logoUrl);

  useEffect(() => {
    setLogoError(false);
  }, [brand.logoUrl]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onGoHome}
          className="flex min-w-0 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          {safeLogoUrl && !logoError ? (
            <img
              src={safeLogoUrl}
              alt={`${brand.companyName} logo`}
              referrerPolicy="no-referrer"
              onError={() => setLogoError(true)}
              className="h-9 w-9 shrink-0 rounded-xl border border-slate-200 object-cover"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-700 font-display text-lg font-extrabold text-white">
              P
            </span>
          )}
          <span className="truncate font-display text-lg font-bold tracking-tight text-slate-900 sm:text-xl whitespace-nowrap">
            {brand.companyName}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onOpenMyBookings}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer sm:px-4"
          >
            <TicketCheck className="h-4 w-4 shrink-0" />
            <span>My Booking / OUT</span>
            {activeBookingCount > 0 && (
              <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-white/20 px-1 font-mono text-xs font-semibold tabular-nums text-white">
                {activeBookingCount}
              </span>
            )}
          </button>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <MoreVertical className="h-5 w-5" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-60 origin-top-right rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenHostPortal();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 cursor-pointer"
                >
                  <Store className="h-4 w-4 shrink-0 text-blue-700" />
                  <span className="whitespace-nowrap">Register Host / Login</span>
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenAdminPanel();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4 shrink-0 text-slate-700" />
                  <span className="whitespace-nowrap">Admin Lock Panel</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
