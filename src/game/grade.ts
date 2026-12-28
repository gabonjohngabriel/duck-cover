import type { RunSnapshot } from './state';

export type DrillGradeLetter = 'S' | 'A' | 'B' | 'C' | 'BAGSAK!';

export interface DrillGradeResult {
  letter: DrillGradeLetter;
  headline: string;
  verdict: string;
  captionText: string;
  stats: RunSnapshot;
}

interface GradeCopy {
  headline: string;
  verdict: string;
}

const GRADE_COPY: Record<DrillGradeLetter, GradeCopy> = {
  S: {
    headline: 'CERTIFIED DRILL MARSHAL!',
    verdict: 'Zero bonks, full sprint—maski safety officer napapalakpak!',
  },
  A: {
    headline: 'LIGTAS AT ON-TIME PA!',
    verdict: 'Konting alog lang sa hallway, pero nakalabas nang buo ang baon!',
  },
  B: {
    headline: 'NAKATAKAS SA FOOD COURT!',
    verdict: 'Nakaligtas pero nakipag-agawan ng monobloc sa gitna ng aftershock!',
  },
  C: {
    headline: 'PASADO SA BARANGAY DRILL!',
    verdict: 'Medyo na-late sa hagdan at nabagsakan ng ceiling tile, bawi next shift!',
  },
  'BAGSAK!': {
    headline: 'ULITIN ANG EARTHQUAKE DRILL!',
    verdict: 'Nakalimutan mag-Duck, Cover, and Hold—nadapa pa sa wet floor!',
  },
};

function determineGradeLetter(snapshot: RunSnapshot): DrillGradeLetter {
  if (snapshot.quitEarly || snapshot.bonks >= 6 || snapshot.elapsedSec >= 150) {
    return 'BAGSAK!';
  }
  if (snapshot.elapsedSec <= 75 && snapshot.bonks === 0) {
    return 'S';
  }
  if (snapshot.elapsedSec <= 95 && snapshot.bonks <= 2) {
    return 'A';
  }
  if (snapshot.elapsedSec <= 120 && snapshot.bonks <= 4) {
    return 'B';
  }
  return 'C';
}

function getBagsakVerdict(snapshot: RunSnapshot): string {
  if (snapshot.quitEarly) {
    return 'Nag-AWOL sa gitna ng drill—balik sa BPO orientation bukas!';
  }
  if (snapshot.bonks >= 6) {
    return 'Ginawang bowling pin ng lumilipad na monobloc at ceiling tiles!';
  }
  return 'Naabutan ng uwian bago makaabot sa rooftop skybridge!';
}

/**
 * Computes the Official Drill Grade letter and Taglish share-card copy from a run snapshot.
 */
export function computeDrillGrade(snapshot: RunSnapshot): DrillGradeResult {
  const letter = determineGradeLetter(snapshot);
  const copy = GRADE_COPY[letter];
  const verdict = letter === 'BAGSAK!' ? getBagsakVerdict(snapshot) : copy.verdict;
  const formattedTime = snapshot.elapsedSec.toFixed(1);

  const captionText =
    `Official Drill Grade: ${letter} | ${formattedTime}s | ${snapshot.bonks} bonks` +
    ` — ${copy.headline} #DuckCoverAndParkour`;

  return {
    letter,
    headline: copy.headline,
    verdict,
    captionText,
    stats: { ...snapshot },
  };
}
