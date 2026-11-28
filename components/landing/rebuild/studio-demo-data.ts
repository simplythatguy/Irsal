import type { PosterId } from './posters';
import { welcomeBackCaptions } from '../generated-captions';

// Fictional example records for the landing's in-memory Studio replica. Nothing
// here is read from or written to an account, and no control calls an API.

/** The replica's today: Welcome Back Night is on tonight. */
export const TODAY = '2026-10-30';

export type DemoScreen =
  | 'home'
  | 'event'
  | 'poster'
  | 'plan'
  | 'guests'
  | 'share';
export type DemoSheet = 'create' | 'chat';
export type TaskStatus = 'todo' | 'doing' | 'done';
export type Stage =
  | 'Get ready'
  | 'Spread the word'
  | 'Event day'
  | 'Follow through';

export type DemoTask = {
  id: string;
  title: string;
  stage: Stage;
  owner: string;
  /** YYYY-MM-DD */
  due: string;
  status: TaskStatus;
};

/** `in-now` is a check-in made in this visit, shown as "Checked in · Now". */
export type GuestState = 'going' | 'in' | 'in-now' | 'waitlist';

export type DemoGuest = {
  id: string;
  name: string;
  email: string;
  registered: string;
  state: GuestState;
};

export type DemoPoster = {
  artwork: PosterId;
  format: 'portrait' | 'square' | 'landscape';
  ratio: string;
  /** Width over height, for sizing without dividing lengths. */
  aspect: number;
};

export type ToolKind = 'details' | 'date' | 'plan' | 'poster';

/** Each Irsal turn carries the tools its run used, its reply and any poster. */
export type DemoMessage =
  | { from: 'user'; text: string }
  | {
      from: 'irsal';
      /** The completed run's elapsed time. */
      elapsed: string;
      tools: { kind: ToolKind; label: string }[];
      text: string;
      poster?: DemoPoster;
    };

export type Cue = { title: string; time: string };

/** Today is the event day; upcoming events are live and taking guests. */
export type EventMoment =
  | { kind: 'today'; now: Cue; next: Cue }
  | { kind: 'upcoming'; capacity: number; postsLive: number };

export type DemoEvent = {
  id: string;
  title: string;
  organization: string;
  /** The connected social account Share posts from. */
  account: string;
  day: { label: string; weekday: string };
  /** The event page's date line. */
  dateLine: string;
  /** Home's start time. */
  time: string;
  venue: string;
  entrance: string;
  about: string;
  link: string;
  moment: EventMoment;
  posters: DemoPoster[];
  tasks: DemoTask[];
  guests: DemoGuest[];
  conversation: DemoMessage[];
  captions: Partial<Record<PlatformId, string>>;
  fallbackCaption: string;
};

/** Studio's order (`SHARE_PLATFORMS`). */
export const platforms = [
  {
    id: 'instagram',
    name: 'Instagram',
    type: 'Post',
    limit: 2200,
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    type: 'Message',
    limit: 4096,
  },
  { id: 'x', name: 'X', type: 'Post', limit: 280 },
  { id: 'youtube', name: 'YouTube', type: 'Thumbnail', limit: 0 },
  { id: 'linkedin', name: 'LinkedIn', type: 'Post', limit: 3000 },
  { id: 'discord', name: 'Discord', type: 'Post', limit: 2000 },
  { id: 'slack', name: 'Slack', type: 'Post', limit: 4000 },
  { id: 'tiktok', name: 'TikTok', type: 'Photo post', limit: 2200 },
] as const;
export type PlatformId = (typeof platforms)[number]['id'];

export const statuses: { id: TaskStatus; label: string }[] = [
  { id: 'todo', label: 'To do' },
  { id: 'doing', label: 'In progress' },
  { id: 'done', label: 'Done' },
];
export const stages: Stage[] = [
  'Get ready',
  'Spread the word',
  'Event day',
  'Follow through',
];

