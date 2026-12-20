/**
 * Verified commuter corridors with real WGS84 station coordinates and surface/tunnel flags.
 * Segment bearings are derived mathematically via forwardBearingDeg — never hardcoded.
 */

export interface Waypoint {
  name: string;
  lat: number;
  lon: number;
  minutesFromPrev: number;
  tunnelFromPrev: boolean;
}

export type CorridorGroup =
  | 'France — Île-de-France'
  | 'France — Régions'
  | 'International'
  | 'Imported / Custom';

export interface Corridor {
  id: string;
  city: string;
  group?: CorridorGroup;
  line: string;
  shortLabel: string;
  outboundLabel: string;
  returnLabel: string;
  utcOffsetMin: number;
  ianaTz?: string;
  timezoneLabel: string;
  note: string;
  waypoints: Waypoint[];
}

export const BUILTIN_CORRIDORS: Corridor[] = [
  {
    id: 'paris-m6',
    city: 'Paris',
    group: 'France — Île-de-France',
    line: 'Métro 6',
    shortLabel: 'PAR M6',
    outboundLabel: 'Étoile -> Nation',
    returnLabel: 'Nation -> Étoile',
    utcOffsetMin: 60,
    ianaTz: 'Europe/Paris',
    timezoneLabel: 'CET/CEST',
    note: 'Elevated viaducts at Bir-Hakeim/Passy and Corvisart–Quai de la Gare; straight segments approx.',
    waypoints: [
      { name: 'CDG–Étoile', lat: 48.87441, lon: 2.29551, minutesFromPrev: 0, tunnelFromPrev: true },
      { name: 'Passy', lat: 48.85745, lon: 2.28578, minutesFromPrev: 6, tunnelFromPrev: true },
      { name: 'Bir-Hakeim', lat: 48.85392, lon: 2.28933, minutesFromPrev: 2, tunnelFromPrev: false },
      { name: 'La Motte-Picquet', lat: 48.84914, lon: 2.29809, minutesFromPrev: 3, tunnelFromPrev: false },
      { name: 'Pasteur', lat: 48.84284, lon: 2.31268, minutesFromPrev: 4, tunnelFromPrev: false },
      { name: 'Corvisart', lat: 48.82981, lon: 2.35051, minutesFromPrev: 8, tunnelFromPrev: true },
      { name: 'Chevaleret', lat: 48.83494, lon: 2.36808, minutesFromPrev: 4, tunnelFromPrev: false },
      { name: 'Quai de la Gare', lat: 48.83707, lon: 2.37277, minutesFromPrev: 2, tunnelFromPrev: false },
      { name: 'Nation', lat: 48.84768, lon: 2.39552, minutesFromPrev: 7, tunnelFromPrev: true },
    ],
  },
  {
    id: 'paris-m2',
    city: 'Paris',
    group: 'France — Île-de-France',
    line: 'Métro 2 (viaduc)',
    shortLabel: 'PAR M2',
    outboundLabel: 'Barbès -> Fabien',
    returnLabel: 'Fabien -> Barbès',
    utcOffsetMin: 60,
    ianaTz: 'Europe/Paris',
    timezoneLabel: 'CET/CEST',
    note: 'Elevated aerial viaduct Barbès–Jaurès, descending into tunnel before Colonel Fabien.',
    waypoints: [
      { name: 'Barbès–Rochechouart', lat: 48.8836, lon: 2.3497, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'La Chapelle', lat: 48.8844, lon: 2.3608, minutesFromPrev: 2, tunnelFromPrev: false },
      { name: 'Stalingrad', lat: 48.8842, lon: 2.3667, minutesFromPrev: 2, tunnelFromPrev: false },
      { name: 'Jaurès', lat: 48.8828, lon: 2.3708, minutesFromPrev: 2, tunnelFromPrev: false },
      { name: 'Colonel Fabien', lat: 48.8775, lon: 2.3707, minutesFromPrev: 2, tunnelFromPrev: true },
    ],
  },
  {
    id: 'paris-rera',
    city: 'Paris',
    group: 'France — Île-de-France',
    line: 'RER A',
    shortLabel: 'PAR RA',
    outboundLabel: 'Rueil -> Noisy',
    returnLabel: 'Noisy -> Rueil',
    utcOffsetMin: 60,
    ianaTz: 'Europe/Paris',
    timezoneLabel: 'CET/CEST',
    note: 'Central trunk La Défense–Vincennes underground; surface suburbs West (Rueil) & East (Val de Fontenay–Noisy).',
    waypoints: [
      { name: 'Rueil-Malmaison', lat: 48.8878, lon: 2.1724, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'Nanterre-Préfecture', lat: 48.8956, lon: 2.2231, minutesFromPrev: 6, tunnelFromPrev: false },
      { name: 'La Défense', lat: 48.8919, lon: 2.2385, minutesFromPrev: 3, tunnelFromPrev: true },
      { name: 'Châtelet–Les Halles', lat: 48.8616, lon: 2.3469, minutesFromPrev: 11, tunnelFromPrev: true },
      { name: 'Gare de Lyon', lat: 48.8448, lon: 2.3735, minutesFromPrev: 4, tunnelFromPrev: true },
      { name: 'Vincennes', lat: 48.8474, lon: 2.4335, minutesFromPrev: 6, tunnelFromPrev: true },
      { name: 'Val de Fontenay', lat: 48.8543, lon: 2.4891, minutesFromPrev: 5, tunnelFromPrev: false },
      { name: 'Noisy-le-Grand', lat: 48.8408, lon: 2.5478, minutesFromPrev: 7, tunnelFromPrev: false },
    ],
  },
  {
    id: 'paris-rerb',
    city: 'Paris',
    group: 'France — Île-de-France',
    line: 'RER B',
    shortLabel: 'PAR RB',
    outboundLabel: 'G. Nord -> Massy',
    returnLabel: 'Massy -> G. Nord',
    utcOffsetMin: 60,
    ianaTz: 'Europe/Paris',
    timezoneLabel: 'CET/CEST',
    note: 'Central Paris underground to Cité Universitaire; surface south corridor toward Antony & Massy-Palaiseau.',
    waypoints: [
      { name: 'Gare du Nord', lat: 48.8809, lon: 2.3553, minutesFromPrev: 0, tunnelFromPrev: true },
      { name: 'Châtelet–Les Halles', lat: 48.8616, lon: 2.3469, minutesFromPrev: 4, tunnelFromPrev: true },
      { name: 'Cité Universitaire', lat: 48.82037, lon: 2.33849, minutesFromPrev: 8, tunnelFromPrev: true },
      { name: 'Bourg-la-Reine', lat: 48.7748, lon: 2.3075, minutesFromPrev: 9, tunnelFromPrev: false },
      { name: 'Antony', lat: 48.7549, lon: 2.30099, minutesFromPrev: 4, tunnelFromPrev: false },
      { name: 'Massy-Palaiseau', lat: 48.72502, lon: 2.26064, minutesFromPrev: 8, tunnelFromPrev: false },
    ],
  },
  {
    id: 'clermont-ta',
    city: 'Clermont',
    group: 'France — Régions',
    line: 'Tram A',
    shortLabel: 'CFE TA',
    outboundLabel: 'Vergnes -> Pardieu',
    returnLabel: 'Pardieu -> Vergnes',
    utcOffsetMin: 60,
    ianaTz: 'Europe/Paris',
    timezoneLabel: 'CET/CEST',
    note: 'Surface tram corridor (curved N->SW->SE); sun side flips mid-ride around Jaude.',
    waypoints: [
      { name: 'Les Vergnes', lat: 45.8115, lon: 3.1228, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'Place de Jaude', lat: 45.7768, lon: 3.0813, minutesFromPrev: 21, tunnelFromPrev: false },
      { name: 'La Pardieu Gare', lat: 45.7635, lon: 3.1294, minutesFromPrev: 16, tunnelFromPrev: false },
    ],
  },
  {
    id: 'lyon-t1',
    city: 'Lyon',
    group: 'France — Régions',
    line: 'Tram T1',
    shortLabel: 'LYO T1',
    outboundLabel: 'Debourg -> La Doua',
    returnLabel: 'La Doua -> Debourg',
    utcOffsetMin: 60,
    ianaTz: 'Europe/Paris',
    timezoneLabel: 'CET/CEST',
    note: '100% surface tram linking Gerland, Perrache, Part-Dieu and La Doua campus.',
    waypoints: [
      { name: 'Debourg', lat: 45.7311, lon: 4.8335, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'Perrache', lat: 45.7483, lon: 4.8256, minutesFromPrev: 11, tunnelFromPrev: false },
      { name: 'Part-Dieu', lat: 45.7615, lon: 4.8572, minutesFromPrev: 14, tunnelFromPrev: false },
      { name: 'La Doua', lat: 45.7834, lon: 4.8704, minutesFromPrev: 13, tunnelFromPrev: false },
    ],
  },
  {
    id: 'bordeaux-ta',
    city: 'Bordeaux',
    group: 'France — Régions',
    line: 'Tram A',
    shortLabel: 'BDX TA',
    outboundLabel: 'Mérignac -> Cenon',
    returnLabel: 'Cenon -> Mérignac',
    utcOffsetMin: 60,
    ianaTz: 'Europe/Paris',
    timezoneLabel: 'CET/CEST',
    note: '100% surface tram crossing the Garonne via Pont de Pierre (Porte de Bourgogne <-> Stalingrad).',
    waypoints: [
      { name: 'Mérignac Centre', lat: 44.84139, lon: -0.6469, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'Porte de Bourgogne', lat: 44.8378, lon: -0.567, minutesFromPrev: 24, tunnelFromPrev: false },
      { name: 'Stalingrad', lat: 44.8422, lon: -0.5584, minutesFromPrev: 3, tunnelFromPrev: false },
      { name: 'Cenon Gare', lat: 44.8535, lon: -0.5361, minutesFromPrev: 8, tunnelFromPrev: false },
    ],
  },
  {
    id: 'london-dlr',
    city: 'London',
    group: 'International',
    line: 'DLR',
    shortLabel: 'LDN DLR',
    outboundLabel: 'Tower -> Stratford',
    returnLabel: 'Stratford -> Tower',
    utcOffsetMin: 0,
    ianaTz: 'Europe/London',
    timezoneLabel: 'GMT/BST',
    note: 'Elevated Docklands viaduct; straight station-to-station bearings.',
    waypoints: [
      { name: 'Tower Gateway', lat: 51.51037, lon: -0.07479, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'Westferry', lat: 51.50961, lon: -0.02652, minutesFromPrev: 9, tunnelFromPrev: false },
      { name: 'Poplar', lat: 51.50771, lon: -0.01729, minutesFromPrev: 3, tunnelFromPrev: false },
      { name: 'Stratford', lat: 51.5417, lon: -0.0033, minutesFromPrev: 12, tunnelFromPrev: false },
    ],
  },
  {
    id: 'nyc-7',
    city: 'New York',
    group: 'International',
    line: 'Line 7',
    shortLabel: 'NYC 7',
    outboundLabel: 'Hudson -> Flushing',
    returnLabel: 'Flushing -> Hudson',
    utcOffsetMin: -300,
    ianaTz: 'America/New_York',
    timezoneLabel: 'EST/EDT',
    note: 'Underground under Manhattan & East River, elevated across Queens to Flushing.',
    waypoints: [
      { name: 'Hudson Yards', lat: 40.75584, lon: -74.00196, minutesFromPrev: 0, tunnelFromPrev: true },
      { name: 'Grand Central', lat: 40.75222, lon: -73.9775, minutesFromPrev: 7, tunnelFromPrev: true },
      { name: 'Queensboro Plaza', lat: 40.75065, lon: -73.94034, minutesFromPrev: 9, tunnelFromPrev: true },
      { name: 'Flushing–Main St', lat: 40.75944, lon: -73.83028, minutesFromPrev: 22, tunnelFromPrev: false },
    ],
  },
  {
    id: 'tokyo-yamanote',
    city: 'Tokyo',
    group: 'International',
    line: 'Yamanote',
    shortLabel: 'TYO JY',
    outboundLabel: 'Shibuya -> Tokyo',
    returnLabel: 'Tokyo -> Shibuya',
    utcOffsetMin: 540,
    ianaTz: 'Asia/Tokyo',
    timezoneLabel: 'JST',
    note: 'Surface urban rail loop segment (West -> North -> East).',
    waypoints: [
      { name: 'Shibuya', lat: 35.6585, lon: 139.7013, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'Shinjuku', lat: 35.6896, lon: 139.7004, minutesFromPrev: 7, tunnelFromPrev: false },
      { name: 'Ueno', lat: 35.7134, lon: 139.7767, minutesFromPrev: 18, tunnelFromPrev: false },
      { name: 'Akihabara', lat: 35.6982, lon: 139.7737, minutesFromPrev: 4, tunnelFromPrev: false },
      { name: 'Tokyo', lat: 35.6812, lon: 139.7671, minutesFromPrev: 4, tunnelFromPrev: false },
    ],
  },
];

