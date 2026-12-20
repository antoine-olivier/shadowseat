/**
 * Lightweight zero-dependency EN/FR dictionary for ShadowSeat companion UI.
 * Glasses HUD keeps compact universal English tokens (LEFT/RIGHT/SHADE/SUN/FWD/REV)
 * to guarantee zero pixel overflow on fixed-width 576x288 optical containers.
 */

import type { CorridorAnalysis, PreferenceMode, SeatFacing } from './exposure';
import type { HudStyleId } from './renderG2';

export type Lang = 'en' | 'fr';

export const STATIC_STRINGS = {
  en: {
    pageTitle: 'ShadowSeat — Shade-Side Transit Utility for G2',
    subtitle: 'Offline solar-geometry seat picker · 576×288 monochrome green',
    hostBrowser: 'Browser Preview',
    hostConnected: 'Even Hub Host',
    hostExitReq: 'Exit requested',
    hostExitSim: 'Exited (sim)',
    offlineBadge: '0 API · 0 GPS',
    hudTitle: 'G2 Waveguide Output',
    hwFlipTag: 'R1 · id 2',
    hwFlipLabel: 'Flip Direction',
    hwModeTag: 'Right Temple · id 1',
    hwModeLabel: 'Shade / Sun',
    hwFacingTag: 'Left Temple · id 3',
    hwFacingLabel: 'Seat Facing',
    hwPrevTag: 'R1 Swipe ↑',
    hwPrevLabel: 'Prev Line',
    hwNextTag: 'R1 Swipe ↓',
    hwNextLabel: 'Next Line',
    hwExitTag: 'Root 2× Tap',
    hwExitLabel: 'System Exit',
    geomTitle: 'Corridor Geometry & Sun Bearing',
    compTitle: 'Companion Controls',
    corridorLabel: 'Corridor',
    dateLabel: 'Date',
    timeLabel: 'Departure Time',
    nowBtn: 'Now',
    presetSolstice: 'Solstice 08:30',
    presetOct: 'Oct Flip 08:30',
    presetWinter: 'Winter 12:30',
    presetEvening: 'Evening 18:15',
    altLabel: 'Sun Alt',
    azLabel: 'Sun Az',
    leftSunLabel: 'Left Sun',
    rightSunLabel: 'Right Sun',
    leftSunRevLabel: 'Left Sun (REV)',
    rightSunRevLabel: 'Right Sun (REV)',
    physicsNote:
      'Verdict weights exposure by sun elevation & perpendicular window angle (broadside glare beats glancing rear sun).',
    seasonTitle: 'Seasonal Flip Calendar',
    legendL: 'Sit L',
    legendR: 'Sit R',
    legendN: 'Night',
    legendE: 'Either/Tunnel',
    segTitle: 'Segment Breakdown',
    segMeta: 'Straight bearings',
    importSummary: 'Import GPX / GeoJSON / GTFS or Add Corridor',
    importTitle: '1-Click Offline File Import',
    importFormats: 'Supports .gpx, .geojson, GTFS shapes.txt & stops.txt (auto-simplified ≤ 48 pts).',
    chooseFile: 'Choose File',
    sampleGpx: 'Load Sample GPX',
    exportGpx: 'Export Current GPX',
    customNameLabel: 'Line Name',
    customShortLabel: 'Short Tag',
    customOffsetLabel: 'UTC Offset (minutes, e.g. 0 UTC, 60 CET)',
    customLinesLabel: 'Stations (Name, lat, lon, min, surface|tunnel)',
    saveCorridor: 'Save Corridor',
    clearCustom: 'Clear Custom',
    exitTitle: 'System Exit Confirmation',
    exitBody: 'Root double-tap invokes bridge.shutDownPageContainer(1) as required by Even Hub Publication Review.',
    exitStay: 'Stay in ShadowSeat',
    exitConfirm: 'Confirm Exit (simulated)',
  },
  fr: {
    pageTitle: 'ShadowSeat — Place à l’ombre pour lunettes G2',
    subtitle: 'Calcul solaire hors-ligne · 576×288 vert monochrome',
    hostBrowser: 'Aperçu navigateur',
    hostConnected: 'Hôte Even Hub',
    hostExitReq: 'Sortie demandée',
    hostExitSim: 'Fermé (simu)',
    offlineBadge: '0 API · 0 GPS',
    hudTitle: 'Rendu lunettes G2',
    hwFlipTag: 'R1 · id 2',
    hwFlipLabel: 'Inverser le sens',
    hwModeTag: 'Branche droite · id 1',
    hwModeLabel: 'Ombre / Soleil',
    hwFacingTag: 'Branche gauche · id 3',
    hwFacingLabel: 'Sens du siège',
    hwPrevTag: 'R1 Glisser ↑',
    hwPrevLabel: 'Ligne préc.',
    hwNextTag: 'R1 Glisser ↓',
    hwNextLabel: 'Ligne suiv.',
    hwExitTag: 'Double-tap racine',
    hwExitLabel: 'Quitter l’app',
    geomTitle: 'Tracé de la ligne & azimut solaire',
    compTitle: 'Réglages compagnon',
    corridorLabel: 'Ligne',
    dateLabel: 'Date',
    timeLabel: 'Heure de départ',
    nowBtn: 'Maintenant',
    presetSolstice: 'Solstice 08:30',
    presetOct: 'Bascule oct. 08:30',
    presetWinter: 'Hiver 12:30',
    presetEvening: 'Soir 18:15',
    altLabel: 'Hauteur',
    azLabel: 'Azimut',
    leftSunLabel: 'Soleil gauche',
    rightSunLabel: 'Soleil droite',
    leftSunRevLabel: 'Soleil gauche (DOS)',
    rightSunRevLabel: 'Soleil droite (DOS)',
    physicsNote:
      'Le choix pondère la hauteur du soleil et l’angle face aux vitres (un soleil de côté éblouit plus qu’un soleil rasant).',
    seasonTitle: 'Calendrier des bascules',
    legendL: 'Gauche',
    legendR: 'Droite',
    legendN: 'Nuit',
    legendE: 'Indiff./Tunnel',
    segTitle: 'Détail des tronçons',
    segMeta: 'Caps rectilignes',
    importSummary: 'Importer GPX / GeoJSON / GTFS ou ajouter une ligne',
    importTitle: 'Import hors-ligne en 1 clic',
    importFormats: 'Accepte .gpx, .geojson, GTFS shapes.txt & stops.txt (simplifié ≤ 48 pts).',
    chooseFile: 'Choisir un fichier',
    sampleGpx: 'Charger exemple GPX',
    exportGpx: 'Exporter le GPX',
    customNameLabel: 'Nom de ligne',
    customShortLabel: 'Sigle court',
    customOffsetLabel: 'Décalage UTC (min, ex. 0 UTC, 60 CET)',
    customLinesLabel: 'Arrêts (Nom, lat, lon, min, surface|tunnel)',
    saveCorridor: 'Enregistrer',
    clearCustom: 'Effacer ajouts',
    exitTitle: 'Confirmation de sortie',
    exitBody: 'Le double-tap racine appelle bridge.shutDownPageContainer(1), requis par la revue Even Hub.',
    exitStay: 'Rester sur ShadowSeat',
    exitConfirm: 'Confirmer (simulé)',
  },
} as const;

