import { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  Star,
  X,
} from 'lucide-react';
import { buildGoogleMapsUrl, sanitizeUrlForDisplay, type PublicParking } from '../types';

export interface NearbyParkingSectionProps {
  triggerSeq: number;
  parkings?: PublicParking[];
  onActiveChange?: (active: boolean) => void;
}

interface LatLngPoint {
  lat: number;
  lng: number;
}

interface NearbyPlaceItem {
  id: string;
  name: string;
  address: string;
  location: LatLngPoint;
  rating: number | null;
  ratingCount: number;
  mapsUrl: string;
  distanceMeters: number;
}

const RADIUS_OPTIONS = [
  { meters: 2000, label: '2 km' },
  { meters: 5000, label: '5 km' },
  { meters: 10000, label: '10 km' },
] as const;

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

function computeDistanceMeters(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.max(50, Math.round(meters / 10) * 10)} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  const obj = err as { status?: number | string; code?: string; message?: string };
  const statusVal = obj.status;
  if (statusVal === 429 || statusVal === 'RESOURCE_EXHAUSTED' || statusVal === 'OVER_QUERY_LIMIT') {
    return true;
  }
  if (obj.code === 'RESOURCE_EXHAUSTED' || obj.code === 'OVER_QUERY_LIMIT') {
    return true;
  }
  const msg = `${obj.message || ''} ${String(err)}`.toUpperCase();
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OVERQUOTAMAPERROR') ||
    msg.includes('QUOTA') ||
    msg.includes('429')
  );
}

interface PlaceMarkerProps {
  place: NearbyPlaceItem;
  index: number;
  selected: boolean;
  onSelect: (id: string) => void;
  onCloseInfo: () => void;
}