export function parseStrictFiniteNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : Number.NaN;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return Number.NaN;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : Number.NaN;
  }
  return Number.NaN;
}

function splitQuotedRow(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

export function parseCustomCorridorText(
  name: string,
  shortLabel: string,
  rawLines: string,
  utcOffsetMin = 60,
): { ok: true; corridor: Corridor } | { ok: false; error: string } {
  if (!Number.isFinite(utcOffsetMin) || utcOffsetMin < -720 || utcOffsetMin > 840) {
    return { ok: false, error: 'UTC offset must be between -720 and +840 minutes.' };
  }
  const safeOffset = Math.round(utcOffsetMin);

  if (rawLines.length > 50_000) {
    return { ok: false, error: 'Custom corridor text exceeds 50 KB limit.' };
  }

  const lines = rawLines
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) {
    return { ok: false, error: 'Add at least 2 stations (Name, lat, lon, minutes, surface|tunnel).' };
  }
  if (lines.length > 96) {
    return { ok: false, error: 'Maximum 96 stations supported for manual entry.' };
  }

  const waypoints: Waypoint[] = [];
  for (let i = 0; i < lines.length; i++) {
    const parts = splitQuotedRow(lines[i]);
    if (parts.length < 3) {
      return { ok: false, error: `Line ${i + 1}: expected "Name, lat, lon[, min[, tunnel]]".` };
    }
    const wpName = parts[0].slice(0, 24);
    const lat = parseStrictFiniteNumber(parts[1]);
    const lon = parseStrictFiniteNumber(parts[2]);
    const min = parts.length >= 4 && parts[3] !== '' ? parseStrictFiniteNumber(parts[3]) : i === 0 ? 0 : 4;
    const tag = (parts[4] ?? 'surface').toLowerCase();
    const isTunnel = tag === 'tunnel' || tag === 'true' || tag === 'u' || tag === 'underground' || tag === '1';
    const isSurface = tag === '' || tag === 'surface' || tag === 'false' || tag === 'ground' || tag === '0';

    if (!wpName) return { ok: false, error: `Line ${i + 1}: empty station name.` };
    if (!Number.isFinite(lat) || lat < -89.9 || lat > 89.9) {
      return { ok: false, error: `Line ${i + 1}: invalid latitude (${parts[1]}).` };
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      return { ok: false, error: `Line ${i + 1}: invalid longitude (${parts[2]}).` };
    }
    if (!Number.isFinite(min) || min < 0 || min > 240) {
      return { ok: false, error: `Line ${i + 1}: invalid duration (${parts[3]}).` };
    }
    if (!isTunnel && !isSurface) {
      return { ok: false, error: `Line ${i + 1}: unknown surface/tunnel flag (${parts[4]}).` };
    }
    waypoints.push({
      name: wpName,
      lat,
      lon,
      minutesFromPrev: i === 0 ? 0 : min,
      tunnelFromPrev: i === 0 ? false : isTunnel,
    });
  }

  const first = waypoints[0].name;
  const last = waypoints[waypoints.length - 1].name;
  const cleanShort = (shortLabel.trim() || name.trim().slice(0, 10) || 'CUSTOM').slice(0, 10).toUpperCase();
  const slug = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    ok: true,
    corridor: {
      id: slug,
      city: 'Custom',
      line: name.trim().slice(0, 22) || cleanShort,
      shortLabel: cleanShort,
      outboundLabel: `${first} -> ${last}`,
      returnLabel: `${last} -> ${first}`,
      utcOffsetMin: safeOffset,
      timezoneLabel: formatUtcOffset(safeOffset),
      note: 'User-authored offline corridor saved in localStorage.',
      waypoints,
    },
  };
}

export function formatUtcOffset(offsetMin: number): string {
  if (!Number.isFinite(offsetMin)) return 'UTC+0';
  const clamped = Math.max(-720, Math.min(840, Math.round(offsetMin)));
  const sign = clamped >= 0 ? '+' : '-';
  const abs = Math.abs(clamped);
  const hh = Math.floor(abs / 60);
  const mm = abs % 60;
  return mm === 0 ? `UTC${sign}${hh}` : `UTC${sign}${hh}:${String(mm).padStart(2, '0')}`;
}
