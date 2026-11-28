// Local tangent-plane projection shared by the import tools and the game.
// Equirectangular around a fixed origin: accurate to well under a metre over a 20 km play area.
// 1 unit = 1 metre. +X = east, -Z = north (so the three.js camera's default forward, -Z, is north).

export interface LatLon { lat: number; lon: number }
export interface Origin { lat: number; lon: number }

const R = 6378137; // WGS84 equatorial radius (m)
const DEG = Math.PI / 180;

/** Metres per degree of latitude/longitude at a given latitude (WGS84 ellipsoid series). */
export function metresPerDegree(lat: number): { mLat: number; mLon: number } {
  const p = lat * DEG;
  const mLat = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p) - 0.0023 * Math.cos(6 * p);
  const mLon = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p);
  return { mLat, mLon };
}

export function project(origin: Origin, lat: number, lon: number): { x: number; z: number } {
  const { mLat, mLon } = metresPerDegree(origin.lat);
  return { x: (lon - origin.lon) * mLon, z: -(lat - origin.lat) * mLat };
}

export function unproject(origin: Origin, x: number, z: number): LatLon {
  const { mLat, mLon } = metresPerDegree(origin.lat);
  return { lat: origin.lat - z / mLat, lon: origin.lon + x / mLon };
}

export const EARTH_RADIUS = R;
