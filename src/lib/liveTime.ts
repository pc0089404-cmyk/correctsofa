import { MatchItem } from '../types';

export interface LiveHalfInfo {
  isLive: boolean;
  isHalfTime: boolean;
  halfNumber: 1 | 2 | 0;
  halfLabel: string;
  halfShort: string;
  minutesElapsed: number | null;
  minutesLeftInHalf: number | null;
  minutesLeftInMatch: number | null;
  minutesLeftLabel: string;
  compactTimeLabel: string;
  compactSubLabel: string;
}

function parseElapsedMinutes(match: MatchItem): number | null {
  const candidates = [match.displayClock, match.shortDetail, match.statusDetail];
  for (const raw of candidates) {
    if (!raw) continue;
    // Match 45'+2 or 90+4' or 34' or 67
    const m = String(raw).match(/(\d{1,3})\s*(?:'|\+)?/);
    if (m) {
      const val = Number.parseInt(m[1], 10);
      if (Number.isFinite(val) && val >= 0 && val <= 135) {
        return val;
      }
    }
  }
  return null;
}

export function getLiveHalfInfo(match: MatchItem): LiveHalfInfo {
  const isLive = match.state === 'in';
  const combinedText = `${match.shortDetail || ''} ${match.statusDetail || ''} ${match.statusName || ''} ${match.displayClock || ''}`.toUpperCase();
  const isHalfTime =
    isLive &&
    (/\bHT\b/.test(combinedText) ||
      /HALF[\s-]?TIME/.test(combinedText) ||
      /HALFTIME/.test(combinedText));

  if (!isLive) {
    return {
      isLive: false,
      isHalfTime: false,
      halfNumber: 0,
      halfLabel: '',
      halfShort: '',
      minutesElapsed: null,
      minutesLeftInHalf: null,
      minutesLeftInMatch: null,
      minutesLeftLabel: '',
      compactTimeLabel: '',
      compactSubLabel: '',
    };
  }

  if (isHalfTime) {
    return {
      isLive: true,
      isHalfTime: true,
      halfNumber: 1,
      halfLabel: 'Half-Time',
      halfShort: 'HT',
      minutesElapsed: 45,
      minutesLeftInHalf: 0,
      minutesLeftInMatch: 45,
      minutesLeftLabel: '45m left (2H next)',
      compactTimeLabel: 'HT',
      compactSubLabel: '45m left',
    };
  }

  const minutesElapsed = parseElapsedMinutes(match);
  const explicitSecondHalf = /\b(2H|2ND\s*HALF|SECOND\s*HALF)\b/.test(combinedText);
  const explicitFirstHalf = /\b(1H|1ST\s*HALF|FIRST\s*HALF)\b/.test(combinedText);

  let halfNumber: 1 | 2 | 0 = 0;
  if (explicitSecondHalf || match.period >= 2) {
    halfNumber = 2;
  } else if (explicitFirstHalf || match.period === 1) {
    halfNumber = 1;
  } else if (minutesElapsed !== null) {
    halfNumber = minutesElapsed > 45 ? 2 : 1;
  } else {
    halfNumber = 1;
  }

  // Handle ESPN clock format where 2H shows total match minutes (e.g. 67') vs period minutes (e.g. 22')
  let normalizedTotalMin = minutesElapsed;
  if (halfNumber === 2 && minutesElapsed !== null && minutesElapsed < 45 && !/\+/.test(match.displayClock || '')) {
    // Only treat < 45 in period 2 as elapsed-in-2H if displayClock does not exceed 45
    // (ESPN soccer typically sends 46'-90'+; FIFA/some feeds send 2H 22')
    if (explicitSecondHalf) {
      normalizedTotalMin = 45 + minutesElapsed;
    }
  }

  const clockDisplay = match.displayClock
    ? match.displayClock
    : normalizedTotalMin !== null
      ? `${normalizedTotalMin}'`
      : 'LIVE';

  if (halfNumber === 1) {
    const min = normalizedTotalMin ?? 0;
    const leftInHalf = normalizedTotalMin !== null ? Math.max(0, 45 - min) : null;
    const leftInMatch = normalizedTotalMin !== null ? Math.max(0, 90 - min) : null;
    const inStoppage = normalizedTotalMin !== null && min > 45;

    const minutesLeftLabel =
      normalizedTotalMin === null
        ? '1st Half In-Play'
        : inStoppage
          ? '1H Stoppage Time'
          : `${leftInHalf}m left in 1H`;

    const compactSubLabel =
      normalizedTotalMin === null
        ? '1st Half'
        : inStoppage
          ? '1H +time'
          : `1H · ${leftInHalf}m left`;

    return {
      isLive: true,
      isHalfTime: false,
      halfNumber: 1,
      halfLabel: '1st Half',
      halfShort: '1H',
      minutesElapsed: normalizedTotalMin,
      minutesLeftInHalf: leftInHalf,
      minutesLeftInMatch: leftInMatch,
      minutesLeftLabel,
      compactTimeLabel: clockDisplay,
      compactSubLabel,
    };
  }

  // 2nd Half (or Extra Time)
  const min = normalizedTotalMin ?? 46;
  const leftInMatch = normalizedTotalMin !== null ? Math.max(0, 90 - min) : null;
  const inStoppage = normalizedTotalMin !== null && min > 90;

  const minutesLeftLabel =
    normalizedTotalMin === null
      ? '2nd Half In-Play'
      : inStoppage
        ? '2H Stoppage (+90)'
        : `${leftInMatch}m left`;

  const compactSubLabel =
    normalizedTotalMin === null
      ? '2nd Half'
      : inStoppage
        ? '2H +time'
        : `2H · ${leftInMatch}m left`;

  return {
    isLive: true,
    isHalfTime: false,
    halfNumber: 2,
    halfLabel: '2nd Half',
    halfShort: '2H',
    minutesElapsed: normalizedTotalMin,
    minutesLeftInHalf: leftInMatch,
    minutesLeftInMatch: leftInMatch,
    minutesLeftLabel,
    compactTimeLabel: clockDisplay,
    compactSubLabel,
  };
}
