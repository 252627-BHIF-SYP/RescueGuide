export interface GeoPoint {
  lat: number;
  lng: number;
}

export const MAP_JITTER_THRESHOLD_METERS = 20;

export function haversineDistanceMeters(a: GeoPoint, b: GeoPoint): number {
  const earthRadiusMeters = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;

  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function parseCoordinatesFromMapUrl(url: string | null | undefined): GeoPoint | null {
  if (!url) return null;
  const match = /[?&]q=([-+]?\d+(?:\.\d+)?),([-+]?\d+(?:\.\d+)?)/.exec(url);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}