const welcomeBack: DemoPoster = {
  artwork: 'welcome-back',
  format: 'portrait',
  ratio: '4:5',
  aspect: 0.8,
};
const welcomeBackSquare: DemoPoster = {
  artwork: 'welcome-back',
  format: 'square',
  ratio: '1:1',
  aspect: 1,
};
const watchParty: DemoPoster = {
  artwork: 'watch-party',
  format: 'portrait',
  ratio: '4:5',
  aspect: 0.8,
};

export const demoEvents: DemoEvent[] = [
  {
    id: 'welcome-back',
    title: 'Welcome Back Night',
    organization: 'Northgate Student Association',
    account: 'Northgate Students',
    day: { label: 'Today', weekday: 'Friday' },
    dateLine: 'Today · 7:00–10:00 PM',
    time: '7:00 PM',
    venue: 'Student Union Courtyard',
    entrance: 'Enter by the side door on Blake St',
    about:
      'Start the term with free food, a live DJ and every club in one courtyard. Bring a friend.',
    link: 'northgate.example/e/welcome-back',
    moment: {
      kind: 'today',
      now: { title: 'Doors and welcome table', time: '7:00 PM' },
      next: { title: 'Food trucks open', time: '7:30 PM' },
    },
    posters: [
      welcomeBack,
      welcomeBackSquare,
      {
        artwork: 'welcome-back',
        format: 'landscape',
        ratio: '16:9',
        aspect: 16 / 9,
      },
    ],
    tasks: [
      task(
        'reminder',
        'Send the guest reminder',
        'Spread the word',
        'Maya',
        '2026-10-28',
        'todo',
      ),
      task(
        'cards',
        'Print club table signs',
        'Get ready',
        'Alex',
        '2026-10-27',
        'todo',
      ),
      task(
        'welcome',
        'Set up the welcome table',
        'Event day',
        'Samira',
        '2026-10-30',
        'todo',
      ),
      task(
        'pizza',
        'Order pizza and drinks',
        'Get ready',
        'Maya',
        '2026-10-23',
        'doing',
      ),
      task(
        'dj',
        'Confirm the DJ set list',
        'Get ready',
        'Alex',
        '2026-10-26',
        'doing',
      ),
      task(
        'venue',
        'Book the Student Union Courtyard',
        'Get ready',
        'Alex',
        '2026-10-12',
        'done',
      ),
      task(
        'poster',
        'Create the event poster',
        'Spread the word',
        'Maya',
        '2026-10-14',
        'done',
      ),
    ],
    guests: [
      guest('maya', 'Maya Chen', '14 October'),
      guest('alex', 'Alex Rivera', '14 October', 'in'),
      guest('samira', 'Samira Patel', '15 October'),
      guest('elliot', 'Elliot Brooks', '17 October'),
      guest('julian', 'Julian Park', '18 October', 'in'),
      guest('priya', 'Priya Nair', '20 October', 'in'),
      guest('morgan', 'Morgan Lee', '22 October'),
      guest('daniel', 'Daniel Okafor', '26 October'),
      guest('noor', 'Noor Haddad', '28 October', 'waitlist'),
    ],
    conversation: [
      {
        from: 'user',
        text: 'Welcome back night for students, Friday Oct 30 at 7pm in the Student Union Courtyard. Free food and a DJ.',
      },
      {
        from: 'irsal',
        elapsed: '1m 12s',
        tools: [
          { kind: 'details', label: 'Updating event details' },
          { kind: 'date', label: 'Update date and time' },
          { kind: 'plan', label: 'Add checklist, agenda and budget items' },
          { kind: 'poster', label: 'Preparing your poster' },
        ],
        text: 'Here’s the invitation for Welcome Back Night.',
        poster: welcomeBack,
      },
      { from: 'user', text: 'Add a square one for Instagram.' },
      {
        from: 'irsal',
        elapsed: '41s',
        tools: [{ kind: 'poster', label: 'Preparing your poster' }],
        text: 'Added a 1:1 version with the same wording and artwork.',
        poster: welcomeBackSquare,
      },
    ],
    captions: {
      instagram: welcomeBackCaptions.instagram,
      linkedin: welcomeBackCaptions.linkedin,
      x: welcomeBackCaptions.x,
    },
    fallbackCaption: welcomeBackCaptions.instagram,
  },
  {
    id: 'watch-party',
    title: 'Championship Watch Party',
    organization: 'Northgate Student Association',
    account: 'Northgate Students',
    day: { label: '8 November', weekday: 'Sunday' },
    dateLine: 'Sunday 8 November · 5:00–9:00 PM',
    time: '5:00 PM',
    venue: 'The Rooftop at Pier 9',
    entrance: 'Take the lift to the roof',
    about:
      'Big screens, big snacks and a prize for the best fan outfit. Doors at 5, kickoff at 6.',
    link: 'northgate.example/e/watch-party',
    moment: { kind: 'upcoming', capacity: 40, postsLive: 2 },
    posters: [watchParty],
    tasks: [
      task(
        'screens',
        'Test the big screens',
        'Get ready',
        'Julian',
        '2026-11-05',
        'todo',
      ),
      task(
        'snacks',
        'Order game-day snacks',
        'Get ready',
        'Alex',
        '2026-11-06',
        'todo',
      ),
      task(
        'teaser',
        'Post the kickoff teaser',
        'Spread the word',
        'Maya',
        '2026-11-03',
        'doing',
      ),
      task(
        'door',
        'Plan the door list',
        'Event day',
        'Samira',
        '2026-11-08',
        'todo',
      ),
      task(
        'art',
        'Create the watch party poster',
        'Spread the word',
        'Maya',
        '2026-10-15',
        'done',
      ),
    ],
    guests: [
      guest('rio', 'Rio Tanaka', '24 October'),
      guest('lena', 'Lena Fischer', '25 October'),
      guest('omar', 'Omar Said', '27 October'),
      guest('hana', 'Hana Kobayashi', '28 October'),
      guest('lucas', 'Lucas Moreau', '29 October'),
      guest('amara', 'Amara Diallo', '29 October'),
    ],
    conversation: [
      {
        from: 'user',
        text: 'Championship watch party, Sunday Nov 8, kickoff at 6, The Rooftop at Pier 9.',
      },
      {
        from: 'irsal',
        elapsed: '58s',
        tools: [
          { kind: 'details', label: 'Updating event details' },
          { kind: 'date', label: 'Update date and time' },
          { kind: 'poster', label: 'Preparing your poster' },
        ],
        text: 'Here’s the poster for Championship Watch Party.',
        poster: watchParty,
      },
    ],
    captions: {
      x: 'Big screens, big snacks and a prize for the best fan outfit. Championship Watch Party, Sunday 8 November at The Rooftop at Pier 9. Doors at 5, kickoff at 6.',
      instagram:
        'Game day, rooftop edition. Join the Northgate Student Association for the Championship Watch Party.\n\nBig screens, big snacks and a prize for the best fan outfit. Doors at 5, kickoff at 6.\n\nSunday 8 November · The Rooftop at Pier 9',
      linkedin:
        'The Northgate Student Association is hosting a Championship Watch Party on Sunday 8 November at The Rooftop at Pier 9.\n\nExpect big screens, game-day snacks and a prize for the best fan outfit. Doors open at 5 PM and kickoff is at 6 PM.',
    },
    fallbackCaption:
      'Big screens, big snacks and a prize for the best fan outfit. Join the Championship Watch Party on Sunday 8 November at The Rooftop at Pier 9. Doors at 5, kickoff at 6.',
  },
];

