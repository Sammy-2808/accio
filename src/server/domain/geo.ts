import type { Coordinates } from "./types";

export const VALID_CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

export type ValidCity = (typeof VALID_CITIES)[number];

export const CITY_CENTROIDS: Record<ValidCity, Coordinates> = {
  Bengaluru: { lat: 12.96801, lng: 77.5871 },
  Chennai: { lat: 13.06893, lng: 80.27467 },
  Delhi: { lat: 28.62248, lng: 77.21457 },
  Hyderabad: { lat: 17.38923, lng: 78.48036 },
  Mumbai: { lat: 19.05897, lng: 72.87822 },
  Pune: { lat: 18.51159, lng: 73.87447 },
};

const CITY_ALIASES: Record<string, ValidCity> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  chennai: "Chennai",
  madras: "Chennai",
  maa: "Chennai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  ncr: "Delhi",
  gurgaon: "Delhi",
  gurugram: "Delhi",
  noida: "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  bom: "Mumbai",
  pune: "Pune",
  poona: "Pune",
  pnq: "Pune",
};

export function normalizeCity(input: string): ValidCity | null {
  const key = input.trim().toLowerCase().replace(/\s+/g, " ");
  return CITY_ALIASES[key] ?? null;
}

export function getTravelMinPerKm(): number {
  const raw = Number(process.env.TRAVEL_MIN_PER_KM ?? "3");
  if (!Number.isFinite(raw) || raw <= 0) {
    return 3;
  }
  return raw;
}

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const earthRadiusKm = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * earthRadiusKm * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function computeEtaMinutes(
  prepMinutes: number,
  restaurant: Coordinates,
  user: Coordinates,
  travelMinPerKm = getTravelMinPerKm()
): number {
  const distance = haversineKm(restaurant, user);
  return Math.max(1, prepMinutes + Math.round(distance * travelMinPerKm));
}

export function computeCartEtaMinutes(
  prepMinutesList: readonly number[],
  restaurant: Coordinates,
  user: Coordinates,
  travelMinPerKm = getTravelMinPerKm()
): number {
  const maxPrep = prepMinutesList.length > 0 ? Math.max(...prepMinutesList) : 15;
  return computeEtaMinutes(maxPrep, restaurant, user, travelMinPerKm);
}
