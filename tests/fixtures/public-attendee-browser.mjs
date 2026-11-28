/** Deterministic public browser inputs. All reservation requests must be intercepted. */
export const publicEventId = 'a0000000-0000-4000-8000-000000000011';
export const publicTicketId = 'a0000000-0000-4000-8000-000000000021';
export const publicQuestionId = 'a0000000-0000-4000-8000-000000000031';
export const publicAttendeeEvent = {
  slug: 'ui-public-fixture',
  registrationSlug: publicEventId,
  title: 'Dinner with neighbours',
  organizer: 'Northstar',
  organizerSlug: null,
  description:
    'Share a meal and meet the people around you. Bring a favourite story and an appetite.\n\nA longer reviewed description belongs here, below the registration form.',
  date: '24 October 2036',
  time: '6 PM',
  venue: 'Garden Hall, Edmonton',
  website: '',
  startsAt: '2036-10-25T00:00:00Z',
  endsAt: '2036-10-25T03:00:00Z',
  timeZone: 'America/Edmonton',
  open: true,
  full: false,
  cover: null,
  ticketing: {
    currency: 'cad',
    refundPolicy: 'none',
    paymentsAvailable: false,
    paymentMode: 'test',
    collectAttendees: false,
    tickets: [
      {
        id: publicTicketId,
        name: 'General admission',
        description: 'Join the shared table.',
        price: 0,
        minPerOrder: 1,
        maxPerOrder: 4,
        capacity: 40,
        remaining: 40,
        available: true,
        full: false,
        opensAt: null,
        closesAt: null,
        hidden: false,
      },
    ],
    hasHiddenTickets: false,
    questions: [
      {
        id: publicQuestionId,
        label: 'Dietary preferences',
        type: 'multiple',
        required: true,
        options: ['No preference', 'Vegetarian', 'Gluten-free'],
        ticketIds: [],
        condition: null,
      },
    ],
    faqs: [
      {
        id: 'faq-1',
        question: 'What should I bring?',
        answer: 'Bring an appetite. The meal is included.',
      },
    ],
    agenda: [
      {
        id: 'agenda-1',
        time: '18:00',
        title: 'Welcome and dinner',
        description: 'Meet your neighbours.',
      },
    ],
    contactEmail: 'host@example.test',
    opensAt: null,
    closesAt: null,
    waitlistEnabled: true,
    closedMessage: '',
    listing: 'public',
    category: 'Food & drink',
    tags: [],
  },
};

export function publicOrderReceipt({
  status = 'going',
  paymentState,
  name = 'Avery',
  email = 'avery@example.test',
} = {}) {
  return {
    id: 'a0000000-0000-4000-8000-000000000041',
    revision: 1,
    status,
    name,
    email,
    collectAttendees: false,
    allowEdits: true,
    canCancel: status !== 'pending',
    questions: publicAttendeeEvent.ticketing.questions,
    confirmationMessage: '',
    onlineUrl: '',
    createdAt: '2036-10-24T23:00:00Z',
    items:
      status === 'pending'
        ? []
        : [
            {
              id: 'a0000000-0000-4000-8000-000000000051',
              revision: 1,
              ticketId: publicTicketId,
              ticketName: 'General admission',
              status,
              quantity: 1,
              answers: [],
              admissions: [
                {
                  id: 'a0000000-0000-4000-8000-000000000061',
                  name,
                  email,
                  answers: [],
                  checkedInAt: null,
                },
              ],
            },
          ],
    ...(paymentState
      ? {
          payment: {
            id: 'a0000000-0000-4000-8000-000000000071',
            revision: 1,
            state: paymentState,
            mode: 'test',
            amount: 1200,
            currency: 'cad',
            refunded: 0,
            refundPending: 0,
            fulfilled: false,
            items: [{ name: 'General admission', quantity: 1, price: 1200 }],
            checkoutUrl: null,
            expiresAt: '2036-10-24T23:30:00Z',
            refundPolicy: 'none',
            refundState: 'none',
            attention: '',
            requests: [],
          },
        }
      : {}),
  };
}
export function publicDirectoryPage(page = 1) {
  const base = {
    ...publicAttendeeEvent,
    slug: publicEventId,
    urlSlug: 'ui-public-fixture',
    category: 'Food & drink',
    tags: [],
    priceFrom: 0,
    priceTo: 0,
    currency: 'cad',
  };
  return page === 2
    ? {
        events: [
          {
            ...base,
            slug: 'a0000000-0000-4000-8000-000000000012',
            title: 'Music in the garden',
          },
        ],
        nextPage: null,
      }
    : { events: [base], nextPage: 2 };
}