function NearbyPlaceMarker({ place, index, selected, onSelect, onCloseInfo }: PlaceMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={place.location}
        title={place.name}
        zIndex={selected ? 20 : 5}
        onClick={() => onSelect(place.id)}
      >
        <Pin
          background={selected ? '#1d4ed8' : '#0f172a'}
          borderColor={selected ? '#1e3a8a' : '#334155'}
          glyphColor="#ffffff"
          glyphText={String(index + 1)}
          scale={selected ? 1.18 : 1.0}
        />
      </AdvancedMarker>
      {selected && marker && (
        <InfoWindow anchor={marker} maxWidth={250} onCloseClick={onCloseInfo}>
          <div className="space-y-1.5 p-0.5 text-slate-900">
            <p className="text-sm font-bold leading-snug">{place.name}</p>
            <p className="text-xs leading-snug text-slate-600">{place.address}</p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
              <span className="font-mono font-semibold text-blue-700">
                {formatDistance(place.distanceMeters)} away
              </span>
              {place.rating !== null && (
                <span className="inline-flex items-center gap-0.5 font-mono font-semibold">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {place.rating.toFixed(1)}
                  {place.ratingCount > 0 ? ` (${place.ratingCount})` : ''}
                </span>
              )}
            </div>
            <a
              href={place.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Navigation className="h-3 w-3 shrink-0" />
              <span>Directions</span>
            </a>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

interface InnerNearbyMapProps {
  userLocation: LatLngPoint;
  radiusMeters: number;
  refreshSeq: number;
  selectedId: string | null;
  onSelectPlace: (id: string | null) => void;
  onResults: (places: NearbyPlaceItem[]) => void;
  onSearchState: (state: { loading: boolean; error: string | null }) => void;
}

function InnerNearbyMap({
  userLocation,
  radiusMeters,
  refreshSeq,
  selectedId,
  onSelectPlace,
  onResults,
  onSearchState,
}: InnerNearbyMapProps) {
  const apiStatus = useApiLoadingStatus();
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const coreLib = useMapsLibrary('core');

  const [places, setPlaces] = useState<NearbyPlaceItem[]>([]);
  const onResultsRef = useRef(onResults);
  const onSearchStateRef = useRef(onSearchState);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: Promise<NearbyPlaceItem[]> } | null>(null);

  onResultsRef.current = onResults;
  onSearchStateRef.current = onSearchState;

  const requestKey = `${userLocation.lat.toFixed(4)},${userLocation.lng.toFixed(4)}|${radiusMeters}|${refreshSeq}`;

  useEffect(() => {
    if (apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      onSearchStateRef.current({
        loading: false,
        error: 'Unable to load Google Maps right now. Please try again later.',
      });
    }
  }, [apiStatus]);

  useEffect(() => {
    if (!placesLib || !placesLib.Place) return;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    onSearchStateRef.current({ loading: true, error: null });

    const runSearch = async (): Promise<NearbyPlaceItem[]> => {
      if (inFlightRef.current && inFlightRef.current.key === requestKey) {
        return inFlightRef.current.promise;
      }

      const center = { lat: userLocation.lat, lng: userLocation.lng };
      const promise = (async () => {
        const { places: found } = await placesLib.Place.searchNearby({
          fields: [
            'id',
            'displayName',
            'location',
            'formattedAddress',
            'rating',
            'userRatingCount',
            'googleMapsURI',
          ],
          locationRestriction: {
            center,
            radius: radiusMeters,
          },
          includedPrimaryTypes: ['parking'],
          maxResultCount: 15,
          rankPreference: placesLib.SearchNearbyRankPreference.DISTANCE,
        });

        const mapped: NearbyPlaceItem[] = [];
        for (const place of found || []) {
          const loc = place.location;
          if (!loc) continue;
          const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
          const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

          const name = (place.displayName || 'Parking Lot').trim();
          const address = (place.formattedAddress || 'Nearby parking area').trim();
          const safeUri = sanitizeUrlForDisplay(place.googleMapsURI);
          mapped.push({
            id: place.id || `${lat.toFixed(5)},${lng.toFixed(5)}`,
            name,
            address,
            location: { lat, lng },
            rating: typeof place.rating === 'number' ? place.rating : null,
            ratingCount: typeof place.userRatingCount === 'number' ? place.userRatingCount : 0,
            mapsUrl: safeUri || buildGoogleMapsUrl(name, address),
            distanceMeters: computeDistanceMeters(center, { lat, lng }),
          });
        }

        mapped.sort((a, b) => a.distanceMeters - b.distanceMeters);
        return mapped;
      })();

      inFlightRef.current = { key: requestKey, promise };
      return promise;
    };

    runSearch()
      .then((mapped) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        setPlaces(mapped);
        onResultsRef.current(mapped);
        onSearchStateRef.current({ loading: false, error: null });

        if (map && coreLib?.LatLngBounds) {
          const bounds = new coreLib.LatLngBounds();
          bounds.extend(userLocation);
          mapped.forEach((p) => bounds.extend(p.location));
          if (mapped.length > 0) {
            map.fitBounds(bounds, 56);
          } else {
            map.setCenter(userLocation);
            map.setZoom(14);
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          onSearchStateRef.current({
            loading: false,
            error: 'Google Maps search limit reached. Please try again later.',
          });
          return;
        }
        onSearchStateRef.current({
          loading: false,
          error: 'Could not load nearby parking results. Please check your connection and retry.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [placesLib, coreLib, map, requestKey, userLocation.lat, userLocation.lng, radiusMeters]);

  useEffect(() => {
    if (!map || !selectedId) return;
    const hit = places.find((p) => p.id === selectedId);
    if (hit) {
      map.panTo(hit.location);
      const currentZoom = map.getZoom();
      if (typeof currentZoom === 'number' && currentZoom < 15) {
        map.setZoom(15);
      }
    }
  }, [map, selectedId, places]);

  return (
    <div className="h-[360px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 sm:h-[420px]">
      <Map
        mapId="DEMO_MAP_ID"
        defaultCenter={userLocation}
        defaultZoom={14}
        gestureHandling="greedy"
        mapTypeControl={false}
        streetViewControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="h-full w-full"
      >
        {/* User current GPS location marker */}
        <AdvancedMarker position={userLocation} title="Your current location" zIndex={30}>
          <div className="relative flex h-6 w-6 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-500/45" />
            <span className="relative inline-flex h-4 w-4 rounded-full border-2 border-white bg-blue-700 shadow-md" />
          </div>
        </AdvancedMarker>

        {places.map((place, idx) => (
          <NearbyPlaceMarker
            key={place.id}
            place={place}
            index={idx}
            selected={selectedId === place.id}
            onSelect={(id) => onSelectPlace(id)}
            onCloseInfo={() => onSelectPlace(null)}
          />
        ))}
      </Map>
    </div>
  );
}

export function NearbyParkingSection({
  triggerSeq,
  parkings = [],
  onActiveChange,
}: NearbyParkingSectionProps) {
  const [userLocation, setUserLocation] = useState<LatLngPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [radiusMeters, setRadiusMeters] = useState<number>(5000);
  const [refreshSeq, setRefreshSeq] = useState(0);

  const [places, setPlaces] = useState<NearbyPlaceItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const sectionRef = useRef<HTMLElement>(null);
  const lastTriggerRef = useRef(0);

  const locateAndSearch = useCallback(() => {
    setLocationError(null);
    setSearchError(null);

    if (!navigator.geolocation) {
      setLocationError(
        'Location tracking is not supported on this browser. Please allow GPS or try another browser.'
      );
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: LatLngPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setUserLocation(coords);
        setSelectedId(null);
        setRefreshSeq((n) => n + 1);
        setLocating(false);
        onActiveChange?.(true);
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocationError(
            'Location permission blocked. Please allow location access in your browser settings and tap Nearby Parking again.'
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setLocationError(
            'Could not detect your current GPS position. Please turn on device location (GPS) and retry.'
          );
        } else {
          setLocationError('Location request timed out. Please try again.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 30000,
      }
    );
  }, [onActiveChange]);

  useEffect(() => {
    if (triggerSeq > 0 && triggerSeq !== lastTriggerRef.current) {
      lastTriggerRef.current = triggerSeq;
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      locateAndSearch();
    }
  }, [triggerSeq, locateAndSearch]);

  function handleTurnOffLocation() {
    setUserLocation(null);
    setPlaces([]);
    setSelectedId(null);
    setSearchError(null);
    setLocationError(null);
    onActiveChange?.(false);
  }

  return (
    <section
      ref={sectionRef}
      id="nearby-parking"
      aria-labelledby="nearby-parking-heading"
      className="mt-10 scroll-mt-20 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <LocateFixed className="h-4 w-4" />
            </span>
            <h2
              id="nearby-parking-heading"
              className="font-display text-xl font-bold text-slate-900"
            >
              Nearby Parking
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Track your live GPS location to see all nearby parking lots on Google Maps with
            distance, ratings, and directions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={locateAndSearch}
            disabled={locating}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70 whitespace-nowrap cursor-pointer"
          >
            {locating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span>Tracking Location…</span>
              </>
            ) : (
              <>
                <LocateFixed className="h-4 w-4 shrink-0" />
                <span>{userLocation ? 'Refresh Location' : 'Find Nearby Parking'}</span>
              </>
            )}
          </button>

          {userLocation && (
            <button
              type="button"
              onClick={handleTurnOffLocation}
              aria-label="Turn off live location"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
            >
              <X className="h-4 w-4 shrink-0" />
              <span>Turn Off</span>
            </button>
          )}
        </div>
      </div>

      {locationError && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{locationError}</span>
        </div>
      )}

      {userLocation && (
        <div className="mt-5 space-y-4">
          {/* Controls bar: radius selector + active coordinates */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <MapPin className="h-4 w-4 shrink-0 text-blue-700" />
              <span className="font-medium">
                Live GPS tracked (
                <span className="font-mono tabular-nums text-slate-900">
                  {userLocation.lat.toFixed(4)}, {userLocation.lng.toFixed(4)}
                </span>
                )
              </span>
            </div>

            <div className="flex items-center gap-1.5" role="group" aria-label="Search radius">
              <span className="mr-1 text-xs font-medium text-slate-500">Radius:</span>
              {RADIUS_OPTIONS.map((opt) => (
                <button
                  key={opt.meters}
                  type="button"
                  onClick={() => {
                    setRadiusMeters(opt.meters);
                    setSelectedId(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    radiusMeters === opt.meters
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {!MAPS_API_KEY ? (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-slate-900">
                    Search Parking Around Your GPS Location
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Open Google Maps directly centered on your live location to explore nearby
                    parking lots and directions.
                  </p>
                </div>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`parking near ${userLocation.lat.toFixed(6)},${userLocation.lng.toFixed(6)}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
                >
                  <Navigation className="h-4 w-4 shrink-0" />
                  <span>Open in Google Maps</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-80" />
                </a>
              </div>

              {parkings.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {parkings.map((parking) => (
                    <div
                      key={parking.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-display text-sm font-bold text-slate-900">
                          {parking.parkingName}
                        </p>
                        <p className="mt-1 flex items-start gap-1.5 text-xs text-slate-600">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700" />
                          <span>{parking.location}</span>
                        </p>
                      </div>
                      <a
                        href={buildGoogleMapsUrl(parking.parkingName, parking.location, parking)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3.5 py-2 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-50 whitespace-nowrap"
                      >
                        <Navigation className="h-3.5 w-3.5 shrink-0" />
                        <span>Open in Google Maps</span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <APIProvider
                  apiKey={MAPS_API_KEY}
                  libraries={['places', 'marker']}
                  language="en"
                  region="IN"
                >
                  <InnerNearbyMap
                    userLocation={userLocation}
                    radiusMeters={radiusMeters}
                    refreshSeq={refreshSeq}
                    selectedId={selectedId}
                    onSelectPlace={setSelectedId}
                    onResults={setPlaces}
                    onSearchState={({ loading, error }) => {
                      setSearching(loading);
                      setSearchError(error);
                    }}
                  />
                </APIProvider>
              </div>

              <div className="flex flex-col lg:col-span-5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    {searching
                      ? 'Searching nearby parkings…'
                      : `${places.length} ${places.length === 1 ? 'parking' : 'parkings'} found within ${radiusMeters / 1000} km`}
                  </h3>
                  {searchError && (
                    <button
                      type="button"
                      onClick={() => setRefreshSeq((n) => n + 1)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>

                {searchError && (
                  <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                    {searchError}
                  </div>
                )}

                {searching ? (
                  <div className="space-y-2.5">
                    {[1, 2, 3, 4].map((idx) => (
                      <div
                        key={idx}
                        className="h-20 animate-pulse rounded-xl border border-slate-200 bg-slate-100"
                      />
                    ))}
                  </div>
                ) : places.length === 0 && !searchError ? (
                  <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center">
                    <MapPin className="mb-2 h-7 w-7 text-slate-400" />
                    <p className="text-sm font-semibold text-slate-900">
                      No parking lots found within {radiusMeters / 1000} km
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Try expanding the radius to 10 km or check our listed partner parkings below.
                    </p>
                    {radiusMeters < 10000 && (
                      <button
                        type="button"
                        onClick={() => setRadiusMeters(10000)}
                        className="mt-3 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                      >
                        Search within 10 km
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="max-h-[385px] space-y-2.5 overflow-y-auto pr-1">
                    {places.map((place, idx) => {
                      const active = selectedId === place.id;
                      return (
                        <div
                          key={place.id}
                          className={`rounded-xl border p-3.5 transition-colors ${
                            active
                              ? 'border-blue-600 bg-blue-50/70'
                              : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-white'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() => setSelectedId(place.id)}
                              aria-label={`Highlight ${place.name} on map`}
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold cursor-pointer ${
                                active
                                  ? 'bg-blue-700 text-white'
                                  : 'bg-slate-900 text-white hover:bg-blue-700'
                              }`}
                            >
                              {idx + 1}
                            </button>

                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => setSelectedId(place.id)}
                                className="block w-full text-left cursor-pointer"
                              >
                                <p className="truncate text-sm font-bold text-slate-900">
                                  {place.name}
                                </p>
                                <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">
                                  {place.address}
                                </p>
                              </button>

                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5 text-xs">
                                  <span className="font-mono font-semibold text-blue-800 tabular-nums">
                                    {formatDistance(place.distanceMeters)} away
                                  </span>
                                  {place.rating !== null && (
                                    <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-slate-800 tabular-nums">
                                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                                      <span>{place.rating.toFixed(1)}</span>
                                      {place.ratingCount > 0 && (
                                        <span className="font-sans font-normal text-slate-500">
                                          ({place.ratingCount})
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </div>

                                <a
                                  href={place.mapsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-50 whitespace-nowrap"
                                >
                                  <Navigation className="h-3 w-3 shrink-0" />
                                  <span>Directions</span>
                                  <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
                                </a>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-500">
            {MAPS_API_KEY
              ? 'Nearby parking map & place details powered by Google Maps Platform. Book partner parkings below for instant hourly slots and digital slips.'
              : 'Tap Open in Google Maps for live turn-by-turn directions. Book partner parkings below for instant hourly slots and digital slips.'}
          </p>
        </div>
      )}
    </section>
  );
}