/** Home rows that only list: events in the same account that the replica does not open. */
export const otherEvents: {
  title: string;
  artwork: PosterId;
  day: { label: string; weekday: string };
  line: string;
  organization: string;
  trailing: string;
}[] = [
  {
    title: 'Northgate Esports Tournament',
    artwork: 'esports',
    day: { label: '21 November', weekday: 'Saturday' },
    line: '10:00 AM · Media Lab',
    organization: 'Northgate Esports Society',
    trailing: '24 going',
  },
  {
    title: 'Student Club Fair',
    artwork: 'club-fair',
    day: { label: '3 December', weekday: 'Thursday' },
    line: '12:00 PM · Main Quad',
    organization: 'Northgate Student Association',
    trailing: 'Draft',
  },
];

function task(
  id: string,
  title: string,
  stage: Stage,
  owner: string,
  due: string,
  status: TaskStatus,
): DemoTask {
  return { id, title, stage, owner, due, status };
}

function guest(
  id: string,
  name: string,
  registered: string,
  state: GuestState = 'going',
): DemoGuest {
  const [first, last] = name.toLowerCase().split(' ');
  return {
    id,
    name,
    email: `${first}.${last}@example.test`,
    registered,
    state,
  };
}

const noon = (date: string) => Date.parse(date + 'T12:00:00Z');

