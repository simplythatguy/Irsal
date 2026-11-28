'use client';

import {
  createElement,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  BookOpenText,
  CalendarCheck,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  FolderOpen,
  Globe,
  ImageIcon,
  ListChecks,
  LoaderCircle,
  Mail,
  MapPin,
  MessageSquare,
  Palette,
  Mic,
  PencilLine,
  PhoneCall,
  Send,
  Settings2,
  Square,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type {
  StudioAgentRun,
  StudioAgentRunStatus,
  StudioAgentToolActivity,
  StudioSubagentRun,
} from '@/lib/studio-agent-runs';
import { ChatMarkdown } from './chat-markdown';

const active = (status: StudioAgentRunStatus) =>
  status === 'thinking' || status === 'working';
const statusLabels: Record<StudioAgentRunStatus, string> = {
  thinking: 'Thinking',
  working: 'Working',
  completed: 'Completed',
  stopped: 'Stopped',
  error: 'Failed',
  interrupted: 'Interrupted',
};
const toolLabels: Record<StudioAgentToolActivity['status'], string> = {
  running: 'Working',
  completed: 'Completed',
  accepted: 'Accepted',
  needs_confirmation: 'Needs review',
  unavailable: 'Unavailable',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const toolIcons: [RegExp, LucideIcon][] = [
  [/^search_web$/, Globe],
  [/^call_human$/, PhoneCall],
  [/poster/, ImageIcon],
  [/share/, Send],
  [/monitoring/, Activity],
  [/event_operations/, CalendarCheck],
  [/^read_/, BookOpen],
  [/^update_event$/, PencilLine],
  [/workspace|library/, FolderOpen],
  [/settings/, Settings2],
];
/** A static icon per native tool family; status lives in the row text. */
export function toolIcon(tool: string): LucideIcon {
  return toolIcons.find(([pattern]) => pattern.test(tool))?.[1] ?? Wrench;
}
/** Rows created after the conversation opened animate in; history does not. */
const fresh = (time: string | undefined, since: number | undefined) =>
  since !== undefined && !!time && Date.parse(time) >= since;
type SearchSource = { title: string; url: string; host: string };
function searchSources(summary: string) {
  const sources: SearchSource[] = [];
  const text = summary
    .replace(/^\s*(?:[-*]\s*)?\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)\s*$/gm, (line, title: string, url: string) => {
      try {
        const host = new URL(url).hostname.replace(/^www\./, '');
        if (sources.length < 8 && !sources.some((source) => source.url === url))
          sources.push({ title, url, host });
        return '';
      } catch {
        return line;
      }
    })
    .replace(/^Sources:\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text, sources };
}
export function SearchSources({ summary }: { summary: string }) {
  const { text: body, sources } = searchSources(summary);
  // The row status already reports completion with its source count.
  const text =
    sources.length && body === 'Web research completed.' ? '' : body;
  return (
    <>
      {text && <ChatMarkdown text={text} />}
      {!!sources.length && (
        <ul className="agent-sources" aria-label="Sources">
          {sources.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                <span className="agent-source-host">{source.host}</span>
                <span className="agent-source-title">{source.title}</span>
                <ArrowUpRight aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * What a subagent is doing, from the tools it used and its name and brief:
 * each kind has its own icon and tint. Unknown work falls back to the
 * subagent's initial.
 */
const AGENT_KINDS: [string, LucideIcon, RegExp][] = [
  ['web', Globe, /\b(web|online|internet|search|forecast|weather|news|look ?up|google)\b/],
  ['poster', Palette, /\b(poster|design|artwork|image|visual|flyer|graphic|creative)\b/],
  ['share', Send, /\b(share|social|post|caption|instagram|tiktok|linkedin|publish|promot)/],
  ['guests', Users, /\b(guest|rsvp|attendee|registration|ticket|waitlist|capacity|check-?in)/],
  ['budget', Wallet, /\b(budget|cost|expense|spend|price|finance|payment|order)/],
  ['schedule', CalendarClock, /\b(run of show|agenda|schedule|timeline|itinerary|timing)\b/],
  ['email', Mail, /\b(email|e-mail|message|invite|invitation|reminder)/],
  ['venue', MapPin, /\b(venue|location|place|address|map)\b/],
  ['monitoring', Activity, /\b(metric|analytic|engagement|monitor|comment|inbox|report)/],
  ['tasks', ListChecks, /\b(plan|task|checklist|to-?do|next step|prepar|organi[sz])/],
  ['research', BookOpenText, /\b(research|review|read|summari[sz]e|compare|analy[sz]e|audit|check|find|investigat)/],
];
export function agentKind(child: {
  name: string;
  instruction?: string;
  tools?: { tool: string }[];
}): { kind: string; icon: LucideIcon | null; letter: string } {
  const letter =
    child.name.trim().match(/\p{L}|\p{N}/u)?.[0]?.toUpperCase() ?? '•';
  if (child.tools?.some((tool) => tool.tool === 'search_web'))
    return { kind: 'web', icon: Globe, letter };
  // The name says what the subagent is for; the brief breaks ties.
  for (const text of [child.name, child.instruction ?? ''].map((value) =>
    value.toLowerCase(),
  )) {
    const match = AGENT_KINDS.find(([, , pattern]) => pattern.test(text));
    if (match) return { kind: match[0], icon: match[1], letter };
  }
  return { kind: 'other', icon: null, letter };
}
const subscribeMotion = (change: () => void) => {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  const observer = new MutationObserver(change);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-reduce-motion'],
  });
  query.addEventListener('change', change);
  return () => {
    observer.disconnect();
    query.removeEventListener('change', change);
  };
};
function useReducedMotion() {
  return useSyncExternalStore(
    subscribeMotion,
    () =>
      document.documentElement.dataset.reduceMotion === 'true' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => true,
  );
}
/**
 * A silver icon; while `active`, a white highlight sweeps across its stroke
 * like ChatGPT's working shimmer. Reduced motion keeps it still.
 */
export function ShineIcon({
  icon,
  size = 16,
  active,
}: {
  icon: LucideIcon;
  size?: number;
  active: boolean;
}) {
  const id = 'agent-shine-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const still = useReducedMotion();
  if (!active) return createElement(icon, { size, 'aria-hidden': true });
  return createElement(
    icon,
    { size, 'aria-hidden': true, color: `url(#${id})` },
    <defs>
      <linearGradient
        id={id}
        gradientUnits="userSpaceOnUse"
        x1="-24"
        y1="-6"
        x2="48"
        y2="6"
      >
        <stop offset="0" style={{ stopColor: 'var(--agent-silver)' }} />
        <stop offset="0.36" style={{ stopColor: 'var(--agent-silver)' }} />
        <stop offset="0.5" style={{ stopColor: 'var(--agent-shine)' }} />
        <stop offset="0.64" style={{ stopColor: 'var(--agent-silver)' }} />
        <stop offset="1" style={{ stopColor: 'var(--agent-silver)' }} />
        {!still && (
          <animateTransform
            attributeName="gradientTransform"
            type="translate"
            values="-30 0; 30 0"
            dur="1.4s"
            repeatCount="indefinite"
          />
        )}
      </linearGradient>
    </defs>,
  );
}
export function AgentGlyph({
  child,
  size = 16,
}: {
  child: Parameters<typeof agentKind>[0] & { status?: StudioAgentRunStatus };
  size?: number;
}) {
  const { icon, letter } = agentKind(child);
  const working = !!child.status && active(child.status);
  return icon ? (
    <ShineIcon icon={icon} size={size} active={working} />
  ) : (
    <span className={'agent-glyph-letter' + (working ? ' agent-shimmer' : '')}>
      {letter}
    </span>
  );
}

export function ToolIcon({ tool, size }: { tool: string; size?: number }) {
  return createElement(toolIcon(tool), { size, 'aria-hidden': true });
}

export function useClock(running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return now;
}
export function elapsed(start: string, end: string | undefined, now: number) {
  const seconds = Math.max(
    0,
    Math.floor(((end ? Date.parse(end) : now) - Date.parse(start)) / 1000),
  );
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
function RunIcon({ status }: { status: StudioAgentRunStatus }) {
  return active(status) ? (
    <LoaderCircle className="animate-spin" aria-hidden="true" />
  ) : status === 'completed' ? (
    <Check aria-hidden="true" />
  ) : status === 'error' ? (
    <CircleAlert aria-hidden="true" />
  ) : (
    <Square aria-hidden="true" />
  );
}

function ToolRow({
  tool,
  terminalStatus,
  since,
}: {
  tool: StudioAgentToolActivity;
  terminalStatus?: StudioAgentRunStatus;
  since?: number;
}) {
  const stopped =
    terminalStatus &&
    ['stopped', 'error', 'interrupted'].includes(terminalStatus) &&
    ['running', 'needs_confirmation'].includes(tool.status);
  const search = tool.tool === 'search_web' && !!tool.summary && !stopped;
  const sourceCount = search ? searchSources(tool.summary!).sources.length : 0;
  const label = stopped
    ? statusLabels[terminalStatus]
    : sourceCount && tool.status === 'completed'
      ? `${sourceCount} ${sourceCount === 1 ? 'source' : 'sources'}`
      : toolLabels[tool.status];
  const running = tool.status === 'running' && !stopped;
  return (
    <details
      className="agent-tool"
      data-status={stopped ? 'interrupted' : tool.status}
      data-activity-id={'tool:' + tool.id}
      data-enter={fresh(tool.startedAt, since) || undefined}
    >
      <summary>
        <ToolIcon tool={tool.tool} />
        <span
          className={'agent-tool-label' + (running ? ' agent-shimmer' : '')}
        >
          {tool.label}
        </span>
        {/* A finished row says nothing beyond its label; only assistive technology hears "Completed". */}
        <span className={tool.status === 'completed' && !stopped && !sourceCount ? 'sr-only' : 'agent-tool-status'}>
          {label}
        </span>
        <ChevronDown className="agent-disclosure" aria-hidden="true" />
      </summary>
      <div className="agent-tool-result">
        {search ? (
          <SearchSources summary={tool.summary!} />
        ) : (
          <p>
            {stopped
              ? 'The assistant stopped waiting for this result. Check the saved state before trying the action again.'
              : tool.summary ||
                'Waiting for the native action to return a result.'}
          </p>
        )}
      </div>
    </details>
  );
}

export function AgentToolActivity({
  tools,
  terminalStatus,
  since,
}: {
  tools: StudioAgentToolActivity[];
  terminalStatus?: StudioAgentRunStatus;
  since?: number;
}) {
  if (!tools.length) return null;
  // Long runs keep the latest steps in view and fold the rest into one row.
  const folded = tools.length > 4 ? tools.slice(0, tools.length - 3) : [];
  const shown = folded.length ? tools.slice(folded.length) : tools;
  return (
    <div className="agent-tool-list" aria-label="Tool activity">
      {!!folded.length && (
        <details className="agent-tool agent-tool-earlier">
          <summary>
            <ChevronDown className="agent-disclosure" aria-hidden="true" />
            <span className="agent-tool-label">
              {folded.length} earlier {folded.length === 1 ? 'step' : 'steps'}
            </span>
          </summary>
          <div className="agent-tool-list">
            {folded.map((tool) => (
              <ToolRow key={tool.id} tool={tool} terminalStatus={terminalStatus} />
            ))}
          </div>
        </details>
      )}
      {shown.map((tool) => (
        <ToolRow
          key={tool.id}
          tool={tool}
          terminalStatus={terminalStatus}
          since={since}
        />
      ))}
    </div>
  );
}

export function AgentRunActivity({
  run,
  onOpen,
  result,
  since,
}: {
  run: StudioAgentRun;
  onOpen: (id: string) => void;
  result?: { id: string; content: ReactNode };
  since?: number;
}) {
  const running = active(run.status);
  const now = useClock(running);
  const workingChildren = run.children.filter((child) =>
    active(child.status),
  ).length;
  const tools = run.tools.filter((tool) => tool.tool !== 'delegate_tasks');
  // A finished run is its rows: its heading and elapsed time drop away, and an empty one leaves nothing.
  const completed = run.status === 'completed';
  if (completed && !tools.length && !result && !run.children.length) return null;
  return (
    <section
      className="agent-run"
      aria-label="Assistant activity"
      data-status={run.status}
      data-enter={fresh(run.startedAt, since) || undefined}
    >
      {!completed && (
        <div className="agent-run-heading">
          <RunIcon status={run.status} />
          <span className={running ? 'agent-shimmer' : undefined}>
            {running ? 'Working' : statusLabels[run.status]}
          </span>
          {run.source === 'voice' && <Mic aria-label="Voice request" />}
          {run.status !== 'interrupted' && (
            <span className="agent-elapsed">
              {elapsed(run.startedAt, run.endedAt, now)}
            </span>
          )}
        </div>
      )}
      <AgentToolActivity
        tools={tools}
        terminalStatus={run.status}
        since={since}
      />
      {result && (
        <details
          className="agent-tool"
          data-message-id={result.id}
          data-enter={fresh(run.endedAt, since) || undefined}
        >
          <summary>
            <MessageSquare aria-hidden="true" />
            <span className="agent-tool-label">Task result</span>
            <ChevronDown className="agent-disclosure" aria-hidden="true" />
          </summary>
          <div className="agent-tool-result">{result.content}</div>
        </details>
      )}
      {!!run.children.length && (
        <details className="agent-group" open>
          <summary>
            <span className="agent-avatar-stack" aria-hidden="true">
              {run.children.slice(0, 3).map((child) => (
                <span
                  key={child.id}
                  data-status={child.status}
                  data-kind={agentKind(child).kind}
                >
                  <AgentGlyph child={child} size={14} />
                </span>
              ))}
            </span>
            <span>
              {run.children.length}{' '}
              {run.children.length === 1 ? 'subagent' : 'subagents'}
            </span>
            <span
              className={
                'agent-group-status' + (workingChildren ? ' agent-shimmer' : '')
              }
            >
              {workingChildren
                ? `${workingChildren} working`
                : 'View conversations'}
            </span>
            <ChevronDown className="agent-disclosure" aria-hidden="true" />
          </summary>
          <div className="agent-child-list">
            {run.children.map((child) => (
              <Button
                key={child.id}
                variant="ghost"
                className="agent-child-row"
                data-agent-id={child.id}
                data-activity-id={'agent:' + child.id}
                onClick={() => onOpen(child.id)}
                aria-label={`Open subagent ${child.name}`}
              >
                <span
                  className="agent-child-symbol"
                  data-kind={agentKind(child).kind}
                  aria-hidden="true"
                >
                  <AgentGlyph child={child} size={18} />
                </span>
                <span className="agent-child-identity">
                  <span>{child.name}</span>
                  <span>{statusLabels[child.status]}</span>
                </span>
                {child.status !== 'interrupted' && (
                  <span className="agent-elapsed">
                    {elapsed(child.startedAt, child.endedAt, now)}
                  </span>
                )}
                <ChevronRight aria-hidden="true" />
              </Button>
            ))}
          </div>
        </details>
      )}
      {run.status === 'interrupted' && (
        <p className="agent-interrupted">
          This assistant session ended. Accepted background work keeps its
          original status.
        </p>
      )}
    </section>
  );
}

export function SubagentConversation({
  child,
  onBack,
  onStop,
  parentNeedsReview,
  voiceActive,
}: {
  child: StudioSubagentRun;
  onBack: () => void;
  onStop: (id: string) => void;
  parentNeedsReview: boolean;
  voiceActive: boolean;
}) {
  const running = active(child.status);
  const now = useClock(running);
  return (
    <section
      className="agent-conversation"
      aria-label={`Subagent conversation: ${child.name}`}
    >
      <header className="agent-conversation-header">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onBack}
          aria-label="Back to parent conversation"
        >
          <ArrowLeft />
        </Button>
        <div>
          <span>Subagent of Irsal</span>
          <h2 tabIndex={-1}>{child.name}</h2>
        </div>
        {running && (
          <Button variant="outline" size="sm" onClick={() => onStop(child.id)}>
            Stop subagent
          </Button>
        )}
      </header>
      <div
        className="agent-conversation-body"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        <article className="event-chat-message user">
          <span className="event-chat-author">Task from Irsal</span>
          <div className="event-chat-text">{child.instruction}</div>
        </article>
        <AgentToolActivity tools={child.tools} terminalStatus={child.status} />
        {child.messages
          .filter((message) => message.role === 'assistant')
          .map((message) => (
            <article key={message.id} className="event-chat-message assistant">
              <span className="event-chat-author">{child.name}</span>
              <ChatMarkdown text={message.text} />
            </article>
          ))}
        {child.error && (
          <p className="event-chat-error" role="alert">
            {child.error}
          </p>
        )}
        {child.status === 'interrupted' && (
          <p className="agent-interrupted">
            This subagent was interrupted when its assistant session ended.
          </p>
        )}
      </div>
      <footer className="agent-conversation-footer">
        <span>
          <RunIcon status={child.status} />
          <output>{statusLabels[child.status]}</output>
          {child.status !== 'interrupted' && (
            <>
              <Clock3 aria-hidden="true" />
              {elapsed(child.startedAt, child.endedAt, now)}
            </>
          )}
        </span>
        <span>
          {voiceActive ? 'Voice stays with Irsal' : 'Reports back to Irsal'}
        </span>
        <Button
          variant={parentNeedsReview ? 'default' : 'ghost'}
          size="sm"
          onClick={onBack}
        >
          {parentNeedsReview ? 'Review parent action' : 'Open parent'}
        </Button>
      </footer>
    </section>
  );
}
