/**
 * Metadata for the posters the landing rebuild shows. Kept apart from
 * `showcase.ts` so the retained earlier landing's data does not ship with it.
 * Provenance is recorded in docs/LANDING-PAGE.md.
 */
export const posters = {
  coffee: {
    category: 'Coffee meetups',
    alt: 'The Slow Morning: a silver spoon holding a sip of espresso beneath round brown lettering on yellow.',
  },
  'f1-watch-night': {
    category: 'Watch parties',
    alt: 'F1 Watch Night: a halftone remote control in a popcorn bag under a checkered flag, on yellow.',
  },
  'hackathon-sunday': {
    category: 'Hackathons',
    alt: 'Hackathon: pixel lettering in a lilac browser window on sky blue, with a pixel cursor.',
  },
  'club-fair': {
    category: 'Club fairs',
    alt: 'Student Club Fair: red, blue and green arrows rushing toward heavy black lettering on white.',
  },
  'welcome-back': {
    category: 'Welcome back events',
    alt: 'Welcome Back Night: two students high-five through tall white serif lettering on red.',
  },
  'watch-party': {
    category: 'Watch parties',
    alt: 'Championship Watch Party: a television becomes a trophy cup, its screen holding the title, on magenta.',
  },
  esports: {
    category: 'Tournaments',
    alt: 'Northgate Esports Tournament: a violet controller flies through a black typographic vortex on lime green.',
  },
  conference: {
    category: 'Conferences',
    alt: 'Product Summit 2026: blue letterforms form ascending steps with orange tops on lilac.',
  },
  gala: {
    category: 'Galas & fundraisers',
    alt: 'Open Doors Fundraising Gala: aubergine letters become open doorways casting warm light across coral.',
  },
  'game-night': {
    category: 'Game nights',
    alt: 'Your Move: a cream knight, a pawn, a black rook and a cobalt die on a lime checkerboard beside heavy black lettering.',
  },
  'charity-run': {
    category: 'Charity runs',
    alt: 'City Charity 5K: a pink running shoe whose loose pale lace loops around raspberry lettering on light pink.',
  },
  'speaker-series': {
    category: 'Talks & panels',
    alt: 'Future of Work Speaker Series: a staircase climbs out of an open black briefcase beside cream lettering on red.',
  },
} as const;

export type PosterId = keyof typeof posters;
