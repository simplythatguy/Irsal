export const artworks = {
  'open-mic': {
    title: 'Find Your Voice',
    category: 'Open mic nights',
    group: 'Culture',
    alt: 'Find Your Voice open mic: a dramatic chrome stage microphone, electric fuchsia paper and oversized black and acid-yellow lettering.',
  },
  roller: {
    title: 'Roll With Us',
    category: 'Skate meetups',
    group: 'Community',
    alt: 'Roll With Us Sunday skate: a green roller skate with red wheels, butter-yellow floor, sky blue and energetic red lettering.',
  },
  dance: {
    title: 'One More Dance',
    category: 'Dance socials',
    group: 'Community',
    alt: 'One More Dance salsa social: a sculptural red satin dance heel and flowing ribbon on midnight indigo, with giant yellow lettering.',
  },
  stargazing: {
    title: 'Look Up',
    category: 'Stargazing nights',
    group: 'Community',
    alt: 'Look Up astronomy night: a detailed luminous moon against midnight blue and monumental ivory serif lettering.',
  },
  supper: {
    title: 'Pass the Plate',
    category: 'Supper clubs',
    group: 'Community',
    alt: 'Pass the Plate supper club: a shared table with tomatoes, bread and hands, with expressive red lettering on cream linen.',
  },
  basketball: {
    title: 'All Court',
    category: 'Sports tournaments',
    group: 'Community',
    alt: 'All Court 3-on-3 basketball: a huge orange basketball, electric blue ground, pink court lines, and bold white typography.',
  },
  makers: {
    title: 'Made by Hand',
    category: 'Makers markets',
    group: 'Culture',
    alt: 'Made by Hand makers market: giant red slab-serif lettering above a blue cyanotype still life of baskets, pottery and textiles.',
  },
  coffee: {
    title: 'The Slow Morning',
    category: 'Coffee meetups',
    group: 'Community',
    alt: 'The Slow Morning: a red espresso cup and bold editorial type on yellow.',
  },
  'game-night': {
    title: 'Your Move',
    category: 'Game nights',
    group: 'Community',
    alt: 'Your Move: oversized chess pieces and a cobalt die on a lime checkerboard.',
  },
  hackathon: {
    title: 'Build Something Real',
    category: 'Hackathons',
    group: 'Work & campus',
    alt: 'Build Something Real: neon typography and a chrome sculpture on cobalt blue.',
  },
  music: {
    title: 'After Hours',
    category: 'Music & nightlife',
    group: 'Culture',
    alt: 'After Hours: an orange record and expressive lilac typography on plum.',
  },
  ceramics: {
    title: 'Soft Earth',
    category: 'Creative workshops',
    group: 'Community',
    alt: 'Soft Earth pottery workshop: hands shaping clay with expressive teal typography.',
  },
  running: {
    title: 'Before the City Wakes',
    category: 'Run clubs',
    group: 'Community',
    alt: 'Before the City Wakes run club: runners in motion with kinetic pink and orange typography.',
  },
  books: {
    title: 'One More Chapter',
    category: 'Book clubs',
    group: 'Culture',
    alt: 'One More Chapter book club: red literary typography and blue cut-paper book pages.',
  },
  jazz: {
    title: 'Blue Hour',
    category: 'Jazz sessions',
    group: 'Culture',
    alt: 'Blue Hour jazz session: a saxophone player, midnight-blue ink, and an orange spotlight.',
  },
  food: {
    title: 'The Night Market',
    category: 'Food & markets',
    group: 'Community',
    alt: 'The Night Market: a shared table of street food with bold tomato-red and black type.',
  },
  iftar: {
    title: 'ليلة تجمعنا',
    category: 'Multilingual events',
    group: 'Community',
    alt: 'ليلة تجمعنا — إفطار مجتمعي. Flowing Arabic calligraphy in forest-green ink on warm ivory paper.',
  },
  comedy: {
    title: 'Louder Than Your Group Chat',
    category: 'Comedy nights',
    group: 'Culture',
    alt: 'Louder Than Your Group Chat comedy night: oversized yellow and plum typography.',
  },
  art: {
    title: 'In Good Company',
    category: 'Art openings',
    group: 'Culture',
    alt: 'In Good Company gallery opening: ultramarine and vermilion paint with crisp editorial type.',
  },
  yoga: {
    title: 'A Little Room to Breathe',
    category: 'Wellness gatherings',
    group: 'Community',
    alt: 'A Little Room to Breathe: a yoga silhouette in a dune landscape with sage and ivory serif typography.',
  },
  climate: {
    title: 'Small Acts. Big Roots.',
    category: 'Volunteer days',
    group: 'Community',
    alt: 'Small Acts. Big Roots.: hands holding a young tree with green brush lettering and red type.',
  },
  founders: {
    title: 'Next Is Now',
    category: 'Conferences',
    group: 'Work & campus',
    alt: 'Next Is Now founders summit: massive orange and black typography and a cropped city photograph.',
  },
} as const;

export type ArtworkId = keyof typeof artworks;
export const heroArtworks: ArtworkId[] = [
  'running',
  'books',
  'yoga',
  'ceramics',
  'climate',
];
export const galleryArtworks: ArtworkId[] = [
  'jazz',
  'food',
  'hackathon',
  'comedy',
  'art',
  'game-night',
  'iftar',
  'founders',
];
export const footerArtworks: ArtworkId[] = [
  'makers',
  'stargazing',
  'supper',
  'dance',
  'basketball',
];