export type I18nKey = keyof typeof STATIC_STRINGS.en;

export const FACE_DESCS_FR: Record<HudStyleId, string> = {
  eclipse: 'Anneau solaire brisé en 1 tuile · envoi BLE atomique (75 % de verre libre)',
  sbb: 'Plaque ferroviaire L/R découpée · double rail d’éblouissement (1 tuile sur bascule)',
  aisle: 'Allée centrale libre de 288 px · chevrons latéraux anti-éblouissement',
  carved: 'Vue intérieure assise · ombre transparente et soleil tramé Bayer 4×4',
};

export function normalizeLang(raw: string | null | undefined): Lang {
  return raw === 'fr' ? 'fr' : 'en';
}

export function formatVerdict(
  lang: Lang,
  analysis: CorridorAnalysis,
  mode: PreferenceMode,
  facing: SeatFacing,
  city: string,
  line: string,
  dirLabel: string,
  hhmm: string,
  tzTag: string,
): string {
  if (lang === 'fr') {
    if (analysis.seatRecommendation === 'NIGHT') {
      return `NUIT (${hhmm} ${tzTag}) — ${city} ${line} (${dirLabel}). Place indifférente.`;
    }
    if (analysis.seatRecommendation === 'TUNNEL') {
      return `100 % TUNNEL (${analysis.totalMin} min) — ${city} ${line} (${dirLabel}). Place indifférente.`;
    }
    const side =
      analysis.seatRecommendation === 'LEFT'
        ? 'GAUCHE'
        : analysis.seatRecommendation === 'RIGHT'
          ? 'DROITE'
          : 'INDIFFÉRENT';
    const modeFr = mode === 'sun' ? 'SOLEIL' : 'OMBRE';
    const facingFr = facing === 'backward' ? 'dos à la marche' : 'face à la marche';
    return `Place : ${side} pour ${modeFr} (${facingFr}) — ${city} ${line}, ${dirLabel}, ${hhmm} ${tzTag}.`;
  }
  if (analysis.seatRecommendation === 'NIGHT') {
    return `NIGHT (${tzTag} ${hhmm}) — ${city} ${line} (${dirLabel}). Sit anywhere.`;
  }
  if (analysis.seatRecommendation === 'TUNNEL') {
    return `100% TUNNEL (${analysis.totalMin} min) — ${city} ${line} (${dirLabel}). Sit anywhere.`;
  }
  return `Sit ${analysis.seatRecommendation} for ${mode.toUpperCase()} (${facing === 'backward' ? 'backward-facing' : 'forward-facing'}) — ${city} ${line}, ${dirLabel}, ${hhmm} ${tzTag}.`;
}

export function formatSeasonVerdict(lang: Lang, flipMonths: number, hasDecisive: boolean): string {
  if (lang === 'fr') {
    if (flipMonths > 0) return `${flipMonths} bascule(s) saisonnière(s) (le 15)`;
    return hasDecisive ? 'Pas de bascule G/D à cette heure (le 15)' : 'Neutre ou nuit (le 15)';
  }
  if (flipMonths > 0) return `${flipMonths} seasonal flip(s) (15th)`;
  return hasDecisive ? 'No L/R flip this hour (15th)' : 'All neutral/night (15th)';
}

export function formatSegmentSide(lang: Lang, hitSide: string, tunnel: boolean, sideAngle: number): string {
  if (tunnel) return 'TUNNEL';
  if (lang === 'fr') {
    if (hitSide === 'left') return `SOL. G (${sideAngle}°)`;
    if (hitSide === 'right') return `SOL. D (${sideAngle}°)`;
    if (hitSide === 'night') return 'NUIT';
    return hitSide.toUpperCase();
  }
  if (hitSide === 'left') return `SUN L (${sideAngle}°)`;
  if (hitSide === 'right') return `SUN R (${sideAngle}°)`;
  return hitSide.toUpperCase();
}