const feedPosters = [
  ['coffee', 'The Slow Morning', 'Food & drink'],
  ['club-fair', 'Student Club Fair', 'Community'],
  ['hackathon-sunday', 'Hackathon Sunday', 'Science & technology'],
  ['f1-watch-night', 'F1 Watch Night', 'Sports & outdoors'],
  ['welcome-back', 'Welcome Back Night', 'Community'],
  ['concert', 'Live at the Warehouse', 'Music'],
  ['watch-party', 'Championship Watch Party', 'Sports & outdoors'],
  ['esports', 'Northgate Esports Tournament', 'Science & technology'],
  ['conference', 'Product Summit', 'Business'],
  ['gala', 'Open Doors Fundraising Gala', 'Community'],
  ['charity-run', 'City Charity 5K', 'Health & wellbeing'],
  ['speaker-series', 'Future of Work Speaker Series', 'Learning'],
  ['art', 'Open Studio Night', 'Arts & culture'],
  ['basketball', 'Pickup Basketball League', 'Sports & outdoors'],
  ['books', 'Neighbourhood Book Swap', 'Learning'],
  ['ceramics', 'Wheel Throwing for Beginners', 'Arts & culture'],
  ['climate', 'Climate Action Assembly', 'Community'],
  ['comedy', 'Basement Comedy Hour', 'Arts & culture'],
  ['dance', 'Salsa Social', 'Music'],
  ['food', 'Night Market Tasting', 'Food & drink'],
  ['founders', 'Founders Breakfast', 'Business'],
  ['game-night', 'Board Game Night', 'Community'],
  ['hackathon', 'Pixel Jam', 'Science & technology'],
  ['iftar', 'Community Iftar', 'Food & drink'],
  ['jazz', 'Jazz in the Courtyard', 'Music'],
  ['makers', 'Makers Fair', 'Arts & culture'],
  ['music', 'Songwriters in the Round', 'Music'],
  ['open-mic', 'Open Mic Thursday', 'Music'],
  ['roller', 'Roller Disco', 'Sports & outdoors'],
  ['running', 'River Valley Run Club', 'Health & wellbeing'],
  ['stargazing', 'Stargazing at the Observatory', 'Science & technology'],
  ['supper', 'Long Table Supper', 'Food & drink'],
  ['yoga', 'Sunrise Yoga', 'Health & wellbeing'],
];
const feedVenues = [
  'Garden Hall, Edmonton',
  'Warehouse 9, Calgary',
  'Riverside Commons, Edmonton',
  'Union Building, Saskatoon',
  'Old Strathcona Library, Edmonton',
];

/** A seeded public directory: `total` explicitly public events, 24 per cursor page. */
export function publicDirectoryFeed(url, total = 66) {
  const size = 24;
  const after = url.searchParams.get('after');
  const start = after ? Number(after.replace('seek-', '')) : 0;
  const events = Array.from(
    { length: Math.max(0, Math.min(size, total - start)) },
    (_, offset) => {
      const index = start + offset;
      const [poster, title, category] = feedPosters[index % feedPosters.length];
      const round = Math.floor(index / feedPosters.length);
      const day = new Date(Date.UTC(2036, 10, 1 + index, 1));
      const price = index % 3 === 0 ? 1500 + (index % 5) * 500 : 0;
      return {
        ...publicAttendeeEvent,
        slug: `c0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        urlSlug: `feed-${index + 1}`,
        title: round ? `${title} ${round + 1}` : title,
        organizer: 'Northstar Community',
        date: day.toLocaleDateString('en-CA', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        }),
        time: ['6 PM', '7:30 PM', '10 AM', '8 PM'][index % 4],
        venue: feedVenues[index % feedVenues.length],
        startsAt: day.toISOString(),
        endsAt: new Date(day.getTime() + 3 * 3600_000).toISOString(),
        cover: `/landing/${poster}-640.webp`,
        category,
        tags: [],
        priceFrom: price,
        priceTo: price,
        currency: 'cad',
      };
    },
  );
  const more = start + size < total;
  return {
    events,
    nextPage: more ? Number(url.searchParams.get('page') ?? '1') + 1 : null,
    nextCursor: more ? `seek-${start + size}` : null,
  };
}
