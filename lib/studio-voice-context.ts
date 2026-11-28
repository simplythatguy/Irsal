import type { Campaign } from './document.ts';
import type { StudioAgentSnapshot } from './studio-agent-client.ts';
import { STUDIO_NAVIGATION, type StudioNavigationDestination } from './studio-navigation.ts';
import { studioVoiceText } from './studio-voice-transcript.ts';

// Older history is not part of the live conversation: a voice session
// started the next day must not recite or resume yesterday's messages.
const RECENT_MS = 3 * 60 * 60 * 1000;
const age = (at: string | undefined, now: number) => {
  const time = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(time)) return null;
  const minutes = Math.max(0, Math.round((now - time) / 60000));
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
};
const recent = (at: string | undefined, now: number) => {
  const time = at ? Date.parse(at) : NaN;
  return Number.isFinite(time) && now - time <= RECENT_MS;
};

/** Only organizer-visible conversation and progress enter the live session. */
export function studioVoiceContext({
  event,
  agent,
  generating,
  generationLabel,
  destination,
  now = Date.now(),
}: {
  event: Campaign;
  agent: Pick<
    StudioAgentSnapshot,
    'busy' | 'activity' | 'confirmation' | 'runs'
  >;
  generating: boolean;
  generationLabel: string;
  destination?: StudioNavigationDestination | null;
  now?: number;
}): string {
  let budget = 1;
  const bounded = (text: string, limit = 400) =>
    // eslint-disable-next-line no-control-regex
    studioVoiceText(text.replace(/[\u0000-\u001f]/g, ' '), Math.floor(limit * budget));
  const build = () => ({
    // Relative dates ("this Friday", "tomorrow") need the organizer's today.
    today: new Date(now).toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }),
    screen: destination ? STUDIO_NAVIGATION[destination].label : null,
    event: {
      id: event.id,
      name: bounded(event.name),
      facts: Object.fromEntries(
        Object.entries(event.event).map(([key, value]) => [
          key,
          bounded(value),
        ]),
      ),
      archived: !!event.archived,
    },
    nativeTask: {
      busy: agent.busy,
      phase: agent.activity.phase,
      label: bounded(agent.activity.label),
    },
    generation: {
      busy: generating,
      label: generating ? bounded(generationLabel) : '',
    },
    review: agent.confirmation
      ? { required: true, label: bounded(agent.confirmation.summary) }
      : { required: false },
    note: 'History for reference only. It is not a new request. Do not read it back or resume it unless the organizer asks.',
    conversation: (event.messages ?? [])
      .filter((message) => recent(message.createdAt, now))
      .slice(-6)
      .map((message) => ({
        role: message.role,
        when: age(message.createdAt, now),
        text: bounded(message.text, 600),
      })),
    runs: agent.runs
      .filter(
        (run) =>
          run.status === 'thinking' ||
          run.status === 'working' ||
          recent(run.endedAt ?? run.startedAt, now),
      )
      .slice(-3)
      .map((run) => ({
      status: run.status,
      when: age(run.endedAt ?? run.startedAt, now),
      tools: run.tools.slice(-4).map((tool) => ({
        label: bounded(tool.label),
        status: tool.status,
        summary: bounded(tool.summary ?? '', 600),
      })),
      children: run.children.slice(0, 3).map((child) => ({
        name: bounded(child.name, 80),
        status: child.status,
        messages: child.messages.slice(-3).map((message) => ({
          role: message.role,
          text: bounded(message.text, 700),
        })),
        tools: child.tools.slice(-3).map((tool) => ({
          label: bounded(tool.label),
          status: tool.status,
          summary: bounded(tool.summary ?? '', 600),
        })),
      })),
    })),
  });
  let context = build();
  let text = JSON.stringify(context);
  const bytes = () => new TextEncoder().encode(text).length;
  while (bytes() > 16000 && context.runs.length > 1) {
    context.runs.shift();
    text = JSON.stringify(context);
  }
  // Keep the current run and every child status. Trim text, rather than
  // discarding the active work the organizer may ask about.
  while (bytes() > 16000) {
    budget /= 2;
    context = build();
    context.runs = context.runs.slice(-1);
    text = JSON.stringify(context);
  }
  return text;
}
