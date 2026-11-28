"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  Check,
  Circle,
  Crosshair,
  MoreHorizontal,
  Plus,
  CheckCheck,
} from "lucide-react";
import type { Campaign } from "@/lib/document";
import type { StudioPage } from "@/hooks/use-studio-page";
import { useCachedRead } from "@/hooks/use-cached-read";
import { openStudioHash, useStudioLocation } from "@/hooks/use-studio-location";
import {
  PLAN_VIEWS,
  studioPlanDestination,
  studioPlanRouteView,
  studioNavigationHref,
} from "@/lib/studio-navigation";
import { api } from "@/lib/client";
import styles from "./organizer-tools.module.css";
import {
  nextEventTask,
  chronologicalAgenda,
  agendaStart,
  agendaTimeLabel,
  agendaOverlaps,
} from "@/lib/event-planning";
import {
  EVENT_PHASES,
  EVENT_PHASE_LABELS,
  EVENT_KINDS,
  EVENT_KIND_LABELS,
  eventPlanTemplate,
  planProgress,
  eventBudget,
  eventPlanSchema,
  EVENT_TASK_STATUSES,
  EVENT_TASK_STATUS_LABELS,
  eventTaskStatus,
  withEventTaskStatus,
  csvCell,
  type EventPlan,
  type EventPlanRecord,
  type EventTask,
  type EventTaskStatus,
  type EventAgendaItem,
  type EventExpense,
} from "@/lib/event-operations";
import { Button } from "@/components/ui/button";
import { SaveNote, useSaveState } from "@/components/ui/save-state";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useReadCache } from "./read-cache";
import { EventConfirmation } from "./event-confirmation";
import { EventTaskBoard } from "./event-task-board";
import { EventPlanCues } from "./event-plan-cues";
import { EventBudgetScenario } from "./event-budget-scenario";
import { EventPlanLessons } from "./event-plan-lessons";
import { focusedEventTasks } from "@/lib/event-plan-enhancements";
import {
  EventSection,
  EventEmpty,
  EventReadState,
  downloadEventFile,
} from "./event-product-ui";
import { DateField } from './date-field';
import { proposeInComposer } from './composer-proposal';
import { useIsMobile } from '@/hooks/use-mobile';
import { useScreenMenu, type ScreenMenuItem } from './screen-menu';
import { ScreenMenuEntries } from './screen-menu-entries';
import { ClimbingCount, DrawnTick, ProgressTrack } from './climbing-count';
import { eventClockInstant } from "@/lib/event-dates";
import { useHeldValue } from "@/hooks/use-held-value";

type Props = {
  campaign: Campaign;
  onNavigate: (page: StudioPage) => void;
};
const tabs = Object.values(PLAN_VIEWS);
type Tab = (typeof tabs)[number];
// Session state may still hold a tab that no longer exists, such as Summary.
const knownTab = (value: string | null | undefined): Tab =>
  tabs.find((item) => item === value) ?? "Checklist";
type Editor =
  | { kind: "task"; value: EventTask }
  | { kind: "agenda"; value: EventAgendaItem }
  | { kind: "expense"; value: EventExpense }
  | { kind: "goal" }
  | { kind: "template" }
  | null;
type PlanOperation = {
  kind: "save" | "task-move" | "reload";
  promise: Promise<EventPlanRecord>;
};

