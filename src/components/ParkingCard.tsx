import { useState } from 'react';
import {
  Bike,
  Car,
  CheckCircle2,
  Clock,
  Expand,
  MapPin,
  MessageSquare,
  Navigation,
  Star,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  buildGoogleMapsUrl,
  hasExactGoogleLocation,
  sanitizeUrlForDisplay,
  type PublicParking,
} from '../types';

interface ParkingCardProps {
  parking: PublicParking;
  onBook: (parking: PublicParking) => void;
  onOpenDetails: (parking: PublicParking) => void;
}

export function ParkingCard({ parking, onBook, onOpenDetails }: ParkingCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const safePhotoUrl = sanitizeUrlForDisplay(parking.photoUrl);
  const exactPin = hasExactGoogleLocation(parking);
  const mapsUrl = buildGoogleMapsUrl(parking.parkingName, parking.location, parking);

  const isUnavailable = !parking.isOpen || parking.isManuallyFull;
  const statusLabel = !parking.isOpen ? 'Closed' : parking.isManuallyFull ? 'Slot Full' : 'Open';
  const statusClasses = !parking.isOpen
    ? 'bg-slate-900/90 text-white'
    : parking.isManuallyFull
      ? 'bg-red-600 text-white'
      : 'bg-emerald-600 text-white';

  return (
    <article className="flex w-[320px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition-transform duration-200 hover:-translate-y-0.5 sm:w-[356px]">
      <button
        type="button"
        onClick={() => onOpenDetails(parking)}
        aria-label={`View full photo, location, and reviews for ${parking.parkingName}`}
        className="group relative h-48 w-full overflow-hidden bg-slate-100 text-left cursor-pointer"
      >
        {safePhotoUrl && !imgFailed ? (
          <img
            src={safePhotoUrl}
            alt={parking.parkingName}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-slate-100 text-slate-400">
            <Car className="mb-2 h-10 w-10" />
            <span className="px-4 text-center text-xs font-medium text-slate-500">
              {parking.parkingName}
            </span>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />

        <div className="absolute left-3 top-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${statusClasses}`}
          >
            {isUnavailable ? (
              <XCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{statusLabel}</span>
          </span>
        </div>

        <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-slate-950/70 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
          <Expand className="h-3 w-3 shrink-0" />
          <span>Photo</span>
        </div>

        <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 text-xs font-medium text-white">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 shrink-0 text-white/90" />
            <span className="font-mono tabular-nums">
              {parking.openTime} – {parking.closeTime}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums text-amber-300">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            <span>{parking.reviewCount > 0 ? parking.averageRating.toFixed(1) : 'New'}</span>
          </span>
        </div>
      </button>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 flex-1 truncate font-display text-lg font-bold text-slate-900">
            {parking.parkingName}
          </h3>
        </div>

        <div className="mt-1 flex items-start justify-between gap-2 text-sm text-slate-600">
          <div className="flex min-w-0 items-start gap-1.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
            <span className="line-clamp-2 text-xs font-medium leading-relaxed text-slate-700">
              {parking.location}
            </span>
          </div>
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            title={exactPin ? 'Exact Google Maps pin added by host' : 'Open location in Google Maps'}
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
              exactPin
                ? 'border-blue-600 bg-blue-700 text-white hover:bg-blue-800'
                : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
            }`}
          >
            <Navigation className="h-3 w-3 shrink-0" />
            <span>{exactPin ? 'Exact Pin' : 'Directions'}</span>
          </a>
        </div>

        <button
          type="button"
          onClick={() => onOpenDetails(parking)}
          className="mt-2.5 inline-flex w-fit items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
        >
          <span className="inline-flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                className={`h-3.5 w-3.5 ${
                  star <= Math.round(parking.averageRating || 0)
                    ? 'fill-amber-400 text-amber-400'
                    : 'fill-slate-100 text-slate-300'
                }`}
              />
            ))}
          </span>
          <span className="font-mono font-semibold tabular-nums text-slate-900">
            {parking.reviewCount > 0 ? parking.averageRating.toFixed(1) : 'No rating'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums underline-offset-2 hover:underline">
            {parking.reviewCount} {parking.reviewCount === 1 ? 'review' : 'reviews'}
          </span>
        </button>

        <div className="mt-3.5 divide-y divide-slate-100 border-y border-slate-100">
          <div className="flex items-center justify-between py-2.5 text-sm">
            <div className="flex items-center gap-2 font-medium text-slate-800">
              <Car className="h-4 w-4 text-blue-700" />
              <span>Car</span>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                ₹{parking.rates.car}/hr
              </span>
            </div>
            <div className="font-mono text-xs tabular-nums">
              <span className="font-semibold text-slate-900">
                {parking.availableSlots.car} free
              </span>
              <span className="mx-1.5 text-slate-300">/</span>
              <span className="text-slate-500">{parking.occupiedSlots.car} occ</span>
            </div>
          </div>

          <div className="flex items-center justify-between py-2.5 text-sm">
            <div className="flex items-center gap-2 font-medium text-slate-800">
              <Bike className="h-4 w-4 text-blue-700" />
              <span>Bike</span>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                ₹{parking.rates.bike}/hr
              </span>
            </div>
            <div className="font-mono text-xs tabular-nums">
              <span className="font-semibold text-slate-900">
                {parking.availableSlots.bike} free
              </span>
              <span className="mx-1.5 text-slate-300">/</span>
              <span className="text-slate-500">{parking.occupiedSlots.bike} occ</span>
            </div>
          </div>

          <div className="flex items-center justify-between py-2.5 text-sm">
            <div className="flex items-center gap-2 font-medium text-slate-800">
              <Truck className="h-4 w-4 text-blue-700" />
              <span>Truck / Bus</span>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                ₹{parking.rates.truck}/hr
              </span>
            </div>
            <div className="font-mono text-xs tabular-nums">
              <span className="font-semibold text-slate-900">
                {parking.availableSlots.truck} free
              </span>
              <span className="mx-1.5 text-slate-300">/</span>
              <span className="text-slate-500">{parking.occupiedSlots.truck} occ</span>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenDetails(parking)}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap cursor-pointer"
          >
            <MessageSquare className="h-4 w-4 shrink-0 text-slate-600" />
            <span>Reviews</span>
          </button>

          <button
            type="button"
            onClick={() => onBook(parking)}
            disabled={isUnavailable}
            className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              isUnavailable
                ? 'cursor-not-allowed bg-slate-100 text-slate-400'
                : 'cursor-pointer bg-slate-900 text-white hover:bg-blue-700'
            }`}
          >
            {!parking.isOpen
              ? 'Closed'
              : parking.isManuallyFull
                ? 'Slot Full'
                : 'Book & Pay Slot'}
          </button>
        </div>
      </div>
    </article>
  );
}