/** A card's due date as the rest of the landing writes dates: "Wed 28 Oct". */
export function cardDate(due: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(noon(due));
}

/** The This week row's value, as Studio words it relative to today. */
export function dueLabel(due: string) {
  const days = Math.round((noon(due) - noon(TODAY)) / 86_400_000);
  if (days < 0) return 'Overdue';
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  const format: Intl.DateTimeFormatOptions =
    days < 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' };
  return (
    'Due ' +
    new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...format }).format(
      noon(due),
    )
  );
}

/** The rows Create fills from Welcome Back Night's opening sentence. The date
 *  starts at the next evening: tomorrow, since it is already evening today. */
export const createRows = [
  {
    label: 'Date',
    start: 'Sat 31 Oct · 7:00 PM',
    filled: 'Fri 30 Oct · 7:00–10:00 PM',
  },
  { label: 'Place', start: 'Add place', filled: 'Student Union Courtyard' },
  { label: 'Tickets', start: 'Free · Unlimited', filled: 'Free · 200 spots' },
  { label: 'Plan', start: 'Add plan', filled: '7 tasks' },
  { label: 'Visibility', start: 'Unlisted', filled: 'Unlisted' },
  {
    label: 'Organization',
    start: 'Northgate Student Association',
    filled: 'Northgate Student Association',
  },
] as const;

/** A run-of-show item as Plan lists it: its start, then what ends when and who runs it. */
export type DemoCue = {
  id: string;
  time: string;
  title: string;
  detail: string;
  done: boolean;
};

/** Welcome Back Night's run of show; the event page's Now and Next rows open it. */
export const runOfShow: DemoCue[] = [
  {
    id: 'setup',
    time: '6:00 PM',
    title: 'Set up the courtyard',
    detail: 'Ends Day 1 · 7:00\u00a0PM · 60\u00a0min · Alex',
    done: true,
  },
  {
    id: 'doors',
    time: '7:00 PM',
    title: 'Doors and welcome table',
    detail: 'Ends Day 1 · 7:30\u00a0PM · 30\u00a0min · Samira',
    done: false,
  },
  {
    id: 'food',
    time: '7:30 PM',
    title: 'Food trucks open',
    detail: 'Ends Day 1 · 9:30\u00a0PM · 120\u00a0min',
    done: false,
  },
  {
    id: 'dj',
    time: '8:00 PM',
    title: 'DJ set',
    detail: 'Ends Day 1 · 9:45\u00a0PM · 105\u00a0min · Maya',
    done: false,
  },
  {
    id: 'close',
    time: '10:00 PM',
    title: 'Close and pack down',
    detail: 'Ends Day 1 · 10:30\u00a0PM · 30\u00a0min · Alex',
    done: false,
  },
];
