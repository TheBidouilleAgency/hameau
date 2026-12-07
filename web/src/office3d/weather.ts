// The real weather where you are, for the office's sky: Open-Meteo (free, no key, CORS open).
// Opt-in: the browser's location is asked once, rounded to ~1 km and kept in localStorage;
// only those rounded coordinates leave the machine, to api.open-meteo.com.
// `?weather=rain|snow|storm|fog|cloudy|clear` forces a weather (no request).

import { setSunTimes, type Weather } from "./world.ts";
import { askAppLocation, inDesktopApp } from "../desktopApp.ts";

const GEO_KEY = "hameau:geo";

export interface Geo {
  lat: number;
  lon: number;
}

export function savedGeo(): Geo | null {
  try {
    const g = JSON.parse(localStorage.getItem(GEO_KEY) ?? "null") as Geo | null;
    return g && Number.isFinite(g.lat) && Number.isFinite(g.lon) ? g : null;
  } catch {
    return null;
  }
}

export function forgetGeo() {
  localStorage.removeItem(GEO_KEY);
  setSunTimes(null);
}

/** 0.01° (~1 km): the only precision that is kept or sent. */
export const round = (v: number) => Math.round(v * 100) / 100;

/** Why there is no position: refused (by the person or the system), or none to be had now. */
export class GeoError extends Error {
  readonly reason: "denied" | "unavailable";
  constructor(reason: "denied" | "unavailable") {
    super(`location ${reason}`);
    this.reason = reason;
  }
}

/** Asks the browser where we are (a permission prompt the first time). Rejects with a `GeoError`. */
export function askGeo(): Promise<Geo> {
  // In the desktop app the web view has no geolocation: the app asks macOS (CoreLocation).
  if (inDesktopApp())
    return askAppLocation().then((l) => {
      if (typeof l === "string") throw new GeoError(l);
      // rounded by the app already; again here, whatever app answered
      const g = { lat: round(l.lat), lon: round(l.lon) };
      localStorage.setItem(GEO_KEY, JSON.stringify(g));
      return g;
    });
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new GeoError("unavailable"));
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const g = { lat: round(p.coords.latitude), lon: round(p.coords.longitude) };
        localStorage.setItem(GEO_KEY, JSON.stringify(g));
        resolve(g);
      },
      (e) => reject(new GeoError(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable")),
      { maximumAge: 6 * 3600_000, timeout: 15_000 },
    );
  });
}

/** WMO weather codes -> what the office shows. */
function fromCode(code: number, cloud: number): Pick<Weather, "kind" | "label"> {
  if (code >= 95) return { kind: "storm", label: "orage" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { kind: "snow", label: "neige" };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { kind: "rain", label: code <= 57 ? "bruine" : "pluie" };
  if (code === 45 || code === 48) return { kind: "fog", label: "brouillard" };
  if (code === 3 || cloud > 70) return { kind: "cloudy", label: "couvert" };
  if (code === 2 || cloud > 35) return { kind: "cloudy", label: "nuageux" };
  return { kind: "clear", label: code === 1 ? "peu nuageux" : "dégagé" };
}

const hours = (iso: string) => {
  const t = iso.split("T")[1] ?? "0:0";
  const [h = 0, m = 0] = t.split(":").map(Number);
  return h + m / 60;
};

export async function fetchWeather(g: Geo): Promise<Weather> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${g.lat}&longitude=${g.lon}` +
    "&current=weather_code,cloud_cover,temperature_2m&daily=sunrise,sunset&timezone=auto&forecast_days=1";
  const res = await fetch(url);
  if (!res.ok) throw new Error(`météo : ${res.status}`);
  const data = (await res.json()) as {
    current?: { weather_code?: number; cloud_cover?: number; temperature_2m?: number };
    daily?: { sunrise?: string[]; sunset?: string[] };
  };
  const rise = data.daily?.sunrise?.[0];
  const set = data.daily?.sunset?.[0];
  if (rise && set) setSunTimes({ rise: hours(rise), set: hours(set) });
  const cloud = data.current?.cloud_cover ?? 30;
  return { ...fromCode(data.current?.weather_code ?? 0, cloud), cloud: cloud / 100, temp: data.current?.temperature_2m ?? null, real: true };
}

/** A weather forced from the URL, for demos and tests. */
export function forcedWeather(): Weather | null {
  const k = new URLSearchParams(location.search).get("weather");
  if (!k) return null;
  const table: Record<string, Weather> = {
    clear: { kind: "clear", cloud: 0.05, temp: 21, label: "dégagé", real: true },
    cloudy: { kind: "cloudy", cloud: 0.85, temp: 14, label: "couvert", real: true },
    rain: { kind: "rain", cloud: 0.95, temp: 11, label: "pluie", real: true },
    storm: { kind: "storm", cloud: 1, temp: 17, label: "orage", real: true },
    snow: { kind: "snow", cloud: 0.9, temp: -2, label: "neige", real: true },
    fog: { kind: "fog", cloud: 0.7, temp: 6, label: "brouillard", real: true },
  };
  return table[k] ?? null;
}