export function EventPlanScreen(props: Props) {
  const cache = useReadCache();
  const eventId = props.campaign.id;
  const location = useStudioLocation();
  const routeView = studioPlanRouteView(location.hash);
  const read = useCachedRead<EventPlanRecord>(
    "/api/events/" + eventId + "/plan",
    props.campaign.revision > 0,
  );
  const [selection, setSelection] = useState<{ eventId: string; tab: Tab }>(
    () => ({
      eventId,
      tab: knownTab(cache.peekState<string>("event-plan-tab:" + eventId)),
    }),
  );
  if (
    routeView &&
    (selection.eventId !== eventId || selection.tab !== PLAN_VIEWS[routeView])
  )
    setSelection({ eventId, tab: PLAN_VIEWS[routeView] });
  const tab = routeView
    ? PLAN_VIEWS[routeView]
    : selection.eventId === eventId
      ? selection.tab
      : knownTab(cache.peekState<string>("event-plan-tab:" + eventId));
  useEffect(() => {
    if (routeView)
      cache.rememberState("event-plan-tab:" + eventId, PLAN_VIEWS[routeView]);
  }, [cache, eventId, routeView]);
  const { load } = read;
  const readEnabled = props.campaign.revision > 0;
  useEffect(() => {
    if (!readEnabled) return;
    const revalidate = () => {
      if (!document.hidden) void load(true);
    };
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, [load, readEnabled]);
  function selectTab(next: Tab) {
    const destination = studioPlanDestination(next);
    if (!destination) return;
    if (!routeView) {
      const previous = studioPlanDestination(tab);
      if (previous) {
        const current = new URL(window.location.href);
        current.hash = studioNavigationHref(previous, { eventId });
        window.history.replaceState(window.history.state, "", current);
      }
    }
    setSelection({ eventId, tab: next });
    cache.rememberState("event-plan-tab:" + eventId, next);
    openStudioHash(studioNavigationHref(destination, { eventId }));
  }
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  return (
    <div className="event-product event-plan-page ds-screen">
      <header className="ds-screen-head">
        <h1>Plan</h1>
        <div className="event-heading-actions" ref={setActions} />
      </header>
      <div
        className="event-product-tabs ds-segmented"
        role="tablist"
        aria-label="Plan"
      >
        {tabs.map((item) => (
          <button
            key={item}
            role="tab"
            tabIndex={tab === item ? 0 : -1}
            onKeyDown={(event) => {
              if (
                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              )
                return;
              event.preventDefault();
              const buttons = [
                ...event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                  '[role="tab"]',
                ),
              ];
              const index = buttons.indexOf(event.currentTarget);
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? buttons.length - 1
                    : (index +
                        (event.key === "ArrowRight" ? 1 : -1) +
                        buttons.length) %
                      buttons.length;
              buttons[next].focus();
              buttons[next].click();
            }}
            id={"plan-tab-" + item.replaceAll(" ", "-")}
            aria-selected={tab === item}
            aria-controls="event-plan-panel"
            onClick={() => selectTab(item)}
          >
            {item}
          </button>
        ))}
      </div>
      {props.campaign.revision === 0 ? (
        <EventEmpty
          title="Save this event first"
          action={
            <Button onClick={() => props.onNavigate("chat")}>
              Open Chat <ArrowRight size={15} />
            </Button>
          }
        />
      ) : (
        <>
          <EventReadState
            {...read}
            hasData={!!read.data}
            retry={() => void read.load(true)}
          />
          {read.data && (
            <EventPlanContent
              key={eventId}
              {...props}
              initial={read.data}
              tab={tab}
              actionSlot={actions}
            />
          )}
        </>
      )}
    </div>
  );
}
function EventPlanContent({
  campaign,
  initial,
  tab,
  onNavigate,
  actionSlot,
}: Props & {
  initial: EventPlanRecord;
  tab: Tab;
  actionSlot: HTMLElement | null;
}) {
  const cache = useReadCache(),
    url = "/api/events/" + campaign.id + "/plan",
    draftKey = "event-plan-draft:" + campaign.id,
    operationKey = "event-plan-operation:" + campaign.id;
  const [record, setRecord] = useState<EventPlanRecord>(
    () => cache.peekState<EventPlanRecord>(draftKey) ?? initial,
  );
  const [saved, setSaved] = useState(initial);
  const [operation, setOperation] = useState<PlanOperation | null>(
    () => cache.peekState<PlanOperation>(operationKey) ?? null,
  );
  const busy = operation !== null;
  const [error, setError] = useState(""),
    [confirmReload, setConfirmReload] = useState(false),
    [editor, setEditor] = useState<Editor>(null);
  const { value: shownEditor, session: editorSession } = useHeldValue(editor);
  const [phase, setPhase] = useState<"all" | EventTask["phase"]>("all");
  const [taskView, setTaskView] = useState<"all" | "focus">("all");
  const [lessonMode, setLessonMode] = useState<"prepare" | "import" | null>(
    null,
  );
  // The request belongs to this event/session, not to the mounted screen.
  // A reopened Plan follows the same result before accepting another edit.
  useEffect(() => {
    if (!operation) return;
    let active = true;
    void operation.promise
      .then((result) => {
        if (!active) return;
        setRecord(result);
        setSaved(result);
        setError("");
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      })
      .finally(() => {
        if (active) setOperation(null);
      });
    return () => {
      active = false;
    };
  }, [operation]);
  const dirty = JSON.stringify(record.plan) !== JSON.stringify(saved.plan);
  // Notes are a small personal edit: they save themselves when the field loses focus.
  const notesSave = useSaveState();
  if (initial.revision > saved.revision && !dirty && !busy) {
    setSaved(initial);
    setRecord(initial);
  }
  const plan = record.plan,
    progress = planProgress(plan),
    budget = eventBudget(plan);
  const disabled = busy || !!campaign.archived;
  const money = (cents: number) =>
    new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: plan.currency,
    }).format(cents / 100);
  const nextTaskKey = "event-next-task:" + campaign.id;
  const observeNextTask = useCallback(
    (changed: () => void) => cache.observeState(nextTaskKey, changed),
    [cache, nextTaskKey],
  );
  const readNextTask = useCallback(
    () => cache.peekState<string>(nextTaskKey) ?? null,
    [cache, nextTaskKey],
  );
  const preferredTask = useSyncExternalStore(
    observeNextTask,
    readNextTask,
    readNextTask,
  );
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    if (typeof window === "undefined") return;
    const update = () => setClock(new Date());
    const timer = setInterval(update, 60000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: campaign.lifecycle?.timeZone,
  }).format(clock);
  const nextChoice = nextEventTask(plan.tasks, today, preferredTask);
  const next = nextChoice?.task;
  const overlaps = agendaOverlaps(plan.agenda);
  function editorDraftKey(value: Editor) {
    return (
      "event-task-editor:" +
      campaign.id +
      ":" +
      (value?.kind === "task" &&
      plan.tasks.some((task) => task.id === value.value.id)
        ? value.value.id
        : "new")
    );
  }
  function pending() {
    return busy || !!cache.peekState<PlanOperation>(operationKey);
  }
  function startOperation(
    kind: PlanOperation["kind"],
    request: () => Promise<EventPlanRecord>,
    draft: EventPlanRecord | undefined,
  ) {
    const next: PlanOperation = {
      kind,
      promise: Promise.resolve()
        .then(request)
        .then((result) => {
          // Clearing the authenticated cache also revokes pending callbacks.
          if (cache.peekState(operationKey) !== next) return result;
          const known = cache.peek<EventPlanRecord>(url);
          const latest =
            known && known.revision > result.revision ? known : result;
          cache.remember(url, latest);
          if (cache.peekState(draftKey) === draft)
            cache.rememberState(draftKey, null);
          return latest;
        })
        .finally(() => {
          if (cache.peekState(operationKey) === next)
            cache.rememberState(operationKey, null);
        }),
    };
    cache.rememberState(operationKey, next);
    setOperation(next);
    setError("");
    return next.promise;
  }
  async function commit(
    nextPlan: EventPlan,
    kind: "save" | "task-move" = "save",
  ) {
    if (pending() || campaign.archived) return false;
    const parsed = eventPlanSchema.safeParse(nextPlan);
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? "Check the details before saving.",
      );
      return false;
    }
    const draft = { ...record, plan: parsed.data };
    setRecord(draft);
    cache.rememberState(draftKey, draft);
    try {
      await startOperation(
        kind,
        () =>
          api<EventPlanRecord>(url, {
            method: "PUT",
            body: JSON.stringify({
              revision: record.revision,
              plan: parsed.data,
            }),
          }),
        draft,
      );
      return true;
    } catch {
      return false;
    }
  }
  function reloadSavedPlan() {
    setConfirmReload(false);
    if (pending()) return;
    void startOperation(
      "reload",
      () => api<EventPlanRecord>(url),
      cache.peekState<EventPlanRecord>(draftKey),
    ).catch(() => {}); // The mounted subscriber displays the failure.
  }
  function editPlan(nextPlan: EventPlan) {
    if (pending() || campaign.archived) return;
    const draft = { ...record, plan: nextPlan };
    setRecord(draft);
    cache.rememberState(draftKey, draft);
  }
  function addTask(status: EventTaskStatus = "todo") {
    setEditor({
      kind: "task",
      value: {
        id: crypto.randomUUID(),
        title: "",
        phase: phase === "all" ? "prepare" : phase,
        done: status === "done",
        status,
        due: null,
        owner: "",
        notes: "",
      },
    });
  }
  // The event's start and end as minutes of the day in its own zone; 6 PM to 9 PM when unset.
  const minuteOfDay = (iso: string | null | undefined, fallback: number) => {
    if (!iso || !Number.isFinite(Date.parse(iso))) return fallback;
    const [hour, minute] = new Intl.DateTimeFormat("en-GB", {
      timeZone: campaign.lifecycle?.timeZone ?? undefined,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .format(eventClockInstant(iso, campaign.lifecycle?.timeZone ?? "UTC"))
      .split(":")
      .map(Number);
    return hour * 60 + minute;
  };
  const eventStart = minuteOfDay(campaign.lifecycle?.startsAt, 18 * 60);
  const endOfDay = minuteOfDay(campaign.lifecycle?.endsAt, eventStart + 180);
  // An end at or before the start falls on the next day.
  const eventEnd = endOfDay > eventStart ? endOfDay : endOfDay + 1440;
  const hhmm = (minutes: number) => {
    const day = ((minutes % 1440) + 1440) % 1440;
    return `${String(Math.floor(day / 60)).padStart(2, "0")}:${String(day % 60).padStart(2, "0")}`;
  };
  const clockLabel = (minutes: number) => {
    const day = ((minutes % 1440) + 1440) % 1440;
    return new Date(Date.UTC(2000, 0, 1, Math.floor(day / 60), day % 60)).toLocaleTimeString(undefined, {
      timeZone: "UTC",
      hour: "numeric",
      minute: "2-digit",
    });
  };
  function addAgendaItem(start?: { title: string; at: number; duration: number }) {
    setEditor({
      kind: "agenda",
      value: {
        id: crypto.randomUUID(),
        title: start?.title ?? "",
        time: hhmm(start?.at ?? eventStart),
        ...(start && start.at >= 1440 ? { dayOffset: Math.floor(start.at / 1440) } : {}),
        duration: start?.duration ?? 30,
        owner: "",
        notes: "",
        done: false,
      },
    });
  }
  function addExpense(title = "") {
    setEditor({
      kind: "expense",
      value: {
        id: crypto.randomUUID(),
        title,
        estimated: 0,
        actual: null,
        paid: false,
      },
    });
  }
  // An empty Run of show or Budget offers the usual first entries; each opens the editor filled in.
  const agendaStarters = [
    { title: "Doors open", at: Math.max(0, eventStart - 30), duration: 30 },
    { title: "Welcome", at: eventStart, duration: 15 },
    { title: "Close", at: eventEnd - 15, duration: 15 },
  ];
  const costStarters = ["Venue", "Food and drink", "Sound", "Printing"];
  const undone = plan.tasks.filter((task) => !task.done);
  const goalItem: ScreenMenuItem = {
    label: plan.goal || plan.target ? "Edit goal" : "Set goal",
    disabled,
    onSelect: () => setEditor({ kind: "goal" }),
  };
  const lessonsItem: ScreenMenuItem = {
    label: "Prepare next-event lessons",
    disabled,
    onSelect: () => setLessonMode("prepare"),
  };
  // One menu per view, the same items in its own ··· and, on phones, in the header's More.
  const menuItems: ScreenMenuItem[] =
    tab === "Checklist"
      ? [
          ...(undone.length
            ? [
                {
                  label: "Choose next task",
                  onSelect: () => {},
                  items: [
                    {
                      label: "Most urgent",
                      checked: nextChoice?.reason !== "Chosen by you",
                      onSelect: () => cache.rememberState(nextTaskKey, null),
                    },
                    ...undone.map((task) => ({
                      label: task.title,
                      checked:
                        nextChoice?.reason === "Chosen by you" &&
                        preferredTask === task.id,
                      onSelect: () => cache.rememberState(nextTaskKey, task.id),
                    })),
                  ],
                },
              ]
            : []),
          {
            label: "Focus on what\u2019s next",
            checked: taskView === "focus",
            onSelect: () => setTaskView(taskView === "focus" ? "all" : "focus"),
          },
          goalItem,
          {
            label: "Add a checklist",
            disabled,
            onSelect: () => setEditor({ kind: "template" }),
          },
          {
            label: "Apply lesson checklist",
            disabled,
            onSelect: () => setLessonMode("import"),
          },
          {
            label: "Download checklist",
            onSelect: () =>
              downloadEventFile(
                [
                  ["Stage", "Task", "Status", "Due", "Owner", "Notes"],
                  ...plan.tasks.map((t) => [
                    EVENT_PHASE_LABELS[t.phase],
                    t.title,
                    EVENT_TASK_STATUS_LABELS[eventTaskStatus(t)],
                    t.due ?? "",
                    t.owner,
                    t.notes,
                  ]),
                ]
                  .map((row) => row.map(csvCell).join(","))
                  .join("\r\n"),
                "event-checklist.csv",
                "text/csv;charset=utf-8",
              ),
          },
        ]
      : tab === "Run of show"
        ? [
            ...(plan.agenda.length
              ? [
                  {
                    label: "Download running order",
                    onSelect: () =>
                      downloadEventFile(
                        [
                          campaign.event.title || campaign.name,
                          [campaign.event.date, campaign.event.venue]
                            .filter(Boolean)
                            .join(" · "),
                          "",
                          ...chronologicalAgenda(plan.agenda).map(
                            (a) =>
                              `${agendaTimeLabel(agendaStart(a))} to ${agendaTimeLabel(agendaStart(a) + a.duration)} · ${a.title} (${a.duration} min)${a.owner ? " · " + a.owner : ""}\n${a.notes}`,
                          ),
                        ].join("\n"),
                        "running-order.txt",
                      ),
                  },
                ]
              : [
                  {
                    label: "Draft run of show",
                    disabled: !!campaign.archived,
                    onSelect: () =>
                      proposeInComposer(
                        "Draft a run of show for this event from its plan.",
                      ),
                  },
                ]),
            goalItem,
          ]
        : tab === "Budget"
          ? [
              ...(plan.expenses.length
                ? []
                : [
                    {
                      label: "Estimate costs",
                      disabled: !!campaign.archived,
                      onSelect: () =>
                        proposeInComposer(
                          "Estimate the costs for this event from its plan.",
                        ),
                    },
                  ]),
              goalItem,
              lessonsItem,
            ]
          : [
              lessonsItem,
              { label: "Review attendance", onSelect: () => onNavigate("guests") },
              {
                label: "View promotion results",
                onSelect: () => onNavigate("analytics"),
              },
            ];
  const phone = useIsMobile(641);
  useScreenMenu(menuItems, phone);
  const planMenu = !phone && (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" />}
        aria-label="Plan options"
        title="Plan options"
      >
        <MoreHorizontal size={17} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="studio-menu">
        <ScreenMenuEntries items={menuItems} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const tabActions = (
    <>
      {tab === "Checklist" ? (
        <Button disabled={disabled} onClick={() => addTask()}>
          <Plus size={15} />
          Add task
        </Button>
      ) : tab === "Run of show" ? (
        // An empty run of show adds from its own list; the title's Add arrives with the first item.
        !!plan.agenda.length && (
          <Button disabled={disabled} onClick={() => addAgendaItem()}>
            <Plus size={15} />
            Add item
          </Button>
        )
      ) : tab === "Budget" ? (
        !!plan.expenses.length && (
          <Button disabled={disabled} onClick={() => addExpense()}>
            <Plus size={15} />
            Add cost
          </Button>
        )
      ) : notesSave.state.kind === "failed" ? null : (
        <SaveNote state={notesSave.state} />
      )}
      {planMenu}
    </>
  );
  return (
    <div
      role="tabpanel"
      id="event-plan-panel"
      aria-labelledby={"plan-tab-" + tab.replaceAll(" ", "-")}
      className="event-plan-content"
    >
      {actionSlot ? (
        createPortal(tabActions, actionSlot)
      ) : (
        <div className="event-inline-actions">{tabActions}</div>
      )}
      {(dirty || busy) &&
        operation?.kind !== "task-move" &&
        // Notes save themselves and say so beside the title; the bar remains for a save or
        // reload this screen did not start, such as one still running from before it reopened.
        !(tab === "Notes" && operation?.kind !== "reload" && (!busy || notesSave.state.kind === "saving")) && (
        <output className="event-plan-savebar">
          <span>
            {operation?.kind === "reload"
              ? "Loading saved plan…"
              : busy
                ? "Saving your plan…"
                : "Unsaved changes"}
          </span>
          {tab !== "Notes" && (
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => void commit(plan)}
            >
              Save changes
            </Button>
          )}
        </output>
      )}
      {error && (
        <div className="event-product-error" role="alert">
          <span>{error}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void commit(plan)}
          >
            Retry save
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => setConfirmReload(true)}
          >
            Reload saved plan
          </Button>
        </div>
      )}
      {campaign.archived && (
        <p className="event-product-notice">
          This event is archived. Restore it in Settings to make changes.
        </p>
      )}
      {tab === "Checklist" && (
        <EventSection
          className="event-checklist"
          title={
            !progress.total ? (
              "Your event checklist"
            ) : progress.done === 0 ? (
              // The To do column already counts every task.
              undefined
            ) : progress.done === progress.total ? (
              `All ${progress.total} done.`
            ) : (
              <>
                <ClimbingCount
                  id={"plan-done:" + campaign.id}
                  value={progress.done}
                  phrase={`${progress.done} of ${progress.total} done`}
                />
                <span aria-hidden="true"> of {progress.total} done</span>
              </>
            )
          }
        >
          {/* An empty track reads as zero progress; it appears with the first done task. */}
          {progress.done > 0 && (
            <ProgressTrack
              className="event-checklist-track"
              value={progress.done}
              max={progress.total}
            />
          )}
          {(plan.tasks.length > 6 || phase !== "all" || taskView === "focus") && (
          <div className="event-plan-filters">
            {(plan.tasks.length > 6 || phase !== "all") && (
            <fieldset
              className="event-filter-row"
              aria-label="Filter checklist"
            >
              {(["all", ...EVENT_PHASES] as const).map((item) => {
                const stage =
                  item === "all"
                    ? []
                    : plan.tasks.filter((task) => task.phase === item);
                const finished =
                  stage.length > 0 && stage.every((task) => task.done);
                return (
                  <button
                    key={item}
                    aria-pressed={phase === item}
                    onClick={() => setPhase(item)}
                  >
                    {item === "all" ? "All stages" : EVENT_PHASE_LABELS[item]}
                    {finished && <DrawnTick size={14} label="done" />}
                  </button>
                );
              })}
            </fieldset>
            )}
            {taskView === "focus" && (
            <div className="event-filter-row event-plan-focus">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      aria-label="Focus tasks"
                      aria-pressed
                      onClick={() => setTaskView("all")}
                    />
                  }
                >
                  <Crosshair size={15} aria-hidden="true" />
                  Focus
                </TooltipTrigger>
                <TooltipContent role="tooltip">
                  Overdue, due today, in progress and the next task
                </TooltipContent>
              </Tooltip>
            </div>
            )}
          </div>
          )}
          {!plan.tasks.length && (
            <div className="event-task-template-action">
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => setEditor({ kind: "template" })}
              >
                Choose a template
              </Button>
            </div>
          )}
          <EventTaskBoard
            tasks={
              taskView === "focus"
                ? focusedEventTasks(plan.tasks, today, next?.id ?? null)
                : plan.tasks
            }
            phase={phase}
            disabled={disabled}
            onEdit={(task) => setEditor({ kind: "task", value: task })}
            onMove={(task, status) =>
              commit(
                {
                  ...plan,
                  tasks: plan.tasks.map((item) =>
                    item.id === task.id
                      ? withEventTaskStatus(item, status)
                      : item,
                  ),
                },
                "task-move",
              )
            }
          />
        </EventSection>
      )}
      {tab === "Run of show" && (
        <EventSection
          title={
            plan.agenda.length
              ? `${plan.agenda.length} ${plan.agenda.length === 1 ? "item" : "items"}${campaign.lifecycle?.timeZone ? " · " + campaign.lifecycle.timeZone : ""}`
              : undefined
          }
        >
          {!!plan.agenda.length && (
            <EventPlanCues
              eventId={campaign.id}
              agenda={plan.agenda}
              disabled={disabled}
              onSave={(agenda) => commit({ ...plan, agenda })}
            />
          )}
          {!plan.agenda.length ? (
            <PlanStarters
              label="Suggested items"
              disabled={disabled}
              items={agendaStarters.map((start) => ({
                label: start.title,
                value: clockLabel(start.at),
                onPick: () => addAgendaItem(start),
              }))}
              add={{ label: "Add item", onPick: () => addAgendaItem() }}
            />
          ) : (
            <div className="event-agenda">
              {chronologicalAgenda(plan.agenda).map((item) => (
                <div
                  className={"event-agenda-row " + styles.agendaRow}
                  key={item.id}
                  data-done={item.done || undefined}
                >
                  <AgendaTime minutes={agendaStart(item)} />
                  <span className="event-agenda-line" aria-hidden="true" />
                  <button
                    onClick={() => setEditor({ kind: "agenda", value: item })}
                    disabled={disabled}
                  >
                    <strong>{item.title}</strong>
                    <small>
                      Ends {agendaTimeLabel(agendaStart(item) + item.duration)}{" "}
                      · {item.duration} min
                      {item.owner ? " · " + item.owner : ""}
                    </small>
                    {overlaps.has(item.id) && (
                      <small>Overlaps another item</small>
                    )}
                    {item.notes && <p>{item.notes}</p>}
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={disabled}
                    aria-label={
                      (item.done ? "Reopen " : "Complete ") + item.title
                    }
                    onClick={() =>
                      void commit({
                        ...plan,
                        agenda: plan.agenda.map((a) =>
                          a.id === item.id ? { ...a, done: !a.done } : a,
                        ),
                      })
                    }
                  >
                    {item.done ? (
                      <CheckCheck size={19} />
                    ) : (
                      <Circle size={18} />
                    )}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </EventSection>
      )}
      {tab === "Budget" && (
        <EventSection>
          {(budget.estimated > 0 || budget.recorded > 0 || budget.paid > 0) && (
            <div className="event-budget-summary">
              {budget.estimated > 0 && (
                <div>
                  <span>Planned</span>
                  <strong>{money(budget.estimated)}</strong>
                </div>
              )}
              {budget.recorded > 0 && (
                <div>
                  <span>Actual · {budget.recorded} recorded</span>
                  <strong>{money(budget.actual)}</strong>
                </div>
              )}
              {budget.paid > 0 && (
                <div>
                  <span>Paid</span>
                  <strong>{money(budget.paid)}</strong>
                </div>
              )}
            </div>
          )}
          {budget.estimated > 0 && (
            <EventBudgetScenario
              key={campaign.id + ":" + plan.currency}
              eventId={campaign.id}
              currency={plan.currency}
              plannedCosts={budget.estimated}
            />
          )}
          {!plan.expenses.length ? (
            <PlanStarters
              label="Suggested costs"
              disabled={disabled}
              items={costStarters.map((title) => ({
                label: title,
                onPick: () => addExpense(title),
              }))}
              add={{ label: "Add cost", onPick: () => addExpense() }}
            />
          ) : (
            <div className="event-costs">
              <div className="event-cost-row event-table-heading">
                <span>Cost</span>
                <span>Planned</span>
                <span>Actual</span>
                <span>Status</span>
              </div>
              {plan.expenses.map((expense) => (
                <button
                  className="event-cost-row"
                  key={expense.id}
                  disabled={disabled}
                  onClick={() => setEditor({ kind: "expense", value: expense })}
                >
                  <strong>{expense.title}</strong>
                  <span data-label="Planned">{money(expense.estimated)}</span>
                  <span data-label="Actual">
                    {expense.actual === null ? "—" : money(expense.actual)}
                  </span>
                  <span className="event-status-chip">
                    {expense.paid ? "Paid" : "Unpaid"}
                  </span>
                </button>
              ))}
            </div>
          )}
        </EventSection>
      )}
      {tab === "Notes" && (
        <EventSection>
          <Textarea
            className="event-reflection"
            aria-label="Event notes and reflection"
            data-writing-surface=""
            placeholder="Notes and follow-ups"
            maxLength={4000}
            value={plan.reflection}
            disabled={disabled}
            onChange={(e) => editPlan({ ...plan, reflection: e.target.value })}
            onBlur={() => {
              if (!dirty || disabled) return;
              void notesSave.run(async () => {
                if (!(await commit(plan))) throw new Error("Not saved");
              });
            }}
          />
        </EventSection>
      )}
      {lessonMode && (
        <EventPlanLessons
          key={lessonMode}
          eventId={campaign.id}
          eventName={campaign.event.title || campaign.name}
          mode={lessonMode}
          plan={plan}
          disabled={disabled}
          onClose={() => setLessonMode(null)}
          onSave={(nextPlan) => commit(nextPlan)}
        />
      )}
      <PlanEditor
        key={
          shownEditor
            ? `${editorSession}-${shownEditor.kind}` +
              ("value" in shownEditor ? shownEditor.value.id : "")
            : "closed"
        }
        open={!!editor}
        editor={shownEditor ?? null}
        draftKey={editorDraftKey(shownEditor ?? null)}
        plan={plan}
        busy={busy}
        error={error}
        onClose={() => setEditor(null)}
        onCommit={async (nextPlan) => {
          if (await commit(nextPlan)) {
            if (editor?.kind === "task")
              cache.rememberState(editorDraftKey(editor), null);
            setEditor(null);
          }
        }}
      />
      <EventConfirmation
        open={confirmReload}
        title="Discard unsaved plan changes?"
        description="Replace your unsaved plan with the latest saved version. This cannot be undone."
        action="Reload saved plan"
        onClose={() => setConfirmReload(false)}
        onConfirm={reloadSavedPlan}
      />
    </div>
  );
}

// The label keeps its "Day 1 · 18:00" text, but the clock and day stack so
// the narrow time column never wraps around the separator.
function AgendaTime({ minutes }: { minutes: number }) {
  const [day, clock] = agendaTimeLabel(minutes).split(" · ");
  return (
    <time className="event-agenda-time">
      <span>{day}</span>
      <span className="sr-only"> · </span>
      <span>{clock}</span>
    </time>
  );
}

function mergeTaskDraft(
  latest: EventTask,
  source: EventTask,
  draft: EventTask,
) {
  let merged = latest;
  for (const key of [
    "title",
    "phase",
    "done",
    "status",
    "due",
    "owner",
    "notes",
  ] as const)
    if (draft[key] !== source[key]) merged = { ...merged, [key]: draft[key] };
  return merged;
}

function PlanEditor({
  open,
  editor,
  draftKey,
  plan,
  busy,
  error,
  onClose,
  onCommit,
}: {
  open: boolean;
  editor: Editor;
  draftKey: string;
  plan: EventPlan;
  busy: boolean;
  error: string;
  onClose: () => void;
  onCommit: (plan: EventPlan) => Promise<void>;
}) {
  const cache = useReadCache();
  const [taskSource] = useState(() =>
    editor?.kind === "task"
      ? (plan.tasks.find((task) => task.id === editor.value.id) ??
        cache.peekState<{ source: EventTask }>(draftKey)?.source ??
        editor.value)
      : null,
  );
  const [value, setValue] = useState(() => {
    if (editor?.kind === "task") {
      const cached = cache.peekState<{ source: EventTask; value: EventTask }>(
        draftKey,
      );
      const latest = plan.tasks.find((task) => task.id === editor.value.id);
      return cached && latest && cached.source
        ? mergeTaskDraft(latest, cached.source, cached.value)
        : (cached?.value ?? editor.value);
    }
    return editor && "value" in editor ? editor.value : null;
  });
  const [removing, setRemoving] = useState(false);
  const [goal, setGoal] = useState(plan.goal),
    [target, setTarget] = useState(plan.target?.toString() ?? ""),
    [kind, setKind] = useState(plan.kind),
    [currency, setCurrency] = useState(plan.currency);
  const title =
    editor?.kind === "task"
      ? "Task"
      : editor?.kind === "agenda"
        ? "Run of show item"
        : editor?.kind === "expense"
          ? "Cost"
          : editor?.kind === "goal"
            ? "Event goal"
            : "Choose a template";
  const patch = (changes: object) => {
    if (!value) return;
    const next = { ...value, ...changes };
    setValue(next);
    if (editor?.kind === "task")
      cache.rememberState(draftKey, { source: taskSource, value: next });
  };
  function upsert<T extends { id: string }>(rows: T[], value: T) {
    return rows.some((row) => row.id === value.id)
      ? rows.map((row) => (row.id === value.id ? value : row))
      : [...rows, value];
  }
  async function submit() {
    if (!editor) return;
    if (editor.kind === "goal")
      return onCommit({
        ...plan,
        goal,
        target: target === "" ? null : Number(target),
        kind,
      });
    if (editor.kind === "template") {
      const template = eventPlanTemplate(kind);
      const existing = new Set(plan.tasks.map((t) => t.title));
      return onCommit({
        ...plan,
        kind,
        tasks: [
          ...plan.tasks,
          ...template.tasks.filter((t) => !existing.has(t.title)),
        ],
      });
    }
    if (!value) return;
    if (editor.kind === "task") {
      const draft = value as EventTask;
      const latest = plan.tasks.find((task) => task.id === draft.id);
      const merged =
        latest && taskSource
          ? mergeTaskDraft(latest, taskSource, draft)
          : draft;
      return onCommit({
        ...plan,
        tasks: upsert(plan.tasks, merged),
      });
    }
    if (editor.kind === "agenda")
      return onCommit({
        ...plan,
        agenda: upsert(plan.agenda, value as EventAgendaItem),
      });
    return onCommit({
      ...plan,
      // The first cost sets the budget's currency; later costs share it.
      currency: plan.expenses.length ? plan.currency : currency,
      expenses: upsert(plan.expenses, value as EventExpense),
    });
  }
  function remove() {
    if (!editor || !value) return;
    const field =
      editor.kind === "task"
        ? "tasks"
        : editor.kind === "agenda"
          ? "agenda"
          : "expenses";
    void onCommit({
      ...plan,
      [field]: plan[field].filter((v) => v.id !== value.id),
    });
  }
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !busy) onClose();
        }}
      >
        <DialogContent
          className={
            "event-product-dialog" +
            (editor?.kind === "task" ? " event-task-dialog" : "")
          }
          initialFocus={() => {
            // A long saved name opens readable from its first word, not scrolled to the caret.
            const name = document.getElementById("plan-item-title");
            if (!(name instanceof HTMLInputElement)) return true;
            requestAnimationFrame(() => {
              name.setSelectionRange(0, 0);
              name.scrollLeft = 0;
            });
            return name;
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {editor?.kind === "template" && (
              <DialogDescription>
                Add tasks to your existing checklist.
              </DialogDescription>
            )}
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="event-product-form"
          >
            {(editor?.kind === "goal" || editor?.kind === "template") && (
              <div className="event-kind-choices">
                {EVENT_KINDS.map((item) => (
                  <button
                    type="button"
                    key={item}
                    disabled={busy}
                    aria-pressed={kind === item}
                    onClick={() => setKind(item)}
                  >
                    {EVENT_KIND_LABELS[item]}
                    {kind === item && <Check size={16} />}
                  </button>
                ))}
              </div>
            )}
            {editor?.kind === "goal" && (
              <>
                <Label htmlFor="event-goal">The goal</Label>
                <Textarea
                  id="event-goal"
                  disabled={busy}
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  maxLength={500}
                  placeholder="Bring 40 local makers together for an evening of ideas."
                />
                <Label htmlFor="event-target">Attendance goal · optional</Label>
                <Input
                  id="event-target"
                  disabled={busy}
                  type="number"
                  min={1}
                  max={100000}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </>
            )}
            {value && (
              <>
                <Label htmlFor="plan-item-title">
                  {editor?.kind === "expense" ? "Cost" : "Name"}
                </Label>
                <Input
                  id="plan-item-title"
                  value={value.title}
                  onChange={(e) => patch({ title: e.target.value })}
                  maxLength={editor?.kind === "expense" ? 150 : 200}
                  required
                  disabled={busy}
                />
                {"phase" in value && (
                  <div className="event-form-grid">
                    <div className="event-task-field">
                      <label htmlFor="task-status">Status</label>
                      <select
                        id="task-status"
                        value={eventTaskStatus(value)}
                        disabled={busy}
                        onChange={(e) =>
                          patch(
                            withEventTaskStatus(
                              value,
                              e.target.value as EventTaskStatus,
                            ),
                          )
                        }
                      >
                        {EVENT_TASK_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {EVENT_TASK_STATUS_LABELS[status]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="event-task-field">
                      <label htmlFor="task-phase">Stage</label>
                      <select
                        id="task-phase"
                        value={value.phase}
                        disabled={busy}
                        onChange={(e) => patch({ phase: e.target.value })}
                      >
                        {EVENT_PHASES.map((p) => (
                          <option key={p} value={p}>
                            {EVENT_PHASE_LABELS[p]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <label htmlFor="task-due">
                      Due date
                      <DateField
                        mode="date"
                        label="Due date"
                        optional
                        id="task-due"
                        disabled={busy}
                        value={value.due ?? ""}
                        onValueChange={(value) => patch({ due: value || null })}
                      />
                    </label>
                  </div>
                )}
                {"time" in value && (
                  <div className="event-form-grid">
                    <label htmlFor="agenda-time">
                      Start time
                      <DateField
                        mode="time"
                        label="Start time"
                        id="agenda-time"
                        disabled={busy}
                        value={value.time}
                        onValueChange={(value) => patch({ time: value })}
                      />
                    </label>
                    <label htmlFor="agenda-day">
                      Event day
                      <Input
                        id="agenda-day"
                        disabled={busy}
                        type="number"
                        min={1}
                        max={366}
                        required
                        value={(value.dayOffset ?? 0) + 1}
                        onChange={(event) =>
                          patch({ dayOffset: Number(event.target.value) - 1 })
                        }
                      />
                    </label>
                    <label htmlFor="agenda-duration">
                      Minutes
                      <Input
                        id="agenda-duration"
                        disabled={busy}
                        type="number"
                        min={1}
                        max={1440}
                        required
                        value={value.duration}
                        onChange={(e) =>
                          patch({ duration: Number(e.target.value) })
                        }
                      />
                    </label>
                  </div>
                )}
                {"owner" in value && (
                  <>
                    <Label htmlFor="plan-owner">
                      Who’s handling it? · optional
                    </Label>
                    <Input
                      id="plan-owner"
                      disabled={busy}
                      value={value.owner}
                      maxLength={100}
                      onChange={(e) => patch({ owner: e.target.value })}
                    />
                    <Label htmlFor="plan-notes">Notes · optional</Label>
                    <Textarea
                      id="plan-notes"
                      disabled={busy}
                      value={value.notes}
                      maxLength={1500}
                      onChange={(e) => patch({ notes: e.target.value })}
                    />
                  </>
                )}
                {"estimated" in value && (
                  <>
                    {!plan.expenses.length && (
                      <div className="event-task-field">
                        <label htmlFor="cost-currency">Currency</label>
                        <select
                          id="cost-currency"
                          value={currency}
                          disabled={busy}
                          onChange={(e) =>
                            setCurrency(e.target.value as EventPlan["currency"])
                          }
                        >
                          {["CAD", "USD", "GBP", "EUR", "AUD", "AED", "SAR"].map(
                            (c) => (
                              <option key={c}>{c}</option>
                            ),
                          )}
                        </select>
                      </div>
                    )}
                    <div className="event-form-grid">
                      <label htmlFor="cost-estimated">
                        Planned · {plan.expenses.length ? plan.currency : currency}
                        <Input
                          id="cost-estimated"
                          disabled={busy}
                          type="number"
                          min={0}
                          max={1000000}
                          step="0.01"
                          value={value.estimated / 100}
                          onChange={(e) =>
                            patch({
                              estimated: Math.round(
                                Number(e.target.value) * 100,
                              ),
                            })
                          }
                        />
                      </label>
                      <label htmlFor="cost-actual">
                        Actual · optional
                        <Input
                          id="cost-actual"
                          disabled={busy}
                          type="number"
                          min={0}
                          max={1000000}
                          step="0.01"
                          value={
                            value.actual === null ? "" : value.actual / 100
                          }
                          onChange={(e) =>
                            patch({
                              actual:
                                e.target.value === ""
                                  ? null
                                  : Math.round(Number(e.target.value) * 100),
                              ...(e.target.value === "" ? { paid: false } : {}),
                            })
                          }
                        />
                      </label>
                    </div>
                    <label className="event-checkbox-label">
                      <input
                        type="checkbox"
                        disabled={busy || value.actual === null}
                        checked={value.paid}
                        onChange={(e) => patch({ paid: e.target.checked })}
                      />
                      Paid
                    </label>
                  </>
                )}
              </>
            )}
            {error && (
              <p className="event-product-error" role="alert">
                {error}
              </p>
            )}
            <footer>
              {value &&
                [...plan.tasks, ...plan.agenda, ...plan.expenses].some(
                  (v) => v.id === value.id,
                ) && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="event-remove-action"
                    disabled={busy}
                    onClick={() => setRemoving(true)}
                  >
                    Remove
                  </Button>
                )}
              <span />
              {editor?.kind === "task" && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    cache.rememberState(draftKey, null);
                    onClose();
                  }}
                >
                  Discard draft
                </Button>
              )}
              <Button
                type="submit"
                disabled={
                  busy || (editor?.kind === "template" && kind === "custom")
                }
              >
                {busy
                  ? "Saving…"
                  : editor?.kind === "template"
                    ? "Add checklist"
                    : "Save changes"}
              </Button>
            </footer>
          </form>
        </DialogContent>
      </Dialog>
      <EventConfirmation
        open={removing}
        title="Remove this plan item?"
        description={`Remove “${value?.title ?? "this item"}” from the event plan. Other items stay unchanged.`}
        action="Remove item"
        onClose={() => setRemoving(false)}
        onConfirm={remove}
      />
    </>
  );
}

/**
 * An empty view's first step: suggested items, each in quiet ink with Add at its right and an
 * open dashed ring where a saved item's mark would be, then the plain Add row. Picking one opens
 * its editor filled in; nothing saves until the editor does.
 */
function PlanStarters({
  label,
  disabled,
  items,
  add,
}: {
  label: string;
  disabled: boolean;
  items: { label: string; value?: string; onPick: () => void }[];
  add: { label: string; onPick: () => void };
}) {
  return (
    <div className="event-plan-starters">
      <ul aria-label={label}>
        {items.map((item) => (
          <li key={item.label}>
            <button
              type="button"
              data-suggestion=""
              disabled={disabled}
              onClick={item.onPick}
              aria-label={`Add ${item.label}${item.value ? " at " + item.value : ""}`}
            >
              <span className="event-plan-starter-ring" aria-hidden="true" />
              {item.label}
              {item.value && <span className="event-plan-starter-time">{item.value}</span>}
              <span className="event-plan-starter-add" aria-hidden="true">
                Add
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" disabled={disabled} onClick={add.onPick}>
        <Plus size={16} aria-hidden="true" />
        {add.label}
      </button>
    </div>
  );
}
