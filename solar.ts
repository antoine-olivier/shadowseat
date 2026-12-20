/**
 * Zero-dependency NOAA / Meeus solar position engine.
 * Works identically in Node.js, desktop browsers, and Even Hub WebView (100% offline).
 *
 * Conventions:
 * - azimuthDeg: clockwise from True North (0 = N, 90 = E, 180 = S, 270 = W), in [0, 360).
 * - altitudeDeg: apparent solar elevation above the horizon in [-90, 90], with standard
 *   atmospheric refraction correction applied near/above horizon.
 */

export interface SolarPosition {
  altitudeDeg: number;
  azimuthDeg: number;
  declinationDeg: number;
  equationOfTimeMin: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function mod360(angle: number): number {
  const m = angle % 360;
  return m < 0 ? m + 360 : m;
}

/** Signed angle difference in (-180, 180]. */
export function normalizeSigned180(angle: number): number {
  let a = mod360(angle);
  if (a > 180) a -= 360;
  return a;
}

/** Julian Day from UTC epoch milliseconds. */
export function julianDayFromDate(date: Date): number {
  return date.getTime() / 86_400_000 + 2_440_587.5;
}

/**
 * Compute solar altitude and clockwise-from-North azimuth for a given UTC Date and WGS84 lat/lon.
 * Accuracy: typically < 0.05 deg between years 1950 and 2050 vs NOAA solar calculator.
 */
export function getSolarPosition(date: Date, latDeg: number, lonDeg: number): SolarPosition {
  const jd = julianDayFromDate(date);
  const jc = (jd - 2_451_545.0) / 36_525.0;

  const geomMeanLongSun = mod360(280.46646 + jc * (36_000.76983 + jc * 0.0003032));
  const geomMeanAnomSun = 357.52911 + jc * (35_999.05029 - 0.0001537 * jc);
  const anomRad = geomMeanAnomSun * DEG_TO_RAD;

  const eccentEarthOrbit = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);

  const sunEqCtr =
    Math.sin(anomRad) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(2 * anomRad) * (0.019993 - 0.000101 * jc) +
    Math.sin(3 * anomRad) * 0.000289;

  const sunTrueLong = geomMeanLongSun + sunEqCtr;
  const omega = 125.04 - 1_934.136 * jc;
  const sunAppLong = sunTrueLong - 0.00569 - 0.00478 * Math.sin(omega * DEG_TO_RAD);

  const meanObliqEcliptic =
    23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
  const obliqCorr = meanObliqEcliptic + 0.00256 * Math.cos(omega * DEG_TO_RAD);

  const sinDecl = Math.sin(obliqCorr * DEG_TO_RAD) * Math.sin(sunAppLong * DEG_TO_RAD);
  const declinationDeg = Math.asin(Math.max(-1, Math.min(1, sinDecl))) * RAD_TO_DEG;

  const varY = Math.pow(Math.tan((obliqCorr / 2) * DEG_TO_RAD), 2);
  const l0Rad = geomMeanLongSun * DEG_TO_RAD;
  const equationOfTimeMin =
    4 *
    RAD_TO_DEG *
    (varY * Math.sin(2 * l0Rad) -
      2 * eccentEarthOrbit * Math.sin(anomRad) +
      4 * eccentEarthOrbit * varY * Math.sin(anomRad) * Math.cos(2 * l0Rad) -
      0.5 * varY * varY * Math.sin(4 * l0Rad) -
      1.25 * eccentEarthOrbit * eccentEarthOrbit * Math.sin(2 * anomRad));

  const utcMinutes =
    date.getUTCHours() * 60 +
    date.getUTCMinutes() +
    date.getUTCSeconds() / 60 +
    date.getUTCMilliseconds() / 60_000;
  const trueSolarTimeMin = (utcMinutes + equationOfTimeMin + 4 * lonDeg + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 < 0 ? trueSolarTimeMin / 4 + 180 : trueSolarTimeMin / 4 - 180;

  const latRad = latDeg * DEG_TO_RAD;
  const declRad = declinationDeg * DEG_TO_RAD;
  const haRad = hourAngleDeg * DEG_TO_RAD;

  const cosZenith = Math.max(
    -1,
    Math.min(1, Math.sin(latRad) * Math.sin(declRad) + Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad)),
  );
  const zenithRad = Math.acos(cosZenith);
  const solarElevationRaw = 90 - zenithRad * RAD_TO_DEG;

  let refractionDeg = 0;
  if (solarElevationRaw > 85) {
    refractionDeg = 0;
  } else if (solarElevationRaw > 5) {
    const t = Math.tan(solarElevationRaw * DEG_TO_RAD);
    refractionDeg = (58.1 / t - 0.07 / Math.pow(t, 3) + 0.000086 / Math.pow(t, 5)) / 3600;
  } else if (solarElevationRaw > -0.575) {
    refractionDeg =
      (1735 +
        solarElevationRaw *
          (-518.2 +
            solarElevationRaw * (103.4 + solarElevationRaw * (-12.79 + solarElevationRaw * 0.711)))) /
      3600;
  } else {
    refractionDeg = -20.772 / Math.tan(solarElevationRaw * DEG_TO_RAD) / 3600;
  }

  const altitudeDeg = solarElevationRaw + Math.max(-0.5, Math.min(2.0, refractionDeg));

  const sinZenith = Math.sin(zenithRad);
  let azimuthDeg = 180;
  // Horizontal East/North vector azimuth avoids dividing by cos(lat) near the geographic poles.
  const east = -Math.cos(declRad) * Math.sin(haRad);
  const north = Math.cos(latRad) * Math.sin(declRad) - Math.sin(latRad) * Math.cos(declRad) * Math.cos(haRad);
  if (sinZenith > 1e-6 && Math.hypot(east, north) > 1e-12) {
    azimuthDeg = mod360(Math.atan2(east, north) * RAD_TO_DEG);
  } else if (latDeg < declinationDeg) {
    azimuthDeg = 0;
  }

  return {
    altitudeDeg,
    azimuthDeg,
    declinationDeg,
    equationOfTimeMin,
  };
}

/** Forward spherical bearing (degrees clockwise from True North) from (lat1, lon1) to (lat2, lon2). */
export function forwardBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dLambda = (lon2 - lon1) * DEG_TO_RAD;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return mod360(Math.atan2(y, x) * RAD_TO_DEG);
}

/** Great-circle Haversine distance in kilometers. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
