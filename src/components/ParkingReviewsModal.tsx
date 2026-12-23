import { FormEvent, useEffect, useState } from 'react';
import {
  Car,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  MessageSquare,
  Navigation,
  Star,
  X,
} from 'lucide-react';
import {
  buildGoogleMapsUrl,
  formatDateTime,
  hasExactGoogleLocation,
  sanitizeInputText,
  sanitizeUrlForDisplay,
  type PublicParking,
  type ReviewRecord,
} from '../types';
import { fetchParkingReviews, submitParkingReview } from '../lib/api';

interface ParkingReviewsModalProps {
  parking: PublicParking | null;
  onClose: () => void;
  onBookSlot: (parking: PublicParking) => void;
  onReviewSubmitted: () => void;
}

function StarRow({ rating, size = 'sm' }: { rating: number; size?: 'sm' | 'md' }) {
  const iconClass = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  const rounded = Math.round(rating);
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={`${iconClass} ${
            value <= rounded
              ? 'fill-amber-400 text-amber-400'
              : 'fill-slate-100 text-slate-300'
          }`}
        />
      ))}
    </span>
  );
}

export function ParkingReviewsModal({
  parking,
  onClose,
  onBookSlot,
  onReviewSubmitted,
}: ParkingReviewsModalProps) {
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [avgRating, setAvgRating] = useState<number>(parking?.averageRating || 0);
  const [reviewCount, setReviewCount] = useState<number>(parking?.reviewCount || 0);
  const [loading, setLoading] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const [customerName, setCustomerName] = useState('');
  const [selectedRating, setSelectedRating] = useState(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!parking) return;
    setImgFailed(false);
    setError(null);
    setSuccess(null);
    setAvgRating(parking.averageRating || 0);
    setReviewCount(parking.reviewCount || 0);
    setLoading(true);
    fetchParkingReviews(parking.id)
      .then((res) => {
        setReviews(res.reviews);
        setAvgRating(res.averageRating);
        setReviewCount(res.reviewCount);
      })
      .catch(() => {
        setReviews([]);
      })
      .finally(() => setLoading(false));
  }, [parking]);

  if (!parking) return null;

  const safePhotoUrl = sanitizeUrlForDisplay(parking.photoUrl);
  const exactPin = hasExactGoogleLocation(parking);
  const mapsUrl = buildGoogleMapsUrl(parking.parkingName, parking.location, parking);
  const isUnavailable = !parking.isOpen || parking.isManuallyFull;
  const activeStars = hoverRating ?? selectedRating;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!parking) return;
    setError(null);
    setSuccess(null);

    const cleanedName = sanitizeInputText(customerName, 60).trim();
    const cleanedComment = sanitizeInputText(comment, 400).trim();

    if (cleanedName.length < 2) {
      setError('Please enter your name.');
      return;
    }
    if (cleanedComment.length < 3) {
      setError('Please write a short comment about this parking.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitParkingReview(parking.id, {
        customerName: cleanedName,
        rating: selectedRating,
        comment: cleanedComment,
      });
      setReviews((prev) => [res.review, ...prev]);
      setAvgRating(res.averageRating);
      setReviewCount(res.reviewCount);
      setCustomerName('');
      setComment('');
      setSelectedRating(5);
      setSuccess('Thank you! Your rating and comment have been added.');
      onReviewSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit review.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-slate-950/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="parking-details-title"
    >
      <div className="flex min-h-full items-center justify-center p-3 sm:p-4">
        <div className="relative z-10 flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="min-w-0">
              <h2
                id="parking-details-title"
                className="truncate font-display text-lg font-bold text-slate-900"
              >
                {parking.parkingName}
              </h2>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-600">
                <StarRow rating={avgRating} />
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {reviewCount > 0 ? avgRating.toFixed(1) : 'New'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {reviewCount} {reviewCount === 1 ? 'review' : 'reviews'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close parking details"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-6 p-5">
          {/* Full Parking Photo */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            {safePhotoUrl && !imgFailed ? (
              <img
                src={safePhotoUrl}
                alt={parking.parkingName}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-60 w-full object-cover sm:h-72"
              />
            ) : (
              <div className="flex h-56 w-full flex-col items-center justify-center text-slate-400">
                <Car className="mb-2 h-10 w-10" />
                <span className="text-xs font-medium text-slate-500">{parking.parkingName}</span>
              </div>
            )}
          </div>

          {/* Exact Location & Google Maps Directions */}
          <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-start gap-2 text-sm text-slate-800">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                <span className="font-semibold leading-snug">{parking.location}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="font-mono tabular-nums">
                  Open {parking.openTime} – {parking.closeTime}
                </span>
              </div>
              {exactPin && (
                <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    Exact Google Maps pin added by host
                    {typeof parking.latitude === 'number' && typeof parking.longitude === 'number'
                      ? ` (${parking.latitude.toFixed(5)}, ${parking.longitude.toFixed(5)})`
                      : ''}
                  </span>
                </p>
              )}
            </div>

            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
            >
              <Navigation className="h-4 w-4 shrink-0" />
              <span>Google Maps Directions</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-85" />
            </a>
          </div>

          {/* Write a Review Form */}
          <form
            onSubmit={handleSubmit}
            className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4"
          >
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-blue-700" />
              <h3 className="font-display text-sm font-bold text-slate-900">
                Rate &amp; Comment on This Parking
              </h3>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {error}
              </div>
            )}
            {success && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{success}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-slate-700">Your Rating:</span>
              <div className="inline-flex items-center gap-1" role="radiogroup" aria-label="Star rating">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={selectedRating === value}
                    aria-label={`${value} star${value > 1 ? 's' : ''}`}
                    onMouseEnter={() => setHoverRating(value)}
                    onMouseLeave={() => setHoverRating(null)}
                    onClick={() => setSelectedRating(value)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-amber-50 cursor-pointer"
                  >
                    <Star
                      className={`h-6 w-6 transition-colors ${
                        value <= activeStars
                          ? 'fill-amber-400 text-amber-400'
                          : 'fill-slate-100 text-slate-300'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <span className="font-mono text-xs font-semibold text-slate-600">
                {selectedRating}/5
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div>
                <label htmlFor="review-name" className="mb-1 block text-xs font-semibold text-slate-700">
                  Your Name
                </label>
                <input
                  id="review-name"
                  type="text"
                  required
                  maxLength={60}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Type your name"
                  className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="review-comment" className="mb-1 block text-xs font-semibold text-slate-700">
                  Your Comment
                </label>
                <textarea
                  id="review-comment"
                  required
                  rows={3}
                  maxLength={400}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Share how easy it was to find the entrance, safety, cleanliness, etc."
                  className="w-full resize-none rounded-xl border-2 border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Posting…' : 'Post Review'}
              </button>
            </div>
          </form>

          {/* Reviews List */}
          <div className="space-y-3">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Customer Reviews ({reviewCount})
            </h3>

            {loading ? (
              <div className="space-y-2.5">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-xl border border-slate-200 bg-slate-100"
                  />
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                No reviews yet. Be the first to rate and comment on this parking!
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
                {reviews.map((review) => (
                  <div key={review.id} className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {review.customerName}
                        </span>
                        <StarRow rating={review.rating} />
                      </div>
                      <span className="font-mono text-xs tabular-nums text-slate-500">
                        {formatDateTime(review.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                      {review.comment}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={isUnavailable}
            onClick={() => onBookSlot(parking)}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center rounded-xl px-5 text-sm font-semibold transition-colors sm:flex-none ${
              isUnavailable
                ? 'cursor-not-allowed bg-slate-100 text-slate-400'
                : 'cursor-pointer bg-blue-700 text-white hover:bg-blue-800'
            }`}
          >
            {!parking.isOpen
              ? 'Currently Closed'
              : parking.isManuallyFull
                ? 'Slot Full'
                : 'Book & Pay Slot'}
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}
