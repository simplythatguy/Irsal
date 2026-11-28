'use client';
import '@/app/studio-theme.css';
import {
  availableBrandParts,
  readBrandKit,
  resolveBrandRequest,
  type BrandPart,
  type BrandQuestionKey,
  type BrandSelection,
  type companyLogoOptions,
} from '@/lib/campaign-brand';
import type { StudioAgentExecution } from '@/lib/studio-native-review';
import type { EventOperationsControl } from '@/lib/event-operations-agent-tools';
import { studioRequestKey } from '@/lib/studio-request';
import {
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { AlertCircle, Eye, MoreHorizontal, Redo2, Undo2 } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { RailTooltip } from './rail-tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { EventAction as CampaignAction, ManageRow } from './event-slots';
import type { ManageToolRow } from './manage-row-tool';
import { MANAGE_ROWS } from './event-slots';
import {
  ChatSheetSlot,
  ComposerSlot,
  EventPageSlot,
  InviteSlot,
  ManageRowTool,
  ManageSlot,
  MessageSlot,
} from './event-screens';
import { StudioBackLink, StudioHeader } from './studio-shell';
import type { EventDetailsSection } from './event-details';
import { StudioHome } from './studio-home';
import { StudioInbox } from './studio-inbox';
import { useEventProblems } from './studio-overview';
import { announceStudio, useStudioNotices } from './studio-notices';
import {
  eventIsSettled,
  eventOrganizationDefaults,
  eventTeamId,
  type OrganizationDefaults,
} from '@/lib/event-workspace';
import { useCachedRead } from '@/hooks/use-cached-read';
import type { createShareAgentAdapter } from '@/lib/share-agent-adapter';
import { useStudioKeybinds } from '@/hooks/use-studio-keybinds';
import { useKeybindPreferences } from '@/hooks/use-studio-keybinds';
import { useStudioAgent } from '@/hooks/use-studio-agent';
import { useStudioVoice } from '@/hooks/use-studio-voice';
import type { StudioVoiceSendOptions } from '@/lib/studio-agent-voice';
import { StudioVoice } from './studio-voice';
import { studioVoiceContext } from '@/lib/studio-voice-context';
import {
  STUDIO_NAVIGATION,
  canonicalStudioDestination,
  redirectLegacyStudioHash,
  studioNavigationFromHash,
  studioPlanDestination,
  studioNavigationHref,
  studioVoiceNavigationDecisionSchema,
  studioNavigationWithoutPanel,
  studioOrganizationSectionSchema,
  explicitStudioNavigation,
  type StudioNavigationContext,
  type StudioNavigationDestination,
} from '@/lib/studio-navigation';
import { appendVoiceConversation } from '@/lib/event-conversation-client';
import {
  mergeStoredEventMessages,
  type StoredEventMessage,
} from '@/lib/event-conversation';
import type { StudioCommand, StudioToolResult } from '@/lib/studio-tools';
import type { StudioWorkspaceContext } from '@/lib/studio-workspace-native';
import {
  keybindConflict,
  STUDIO_COMMANDS,
  type StudioCommand as KeybindCommand,
} from '@/lib/studio-keybinds';
import { StudioPageScroll } from './studio-page-scroll';
import { useStudioLocation } from '@/hooks/use-studio-location';
import {
  WorkspaceDialog,
  type WorkspaceDialogAction,
} from './workspace-dialog';
import type { GroupAction } from './workspace-actions';
import { CampaignWelcome } from './campaign-welcome';
import { StudioBoot } from '@/components/auth/studio-boot';
import { useWorkspace } from '@/hooks/use-workspace';
import { reconcileEventContent } from '@/lib/event-content';
import { useCampaignScope } from '@/hooks/use-campaign-scope';
import {
  useStudioRoute,
  useStudioDocumentTitle,
  useCampaignRouteId,
  useGuestsRouteView,
  navigateStudio,
  type StudioPage,
} from '@/hooks/use-studio-page';
import {
  parseStudioRoute,
  studioChatHref,
  studioRouteHref,
} from '@/lib/studio-route';
import { rememberPlace, STUDIO_PLACES } from '@/lib/studio-palette';
import { toast } from '@/lib/notifications';
import { StudioNotifications } from './notifications';
import { DesignDirection, type BrandClarification } from './design-direction';
import { ImageDropTarget } from './image-drop-target';
import type { PendingChatImage } from './chat-images';
import {
  IMAGE_ATTACHMENT_ACCEPT,
  IMAGE_ATTACHMENT_ERROR,
  imageAttachmentBatchError,
  imageAttachmentType,
  type ImageAttachment,
} from '@/lib/image-attachments';
import { ExportMenu } from './export-menu';
import { EditableTitle } from './editable-title';
import {
  loadPlan,
  loadGuests,
  loadCenteredCanvas,
  loadCanvasActions,
  loadAccounts,
  loadPublish,
  loadSettings,
  loadOrganizationManager,
  loadOrganizationSettings,
  loadTeamDialog,
  loadLocationLibrary,
  loadSavedPlaces,
  loadLocationPicker,
  loadCampaignDialog,
  loadCarouselGroups,
  loadEventDetails,
  loadEventCopy,
  loadOverlays,
  loadCreateEvent,
  loadPublicationReview,
  loadChat,
  loadRunningActivity,
  loadCommandPalette,
} from './screen-modules';
import { LoadingIndicator } from '@/components/loading-indicator';
import { useHeldValue } from '@/hooks/use-held-value';
import {
  organizationAccountDefaultsUrl,
  resolveShareAccountChoice,
} from '@/lib/share-account-choice';
import { ReadPlaceholder } from './read-placeholder';
import {
  StudioNavigationPrefetch,
  prefetchStudioDestination,
} from './navigation-prefetch';
import { selectShareCanvas } from '@/lib/social-designs';
import type {
  SocialAccountsResponse,
  SocialDelivery,
} from '@/lib/social-contract';
import { useStudioSettings } from '@/hooks/use-studio-settings';
import { useStudioViewport } from '@/hooks/use-studio-viewport';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  canvasesFor,
  selectCanvas,
  addCanvas,
  removeCanvas,
  renameCanvas,
  syncCanvases,
  eventPosterThumbnail,
  choosePoster,
  pendingPosterChoice,
  syncPosterChoice,
  withoutPosterChoice,
} from '@/lib/canvases';
import { Poster } from './poster';
import { ImageComments } from './image-comments';
import {
  canvasImageKey,
  commentsForCanvas,
  canSendImageRequest,
  commentInstructions,
  MAX_IMAGE_COMMENTS,
  type ImageComment,
} from '@/lib/image-comments';
import {
  canvasId,
  applyCanvasResult,
  appendCanvasResult,
} from '@/lib/canvas-workspace';
import type { GenerationPreview } from '@/lib/generation-stream';
import { type Account, type Services } from './campaign-panels';
import type { Overlay } from './overlays';
import {
  FORMATS,
  blankCampaign,
  type Campaign,
  type Format,
  type CampaignGroup,
  type DesignCanvas,
} from '@/lib/document';
import { useCampaign } from '@/hooks/use-campaign';
import { api } from '@/lib/client';
import { designCacheKey, readDesign } from '@/lib/design-cache';
import { useReadCache, useSessionImage } from './read-cache';
import { useScreenMenuItems, type ScreenMenuItem } from './screen-menu';
import { ScreenMenuEntries } from './screen-menu-entries';
import { onComposerProposal } from './composer-proposal';
import type { CreateDraftFields, CreateRow } from './create-event';
import { publicEventDate } from '@/lib/event-dates';
import type { TicketingRecord } from '@/lib/event-ticketing';
import type { EventPlanRecord, EventRegistration } from '@/lib/event-operations';
import {
  campaignDestination,
  eventTitleFromConversation,
  resolvedDesignTitle,
  withSubmittedDesign,
  canPersistDesign,
  designTranscript,
} from '@/lib/workspace';
import type { DesignResult } from '@/lib/design-pipeline';
import { posterChoiceSlots, type PosterChoiceSlot } from '@/lib/poster-choices';
import {
  acknowledgeGenerationJob,
  claimGenerationJob,
  GenerationStatusUnknownError,
  generationJobCanvas,
  generationJobs,
  waitForGenerationJob,
} from '@/lib/generation-job-client';
import type {
  GenerationJobDetail,
  GenerationJobSummary,
} from '@/lib/generation-jobs';
import {
  canApplyDesignResult,
  appendDesignResult,
  generatedEventFacts,
  interruptedDesignBrief,
} from '@/lib/design-recovery';

const EventPlanScreen = loadPlan.Screen;
const CenteredCanvas = loadCenteredCanvas.Screen;
const CanvasActions = loadCanvasActions.Screen;
const EventGuestsScreen = loadGuests.Screen;
const StudioSettings = loadSettings.Screen;
const PublishPanel = loadPublish.Screen;
const AccountList = loadAccounts.Screen;
const OrganizationManager = loadOrganizationManager.Screen;
const OrganizationSettings = loadOrganizationSettings.Screen;
const TeamDialog = loadTeamDialog.Screen;
const LocationLibraryDialog = loadLocationLibrary.Screen;
const SavedPlaces = loadSavedPlaces.Screen;
const LocationPicker = loadLocationPicker.Screen;
const CampaignDialog = loadCampaignDialog.Screen;
const CarouselGroupsDialog = loadCarouselGroups.Screen;
const EventDetailsScreen = loadEventDetails.Screen;
const EventCopyDialog = loadEventCopy.Screen;
const CreateEvent = loadCreateEvent.Screen;
const PublicationReview = loadPublicationReview.Screen;
const Overlays = loadOverlays.Screen;
const EventChat = loadChat.Screen;
const RunningActivity = loadRunningActivity.Screen;
const CommandPalette = loadCommandPalette.Screen;
const NO_ACTIVITY: ReadonlySet<string> = new Set();
const CREATE_ROW_DESTINATIONS: Record<CreateRow, StudioNavigationDestination> =
  {
    date: 'event.details',
    place: 'event.details',
    tickets: 'guests.tickets',
    plan: 'plan.checklist',
    visibility: 'guests.form.page',
    organization: 'event.details',
  };
/** Manage rows the Event details screen edits, by its section. */
const DETAILS_SECTIONS: Partial<Record<string, EventDetailsSection>> = {
  details: 'details',
  branding: 'branding',
  'share-accounts': 'accounts',
  series: 'series',
};
const MANAGE_TOOL_ROWS: ReadonlySet<string> = new Set<ManageToolRow>([
  'tickets',
  'questions',
  'page',
  'discounts',
  'orders',
  'reports',
  'emails',
  'hub',
  'sessions',
  'posts',
]);
const manageRow = (row: string | null): ManageRow | null =>
  MANAGE_ROWS.find((value) => value === row) ?? null;

type AgentGeneration = {
  requestId: string;
  userMessageId: string;
  newIdea?: boolean;
  /** Fresh posters to choose between, each its own durable request. */
  choices?: number;
  useBranding?: BrandPart[];
  omitBranding?: BrandPart[];
  attachments?: ImageAttachment[];
  signal: AbortSignal;
  onAccepted: (job: GenerationJobSummary) => void;
  onResult: (result: StudioToolResult) => void;
};

export default function Studio() {
  const cache = useReadCache();
  const settleAgentTool = useRef<(operationId: string, result: StudioToolResult) => void>(() => {});
  const studioViewport = useStudioViewport();
  const isPhone = useIsMobile(641);
  const [shareActions, setShareActions] = useState<HTMLDivElement | null>(null);
  const screenMenuItems = useScreenMenuItems();
  const state = useCampaign();
  const {
    campaign,
    getCurrent,
    getSession,
    change,
    load,
    save,
    undo,
    redo,
    canUndo,
    canRedo,
    status,
    dirty,
    isNewDesign,
    revealDraft,
  } = state;
  const workspace = useWorkspace(campaign.id, campaign.revision);
  const [submittedDesignSession, setSubmittedDesignSession] = useState<
    number | null
  >(null);
  const sessionId = getSession();
  const sidebarIndex = useMemo(
    () =>
      submittedDesignSession === sessionId
        ? withSubmittedDesign(workspace.index, campaign)
        : workspace.index,
    [workspace.index, campaign, submittedDesignSession, sessionId],
  );
  const sessionRequestKey = (value: Campaign, text?: string) =>
    studioRequestKey(value, text, 'session:' + getSession());
  const { campaignScope, selectCampaign } = useCampaignScope();
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [teamDialog, setTeamDialog] = useState(false);
  const [organizationOpen, setOrganizationOpen] = useState<
    'brand' | 'accounts' | 'teams' | 'public' | 'payments' | null
  >(null);
  const [organizationTarget, setOrganizationTarget] = useState<string | null>(
    null,
  );
  const [placesScope, setPlacesScope] = useState<{
    organizationId: string;
    teamId?: string | null;
  } | null>(null);
  const [carouselGroupsOpen, setCarouselGroupsOpen] = useState(false);
  const [chatUnread, setChatUnread] = useState(false);
  // Running Chat rows on screen, and a row the Running panel asked to show.
  const [visibleActivity, setVisibleActivity] =
    useState<ReadonlySet<string>>(NO_ACTIVITY);
  const [focusActivity, setFocusActivity] = useState<{
    key: string;
    at: number;
  } | null>(null);
  // Load the Running panel with the first active work, then keep it mounted
  // so its last rows can animate out.
  const [runningMounted, setRunningMounted] = useState(false);
  const [agentNativeControl, setAgentNativeControl] = useState<{
    eventId: string;
    control: EventOperationsControl;
    targetId?: string;
    organizationId?: string;
  } | null>(null);
  const agentOperations = useRef(new Map<string, Promise<StudioToolResult>>());
  const agentGenerationMessages = useRef(new Set<string>());
  const { bindings: keybindings, update: updateKeybindings } =
    useKeybindPreferences();
  const seenMessage = useRef('');
  const seenEvent = useRef(campaign.id);
  const selectedCampaignId = campaignDestination(
    workspace.index.campaigns,
    campaignScope,
    campaign.campaignId,
    workspace.index.designs,
  );
  const [workspaceDialog, setWorkspaceDialog] =
    useState<WorkspaceDialogAction | null>(null);
  const [copyEventId, setCopyEventId] = useState<string | null>(null);
  const [campaignDialog, setCampaignDialog] = useState<
    CampaignGroup | 'new' | null
  >(null);
  const [createCampaignForDraft, setCreateCampaignForDraft] = useState(false);
  const organizationGroup = workspace.index.campaigns.find(
    (group) => group.id === campaign.campaignId,
  );
  const activeGroup = organizationGroup
    ? {
        ...organizationGroup,
        ...eventOrganizationDefaults(campaign, organizationGroup),
      }
    : undefined;
  const organizationDefaults = useCachedRead<OrganizationDefaults>(
    organizationAccountDefaultsUrl(campaign.campaignId),
    !!campaign.campaignId,
  );
  const shareAccountChoice = resolveShareAccountChoice(
    campaign,
    organizationDefaults,
  );
  const hasActiveCampaign = !!activeGroup && !activeGroup.archived;
  const hasCampaigns = workspace.index.campaigns.some(
    (group) => !group.archived,
  );
  const format = campaign.canvasFormat ?? 'portrait';
  const { settings, update: updateSettings } = useStudioSettings();
  function setFormat(
    value: Format,
    customSize?: { width: number; height: number },
  ) {
    change(
      (c) => ({
        ...c,
        canvasFormat: value,
        ...(customSize ? { document: { ...c.document, customSize } } : {}),
      }),
      'force',
    );
  }
  const [brief, setBrief] = useState('');
  useEffect(
    () =>
      onComposerProposal((text) => {
        setBrief((draft) => (draft.trim() ? draft : text));
        requestAnimationFrame(() =>
          document.getElementById('direction-prompt')?.focus(),
        );
      }),
    [],
  );
  const commandLock = useRef(false);
  const [brandReview, setBrandReview] = useState<{
    session: number;
    requestKey: string;
    text: string;
    selection: Partial<BrandSelection>;
    questions: BrandQuestionKey[];
    logoOptions: ReturnType<typeof companyLogoOptions>;
    index: number;
    execution?: AgentGeneration;
  } | null>(null);
  const [annotationTool, setAnnotationTool] = useState<
    'comment' | 'lasso' | 'pan'
  >('comment');
  const [exportOpen, setExportOpen] = useState(false);
  const route = useStudioRoute();
  const eventRoute = route?.kind === 'event' ? route : null;
  const chatOpen = !!eventRoute?.chat;
  const [chatOpenedAt, setChatOpenedAt] = useState<number>();
  const isCampaign = !!eventRoute;
  const detailLocation = useStudioLocation();
  const lastReply = campaign.messages?.findLast(
    (message) => message.role === 'assistant',
  );
  useEffect(() => {
    if (seenEvent.current !== campaign.id) {
      seenEvent.current = campaign.id;
      seenMessage.current = lastReply?.id ?? '';
      queueMicrotask(() => setChatUnread(false));
      return;
    }
    if (lastReply && lastReply.id !== seenMessage.current) {
      seenMessage.current = lastReply.id;
      if (!chatOpen) {
        queueMicrotask(() => setChatUnread(true));
        announceStudio(
          'Irsal replied in ' + campaign.name,
          'info',
          studioNavigationHref('chat', { eventId: campaign.id }),
        );
      }
    }
    if (chatOpen) queueMicrotask(() => setChatUnread(false));
  }, [lastReply, chatOpen, campaign.id, campaign.name]);
  const detailKey =
    detailLocation.view + '?' + detailLocation.params.toString();
  const voiceRouteVersion = useRef(0);
  useLayoutEffect(() => {
    const changed = () => {
      voiceRouteVersion.current++;
    };
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  useEffect(() => {
    if (!route) return;
    cache.rememberState('studio-route:' + route.kind, window.location.hash);
    if (route.kind === 'event')
      cache.rememberState('studio:last-route', window.location.hash);
  }, [cache, route, detailKey]);
  useStudioDocumentTitle(campaign.name);
  const routeCampaignId = useCampaignRouteId();
  const guestsRouteView = useGuestsRouteView();
  const routeRevision =
    workspace.index.designs.find((row) => row.id === routeCampaignId)
      ?.revision ?? 0;
  const loadingCampaign = !!routeCampaignId && routeCampaignId !== campaign.id;
  const [entered, setEntered] = useState(false);
  const [modal, setModal] = useState<Overlay>(''),
    [busy, setBusy] = useState(false);
  const routedEvent =
    !loadingCampaign && !campaign.archived ? eventRoute : null;
  const routedManageRow =
    routedEvent?.screen === 'manage' ? manageRow(routedEvent.row) : null;
  const routedPosterPanel =
    routedEvent?.screen === 'poster' ? routedEvent.query.get('panel') : null;
  const settingsOrganization =
    route?.kind === 'settings' &&
    route.path[0] === 'organizations' &&
    route.path[1]
      ? {
          id: route.path[1],
          tab: route.path[2] ?? '',
          teamId: route.query.get('team'),
        }
      : null;
  const settingsOrganizations = workspace.index.campaigns.map((organization) => {
    const saved = cache.peekState<CampaignGroup>('organization-saved:' + organization.id);
    return !organization.archived && saved && saved.revision >= organization.revision ? saved : organization;
  });
  const settingsOrganizationRecord =
    settingsOrganization &&
    settingsOrganizations.find(
      (organization) =>
        organization.id === settingsOrganization.id && !organization.archived,
    );
  const settingsOrganizationTab = studioOrganizationSectionSchema.safeParse(
    settingsOrganization?.tab,
  );
  const settingsPlaceTeam = settingsOrganization?.tab === 'places'
    ? workspace.index.teams?.find((team) => team.id === settingsOrganization.teamId && team.organizationId === settingsOrganization.id)
    : undefined;
  const visibleOrganizationTab = organizationOpen;
  const visiblePlacesScope = placesScope;
  const visibleCarouselGroups =
    carouselGroupsOpen || routedPosterPanel === 'groups';
  const visibleModal =
    modal ||
    (routedPosterPanel === 'history' || routedPosterPanel === 'size'
      ? routedPosterPanel
      : '');
  const redirectContext = useRef<StudioNavigationContext>({});
  const routeContext = {
    eventId: campaign.id,
    organizationId:
      settingsOrganization?.id ?? campaign.campaignId ?? selectedCampaignId,
    teamId: settingsOrganization
      ? settingsOrganization.teamId
      : (campaign.teamId ?? selectedTeamId),
  };
  redirectContext.current = routeContext;
  const redirectLegacyRoute = useCallback((notify: boolean) => {
    const next = redirectLegacyStudioHash(
      window.location.hash,
      redirectContext.current,
    );
    if (!next || next === window.location.hash) return;
    window.history.replaceState(window.history.state, '', next);
    if (notify) window.dispatchEvent(new HashChangeEvent('hashchange'));
  }, []);
  // Old links, cached routes and old-form writes from screens all pass through here before
  // any other hash reader sees them; capture order runs this listener first.
  useLayoutEffect(() => {
    const redirect = () => redirectLegacyRoute(false);
    window.addEventListener('hashchange', redirect, { capture: true });
    return () =>
      window.removeEventListener('hashchange', redirect, { capture: true });
  }, [redirectLegacyRoute]);
  const redirectOrganization = redirectContext.current.organizationId;
  useLayoutEffect(() => {
    redirectLegacyRoute(true);
  }, [redirectLegacyRoute, redirectOrganization, campaign.id]);
  const [overlaysMounted, setOverlaysMounted] = useState(false);
  if (visibleModal && !overlaysMounted) setOverlaysMounted(true);
  function closeRoutedPanel() {
    const current = parseStudioRoute(window.location.hash);
    const next =
      current?.kind === 'settings' &&
      current.path[0] === 'organizations' &&
      current.path[2]
        ? studioRouteHref({
            ...current,
            path: current.path.slice(0, 2),
            query: new URLSearchParams(),
          })
        : studioNavigationWithoutPanel(window.location.hash);
    if (next !== window.location.hash) window.location.hash = next;
  }
  const [uploadingImages, setUploadingImages] = useState(false);
  const uploadingSession = useRef<number | null>(null);
  const voiceUploadInput = useRef<HTMLInputElement>(null);
  const voiceUpload = useRef<{
    session: number;
    controller: AbortController;
  } | null>(null);
  const voiceCreation = useRef<{
    session: number;
    promise: Promise<Campaign>;
  } | null>(null);
  const voiceGreeting = useRef<{
    session: number;
    messages: import('@/lib/document').DesignMessage[];
  } | null>(null);
  const [voiceImages, setVoiceImages] = useState<{
    session: number;
    images: ImageAttachment[];
    pending: PendingChatImage[];
    error: string | null;
  } | null>(null);
  const [voiceJournal, setVoiceJournal] = useState<{
    session: number;
    messages: StoredEventMessage[];
  } | null>(null);
  const [designProgress, setDesignProgress] = useState('Working…');
  const [workingDesignId, setWorkingDesignId] = useState('');
  const jobLock = useRef(false);
  const jobSession = useRef(0);
  const recoverJobs = useRef<() => Promise<void>>(async () => {});
  const [workingCanvas, setWorkingCanvas] = useState<DesignCanvas | null>(null);
  const [pendingCanvasSelection, setPendingCanvasSelection] = useState<
    string | null
  >(null);
  const [generationPreview, setGenerationPreview] = useState<{
    sourceId: string;
    document?: Campaign['document'];
    image?: GenerationPreview;
  } | null>(null);
  const activeBusy =
    busy &&
    !uploadingImages &&
    (workingDesignId === campaign.id || !workingDesignId) &&
    (campaign.id !== 'draft' || jobSession.current === getSession());
  const visiblePreview =
    activeBusy && generationPreview?.sourceId === campaign.id
      ? generationPreview
      : null;
  const canvases = useMemo(() => canvasesFor(campaign), [campaign]);
  const activeCanvasId = canvasId(campaign);
  const activeCanvas =
    canvases.find((canvas) => canvas.id === activeCanvasId) ?? canvases[0];
  const hasCanvas =
    canvases.length > 1 ||
    canvases.some((canvas) => canvas.document.layers.length > 0) ||
    (activeBusy && !!workingCanvas);
  useEffect(() => {
    if (
      busy ||
      loadingCampaign ||
      workspace.loading ||
      workspace.error ||
      !selectedCampaignId
    )
      return;
    if (campaignScope !== selectedCampaignId)
      selectCampaign(selectedCampaignId);
    // Keep saved designs in their own campaigns. Empty drafts and legacy
    // unassigned work resume in the most recently used available campaign.
    if (
      !isCampaign ||
      (hasActiveCampaign && (!isNewDesign || hasCanvas)) ||
      campaign.campaignId === selectedCampaignId
    )
      return;
    change(
      (c) => ({
        ...c,
        campaignId: selectedCampaignId,
        teamId: eventTeamId(
          workspace.index.teams,
          selectedCampaignId,
          c.teamId,
        ),
      }),
      false,
    );
  }, [
    isCampaign,
    isNewDesign,
    hasCanvas,
    busy,
    loadingCampaign,
    workspace.loading,
    workspace.error,
    campaignScope,
    selectedCampaignId,
    campaign.campaignId,
    workspace.index.teams,
    hasActiveCampaign,
    selectCampaign,
    change,
  ]);
  const previewCanvas = activeBusy ? workingCanvas : null;
  const boardCanvases = useMemo(() => {
    if (!previewCanvas) return canvases;
    const next = {
      ...previewCanvas,
      document: visiblePreview?.document ?? previewCanvas.document,
    };
    return canvases.some((canvas) => canvas.id === next.id)
      ? canvases.map((canvas) => (canvas.id === next.id ? next : canvas))
      : [...canvases, next];
  }, [canvases, previewCanvas, visiblePreview]);
  const activeCanvasWorking =
    activeBusy && workingCanvas?.id === activeCanvasId;
  function activateCanvas(id: string) {
    if (id === workingCanvas?.id) setPendingCanvasSelection(id);
    else setPendingCanvasSelection(null);
    if (canvases.some((canvas) => canvas.id === id))
      change((c) => selectCanvas(c, id), false);
  }
  function revealWorkspace(canvas: DesignCanvas) {
    setPendingCanvasSelection(canvas.id);
    if (
      !hasCanvas &&
      !settings.reduceMotion &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      document.startViewTransition
    ) {
      const transition = document.startViewTransition(() =>
        flushSync(() => setWorkingCanvas(canvas)),
      );
      void transition.finished.catch(() => {});
    } else setWorkingCanvas(canvas);
  }
  const [services, setServices] = useState<Services>({
      ai: false,
      social: false,
      publishing: false,
    }),
    [serviceLoaded, setServiceLoaded] = useState(false),
    [accounts, setAccounts] = useState<Account[]>([]),
    [accountsLoaded, setAccountsLoaded] = useState(false);
  const sharingContext = useRef({ services, accounts, organizationDefaults });
  useLayoutEffect(() => {
    sharingContext.current = { services, accounts, organizationDefaults };
  }, [services, accounts, organizationDefaults]);
  // Reviews and canonical request identities live for this authenticated Studio
  // session, including across the renders between Preview and Confirm.
  const [loadShareAgent] = useState(() => {
    let pending:
      | Promise<ReturnType<typeof createShareAgentAdapter>>
      | undefined;
    return () =>
      (pending ??= import('@/lib/share-agent-adapter')
        .then(({ createShareAgentAdapter }) =>
          createShareAgentAdapter({
            getCampaign: getCurrent,
            change: (update) => change(update, 'force'),
            save,
            getAccounts: () => sharingContext.current.accounts,
            getAccountChoice: () =>
              resolveShareAccountChoice(
                getCurrent(),
                sharingContext.current.organizationDefaults,
              ),
            services: () => sharingContext.current.services,
            cache,
            onReceipts: (receipts) => {
              for (const receipt of receipts)
                if (receipt.designId)
                  cache.remember('has-activity:' + receipt.designId, true);
              cache.invalidatePrefix('/api/social/analytics?');
              const currentId = getCurrent().id;
              if (receipts.some((receipt) => receipt.designId === currentId))
                setActivityState({ designId: currentId, hasActivity: true });
            },
          }),
        )
        .catch((error) => {
          pending = undefined;
          throw error;
        }));
  });
  const activityDesignId = campaign.revision > 0 ? campaign.id : '';
  const [activityState, setActivityState] = useState<{
    designId: string;
    hasActivity: boolean | null;
  }>({ designId: '', hasActivity: null });
  const hasSocialActivity = !activityDesignId
    ? false
    : activityState.designId === activityDesignId
      ? activityState.hasActivity
      : (cache.peek<boolean>('has-activity:' + activityDesignId) ?? null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [pendingImages, setPendingImages] = useState<{
    session: number;
    images: PendingChatImage[];
  } | null>(null);
  useEffect(() => {
    // Prevent a rejected file drop anywhere in the studio from replacing the app.
    const preventFileNavigation = (event: DragEvent) => {
      if (
        event.dataTransfer &&
        Array.from(event.dataTransfer.types).includes('Files')
      )
        event.preventDefault();
    };
    window.addEventListener('dragover', preventFileNavigation);
    window.addEventListener('drop', preventFileNavigation);
    return () => {
      window.removeEventListener('dragover', preventFileNavigation);
      window.removeEventListener('drop', preventFileNavigation);
    };
  }, []);
  const pendingDesign = useRef<{
    brief: string;
    campaignId: string;
    document: Campaign['document'];
    result: DesignResult;
  } | null>(null);
  useEffect(() => {
    if (eventRoute?.eventId === 'draft' && campaign.revision > 0) {
      window.history.replaceState(
        window.history.state,
        '',
        studioRouteHref({ ...eventRoute, eventId: campaign.id }),
      );
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
  }, [campaign.id, campaign.revision, eventRoute]);
  useEffect(() => {
    if (!routeCampaignId || routeCampaignId === campaign.id) return;
    let live = true;
    const controller = new AbortController();
    void (async () => {
      try {
        if (document.activeElement instanceof HTMLElement)
          document.activeElement.blur();
        const [, next] = await Promise.all([
          save(),
          readDesign(cache, routeCampaignId, routeRevision, controller.signal),
        ]);
        if (live) {
          load(next);
          selectCampaign(next.campaignId ?? null);
          setSelectedTeamId(
            eventTeamId(workspace.index.teams, next.campaignId, next.teamId),
          );
          setBrandReview(null);
          setBrief(
            next.composerDraft || (busy ? '' : interruptedDesignBrief(next)),
          );
          pendingDesign.current = null;
        }
      } catch (error) {
        if (live) {
          toast.error((error as Error).message);
          window.history.replaceState(
            null,
            '',
            campaign.revision > 0 ? '#event/' + campaign.id : '#events',
          );
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        }
      }
    })();
    return () => {
      live = false;
      controller.abort();
    };
  }, [
    routeCampaignId,
    routeRevision,
    campaign.id,
    campaign.revision,
    load,
    save,
    busy,
    cache,
    selectCampaign,
    workspace.index.teams,
  ]);
  useEffect(() => {
    if (!activityDesignId) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      void cache
        .read(
          'has-activity:' + activityDesignId,
          async (sharedSignal) => {
            const result = await api<{ deliveries: SocialDelivery[] }>(
              `/api/publish?design=${encodeURIComponent(activityDesignId)}&limit=1`,
              { signal: sharedSignal },
            );
            return result.deliveries.length > 0;
          },
          false,
          controller.signal,
        )
        .then((result) => {
          if (!controller.signal.aborted)
            setActivityState({
              designId: activityDesignId,
              hasActivity: result,
            });
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setActivityState({
              designId: activityDesignId,
              hasActivity: false,
            });
        });
    });
    return () => controller.abort();
  }, [activityDesignId, cache]);
  async function refreshAccounts() {
    const r = await api<SocialAccountsResponse>('/api/accounts?refresh=1');
    setAccounts(r.accounts);
    cache.remember('/api/accounts', r);
    setAccountsLoaded(true);
    setServices((s) => ({
      ...s,
      social: r.configured,
      publishing: r.publishing,
      socialSandbox: r.sandbox,
    }));
  }
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const connectionReturn = new URLSearchParams(location.search);
    const returned = connectionReturn.get('social_connected') === '1';
    const loadAccounts = async () => {
      const requestId = connectionReturn.get('social_request');
      if (returned && requestId && /^[a-f0-9-]{36}$/.test(requestId))
        await api('/api/accounts/connection', {
          method: 'POST',
          body: JSON.stringify({ requestId }),
        });
      return cache.read(
        '/api/accounts',
        (sharedSignal) =>
          api<SocialAccountsResponse>(
            returned ? '/api/accounts?refresh=1' : '/api/accounts',
            { signal: sharedSignal },
          ),
        returned,
        controller.signal,
      );
    };
    let accountServices: Partial<Services> = {};
    void api<Services>('/api/status')
      .then((status) => {
        if (live) setServices({ ...status, ...accountServices });
      })
      .catch(() => {
        if (live)
          toast.error(
            'Some services could not be reached. Your saved designs are still available.',
          );
      })
      .finally(() => {
        if (live) setServiceLoaded(true);
      });
    void loadAccounts()
      .then((accounts) => {
        if (live) {
          setAccounts(accounts.accounts);
          accountServices = {
            social: accounts.configured,
            publishing: accounts.publishing,
            socialSandbox: accounts.sandbox,
            socialProvider: accounts.provider,
          };
          setServices((previous) => ({
            ...previous,
            ...accountServices,
          }));
          if (returned) {
            // Success shows itself in Share's refreshed account row; only a failure needs words.
            if (
              connectionReturn.get('failure') === 'true' ||
              connectionReturn.has('error_code')
            )
              toast.error(
                'The connection was not completed. Your saved draft is ready to continue.',
              );
            const clean = new URL(location.href);
            for (const key of [
              'social_connected',
              'social_request',
              'failure',
              'error',
              'error_code',
              'id',
              'platform_id',
              'profile_id',
            ])
              clean.searchParams.delete(key);
            history.replaceState(history.state, '', clean);
          }
        }
      })
      .catch(() => {
        if (live) {
          toast.error(
            'Connections could not be reached. Refresh connections to try again.',
          );
        }
      })
      .finally(() => {
        if (live) setAccountsLoaded(true);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [cache]);
  useEffect(() => {
    if (!serviceLoaded) return;
    const check = () => void recoverJobs.current();
    check();
    const timer = window.setInterval(check, 30000);
    window.addEventListener('online', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [serviceLoaded]);
  function startUpload() {
    if (!busy && hasActiveCampaign) uploadInput.current?.click();
  }
  async function upload(files: File[], destinationId?: string) {
    if (!files.length) return;
    if (busy || jobLock.current || commandLock.current || loadingCampaign) {
      toast.error(
        'Wait for the current request to finish before attaching an image.',
      );
      return;
    }
    const inputError = imageAttachmentBatchError(
      files,
      destinationId && destinationId !== getCurrent().id
        ? 0
        : (getCurrent().attachments?.length ?? 0),
    );
    if (inputError) {
      toast.error(inputError);
      return;
    }
    jobLock.current = true;
    jobSession.current = getSession();
    const initialSession = getSession();
    uploadingSession.current = initialSession;
    setUploadingImages(true);
    setBusy(true);
    const previews: PendingChatImage[] = [];
    try {
      for (const file of files) {
        if (
          !imageAttachmentType(
            new Uint8Array(await file.slice(0, 12).arrayBuffer()),
          )
        )
          throw Error(IMAGE_ATTACHMENT_ERROR);
      }
      if (getSession() !== initialSession)
        throw Error(
          'The open chat changed. Drop your images into the intended chat again.',
        );
      let source = await save();
      if (getSession() !== initialSession)
        throw Error(
          'The open chat changed. Drop your images into the intended chat again.',
        );
      let uploadSession = getSession();
      if (destinationId && destinationId !== source.id) {
        const route = location.hash;
        source = await api<Campaign>(
          '/api/designs/' + encodeURIComponent(destinationId),
        );
        const groupId = source.campaignId || selectedCampaignId;
        if (
          !workspace.index.campaigns.some(
            (group) => group.id === groupId && !group.archived,
          )
        )
          throw Error('Choose an active project before attaching images.');
        source = { ...source, campaignId: groupId };
        if (getSession() === uploadSession && location.hash === route) {
          load(source);
          selectCampaign(source.campaignId ?? null);
          setBrief(source.composerDraft || interruptedDesignBrief(source));
          pendingDesign.current = null;
          setModal('');
          navigateStudio('design', source.id);
          uploadSession = getSession();
        } else uploadSession = -1;
      } else if (destinationId) {
        // The selected chat may be hidden behind Accounts or Settings.
        setModal('');
        navigateStudio('design', source.id);
      }
      uploadingSession.current = uploadSession;
      if (
        !workspace.index.campaigns.some(
          (group) => group.id === source.campaignId && !group.archived,
        )
      )
        throw Error('Choose an active project before attaching images.');
      const limitError = imageAttachmentBatchError(
        files,
        source.attachments?.length ?? 0,
      );
      if (limitError) throw Error(limitError);
      previews.push(
        ...files.map((file) => ({
          url: URL.createObjectURL(file),
          name: file.name,
          pending: true as const,
        })),
      );
      setPendingImages({ session: uploadSession, images: previews });
      // Capture the destination once. Navigation during upload cannot redirect a file.
      for (const [index, file] of files.entries()) {
        const form = new FormData();
        form.set('file', file);
        const asset = await api<ImageAttachment>('/api/assets', {
          method: 'POST',
          body: form,
        });
        if (getSession() === uploadSession) {
          change(
            (c) => ({ ...c, attachments: [...(c.attachments ?? []), asset] }),
            false,
          );
          setPendingImages({
            session: uploadSession,
            images: previews.slice(index + 1),
          });
          source = await save();
        } else {
          if (source.revision === 0)
            throw Error(
              'The new chat was closed before the upload finished. Attach the image again.',
            );
          const latest = await api<Campaign>('/api/designs/' + source.id);
          const error = imageAttachmentBatchError(
            [file],
            latest.attachments?.length ?? 0,
          );
          if (error) throw Error(error);
          await api('/api/designs/' + latest.id, {
            method: 'PUT',
            body: JSON.stringify({
              ...latest,
              campaignId: latest.campaignId || source.campaignId,
              attachments: [...(latest.attachments ?? []), asset],
            }),
          });
        }
        setPendingImages({
          session: uploadSession,
          images: previews.slice(index + 1),
        });
      }
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      previews.forEach((image) => URL.revokeObjectURL(image.url));
      setPendingImages(null);
      uploadingSession.current = null;
      setUploadingImages(false);
      jobLock.current = false;
      setBusy(false);
      workspace.refresh();
    }
  }
  async function openCampaign(next: Campaign, stay = false) {
    await save();
    if (next.id === getCurrent().id && next.revision < getCurrent().revision)
      next = getCurrent();
    load(next);
    setBrandReview(null);
    selectCampaign(next.campaignId ?? null);
    setSelectedTeamId(
      eventTeamId(workspace.index.teams, next.campaignId, next.teamId),
    );
    pendingDesign.current = null;
    setModal('');
    setBrief(next.composerDraft || (busy ? '' : interruptedDesignBrief(next)));
    if (!stay) navigateStudio('plan', next.id);
  }
  async function campaignAction(
    id: string,
    action: CampaignAction,
    name?: string,
  ) {
    if (
      busy &&
      id === workingDesignId &&
      (action === 'delete' || action === 'discard')
    )
      throw Error('Wait for this design to finish before deleting it.');
    if (
      (action === 'rename' && name === undefined) ||
      action === 'delete' ||
      action === 'discard'
    ) {
      const row = workspace.index.designs.find((row) => row.id === id);
      setWorkspaceDialog({
        kind: action === 'rename' ? 'rename' : 'delete-design',
        id,
        name: row?.name ?? getCurrent().name,
        draft: !!row?.draft || action === 'discard',
      });
      return;
    }
    if (action === 'duplicate') {
      void loadEventCopy();
      await save();
      setCopyEventId(id);
      return;
    }
    await save();
    const current = getCurrent();
    const target =
      current.id === id ? current : await api<Campaign>('/api/campaigns/' + id);
    const update =
      action === 'archive'
        ? { archived: !target.archived }
        : action === 'rename'
          ? { name: name! }
          : action === 'pin'
            ? { pinned: !target.pinned, settled: false }
            : {
                settled: !eventIsSettled(target),
                pinned: false,
                lifecycle: {
                  ...target.lifecycle,
                  settlement: eventIsSettled(target)
                    ? ('active' as const)
                    : ('settled' as const),
                },
              };
    if (current.id === id) {
      change((c) => ({ ...c, ...update }), 'force');
      await save();
    } else {
      await api('/api/campaigns/' + id, {
        method: 'PUT',
        body: JSON.stringify({ ...target, ...update }),
      });
      cache.invalidate(designCacheKey(id));
    }
    workspace.refresh();
  }
  async function newDesign(groupId = selectedCampaignId, stay = false) {
    if (workspace.loading)
      throw Error(
        'Your organizations are still loading. Try again in a moment.',
      );
    const destination = groupId ?? selectedCampaignId;
    if (!destination) {
      if (workspace.error)
        throw Error('Your organizations could not be loaded. Try again.');
      createCampaign();
      return;
    }
    await openCampaign(
      {
        ...blankCampaign('Untitled event', destination),
        teamId: eventTeamId(workspace.index.teams, destination, selectedTeamId),
      },
      stay,
    );
    setBrief('');
    return true;
  }
  async function groupAction(group: CampaignGroup, action: GroupAction) {
    if (action === 'delete') {
      if (
        busy &&
        workspace.index.designs.some(
          (row) => row.id === workingDesignId && row.campaignId === group.id,
        )
      )
        throw Error(
          'Wait for the poster in this organization to finish before deleting it.',
        );
      setWorkspaceDialog({
        kind: 'delete-campaign',
        id: group.id,
        name: group.name,
      });
      return;
    }
    await api('/api/campaign-groups/' + group.id, {
      method: 'PUT',
      body: JSON.stringify({ ...group, pinned: !group.pinned }),
    });
    workspace.refresh();
  }
  async function confirmWorkspaceAction(name: string) {
    const action = workspaceDialog;
    if (!action) return;
    if (action.kind === 'rename')
      return campaignAction(action.id, 'rename', name);
    const current = await save();
    if (action.kind === 'delete-design') {
      const id = action.id === 'draft' ? current.id : action.id;
      const target =
        current.id === id ? current : await api<Campaign>('/api/designs/' + id);
      if (target.revision > 0)
        await api('/api/designs/' + id, {
          method: 'DELETE',
          body: JSON.stringify({ revision: target.revision }),
        });
      cache.invalidate(designCacheKey(id));
      if (current.id === id) {
        load(blankCampaign('Untitled event', selectedCampaignId));
        setBrief('');
        navigateStudio('design', 'draft');
      }
      toast.success(action.draft ? 'Draft discarded.' : 'Design deleted.');
    } else {
      const group = await api<CampaignGroup>(
        '/api/campaign-groups/' + action.id,
      );
      await api('/api/campaign-groups/' + action.id, {
        method: 'DELETE',
        body: JSON.stringify({ revision: group.revision }),
      });
      for (const row of workspace.index.designs)
        if (row.campaignId === action.id)
          cache.invalidate(designCacheKey(row.id));
      if (selectedCampaignId === action.id) selectCampaign(null);
      if (current.campaignId === action.id) {
        load(blankCampaign());
        setBrief('');
      }
      navigateStudio('campaigns', '');
      toast.success('Project and its designs deleted.');
    }
    workspace.refresh();
  }
  async function storeDesignResult(
    original: Campaign,
    result: DesignResult,
    update: (value: Campaign) => Campaign,
    resultCanvasId?: string,
    consume: (value: Campaign) => Campaign = (value) => value,
  ) {
    // Acceptance may have been observed in another tab/session. Compare the
    // source and current Event after consuming only this job's exact inputs.
    original = consume(original);
    const unfinished = !!update(original).generation?.recovery;
    const completedAt = new Date(
      result.job
        ? Date.parse(result.job.createdAt) + (result.job.totalMs ?? 0)
        : Date.now(),
    ).toISOString();
    const updateWithCompletion = (value: Campaign): Campaign => {
      const updated = update(value);
      const next = {
        ...updated,
        event: generatedEventFacts(original, value, updated.event),
      };
      return unfinished
        ? next
        : {
            ...next,
            generation: {
              ...(next.generation ?? {
                pipeline: 'image-chat-v1',
                timings: result.timings ?? {},
              }),
              completedAt,
              // The wording this poster was made from, so the event page notices when the event moves.
              facts: {
                date: next.event.date.slice(0, 200),
                time: next.event.time.slice(0, 150),
                venue: next.event.venue.slice(0, 300),
              },
            },
          };
    };
    const canStore = (value: Campaign) =>
      resultCanvasId
        ? value.id === original.id && canvasesFor(value).length < 12
        : canApplyDesignResult(
            {
              ...original,
              event: value.event,
              eventUpdates: value.eventUpdates,
            },
            consume(value),
          );
    const apply = (value: Campaign) =>
      resultCanvasId
        ? appendDesignResult(
            consume(value),
            original,
            updateWithCompletion,
            resultCanvasId,
          )
        : applyCanvasResult(consume(value), original, updateWithCompletion);
    const current = getCurrent();
    if (current.id === original.id) {
      if (canStore(current)) {
        change(apply, 'force');
        setWorkingCanvas(null);
        await save();
        return;
      }
      // Never read an older server revision to decide whether local unsaved work is safe to replace.
      if (canvasesFor(current).length < 12) {
        change(
          (c) => ({
            ...appendCanvasResult(
              consume(c),
              {
                ...original,
                generation: updateWithCompletion(original).generation,
              },
              result.document,
              unfinished ? 'Unfinished version' : 'Generated version',
            ),
            messages: designTranscript(c.messages, {
              id: crypto.randomUUID(),
              role: 'assistant',
              text: unfinished
                ? 'Your edits are kept. The unfinished draft is beside them on the canvas.'
                : 'Your edits are kept. The generated version is beside them on the canvas.',
            }),
          }),
          'force',
        );
        setWorkingCanvas(null);
        await save();
        toast.success(
          unfinished
            ? 'Your edits are kept. The unfinished draft was saved beside them.'
            : 'Your edits are kept. The generated version is beside them.',
        );
        return;
      }
    } else {
      // Recheck after navigation and a server revision conflict; never force a stale write.
      for (let attempt = 0; attempt < 2; attempt++) {
        const latest = await api<Campaign>('/api/designs/' + original.id);
        if (getCurrent().id === original.id)
          return storeDesignResult(original, result, update, resultCanvasId);
        if (!canStore(latest)) break;
        try {
          const saved = await api<Campaign>('/api/designs/' + latest.id, {
            method: 'PUT',
            body: JSON.stringify(apply(latest)),
          });
          workspace.refresh();
          toast.success(
            unfinished
              ? 'Your draft was saved. It needs finishing.'
              : 'Your poster is ready.',
            {
              action: {
                label: 'Open',
                onClick: () =>
                  void openCampaign(saved).catch((e) => toast.error(e.message)),
              },
            },
          );
          return;
        } catch (error) {
          if ((error as { status?: number }).status !== 409) throw error;
        }
      }
    }
    const saved = await api<Campaign>('/api/designs', {
      method: 'POST',
      body: JSON.stringify(
        syncCanvases({
          ...updateWithCompletion(original),
          id: 'draft',
          revision: 0,
          name: resolvedDesignTitle(
            original.name,
            original.name,
            result.event.title,
          ),
        }),
      ),
    });
    workspace.refresh();
    toast.success(
      'The result was saved as a separate version to keep your newer work.',
      {
        action: {
          label: 'Open',
          onClick: () =>
            void openCampaign(saved).catch((e) => toast.error(e.message)),
        },
      },
    );
  }

  function completedResult(job: GenerationJobDetail): DesignResult {
    if (!job.result) throw Error('The completed poster result is unavailable.');
    return {
      ...job.result,
      event: job.source.event,
      timings: {
        ...job.result.timings,
        ...(job.totalMs === undefined ? {} : { total_ms: job.totalMs }),
      },
      job,
    };
  }

  function generationReceipt(
    value: Campaign,
    job: GenerationJobDetail,
    timings: Record<string, number> = {},
  ): NonNullable<Campaign['generation']> {
    return {
      ...(value.generation ?? {
        pipeline: 'image-chat-v1',
        timings,
      }),
      timings,
      jobId: job.id,
    };
  }

  async function storeGenerationFailure(job: GenerationJobDetail) {
    const failureText =
      job.failure?.error ??
      'Irsal couldn’t finish that request. Please try again.';
    const original = job.source;
    if (job.operation.kind === 'format') {
      const result: DesignResult = {
        document: original.document,
        event: original.event,
        reflow: true,
        message: failureText,
        timings: job.failure?.timings,
      };
      const update = (value: Campaign): Campaign => ({
        ...value,
        document: result.document,
        generation: {
          pipeline: 'visual-direction-v3',
          timings: result.timings ?? {},
          jobId: job.id,
          recovery: {
            kind: 'completion',
            brief: original.brief,
            feedback: failureText.slice(0, 2400),
            reviewed: [],
            reflow: true,
          },
        },
        messages: designTranscript(value.messages, {
          id: crypto.randomUUID(),
          role: 'assistant',
          text:
            'This format needs finishing. Your original poster is kept. ' +
            failureText,
        }),
      });
      await storeDesignResult(original, result, update);
      return;
    }

    const restoreComments = (value: Campaign) => ({
      ...value,
      imageComments: [
        ...(value.imageComments ?? []),
        ...job.comments.filter(
          (comment) =>
            !(value.imageComments ?? []).some((item) => item.id === comment.id),
        ),
      ].slice(-72),
    });
    const update = (value: Campaign, ownsComposer: boolean): Campaign => {
      const restored = withoutPosterChoice(
        restoreComments(value),
        job.operation.resultCanvasId ?? job.operation.targetCanvasId,
      );
      return {
        ...restored,
        composerDraft:
          restored.composerDraft || (ownsComposer ? job.brief : ''),
        generation: generationReceipt(
          restored,
          job,
          job.failure?.timings ?? restored.generation?.timings ?? {},
        ),
        messages: designTranscript(restored.messages, {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: failureText,
        }),
      };
    };
    const current = getCurrent();
    if (current.id === original.id) {
      const ownsComposer = canvasId(current) === canvasId(original);
      change(update(current, ownsComposer), false);
      if (ownsComposer) setBrief(current.composerDraft || job.brief);
      await save();
      return;
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const latest = await api<Campaign>('/api/designs/' + original.id);
      try {
        await api('/api/designs/' + latest.id, {
          method: 'PUT',
          body: JSON.stringify(update(latest, false)),
        });
        workspace.refresh();
        return;
      } catch (error) {
        if ((error as { status?: number }).status !== 409) throw error;
      }
    }
    throw Error('Reopen this design to recover the failed request.');
  }

  async function settleGenerationJob(job: GenerationJobDetail) {
    let token: string;
    try {
      token = (await claimGenerationJob(job.id)).token;
    } catch (error) {
      if ((error as { status?: number }).status === 409) return false;
      throw error;
    }
    if (job.status === 'failed') await storeGenerationFailure(job);
    else {
      const result = completedResult(job);
      const original = job.source;
      if (job.operation.kind === 'format') {
        const consume = (value: Campaign) =>
          consumeGenerationInputs(
            value,
            canvasId(original),
            [],
            [],
            job.operation.userMessageId ? original.composerDraft : undefined,
          );
        const update = (value: Campaign): Campaign => ({
          ...consume(value),
          document: result.document,
          messages: designTranscript(value.messages, {
            id: crypto.randomUUID(),
            role: 'assistant',
            text:
              FORMATS[job.format].label +
              ' is ready beside your original poster.',
            canvasIds: [job.operation.targetCanvasId],
          }),
          generation: {
            pipeline: 'visual-direction-v3',
            timings: result.timings ?? {},
            jobId: job.id,
          },
        });
        await storeDesignResult(original, result, update, undefined, consume);
      } else {
        const consume = (value: Campaign) =>
          consumeGenerationInputs(
            value,
            canvasId(original),
            job.comments,
            job.assets ??
              (job.operation.userMessageId
                ? original.messages?.find(
                    (message) => message.id === job.operation.userMessageId,
                  )?.attachments
                : original.attachments
              )?.map((asset) => asset.url) ??
              [],
            original.composerDraft,
          );
        const made =
          job.operation.resultCanvasId ?? job.operation.targetCanvasId;
        const update = (value: Campaign): Campaign =>
          syncPosterChoice(
            reconcileEventContent(value, {
              ...consume(value),
              event: result.event,
              document: result.document,
              name: resolvedDesignTitle(
                value.name,
                original.name,
                result.event.title,
              ),
              // A poster to choose from joins its row instead of a message of its own.
              messages: value.posterChoice?.canvasIds.includes(made)
                ? value.messages
                : designTranscript(value.messages, {
                    id: crypto.randomUUID(),
                    role: 'assistant',
                    text: result.message,
                    canvasIds: [made],
                  }),
              generation: {
                pipeline: 'image-chat-v1',
                timings: result.timings ?? {},
                jobId: job.id,
              },
            }),
          );
        await storeDesignResult(
          original,
          result,
          update,
          job.operation.resultCanvasId,
          consume,
        );
      }
    }
    await acknowledgeGenerationJob(job.id, token).catch(() => {
      // The saved jobId lets the server acknowledge this safely on reconnect.
    });
    announceStudio(
      job.status === 'failed'
        ? 'Poster needs attention in ' + job.source.name
        : 'Poster ready in ' + job.source.name,
      job.status === 'failed' ? 'error' : 'success',
      studioNavigationHref('canvas', { eventId: job.source.id }),
    );
    return true;
  }

  async function recoverOutstandingGeneration() {
    if (jobLock.current) return;
    let pending;
    try {
      pending = await generationJobs();
    } catch {
      return;
    }
    if (!pending.length || jobLock.current) return;
    jobLock.current = true;
    jobSession.current = getSession();
    setBusy(true);
    setGenerationPreview(null);
    try {
      for (const item of pending) {
        setWorkingDesignId(item.designId);
        setWorkingCanvas(null);
        setGenerationPreview(null);
        setDesignProgress(item.progress || 'Creating your design…');
        const job = await waitForGenerationJob(
          item.id,
          setDesignProgress,
          (snapshot) => {
            setWorkingCanvas(generationJobCanvas(snapshot));
            if (snapshot.result)
              setGenerationPreview({
                sourceId: snapshot.designId,
                document: snapshot.result.document,
              });
          },
        );
        if (await settleGenerationJob(job))
          toast[job.status === 'succeeded' ? 'success' : 'error'](
            job.status === 'succeeded'
              ? 'Your poster is ready.'
              : (job.failure?.error ?? 'Generation needs attention.'),
          );
      }
    } catch (error) {
      toast[error instanceof GenerationStatusUnknownError ? 'info' : 'error'](
        (error as Error).message,
      );
    } finally {
      jobLock.current = false;
      setBusy(false);
      setWorkingCanvas(null);
      setGenerationPreview(null);
      setWorkingDesignId('');
      workspace.refresh();
    }
  }
  recoverJobs.current = recoverOutstandingGeneration;

  async function generateFormat(
    nextFormat: Format,
    sourceCanvasId: string,
    customSize?: { width: number; height: number },
    retryId?: string,
    shareSelection?: { destinationId?: string },
    execution?: AgentGeneration,
  ) {
    if (execution?.signal.aborted) return;
    if (busy || jobLock.current) return;
    if (!hasActiveCampaign) {
      toast.error('Choose an organization before creating a poster.');
      return;
    }
    const initial = getCurrent();
    const sourceCanvas = canvasesFor(initial).find(
      (canvas) => canvas.id === sourceCanvasId,
    );
    if (!sourceCanvas?.document.layers.length) {
      toast.error('The source poster is no longer available.');
      return;
    }
    if (!retryId && canvasesFor(initial).length >= 12) {
      toast.error('You can keep up to 12 designs in this workspace.');
      return;
    }
    if (!services.ai) {
      change((c) => {
        const next = addCanvas(
          c,
          sourceCanvasId,
          nextFormat,
          true,
          undefined,
          true,
        );
        const document = {
          ...next.document,
          preparedFormats: [nextFormat],
          ...(customSize
            ? {
                customSize,
                overrides: { ...next.document.overrides, custom: undefined },
              }
            : {}),
        };
        return {
          ...next,
          document,
          generation: undefined,
          canvases: next.canvases!.map((canvas) =>
            canvas.id === next.activeCanvasId
              ? { ...canvas, sourceCanvasId }
              : canvas,
          ),
        };
      }, 'force');
      setModal('');
      closeRoutedPanel();
      return;
    }
    jobLock.current = true;
    jobSession.current = getSession();
    setBusy(true);
    setWorkingDesignId(initial.id);
    setGenerationPreview(null);
    setDesignProgress('Preparing the new format…');
    setModal('');
    closeRoutedPanel();
    const targetId = retryId ?? crypto.randomUUID();
    let source: Campaign | undefined;
    const input = { ...selectCanvas(initial, sourceCanvasId) };
    const preparationSession = getSession();
    const assertActive = () => {
      execution?.signal.throwIfAborted();
      if (getSession() !== preparationSession || getCurrent().archived)
        throw new DOMException(
          'The selected Event changed or was archived.',
          'AbortError',
        );
    };
    try {
      // Load the current client code before adding a canvas or making a paid request.
      const { adaptDesign } = await import('@/lib/design-pipeline');
      assertActive();
      change((c) => {
        const added = retryId
          ? selectCanvas(c, retryId)
          : addCanvas(c, sourceCanvasId, nextFormat, false, targetId, true);
        const next = shareSelection
          ? selectShareCanvas(added, targetId, shareSelection.destinationId)
          : added;
        return {
          ...next,
          document: customSize
            ? { ...next.document, customSize }
            : next.document,
          canvases: next.canvases!.map((canvas) =>
            canvas.id === targetId
              ? {
                  ...canvas,
                  sourceCanvasId,
                  name: (
                    sourceCanvas.name +
                    ' · ' +
                    FORMATS[nextFormat].label
                  ).slice(0, 100),
                }
              : canvas,
          ),
          generation: {
            pipeline: 'image-chat-v1',
            timings: {},
            recovery: {
              kind: 'completion',
              brief: input.brief,
              feedback:
                'Format generation was interrupted. Resume to finish this poster.',
              reviewed: [],
              reflow: true,
            },
          },
        };
      }, 'force');
      setWorkingCanvas({
        ...canvasesFor(getCurrent()).find((canvas) => canvas.id === targetId)!,
        document: blankCampaign().document,
      });
      const requestSource = syncCanvases(getCurrent());
      const persisted = await save();
      source = {
        ...requestSource,
        id: persisted.id,
        revision: persisted.revision,
        updatedAt: persisted.updatedAt,
      };
      const original = source;
      assertActive();
      setWorkingDesignId(source.id);
      const sentDraft = execution
        ? initial.messages?.find(
            (message) => message.id === execution.userMessageId,
          )?.text
        : undefined;
      const consume = (value: Campaign) =>
        consumeGenerationInputs(value, targetId, [], [], sentDraft);
      const result = await adaptDesign(
        input,
        nextFormat,
        setDesignProgress,
        (draft) => {
          setGenerationPreview({
            sourceId: original.id,
            document: structuredClone(draft.document),
          });
        },
        customSize,
        {
          source: original,
          kind: 'format',
          inputCanvasId: sourceCanvasId,
          targetCanvasId: targetId,
          requestId: execution?.requestId,
          userMessageId: execution?.userMessageId,
          signal: execution?.signal,
          assertActive,
          onAccepted: (job) => {
            if (execution && getCurrent().id === original.id) {
              change(consume, false);
              if (canvasId(getCurrent()) === targetId)
                setBrief((draft) => (draft === sentDraft ? '' : draft));
              void save().catch((error) =>
                toast.error((error as Error).message),
              );
            }
            execution?.onAccepted(job);
          },
        },
      );
      if (result.job) {
        await settleGenerationJob(result.job);
        execution?.onResult({
          status: 'completed',
          summary: 'The new poster size is ready.',
          canvasIds: [targetId],
        });
        return;
      }
      const update = (value: Campaign): Campaign => ({
        ...value,
        document: result.document,
        messages: designTranscript(value.messages, {
          id: crypto.randomUUID(),
          role: 'assistant',
          text:
            FORMATS[nextFormat].label +
            ' is ready beside your original poster.',
          canvasIds: [targetId],
        }),
        generation: {
          pipeline: 'visual-direction-v3',
          timings: result.timings ?? {},
        },
      });
      await storeDesignResult(original, result, update, undefined, consume);
      execution?.onResult({
        status: 'completed',
        summary: 'The new poster size is ready.',
        canvasIds: [targetId],
      });
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        execution?.onResult({
          status: 'cancelled',
          summary: 'The request stopped before submission. Your draft is kept.',
        });
        return;
      }
      execution?.onResult({
        status: 'failed',
        summary: (error as Error).message,
      });
      if (error instanceof GenerationStatusUnknownError) {
        toast.info(error.message);
        return;
      }
      if (
        !source &&
        /dynamically imported module|Importing a module script|Loading chunk/i.test(
          (error as Error).message,
        )
      ) {
        await save().catch(() => {});
        toast.error(
          'Irsal was updated. Reload to continue preparing this size.',
          {
            duration: Infinity,
            action: {
              label: 'Save & reload',
              onClick: () => {
                void save()
                  .then(() => window.location.reload())
                  .catch((e) => toast.error(e.message));
              },
            },
          },
        );
        return;
      }
      const durableJob = (
        error as Error & { generationJob?: GenerationJobDetail }
      ).generationJob;
      if (durableJob) {
        try {
          await settleGenerationJob(durableJob);
        } catch (saveError) {
          toast.error((saveError as Error).message);
        }
        toast.error(durableJob.failure?.error ?? (error as Error).message);
        return;
      }
      const draft = (error as Error & { draft?: DesignResult }).draft;
      const failureText = (error as Error).message;
      if (source) {
        const original = source;
        const result: DesignResult = {
          ...(draft ?? {
            document: original.document,
            event: original.event,
            reflow: true,
          }),
          message: failureText,
        };
        const update = (value: Campaign): Campaign => ({
          ...value,
          document: result.document,
          generation: {
            pipeline: 'visual-direction-v3',
            timings: result.timings ?? {},
            recovery: {
              kind: 'completion',
              brief: input.brief,
              feedback: result.message.slice(0, 2400),
              reviewed: result.reviewed ?? [],
              reflow: result.reflow,
            },
          },
          messages: designTranscript(value.messages, {
            id: crypto.randomUUID(),
            role: 'assistant',
            text:
              'This format needs finishing. Your original poster is kept. ' +
              result.message,
          }),
        });
        await storeDesignResult(original, result, update).catch((saveError) =>
          toast.error(saveError.message),
        );
      }
      toast.error(failureText);
    } finally {
      jobLock.current = false;
      setBusy(false);
      setWorkingCanvas(null);
      setGenerationPreview(null);
      setWorkingDesignId('');
      workspace.refresh();
    }
  }

  async function finishBrandReview(
    review: NonNullable<typeof brandReview>,
    selection: Partial<BrandSelection>,
  ) {
    if (
      review.execution?.signal.aborted ||
      getSession() !== review.session ||
      sessionRequestKey(getCurrent()) !== review.requestKey
    ) {
      setBrandReview(null);
      return;
    }
    setBrandReview(null);
    change(
      (current) => ({
        ...current,
        brandSelection: {
          colors: false,
          icon: false,
          logo: false,
          sponsorLogos: false,
          ...selection,
        },
      }),
      false,
    );
    await generate(review.text, false, review.execution);
  }

  async function reviewBrandAndGenerate(
    text: string,
    execution?: AgentGeneration,
  ) {
    if (execution?.signal.aborted) return;
    const source = getCurrent();
    if (commandLock.current || jobLock.current) return;
    const kit = activeGroup?.brandKit;
    // The Chat request carries explicit branding choices; no model decides here.
    const decision = resolveBrandRequest({
      kit: kit ? readBrandKit(kit) : undefined,
      use: execution?.useBranding,
      omit: execution?.omitBranding,
      hasPoster: !!source.document.layers.length,
      current: source.brandSelection,
    });
    if (!decision.available.length) {
      await generate(text, false, execution);
      return;
    }
    const review = {
      session: getSession(),
      requestKey: sessionRequestKey(source, execution ? undefined : text),
      text,
      selection: decision.selection,
      questions: decision.questions,
      logoOptions: decision.logoOptions,
      index: 0,
      execution,
    };
    if (review.questions.length) {
      setBrandReview(review);
      execution?.onResult({
        status: 'needs_confirmation',
        summary:
          'Choose which company logo to use in the branding question in Chat. No image request has been submitted.',
      });
    } else await finishBrandReview(review, decision.selection);
  }

  function consumeGenerationInputs(
    value: Campaign,
    sourceCanvasId: string,
    comments: ImageComment[],
    assets: string[],
    draft?: string,
  ): Campaign {
    return {
      ...value,
      // A comment may be edited while preparation or a source save is pending.
      // Consume only the captured version, retaining newer text or geometry.
      imageComments: value.imageComments?.filter(
        (comment) =>
          !comments.some(
            (sent) =>
              sent.id === comment.id &&
              sent.canvasId === comment.canvasId &&
              sent.sourceKey === comment.sourceKey &&
              sent.text === comment.text &&
              sent.point.x === comment.point.x &&
              sent.point.y === comment.point.y &&
              (sent.points?.length ?? 0) === (comment.points?.length ?? 0) &&
              (sent.points ?? []).every(
                (point, index) =>
                  point.x === comment.points![index].x &&
                  point.y === comment.points![index].y,
              ),
          ),
      ),
      attachments: value.attachments?.filter(
        (asset) => !assets.includes(asset.url),
      ),
      ...(draft !== undefined &&
      canvasId(value) === sourceCanvasId &&
      value.composerDraft === draft
        ? { composerDraft: '' }
        : {}),
    };
  }

  async function generate(
    text: string,
    isNew = false,
    execution?: AgentGeneration,
  ) {
    if (execution?.signal.aborted) return;
    if (isNew ? !selectedCampaignId : !hasActiveCampaign) {
      toast.error('Choose an organization before creating a poster.');
      return;
    }
    const pinnedMessage = getCurrent().messages?.find(
      (message) => message.id === execution?.userMessageId,
    );
    const queued = isNew
      ? []
      : structuredClone(
          commentsForCanvas(
            getCurrent().imageComments,
            canvasesFor(getCurrent()).find(
              (canvas) => canvas.id === canvasId(getCurrent()),
            )!,
          ),
        );
    const attachments = structuredClone(
      execution
        ? (execution.attachments ?? [])
        : (getCurrent().attachments ?? []),
    );
    const sentDraft = execution
      ? pinnedMessage?.text
      : (getCurrent().composerDraft ?? text);
    const requestText = commentInstructions(text, queued);
    if (
      !canSendImageRequest(text, queued) ||
      busy ||
      jobLock.current ||
      !services.ai
    )
      return;
    if (requestText.length > 10000) {
      toast.error('Keep your message and comments under 10,000 characters.');
      return;
    }
    if (
      !isNew &&
      getCurrent().document.layers.length &&
      canvasesFor(getCurrent()).length >= 12
    ) {
      toast.error(
        'This design has 12 posters. Remove one or start a new design before generating another version.',
      );
      return;
    }
    // Every poster to choose from needs room before any of them is requested.
    const room =
      12 -
      canvasesFor(getCurrent()).length +
      (getCurrent().document.layers.length ? 0 : 1);
    if (execution?.choices && execution.choices > room) {
      execution.onResult({
        status: 'unavailable',
        summary: `This event has room for ${Math.max(0, room)} more posters. Remove some before making ${execution.choices} to choose from.`,
      });
      return;
    }
    jobLock.current = true;
    jobSession.current = getSession();
    setBusy(true);
    setGenerationPreview(null);
    let source: Campaign | undefined;
    let preparationSession = getSession();
    const assertActive = () => {
      execution?.signal.throwIfAborted();
      if (getSession() !== preparationSession || getCurrent().archived)
        throw new DOMException(
          'The selected Event changed or was archived.',
          'AbortError',
        );
    };
    try {
      if (isNew) {
        await newDesign();
        preparationSession = getSession();
      }
      assertActive();
      const existingRequest =
        !execution?.userMessageId &&
        interruptedDesignBrief(getCurrent()) === requestText
          ? getCurrent().messages?.at(-1)
          : undefined;
      const requestMessage =
        !execution?.userMessageId && !existingRequest
          ? {
              id: crypto.randomUUID(),
              role: 'user' as const,
              text: requestText,
              attachments,
            }
          : undefined;
      const userMessageId =
        execution?.userMessageId ?? existingRequest?.id ?? requestMessage?.id;
      jobSession.current = getSession();
      const initialCanvas = canvasesFor(getCurrent()).find(
        (canvas) => canvas.id === canvasId(getCurrent()),
      )!;
      const resultCanvasId = initialCanvas.document.layers.length
        ? crypto.randomUUID()
        : undefined;
      const choices = execution?.choices
        ? await posterChoiceSlots(
            execution.requestId,
            execution.choices,
            initialCanvas.document.layers.length ? undefined : initialCanvas.id,
          )
        : undefined;
      const choiceId = 'choice:' + execution?.requestId;
      setWorkingDesignId(getCurrent().id);
      // Posters to choose from arrive in their row; Canvas keeps showing the current poster.
      if (!choices) revealWorkspace(
        initialCanvas.document.layers.length
          ? {
              ...initialCanvas,
              id: resultCanvasId!,
              name: initialCanvas.name + ' · In progress',
              document: {
                ...blankCampaign().document,
                customSize: initialCanvas.document.customSize,
              },
            }
          : initialCanvas,
      );
      setDesignProgress('Starting your design…');
      change(
        (c) => ({
          ...c,
          brief: c.brief || requestText,
          settled: false,
          generation: !c.document.layers.length
            ? {
                pipeline: 'image-chat-v1',
                timings: {},
                recovery: {
                  kind: 'concept',
                  brief: requestText,
                  feedback: 'Generation was interrupted. Send again to retry.',
                  reviewed: [],
                  reflow: false,
                },
              }
            : c.generation,
          messages: (() => {
            const messages = !requestMessage
              ? c.messages
              : designTranscript(c.messages, {
                  ...requestMessage,
                  branding: availableBrandParts(activeGroup?.brandKit).filter(
                    (part) => c.brandSelection?.[part] === true,
                  ),
                });
            return choices &&
              !messages?.some((message) => message.id === choiceId)
              ? designTranscript(messages, {
                  id: choiceId,
                  role: 'assistant',
                  text: '',
                  posterChoice: true,
                })
              : messages;
          })(),
          ...(choices && c.posterChoice?.id !== choiceId
            ? {
                posterChoice: {
                  id: choiceId,
                  canvasIds: choices.map((slot) => slot.canvasId),
                  createdAt: new Date().toISOString(),
                },
              }
            : {}),
        }),
        false,
      );
      const captured = syncCanvases(getCurrent());
      const persisted = await save();
      source = {
        ...captured,
        attachments,
        id: persisted.id,
        revision: persisted.revision,
        updatedAt: persisted.updatedAt,
      };
      const original = source;
      assertActive();
      setWorkingDesignId(original.id);
      const { generateDesign } = await import('@/lib/design-pipeline');
      assertActive();
      if (choices && execution) {
        const consume = (value: Campaign) =>
          consumeGenerationInputs(
            value,
            canvasId(original),
            queued,
            attachments.map((asset) => asset.url),
            sentDraft,
          );
        const made = await makePosterChoices(original, text, choices, {
          execution,
          generateDesign,
          queued,
          userMessageId,
          assertActive,
          consume,
          onAccepted: () => {
            if (getCurrent().id !== original.id) return;
            change(consume, false);
            if (canvasId(getCurrent()) === canvasId(original))
              setBrief((draft) => (draft === sentDraft ? '' : draft));
            void save().catch((error) => toast.error((error as Error).message));
          },
        });
        execution.onResult(
          made.length
            ? {
                status: 'completed',
                summary: `${made.length} posters are ready to choose from.`,
                canvasIds: made,
              }
            : {
                status: 'failed',
                summary: 'None of the posters to choose from could be made.',
              },
        );
        return;
      }
      const result = await generateDesign(
        original,
        text,
        false,
        setDesignProgress,
        (result) =>
          setGenerationPreview({
            sourceId: original.id,
            document: result.document,
          }),
        undefined,
        {
          formats: [original.canvasFormat ?? 'portrait'],
          comments: queued,
          resultCanvasId,
          requestId: execution?.requestId,
          userMessageId,
          signal: execution?.signal,
          assertActive,
          onAccepted: (job) => {
            if (getCurrent().id === original.id) {
              change(
                (current) =>
                  consumeGenerationInputs(
                    current,
                    canvasId(original),
                    queued,
                    attachments.map((asset) => asset.url),
                    sentDraft,
                  ),
                false,
              );
              if (canvasId(getCurrent()) === canvasId(original))
                setBrief((draft) => (draft === sentDraft ? '' : draft));
              void save().catch((error) =>
                toast.error((error as Error).message),
              );
            }
            execution?.onAccepted(job);
          },
          newIdea: execution?.newIdea,
        },
      );
      if (result.job) {
        await settleGenerationJob(result.job);
        execution?.onResult({
          status: 'completed',
          summary: 'Your poster is ready.',
          canvasIds: [resultCanvasId ?? canvasId(original)],
        });
        return;
      }
      const consume = (value: Campaign) =>
        consumeGenerationInputs(
          value,
          canvasId(original),
          queued,
          attachments.map((asset) => asset.url),
          sentDraft,
        );
      const update = (value: Campaign): Campaign =>
        reconcileEventContent(value, {
          ...consume(value),
          event: result.event,
          document: result.document,
          name: resolvedDesignTitle(
            value.name,
            original.name,
            result.event.title,
          ),
          messages: designTranscript(value.messages, {
            id: crypto.randomUUID(),
            role: 'assistant',
            text: result.message,
            canvasIds: [resultCanvasId ?? canvasId(original)],
          }),
          generation: {
            pipeline: 'image-chat-v1',
            timings: result.timings ?? {},
          },
        });
      await storeDesignResult(
        original,
        result,
        update,
        resultCanvasId,
        consume,
      );
      execution?.onResult({
        status: 'completed',
        summary: 'Your poster is ready.',
        canvasIds: [resultCanvasId ?? canvasId(original)],
      });
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        execution?.onResult({
          status: 'cancelled',
          summary:
            'The request stopped before submission. Your draft and comments are kept.',
        });
        return;
      }
      execution?.onResult({
        status: 'failed',
        summary: (error as Error).message,
      });
      if (error instanceof GenerationStatusUnknownError) {
        toast.info(error.message);
        return;
      }
      const durableJob = (
        error as Error & { generationJob?: GenerationJobDetail }
      ).generationJob;
      if (durableJob) {
        try {
          await settleGenerationJob(durableJob);
        } catch (saveError) {
          toast.error((saveError as Error).message);
        }
        toast.error(durableJob.failure?.error ?? (error as Error).message);
        return;
      }
      const message = (error as Error).message;
      const current = getCurrent();
      if (
        (!source && getSession() === jobSession.current) ||
        current.id === source?.id
      ) {
        const ownsComposer = !source || canvasId(current) === canvasId(source);
        change(
          {
            ...current,
            composerDraft: current.composerDraft || (ownsComposer ? text : ''),
            messages: execution
              ? current.messages
              : designTranscript(current.messages, {
                  id: crypto.randomUUID(),
                  role: 'assistant',
                  text: message,
                }),
          },
          false,
        );
        if (ownsComposer) setBrief(current.composerDraft || text);
      } else if (source && !execution) {
        try {
          const latest = await api<Campaign>('/api/designs/' + source.id);
          await api('/api/designs/' + latest.id, {
            method: 'PUT',
            body: JSON.stringify({
              ...latest,
              messages: designTranscript(latest.messages, {
                id: crypto.randomUUID(),
                role: 'assistant',
                text: message,
              }),
            }),
          });
        } catch {
          /* The original request is already in saved history. */
        }
      }
      toast.error(message);
    } finally {
      jobLock.current = false;
      setBusy(false);
      setWorkingCanvas(null);
      setGenerationPreview(null);
      setWorkingDesignId('');
      workspace.refresh();
    }
  }

  /**
   * Fresh posters to choose from: each is its own durable request, all submitted against one saved
   * revision before any is stored, then stored one at a time. An event without a poster fills its
   * empty canvas first so the rest can be added beside it.
   */
  async function makePosterChoices(
    original: Campaign,
    text: string,
    slots: PosterChoiceSlot[],
    options: {
      execution: AgentGeneration;
      generateDesign: typeof import('@/lib/design-pipeline').generateDesign;
      queued: ImageComment[];
      userMessageId?: string;
      assertActive: () => void;
      consume: (value: Campaign) => Campaign;
      onAccepted: () => void;
    },
  ) {
    const { execution, generateDesign } = options;
    const made: string[] = [];
    let source = original;
    let accepted = false;
    const phases = slots[0]!.inPlace ? [slots.slice(0, 1), slots.slice(1)] : [slots];
    for (const [step, phase] of phases.entries()) {
      if (!phase.length) continue;
      if (step) {
        // The rest are added beside the first poster, from the revision that saved it.
        const captured = syncCanvases(getCurrent());
        if (captured.id !== original.id || !captured.document.layers.length) break;
        const persisted = await save();
        source = {
          ...captured,
          attachments: [],
          id: persisted.id,
          revision: persisted.revision,
          updatedAt: persisted.updatedAt,
        };
      }
      const receipts = phase.map(() => {
        let resolve!: (job: GenerationJobSummary | null) => void;
        let reject!: (error: unknown) => void;
        const promise = new Promise<GenerationJobSummary | null>((done, fail) => {
          resolve = done;
          reject = fail;
        });
        return { promise, resolve, reject };
      });
      const runs = phase.map((slot, index) =>
        generateDesign(source, text, false, setDesignProgress, undefined, undefined, {
          formats: [source.canvasFormat ?? 'portrait'],
          comments: options.queued,
          resultCanvasId: slot.inPlace ? undefined : slot.canvasId,
          requestId: slot.requestId,
          userMessageId: options.userMessageId,
          signal: execution.signal,
          assertActive: options.assertActive,
          onAccepted: (job) => receipts[index]!.resolve(job),
          newIdea: true,
          choice: slot.index,
        }).then(
          (result) => {
            receipts[index]!.resolve(result.job ?? null);
            return result;
          },
          (error: unknown) => {
            receipts[index]!.reject(error);
            throw error;
          },
        ),
      );
      for (const run of runs) run.catch(() => {});
      for (const receipt of receipts) receipt.promise.catch(() => {});
      const submitted = await Promise.allSettled(
        receipts.map((receipt) => receipt.promise),
      );
      if (submitted.every((outcome) => outcome.status === 'rejected'))
        throw (submitted[0] as PromiseRejectedResult).reason;
      if (!accepted) {
        accepted = true;
        options.onAccepted();
        const job = submitted.find(
          (outcome): outcome is PromiseFulfilledResult<GenerationJobSummary> =>
            outcome.status === 'fulfilled' && !!outcome.value,
        )?.value;
        if (job) execution.onAccepted(job);
      }
      const results = await Promise.allSettled(runs);
      for (const [index, outcome] of results.entries()) {
        const slot = phase[index]!;
        if (outcome.status === 'fulfilled') {
          const result = outcome.value;
          if (result.job) await settleGenerationJob(result.job);
          else
            await storeDesignResult(
              source,
              result,
              (value) =>
                syncPosterChoice(
                  reconcileEventContent(value, {
                    ...options.consume(value),
                    event: result.event,
                    document: result.document,
                    name: resolvedDesignTitle(value.name, source.name, result.event.title),
                    generation: {
                      pipeline: 'image-chat-v1',
                      timings: result.timings ?? {},
                    },
                  }),
                ),
              slot.inPlace ? undefined : slot.canvasId,
              options.consume,
            );
          made.push(slot.canvasId);
          continue;
        }
        const error = outcome.reason as Error & { generationJob?: GenerationJobDetail };
        if (error instanceof GenerationStatusUnknownError) continue;
        if (error.generationJob) await settleGenerationJob(error.generationJob);
        else if (getCurrent().id === original.id) {
          change((value) => withoutPosterChoice(value, slot.canvasId), false);
          await save();
        }
      }
    }
    return made;
  }

  /** Use this: the chosen poster becomes the event poster everywhere and the selected one in Canvas. */
  function choosePosterForEvent(id: string) {
    change((value) => choosePoster(value, id), false);
    void save().catch((error) => toast.error((error as Error).message));
  }

  function saveImageComment(comment: ImageComment) {
    const current = getCurrent();
    const target = canvasesFor(current).find(
      (canvas) => canvas.id === comment.canvasId,
    );
    if (!target || canvasImageKey(target) !== comment.sourceKey) return;
    const existing = commentsForCanvas(current.imageComments, target);
    if (
      !existing.some((item) => item.id === comment.id) &&
      existing.length >= MAX_IMAGE_COMMENTS
    ) {
      toast.error('Send or remove a comment before adding another.');
      return;
    }
    change(
      (c) => ({
        ...c,
        imageComments: c.imageComments?.some((item) => item.id === comment.id)
          ? c.imageComments.map((item) =>
              item.id === comment.id ? comment : item,
            )
          : [...(c.imageComments ?? []), comment].slice(-72),
      }),
      false,
    );
  }
  function openChat() {
    const href =
      studioChatHref(window.location.hash, true) ??
      studioNavigationHref('chat', { eventId: campaign.id });
    if (href === window.location.hash) return;
    setChatOpenedAt(Date.now());
    window.history.pushState(
      { ...window.history.state, chatSheet: true },
      '',
      href,
    );
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  function closeChat() {
    const href = studioChatHref(window.location.hash, false);
    if (!href || href === window.location.hash) return;
    if (window.history.state?.chatSheet) {
      window.history.back();
      return;
    }
    window.history.replaceState(window.history.state, '', href);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  function navigate(next: StudioPage) {
    setModal('');
    if (next === 'chat') {
      openChat();
      return;
    }
    if (next === 'design' && eventRoute?.screen !== 'poster') {
      const current = getCurrent();
      if (canPersistDesign(current)) {
        selectCampaign(current.campaignId ?? null);
        setSelectedTeamId(
          eventTeamId(
            workspace.index.teams,
            current.campaignId,
            current.teamId,
          ),
        );
      } else
        change(
          (c) => ({
            ...c,
            campaignId: selectedCampaignId,
            teamId: eventTeamId(
              workspace.index.teams,
              selectedCampaignId,
              c.teamId,
            ),
          }),
          false,
        );
    }
    navigateStudio(next, campaign.id);
  }
  function chooseDraftCampaign(id: string) {
    selectCampaign(id);
    setSelectedTeamId(eventTeamId(workspace.index.teams, id, selectedTeamId));
    change(
      (c) => ({
        ...c,
        campaignId: id,
        teamId: eventTeamId(workspace.index.teams, id, c.teamId),
      }),
      false,
    );
  }
  function createCampaign(keepDraft = false) {
    setCreateCampaignForDraft(keepDraft);
    setCampaignDialog('new');
  }

  const assistantSession = getSession();
  const currentVoiceImages =
    voiceImages?.session === assistantSession ? voiceImages : null;
  const voiceUploading =
    voiceUpload.current?.session === assistantSession &&
    !!currentVoiceImages?.pending.length;
  useEffect(() => {
    if (
      voiceUpload.current &&
      (voiceUpload.current.session !== assistantSession || campaign.archived)
    ) {
      voiceUpload.current.controller.abort();
      voiceUpload.current = null;
    }
  }, [assistantSession, campaign.archived]);
  useEffect(() => () => voiceUpload.current?.controller.abort(), []);
  function assertAssistantEvent() {
    if (getSession() !== assistantSession)
      throw new Error('The selected event changed.');
  }
  async function executeStudioCommand(
    command: StudioCommand,
    context: StudioAgentExecution,
  ): Promise<StudioToolResult> {
    assertAssistantEvent();
    if (context.signal.aborted)
      return {
        status: 'cancelled',
        summary: 'The assistant stopped before this action.',
      };
    if (getCurrent().id !== command.eventId)
      throw new Error('The selected event changed.');
    if (
      getCurrent().archived &&
      !(
        command.tool === 'manage_workspace' &&
        command.args.action === 'restore_event' &&
        (command.args.targetId ?? command.eventId) === command.eventId
      )
    )
      throw new Error(
        'Restore this archived event before using other native actions.',
      );
    if (command.tool === 'navigate_studio') {
      const request = getCurrent().messages?.find(
        (message) =>
          message.role === 'user' && message.id === command.userMessageId,
      );
      if (
        !request ||
        explicitStudioNavigation(request.text, currentVoiceDestination()) !==
          command.args.destination
      )
        return {
          status: 'unavailable',
          summary:
            'Open a Studio view only when the organizer explicitly asks for that destination.',
        };
      const summary = applyStudioNavigation(command.args.destination);
      return summary
        ? { status: 'completed', summary }
        : {
            status: 'unavailable',
            summary: 'That view is unavailable for the current event.',
          };
    }
    const nativeContext: StudioWorkspaceContext = {
      cache,
      getCampaign: getCurrent,
      assertActive: assertAssistantEvent,
      change,
      save,
      refreshWorkspace: () => {
        workspace.refresh();
        void organizationDefaults.load(true);
      },
      openAccountControls: () => setOrganizationOpen('accounts'),
      undo,
      redo,
      canUndo,
      canRedo,
      busy,
    };
    if (
      command.tool === 'read_workspace' ||
      command.tool === 'manage_workspace'
    ) {
      const { executeWorkspaceCommand } =
        await import('@/lib/workspace-agent-adapter');
      assertAssistantEvent();
      const result = await executeWorkspaceCommand(
        command,
        context,
        nativeContext,
      );
      if (
        result.status === 'completed' &&
        command.tool === 'manage_workspace' &&
        command.args.action === 'assign_event'
      ) {
        assertAssistantEvent();
        selectCampaign(getCurrent().campaignId ?? null);
        setSelectedTeamId(getCurrent().teamId ?? null);
      }
      return result;
    }
    if (command.tool === 'read_library' || command.tool === 'manage_library') {
      const { executeLibraryCommand } =
        await import('@/lib/library-agent-adapter');
      assertAssistantEvent();
      return executeLibraryCommand(command, context, nativeContext);
    }
    if (command.tool === 'search_web' || command.tool === 'call_human') {
      const { executeResearchCommand } =
        await import('@/lib/research-agent-adapter');
      assertAssistantEvent();
      return executeResearchCommand(command, context, {
        ...nativeContext,
        openPhone: (uri) => window.location.assign(uri),
      });
    }
    if (
      command.tool === 'read_event_operations' ||
      command.tool === 'manage_event_operations'
    ) {
      const { executeEventOperationsCommand } =
        await import('@/lib/event-operations-agent-adapter');
      assertAssistantEvent();
      return executeEventOperationsCommand(command, context, {
        ...nativeContext,
        openEventOperationsControls: (control, targetId, organizationId) => {
          assertAssistantEvent();
          setAgentNativeControl({
            eventId: command.eventId,
            control,
            targetId,
            organizationId,
          });
        },
      });
    }
    if (command.tool === 'prepare_share' || command.tool === 'submit_share') {
      const adapter = await loadShareAgent();
      assertAssistantEvent();
      return adapter.execute(command, context);
    }
    if (
      command.tool === 'read_monitoring' ||
      command.tool === 'act_monitoring'
    ) {
      const { executeMonitoringCommand } =
        await import('@/lib/monitoring-agent-adapter');
      assertAssistantEvent();
      return executeMonitoringCommand(command, context, {
        cache,
        eventId: command.eventId,
        getCurrentEventId: () => getCurrent().id,
        getCurrentRevision: () => getCurrent().revision,
      });
    }
    if (command.tool === 'update_event' || command.tool === 'manage_posters') {
      const { executePosterCommand } =
        await import('@/lib/poster-agent-adapter');
      assertAssistantEvent();
      const result = await executePosterCommand(
        command,
        context,
        nativeContext,
      );
      if (
        result.status === 'completed' &&
        command.tool === 'manage_posters' &&
        command.args.action === 'select'
      ) {
        assertAssistantEvent();
        setPendingCanvasSelection(null);
      }
      return result;
    }
    if (command.tool === 'settings_choice') {
      const { section, key, value } = command.args;
      if (
        section === 'appearance' &&
        key === 'theme' &&
        ['light', 'dark', 'system'].includes(value)
      ) {
        updateSettings({ theme: value as 'light' | 'dark' | 'system' });
      } else if (
        section === 'appearance' &&
        key === 'reduceMotion' &&
        ['true', 'false'].includes(value)
      ) {
        updateSettings({ reduceMotion: value === 'true' });
      } else if (
        section === 'keybinds' &&
        STUDIO_COMMANDS.some((item) => item.id === key)
      ) {
        if (
          value &&
          (!/^(?:(?:Mod|Alt|Shift)\+)+(?:[A-Z0-9]|ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Enter|Escape|Tab|Space|Home|End|PageUp|PageDown|Backspace|Delete)$/.test(
            value,
          ) ||
            value.length > 80)
        )
          return {
            status: 'unavailable',
            summary: 'Use a shortcut such as Mod+K or Alt+2.',
          };
        const conflict = keybindConflict(
          keybindings,
          key as KeybindCommand,
          value,
        );
        if (conflict)
          return {
            status: 'unavailable',
            summary: 'That shortcut is already used by ' + conflict + '.',
          };
        updateKeybindings({ ...keybindings, [key]: value });
      } else
        return {
          status: 'unavailable',
          summary:
            'That setting is not available to the assistant. Account and security changes require their own verified controls.',
        };
      return { status: 'completed', summary: 'Preference updated.' };
    }
    if (command.tool === 'generate_poster') {
      agentGenerationMessages.current.add(command.userMessageId);
      if (agentGenerationMessages.current.size > 80)
        agentGenerationMessages.current.delete(
          agentGenerationMessages.current.values().next().value!,
        );
      const existing = agentOperations.current.get(command.operationId);
      if (existing) return existing;
      if (!services.ai)
        return {
          status: 'unavailable',
          summary: 'Poster generation is not configured right now.',
        };
      if (jobLock.current || busy || commandLock.current)
        return {
          status: 'unavailable',
          summary:
            'A poster request is already running. Wait for it to finish before generating another; other Studio tasks are still available.',
        };
      const {
        mode,
        sourceCanvasId,
        format: size,
        instruction,
        useBranding,
        omitBranding,
        choices,
      } = command.args;
      const current = getCurrent();
      const originalPoster = canvasesFor(current).find(
        (poster) => poster.id === (sourceCanvasId ?? canvasId(current)),
      );
      if (!originalPoster)
        return {
          status: 'unavailable',
          summary: 'The selected source poster is no longer available.',
        };
      if (
        (mode === 'edit' || mode === 'format') &&
        !originalPoster.document.layers.length
      )
        return {
          status: 'unavailable',
          summary: 'Create a poster before editing it or making another size.',
        };
      if (mode === 'format' && !size)
        return {
          status: 'unavailable',
          summary: 'Choose the width and height for the new size.',
        };
      if (
        canvasesFor(current).length >= 12 &&
        ((mode !== 'new' && mode !== 'new_idea') ||
          originalPoster.document.layers.length)
      )
        return {
          status: 'unavailable',
          summary:
            'This event already has 12 posters. Remove a poster before creating another.',
        };
      const userMessage = current.messages?.find(
        (message) =>
          message.id === command.userMessageId && message.role === 'user',
      );
      if (!userMessage)
        throw new Error('The original request is no longer available.');
      change((value) => {
        let next = selectCanvas(value, originalPoster.id);
        // Posters to choose from are added beside the current one by their own requests.
        if (mode === 'new' && !choices && next.document.layers.length)
          next = addCanvas(
            next,
            originalPoster.id,
            'portrait',
            false,
            command.operationId,
            true,
          );
        if (mode === 'new' && size)
          next = {
            ...next,
            canvasFormat: 'custom',
            document: {
              ...next.document,
              customSize: { width: size.w, height: size.h },
            },
          };
        return next;
      }, false);
      const operation = new Promise<StudioToolResult>((resolve) => {
        let settled: StudioToolResult['status'] | null = null;
        const done = (result: StudioToolResult) => {
          if (!settled) {
            settled = result.status;
            resolve(result);
          } else if (settled === 'accepted' && result.status !== 'accepted')
            settleAgentTool.current(command.operationId, result);
        };
        const execution: AgentGeneration = {
          requestId: command.operationId,
          userMessageId: command.userMessageId,
          choices,
          newIdea:
            mode === 'new_idea' ||
            (mode === 'new' &&
              canvasesFor(current).some(
                (poster) => poster.document.layers.length > 0,
              )),
          useBranding,
          omitBranding,
          signal: context.signal,
          attachments:
            userMessage.attachments?.map((image) => ({ ...image })) ?? [],
          onAccepted: (job) =>
            done({
              status: 'accepted',
              summary: choices
                ? `The ${choices} poster requests are saved and queued for preparation. They will appear side by side in this Chat, Overview and Create for the organizer to choose one with Use this.`
                : 'The poster request is saved and queued for preparation. Its finished image will appear in this Chat and Canvas.',
              receiptIds: [job.id],
            }),
          onResult: done,
        };
        const work =
          mode === 'format'
            ? generateFormat(
                'custom',
                originalPoster.id,
                { width: size!.w, height: size!.h },
                undefined,
                undefined,
                execution,
              )
            : reviewBrandAndGenerate(instruction, execution);
        void work
          .then(() => {
            if (!settled)
              done({
                status: context.signal.aborted ? 'cancelled' : 'unavailable',
                summary: context.signal.aborted
                  ? 'The request stopped before submission.'
                  : 'No poster request was submitted. Check the current poster and any required input in Chat.',
              });
          })
          .catch((error) =>
            done({ status: 'failed', summary: (error as Error).message }),
          );
      });
      agentOperations.current.set(command.operationId, operation);
      if (agentOperations.current.size > 80)
        agentOperations.current.delete(
          agentOperations.current.keys().next().value!,
        );
      return operation;
    }
    return {
      status: 'unavailable',
      summary: 'This Studio action is not available yet.',
    };
  }
  const agent = useStudioAgent({
    eventId: campaign.id,
    getContext: async () => {
      assertAssistantEvent();
      const create = createSend.current;
      createSend.current = false;
      const saved = await save();
      assertAssistantEvent();
      return {
        ...(create ? { create: true as const } : {}),
        eventId: saved.id,
        revision: saved.revision,
        activeCanvasId: canvasId(saved),
        capabilities: [
          'navigate_studio',
          'read_workspace',
          'manage_workspace',
          'read_library',
          'manage_library',
          'search_web',
          'call_human',
          'update_event',
          'generate_poster',
          'manage_posters',
          'prepare_share',
          'submit_share',
          'read_monitoring',
          'act_monitoring',
          'settings_choice',
          'read_event_operations',
          'manage_event_operations',
          'delegate_tasks',
        ],
      };
    },
    appendMessages: async (messages) => {
      assertAssistantEvent();
      const user = messages.findLast((message) => message.role === 'user');
      if (user) {
        revealDraft();
        setSubmittedDesignSession(assistantSession);
      }
      change((current) => {
        const added = messages.filter(
          (message) =>
            !current.messages?.some((existing) => existing.id === message.id),
        );
        if (!added.length) return current;
        const next = {
          ...current,
          messages: added.reduce(
            (all, message) => designTranscript(all, message),
            current.messages ?? [],
          ),
        };
        return {
          ...next,
          name: eventTitleFromConversation(next, activeGroup?.name),
        };
      }, false);
      await save();
      assertAssistantEvent();
    },
    execute: executeStudioCommand,
  });
  settleAgentTool.current = agent.settle;
  if (
    !runningMounted &&
    agent.runs.some(
      (run) => run.status === 'thinking' || run.status === 'working',
    )
  )
    setRunningMounted(true);
  async function dispatchAgentMessage(
    text: string,
    options: StudioVoiceSendOptions = {},
  ) {
    assertAssistantEvent();
    if (!hasActiveCampaign || loadingCampaign) return null;
    // Typed turns stay serialized in the composer. Voice delegations are
    // already serialized by the voice pump, which polls while native work runs
    // and requeues when the dispatcher is momentarily busy; blocking them here
    // on a stale snapshot would drop spoken requests silently.
    if (agent.busy && options.source !== 'voice') return null;
    const current = getCurrent();
    if (uploadingSession.current === assistantSession) {
      if (options.source !== 'voice') {
        toast.info(
          'Wait for your images to finish uploading, then send or repeat your request.',
        );
        return null;
      }
      // A spoken utterance that arrives while its images still upload is kept
      // for retry instead of dispatching without them. The exact text becomes
      // the composer draft only when there is no newer input to clobber.
      if (!current.composerDraft?.trim())
        change((value) => ({ ...value, composerDraft: text }), false);
      return null;
    }
    const attachments = (
      options.source === 'voice'
        ? (options.attachments ?? [])
        : (current.attachments ?? [])
    ).map((image) => ({ ...image }));
    const sourceCanvasId = canvasId(current);
    const messageId = options.messageId ?? crypto.randomUUID();
    if (options.source === 'voice' && options.conversation?.length) {
      const captured = structuredClone(options.conversation).filter(
        (message) => message.id !== messageId,
      );
      change((value) => {
        let messages = (value.messages ?? []).filter(
          (message) => message.id !== messageId,
        );
        for (const message of captured)
          if (!messages.some((existing) => existing.id === message.id))
            messages = designTranscript(messages, message);
        return { ...value, messages };
      }, false);
    }
    const reply = await agent.send(text, {
      ...options,
      messageId,
      attachments,
    });
    // Stop and Event disposal return null. Keep the original queued inputs in
    // that case; a later accepted generation consumes its own captured inputs.
    if (
      reply !== null &&
      options.source !== 'voice' &&
      getSession() === assistantSession &&
      !agentGenerationMessages.current.has(messageId)
    ) {
      change(
        (value) =>
          consumeGenerationInputs(
            value,
            sourceCanvasId,
            [],
            attachments.map((asset) => asset.url),
            text,
          ),
        false,
      );
      if (canvasId(getCurrent()) === sourceCanvasId)
        setBrief((draft) => (draft === text ? '' : draft));
      await save();
    }
    return reply;
  }
  async function ensureVoiceEvent(
    firstUser?: import('@/lib/document').DesignMessage,
  ): Promise<Campaign> {
    assertAssistantEvent();
    if (!hasActiveCampaign || loadingCampaign || getCurrent().archived)
      throw new Error('Choose an active event before continuing voice.');
    const current = getCurrent();
    if (current.id !== 'draft' && current.revision > 0) return current;
    if (voiceCreation.current?.session === assistantSession)
      return voiceCreation.current.promise;
    const promise = (async () => {
      if (firstUser && !agent.busy) {
        change(
          (value) => ({
            ...value,
            messages: value.messages?.some(
              (message) => message.id === firstUser.id,
            )
              ? value.messages
              : designTranscript(
                  value.messages ?? [],
                  structuredClone(firstUser),
                ),
          }),
          false,
        );
      }
      if (!agent.busy)
        change((value) => {
          const name = eventTitleFromConversation(value, activeGroup?.name);
          return name === value.name ? value : { ...value, name };
        }, false);
      const saved = await save();
      assertAssistantEvent();
      if (saved.id === 'draft' || saved.revision === 0)
        throw Error(
          'Say a request or send images before saving this voice conversation.',
        );
      revealDraft();
      setSubmittedDesignSession(assistantSession);
      return saved;
    })();
    voiceCreation.current = { session: assistantSession, promise };
    try {
      return await promise;
    } finally {
      if (voiceCreation.current?.promise === promise)
        voiceCreation.current = null;
    }
  }
  async function recordVoiceMessages(
    messages: import('@/lib/document').DesignMessage[],
  ) {
    const actualUserTurn = messages.some(
      (message) =>
        message.role === 'user' &&
        (message.text.trim() || message.attachments?.length),
    );
    if (
      !actualUserTurn &&
      (getCurrent().id === 'draft' || getCurrent().revision === 0)
    ) {
      voiceGreeting.current = {
        session: assistantSession,
        messages: [
          ...(voiceGreeting.current?.session === assistantSession
            ? voiceGreeting.current.messages
            : []),
          ...messages,
        ].slice(-4),
      };
      return;
    }
    const pendingGreeting =
      voiceGreeting.current?.session === assistantSession
        ? voiceGreeting.current.messages
        : [];
    const foreground = [...pendingGreeting, ...messages];
    const firstUser = messages.find((message) => message.role === 'user');
    const saved = await ensureVoiceEvent(firstUser);
    const result = await appendVoiceConversation(
      cache,
      saved.id,
      foreground.map((message) => ({
        id: message.id,
        role: message.role,
        text: message.text,
        source: 'voice',
        ...(message.createdAt ? { createdAt: message.createdAt } : {}),
        ...(message.attachments
          ? { attachments: message.attachments.map((image) => ({ ...image })) }
          : {}),
      })),
    );
    assertAssistantEvent();
    if (voiceGreeting.current?.session === assistantSession)
      voiceGreeting.current = null;
    setVoiceJournal((previous) => ({
      session: assistantSession,
      messages: mergeStoredEventMessages(
        previous?.session === assistantSession ? previous.messages : [],
        result.messages,
      ).slice(-200),
    }));
  }
  async function uploadVoiceImages(files: File[]) {
    if (!files.length || voiceUpload.current) return;
    assertAssistantEvent();
    if (!hasActiveCampaign || loadingCampaign || getCurrent().archived) return;
    const inputError = imageAttachmentBatchError(
      files,
      currentVoiceImages?.images.length ?? 0,
    );
    if (inputError) {
      setVoiceImages((previous) => ({
        session: assistantSession,
        images: previous?.session === assistantSession ? previous.images : [],
        pending: [],
        error: inputError,
      }));
      return;
    }
    const controller = new AbortController();
    voiceUpload.current = { session: assistantSession, controller };
    const previews = files.map((file) => ({
      url: URL.createObjectURL(file),
      name: file.name,
      pending: true as const,
    }));
    setVoiceImages((previous) => ({
      session: assistantSession,
      images: previous?.session === assistantSession ? previous.images : [],
      pending: previews,
      error: null,
    }));
    try {
      for (const file of files) {
        if (
          !imageAttachmentType(
            new Uint8Array(await file.slice(0, 12).arrayBuffer()),
          )
        )
          throw Error(IMAGE_ATTACHMENT_ERROR);
      }
      for (const [index, file] of files.entries()) {
        assertAssistantEvent();
        if (controller.signal.aborted) return;
        const form = new FormData();
        form.set('file', file);
        const attachment = await api<ImageAttachment>('/api/assets', {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
        assertAssistantEvent();
        setVoiceImages((previous) => ({
          session: assistantSession,
          images: [
            ...(previous?.session === assistantSession ? previous.images : []),
            attachment,
          ],
          pending: previews.slice(index + 1),
          error: null,
        }));
      }
    } catch (error) {
      if (getSession() === assistantSession && !controller.signal.aborted)
        setVoiceImages((previous) => ({
          session: assistantSession,
          images: previous?.session === assistantSession ? previous.images : [],
          pending: [],
          error:
            error instanceof Error
              ? error.message
              : 'The images could not be uploaded.',
        }));
    } finally {
      previews.forEach((image) => URL.revokeObjectURL(image.url));
      if (voiceUpload.current?.controller === controller)
        voiceUpload.current = null;
    }
  }
  function currentVoiceDestination() {
    const hash = window.location.hash;
    const current = studioNavigationFromHash(hash);
    const currentRoute = parseStudioRoute(hash);
    if (
      currentRoute?.kind === 'event' &&
      currentRoute.screen === 'plan' &&
      !currentRoute.query.has('view')
    )
      return (
        studioPlanDestination(
          cache.peekState<string>('event-plan-tab:' + getCurrent().id),
        ) ?? current
      );
    return current;
  }
  function navigationContext(current: Campaign): StudioNavigationContext {
    return {
      eventId: current.id,
      organizationId: current.campaignId ?? selectedCampaignId,
      teamId: current.teamId ?? selectedTeamId,
    };
  }
  function openEventDetails() {
    window.location.hash = studioNavigationHref(
      'event.details',
      navigationContext(campaign),
    );
  }
  function applyStudioNavigation(requested: StudioNavigationDestination) {
    assertAssistantEvent();
    const current = getCurrent();
    if (current.archived || loadingCampaign) return null;
    const destination = canonicalStudioDestination(requested);
    const target = STUDIO_NAVIGATION[destination];
    const unsaved = current.id === 'draft' || current.revision === 0;
    if (
      unsaved &&
      (/^#event\/:id\/(manage|invite|message)/.test(target.href) ||
        destination === 'guests.readiness')
    )
      return null;
    if (
      (destination.startsWith('organization.') ||
        destination === 'library.places') &&
      !workspace.index.campaigns.some(
        (organization) =>
          organization.id === (current.campaignId ?? selectedCampaignId) &&
          !organization.archived,
      )
    )
      return null;
    if (
      (destination === 'canvas.size' || destination === 'canvas.groups') &&
      !canvasesFor(current).find((poster) => poster.id === canvasId(current))
        ?.document.layers.length
    )
      return null;
    const targetHref = studioNavigationHref(
      destination,
      navigationContext(current),
    );
    const from = parseStudioRoute(window.location.hash);
    // Navigation never opens or closes the Chat sheet on its own.
    const href =
      (destination === 'chat' && studioChatHref(window.location.hash, true)) ||
      (from?.kind === 'event' &&
        from.chat &&
        studioChatHref(targetHref, true)) ||
      targetHref;
    setModal('');
    setOrganizationOpen(null);
    setPlacesScope(null);
    setCarouselGroupsOpen(false);
    window.location.hash = href;
    if (window.location.hash !== href) return null;
    return 'Opened ' + target.label + '.';
  }
  const voice = useStudioVoice({
    eventId: campaign.id,
    getSession,
    isEligible: () => !getCurrent().archived,
    agent: {
      send: dispatchAgentMessage,
      getContext: () =>
        studioVoiceContext({
          event: getCurrent(),
          agent,
          generating: activeBusy,
          generationLabel: designProgress,
          destination: currentVoiceDestination(),
        }),
      isBusy: () => agent.busy || !!commandLock.current,
      stop: () => agent.stop(),
      navigation: {
        location: () => ({
          hash: window.location.hash,
          version: voiceRouteVersion.current,
          destination: currentVoiceDestination(),
        }),
        decide: async (text, currentDestination, signal) =>
          studioVoiceNavigationDecisionSchema.parse(
            await api('/api/voice/navigation', {
              method: 'POST',
              signal,
              body: JSON.stringify({ text, currentDestination }),
            }),
          ),
        prepare: async (destination, signal) => {
          assertAssistantEvent();
          await prefetchStudioDestination(
            cache,
            studioNavigationHref(
              canonicalStudioDestination(destination),
              navigationContext(getCurrent()),
            ),
            signal,
          );
        },
        apply: (destination) => {
          return applyStudioNavigation(destination);
        },
      },
      recordMessages: recordVoiceMessages,
      describeImages: async (attachments) => {
        const saved = await ensureVoiceEvent();
        const result = await api<{ eventId: string; facts: string }>(
          '/api/voice/images',
          {
            method: 'POST',
            body: JSON.stringify({ eventId: saved.id, attachments }),
          },
        );
        assertAssistantEvent();
        if (
          result.eventId !== saved.id ||
          typeof result.facts !== 'string' ||
          result.facts.length > 7000
        )
          throw Error('The event changed while understanding the images.');
        return result.facts;
      },
    },
    onClose: () =>
      requestAnimationFrame(() =>
        document.getElementById('direction-prompt')?.focus(),
      ),
  });
  // The text composer grows back only as voice ends. A composer that remounts (the Chat panel
  // closing, a screen change) is already at rest, so it never fades in.
  const [composerReturning, setComposerReturning] = useState(false);
  const [voiceWasActive, setVoiceWasActive] = useState(voice.active);
  if (voiceWasActive !== voice.active) {
    setVoiceWasActive(voice.active);
    setComposerReturning(!voice.active);
  }
  useEffect(() => {
    if (
      loadingCampaign ||
      campaign.archived ||
      busy ||
      agent.busy ||
      commandLock.current
    )
      return;
    const foreground =
      voiceJournal?.session === assistantSession ? voiceJournal.messages : [];
    const name = eventTitleFromConversation(
      { ...campaign, messages: [...(campaign.messages ?? []), ...foreground] },
      activeGroup?.name,
    );
    if (name === campaign.name) return;
    // Foreground voice history is stored independently while native work runs.
    // Repair the title only after that work releases its saved revision.
    change((value) => ({ ...value, name }), false);
    void save().catch((error: unknown) =>
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not save the event name.',
      ),
    );
  }, [
    campaign,
    voiceJournal,
    assistantSession,
    activeGroup?.name,
    loadingCampaign,
    busy,
    agent.busy,
    change,
    save,
  ]);
  const updateVoiceContext = voice.updateContext;
  useEffect(
    () => updateVoiceContext(),
    [
      updateVoiceContext,
      campaign.id,
      campaign.name,
      campaign.event,
      campaign.messages,
      activeBusy,
      designProgress,
      agent.busy,
      agent.activity,
      agent.runs,
      agent.confirmation,
      route,
      detailKey,
    ],
  );
  async function sendVoiceImages() {
    const images =
      currentVoiceImages?.images.map((image) => ({ ...image })) ?? [];
    if (!images.length || voiceUploading || voice.imageBusy) return;
    const sent = await voice.sendImages(images);
    if (sent && getSession() === assistantSession)
      setVoiceImages((previous) =>
        previous?.session === assistantSession
          ? {
              ...previous,
              images: previous.images.filter(
                (image) =>
                  !images.some((sentImage) => sentImage.url === image.url),
              ),
              error: null,
            }
          : previous,
      );
  }
  async function sendAgentMessage() {
    if (agent.busy || uploadingImages || !hasActiveCampaign) return;
    const current = getCurrent();
    const text = current.composerDraft || brief;
    const comments = commentsForCanvas(
      current.imageComments,
      canvasesFor(current).find((poster) => poster.id === canvasId(current))!,
    );
    if (
      !text.trim() &&
      !comments.some((comment) => comment.text.trim()) &&
      !current.attachments?.length
    )
      return;
    // Queued annotations remain native image instructions. The tool must opt in
    // to generating before any crop/upload/model work can start.
    if (!chatOpen) openChat();
    await dispatchAgentMessage(
      text.trim()
        ? text
        : comments.length
          ? 'Apply my comments to this poster.'
          : 'Help me with the attached images.',
    );
  }
  const saveFailed = ![
    'New design',
    'All changes saved',
    'Unsaved changes',
    'Saving…',
  ].includes(status);
  const notices = useStudioNotices();
  const eventProblems = useEventProblems();
  const inboxUnread = notices.unread > 0 || eventProblems.size > 0;
  const markNoticesRead = notices.markRead;
  const inboxActivityOpen =
    route?.kind === 'inbox' && route.view === 'activity';
  useEffect(() => {
    if (inboxActivityOpen) markNoticesRead();
  }, [inboxActivityOpen, markNoticesRead]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMounted, setPaletteMounted] = useState(false);
  function openPalette() {
    setPaletteMounted(true);
    setPaletteOpen(true);
  }
  // The location hook reads the legacy form; recent places keep the redesigned hash.
  useEffect(() => {
    cache.rememberState(
      STUDIO_PLACES,
      rememberPlace(cache.peekState<string[]>(STUDIO_PLACES) ?? [], window.location.hash),
    );
  }, [cache, detailLocation.hash]);
  /** Renames now and resolves when the rename is saved, so the event page can say "Saved.". */
  function renameEvent(name: string) {
    change(
      (value) => ({ ...value, name, event: { ...value.event, title: name } }),
      'force',
    );
    return save();
  }
  function reopenEvent() {
    return campaignAction(campaign.id, 'settle').catch((error: unknown) =>
      toast.error(
        error instanceof Error ? error.message : 'Could not reopen the event.',
      ),
    );
  }
  function startNewEvent() {
    window.location.hash = '#events?create=1';
  }
  const createRequested = route?.kind === 'home' && route.create;
  // Create keeps the draft it saved in this session; reopening Create starts a fresh one.
  const [createSession, setCreateSession] = useState<number | null>(null);
  const [createPublished, setCreatePublished] = useState<{
    url: string;
  } | null>(null);
  const [createWasRequested, setCreateWasRequested] = useState(false);
  // Create stays mounted after it is dismissed until its exit has played.
  const [createMounted, setCreateMounted] = useState(false);
  if (createRequested && !createMounted) setCreateMounted(true);
  if (createRequested !== createWasRequested) {
    setCreateWasRequested(createRequested);
    if (createRequested) {
      setCreateSession(null);
      setCreatePublished(null);
    }
  }
  // The review belongs to the event it was opened on; leaving that event closes it.
  const [publishReviewOpen, setPublishReviewOpen] = useState<{
    kind: 'create' | 'event';
    eventId: string;
  } | null>(null);
  const publishReview =
    publishReviewOpen?.eventId === campaign.id ? publishReviewOpen.kind : null;
  // The review stays mounted through its exit, so a review that hands over to Event published
  // swaps in place rather than vanishing.
  const { value: shownPublishReview } = useHeldValue(publishReview);
  const [publishReviewMounted, setPublishReviewMounted] = useState(false);
  if (publishReview && !publishReviewMounted) setPublishReviewMounted(true);
  const setPublishReview = (kind: 'create' | 'event' | null) =>
    setPublishReviewOpen(kind && { kind, eventId: campaign.id });
  // Create keeps its body until the review it hands over to has its facts, then the two trade in
  // one frame, instead of Create blanking while the review shows its loading state.
  const createReviewRead = useCachedRead<EventRegistration>(
    '/api/events/' + campaign.id + '/registration',
    publishReview === 'create' && campaign.revision > 0,
  );
  const createReviewWaiting =
    publishReview === 'create' &&
    !createReviewRead.data &&
    !createReviewRead.error;
  const createDraft =
    createSession === sessionId && campaign.revision > 0 ? campaign : null;
  // Publish swaps Create for its review in place; having the review's code and read ready lets the
  // two sheets trade in one frame instead of showing the page between them.
  const createDraftId = createDraft?.id;
  useEffect(() => {
    if (!createDraftId) return;
    const url = '/api/events/' + createDraftId + '/registration';
    void loadPublicationReview().catch(() => {});
    void cache.read(url, (signal) => api(url, { signal })).catch(() => {});
  }, [createDraftId, cache]);
  const createTicketing = useCachedRead<TicketingRecord>(
    '/api/events/' + campaign.id + '/ticketing',
    !!createDraft,
  );
  const createPlan = useCachedRead<EventPlanRecord>(
    '/api/events/' + campaign.id + '/plan',
    !!createDraft,
  );
  const createPosterUrl = useSessionImage(
    createDraft ? (eventPosterThumbnail(createDraft) ?? undefined) : undefined,
  );
  const createSend = useRef(false);
  const [createSentence, setCreateSentence] = useState<{
    text: string;
    done: () => void;
    failed: (error: unknown) => void;
  } | null>(null);
  const createSentSentence = useRef<typeof createSentence>(null);
  const sendCreateSentence = useEffectEvent(
    (request: NonNullable<typeof createSentence>) => {
      if (createSentSentence.current === request) return;
      createSentSentence.current = request;
      createSend.current = true;
      dispatchAgentMessage(request.text)
        .then(request.done, request.failed)
        .finally(() => {
          createSend.current = false;
        });
    },
  );
  // The first sentence waits for the commit that binds the assistant to the saved draft.
  useEffect(() => {
    if (!createSentence || !createDraft) return;
    const request = createSentence;
    queueMicrotask(() => {
      setCreateSentence(null);
      sendCreateSentence(request);
    });
  }, [createSentence, createDraft]);
  async function saveCreateDraft(fields: CreateDraftFields) {
    if (!(await newDesign(undefined, true)))
      throw Error('Choose an organization first.');
    change(
      (value) => ({
        ...value,
        name: fields.name.trim() || 'Untitled event',
        composerDraft: fields.text,
        event: {
          ...value.event,
          ...(fields.name.trim() ? { title: fields.name.trim() } : {}),
          // Hosted by defaults to the organization; it reaches guests only through the publication review.
          organizer:
            value.event.organizer?.trim() || createActiveOrganization?.name || '',
          ...publicEventDate(fields.startsAt, fields.timeZone),
        },
        lifecycle: {
          ...value.lifecycle,
          startsAt: fields.startsAt,
          timeZone: fields.timeZone,
          settlement: value.lifecycle?.settlement ?? 'auto',
        },
      }),
      false,
    );
    setCreateSession(getSession());
    await save();
  }
  function closeCreate() {
    window.history.replaceState(window.history.state, '', '#events');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  const createTickets = createTicketing.data?.settings.tickets.length
    ? createTicketing.data.settings.tickets
    : null;
  const createTicketCapacity = createTickets?.every(
    (ticket) => ticket.capacity !== null,
  )
    ? createTickets.reduce((sum, ticket) => sum + (ticket.capacity ?? 0), 0)
    : null;
  const createActiveOrganization = workspace.index.campaigns.find(
    (group) => group.id === selectedCampaignId && !group.archived,
  );
  useStudioKeybinds((command) => {
    if (command === 'search') openPalette();
    else if (command === 'new-event') startNewEvent();
    else if (command === 'composer')
      document.getElementById('direction-prompt')?.focus();
    else if (command === 'undo') undo();
    else if (command === 'redo') redo();
    else if (command === 'previous-poster' || command === 'next-poster') {
      if (eventRoute?.screen !== 'poster') return;
      const index = canvases.findIndex(
        (canvas) => canvas.id === activeCanvasId,
      );
      const next = canvases[index + (command === 'next-poster' ? 1 : -1)];
      if (next) activateCanvas(next.id);
    } else navigate(command);
  });
  const brandClarificationValue =
    brandReview &&
    brandReview.session === getSession() &&
    sessionRequestKey(campaign) === brandReview.requestKey
      ? ({
          part: brandReview.questions[brandReview.index],
          index: brandReview.index,
          total: brandReview.questions.length,
          logoOptions: brandReview.logoOptions,
          onAnswer: (answer) => {
            const review = brandReview;
            if (
              getSession() !== review.session ||
              sessionRequestKey(getCurrent()) !== review.requestKey
            ) {
              setBrandReview(null);
              return;
            }
            const selection = {
              ...review.selection,
              logoVariantUrl: answer,
              logoTreatment: 'original' as const,
            };
            if (review.index + 1 < review.questions.length)
              setBrandReview({ ...review, selection, index: review.index + 1 });
            else void finishBrandReview(review, selection);
          },
          onBack:
            brandReview.index > 0
              ? () =>
                  setBrandReview({
                    ...brandReview,
                    index: brandReview.index - 1,
                  })
              : undefined,
          onCancel: () => setBrandReview(null),
        } satisfies BrandClarification)
      : undefined;
  const persistentComposer = (
    <DesignDirection
      chatActive={chatOpen}
      unread={chatUnread}
      onChat={openChat}
      key={getSession()}
      campaign={campaign}
      canvas={activeCanvas}
      clarification={brandClarificationValue}
      comments={commentsForCanvas(campaign.imageComments, activeCanvas)}
      onRemoveComment={(id) =>
        change(
          (c) => ({
            ...c,
            imageComments: c.imageComments?.filter((comment) =>
              id ? comment.id !== id : comment.canvasId !== activeCanvasId,
            ),
          }),
          false,
        )
      }
      brief={campaign.composerDraft || brief}
      onBrief={(value) => {
        setBrief(value);
        change((c) => ({ ...c, composerDraft: value }), false);
      }}
      onSubmit={() => void sendAgentMessage()}
      onVoice={() => void voice.start()}
      voiceAvailable={!!voice.available}
      voiceUnavailableReason={voice.unavailableReason}
      agentWorking={agent.busy}
      needsReview={!!agent.confirmation}
      onStop={agent.stop}
      onAttach={startUpload}
      onPasteImage={(file) => void upload([file])}
      pendingImages={
        pendingImages?.session === getSession() ? pendingImages.images : []
      }
      onRemoveAttachment={(url) =>
        change(
          (c) => ({
            ...c,
            attachments: c.attachments?.filter((item) => item.url !== url),
          }),
          false,
        )
      }
      busy={agent.busy || uploadingImages}
      generating={busy && !uploadingImages && !generationPreview?.document}
      interpreting={agent.busy}
      connected={!!voice.assistantAvailable}
      serviceLoaded={voice.assistantAvailable !== null}
      hasCanvas={hasCanvas}
    />
  );
  // Keep the same startup surface through authentication, the workspace index
  // and the saved route. Later navigation retains the mounted, usable shell.
  const opening =
    !entered &&
    (workspace.loading ||
      loadingCampaign ||
      (isCampaign &&
        !workspace.error &&
        !!selectedCampaignId &&
        !hasActiveCampaign &&
        campaign.campaignId !== selectedCampaignId));
  if (!entered && !opening) setEntered(true);
  if (opening) return <StudioBoot />;
  const eventScreen =
    eventRoute && hasActiveCampaign ? eventRoute.screen : null;
  const slot = eventRoute
    ? {
        campaign,
        route: eventRoute,
        index: sidebarIndex,
        href: (destination: StudioNavigationDestination) =>
          studioNavigationHref(destination, navigationContext(campaign)),
        onOpen: (destination: StudioNavigationDestination) => {
          window.location.hash = studioNavigationHref(
            destination,
            navigationContext(campaign),
          );
        },
      }
    : null;
  const guestView =
    eventRoute?.screen === 'page' && eventRoute.query.get('as') === 'guest';
  const hostPageHref = eventRoute
    ? studioRouteHref({
        ...eventRoute,
        screen: 'page',
        row: null,
        query: new URLSearchParams(),
        chat: false,
      })
    : '#events';
  // On phones the header's Back is Share's only Back: from a later step it returns to the first.
  const shareStep = eventRoute?.screen === 'share' ? Number(eventRoute.query.get('step') ?? 0) : 0;
  const eventBackHref = guestView
    ? hostPageHref
    : eventRoute && shareStep > 0
      ? studioRouteHref({
          ...eventRoute,
          query: new URLSearchParams({ ...Object.fromEntries(eventRoute.query), step: '0' }),
          chat: false,
        })
    : eventRoute && eventRoute.screen !== 'page'
      ? eventRoute.screen === 'manage' && eventRoute.row
        ? studioRouteHref({
            ...eventRoute,
            row: null,
            query: new URLSearchParams(),
            chat: false,
          })
        : studioRouteHref({
            ...eventRoute,
            screen: 'page',
            row: null,
            query: new URLSearchParams(),
            chat: false,
          })
      : '#events';
  const settingsBackHref =
    route?.kind === 'settings' && route.path.length
      ? route.path[0] === 'organizations' && route.path.length > 1
        ? '#settings/organizations' + (route.path.length > 2 ? '/' + encodeURIComponent(route.path[1]) + (settingsPlaceTeam ? '/teams' : '') : '')
        : '#settings'
      : '#events';
  // Off-screen work: top-right of the screen, or under the Chat panel's header while it is open.
  const runningPanel = hasActiveCampaign && runningMounted && (
    <Suspense fallback={null}>
      <RunningActivity
        runs={agent.runs}
        visible={chatOpen ? visibleActivity : NO_ACTIVITY}
        onOpen={(key) => {
          setFocusActivity({ key, at: Date.now() });
          if (!chatOpen) openChat();
        }}
      />
    </Suspense>
  );
  const composerScreen =
    !!eventScreen &&
    ((eventScreen === 'page' && !guestView) ||
      eventScreen === 'manage' ||
      eventScreen === 'guests' ||
      eventScreen === 'plan' ||
      eventScreen === 'poster' ||
      eventScreen === 'invite' ||
      eventScreen === 'message' ||
      eventScreen === 'share');
  const composerBlock =
    hasActiveCampaign && (eventRoute || voice.active) ? (
      <div
        className="event-composer-container"
        data-voice-active={voice.active || undefined}
      >
        <div
          className="event-text-composer"
          hidden={voice.active}
          data-returning={composerReturning || undefined}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) setComposerReturning(false);
          }}
        >
          {persistentComposer}
        </div>
        {voice.active &&
          (agent.busy || (!chatOpen && (chatUnread || agent.confirmation))) && (
            <div className="event-voice-agent-notice">
              <output>
                {agent.confirmation
                  ? 'Your review is ready in Chat'
                  : agent.busy
                    ? agent.activity?.label || 'Irsal is working'
                    : 'New reply in Chat'}
              </output>
              {!chatOpen && (
                <Button variant="ghost" size="sm" onClick={openChat}>
                  View Chat
                </Button>
              )}
              {agent.busy && (
                <Button variant="outline" size="sm" onClick={agent.stop}>
                  Stop
                </Button>
              )}
            </div>
          )}
        <StudioVoice
          voice={voice}
          onAttach={() => voiceUploadInput.current?.click()}
          attachmentsDisabled={
            !!voiceUploading ||
            voice.imageBusy ||
            loadingCampaign ||
            !!campaign.archived
          }
          images={[
            ...(currentVoiceImages?.images ?? []),
            ...(currentVoiceImages?.pending ?? []),
          ]}
          imageError={currentVoiceImages?.error}
          uploading={!!voiceUploading}
          onFiles={(files) => void uploadVoiceImages(files)}
          onSendImages={() => void sendVoiceImages()}
          onRemoveImage={(url) =>
            setVoiceImages((previous) =>
              previous?.session === assistantSession
                ? {
                    ...previous,
                    images: previous.images.filter(
                      (image) => image.url !== url,
                    ),
                  }
                : previous,
            )
          }
        />
      </div>
    ) : null;
  const guestsTool = (
    <Suspense fallback={<LoadingIndicator label="Opening event" page />}>
      {eventScreen === 'plan' ? (
        <EventPlanScreen campaign={campaign} onNavigate={navigate} />
      ) : (
        <EventGuestsScreen
          initialView={guestsRouteView}
          onViewChange={(view, previous) => {
            const query = new URLSearchParams(
              window.location.hash.split('?')[1] ?? '',
            );
            if (!query.has('view')) {
              const current = new URL(window.location.href);
              current.hash = `guests/${campaign.id}?view=${previous}`;
              window.history.replaceState(window.history.state, '', current);
            }
            window.location.hash = `guests/${campaign.id}?view=${view}`;
          }}
          campaign={campaign}
          onChat={() => navigate('chat')}
          onDetails={openEventDetails}
          onInvite={slot ? () => slot.onOpen('invite') : undefined}
        />
      )}
    </Suspense>
  );
  const detailsSection = routedManageRow
    ? DETAILS_SECTIONS[routedManageRow]
    : undefined;
  const manageTool = detailsSection ? (
    <Suspense
      fallback={<LoadingIndicator label="Opening event details" page />}
    >
      <EventDetailsScreen
        section={detailsSection}
        campaign={campaign}
        index={workspace.index}
        accounts={accounts}
        onChange={change}
        onSave={save}
        instancesDisabled={
          dirty || status === 'Saving…' || activeBusy || agent.busy
        }
        onInstancesCreated={() => workspace.refresh()}
      />
    </Suspense>
  ) : routedManageRow && MANAGE_TOOL_ROWS.has(routedManageRow) ? (
    <Suspense fallback={<LoadingIndicator label="Opening Manage" page />}>
      <ManageRowTool
        campaign={campaign}
        row={routedManageRow as ManageToolRow}
        onDetails={openEventDetails}
      />
    </Suspense>
  ) : null;
  const eventTitle =
    campaign.name === 'Untitled design' ? 'Untitled event' : campaign.name;
  const headerTitle =
    route?.kind === 'event' ? (
      <EditableTitle
        className="event-current-title"
        value={eventTitle}
        label="Rename event"
        maxLength={150}
        onCommit={(name) => void renameEvent(name).catch(() => {})}
      />
    ) : null;
  // The event's one More menu: the event page renders it beside its main button, and the phone
  // header carries the same items on the event's other screens.
  const eventMenuItems = [
    ...(campaign.revision > 0
      ? [{ label: 'Event details', onSelect: openEventDetails }]
      : []),
    { label: 'Version history', onSelect: () => setModal('history') },
  ];
  const headerMenuItems = [
    ...(eventRoute?.screen !== 'share' && campaign.revision > 0
      ? [{ label: 'Share', onSelect: () => slot?.onOpen('share') }]
      : []),
    ...(eventRoute?.screen !== 'invite' && campaign.revision > 0
      ? [{ label: 'Invite', onSelect: () => slot?.onOpen('invite') }]
      : []),
    ...(eventRoute?.screen !== 'message' && campaign.revision > 0
      ? [{ label: 'Message', onSelect: () => slot?.onOpen('message') }]
      : []),
    ...(campaign.revision > 0
      ? [
          {
            label: 'View as guest',
            onSelect: () => {
              window.location.hash = studioRouteHref({
                ...eventRoute!,
                screen: 'page',
                row: null,
                query: new URLSearchParams('as=guest'),
                chat: false,
              });
            },
          },
        ]
      : []),
    ...(campaign.revision > 0 && eventIsSettled(campaign)
      ? [{ label: 'Reopen', onSelect: () => void reopenEvent() }]
      : []),
  ];
  const eventActions =
    route?.kind === 'event' ? (
      <>
        {saveFailed && (
          <output className="quiet-save" data-error="" title={status}>
            <AlertCircle size={14} aria-hidden="true" />
            <span className="sr-only">{status}</span>
          </output>
        )}
        {!isPhone && hasActiveCampaign && campaign.revision > 0 && (
          <RailTooltip label="View as guest" enabled side="bottom">
            <a
              href={
                guestView
                  ? hostPageHref
                  : studioRouteHref({
                      ...route,
                      screen: 'page',
                      row: null,
                      query: new URLSearchParams('as=guest'),
                      chat: false,
                    })
              }
              className={buttonVariants({ variant: 'ghost', size: 'icon' })}
              data-slot="button"
              data-variant="ghost"
              data-size="icon"
              aria-label="View as guest"
              aria-current={guestView ? 'page' : undefined}
            />
            <Eye size={20} aria-hidden="true" />
          </RailTooltip>
        )}
        {/* Phones: one header More on every event screen, guest view included; the host page's own ··· hides there (event-page.css), while guest view previews the guest's own menu as guests see it. */}
        {isPhone && hasActiveCampaign && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" />}
              aria-label="More"
            >
              <MoreHorizontal size={19} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="studio-menu">
              <ScreenMenuEntries items={screenMenuItems} />
              {[...headerMenuItems, ...eventMenuItems].map((item: ScreenMenuItem) => (
                <DropdownMenuItem
                  key={item.label}
                  disabled={item.disabled}
                  onClick={item.onSelect}
                  onPointerEnter={() => {
                    if (item.onSelect === openEventDetails)
                      void loadEventDetails();
                  }}
                >
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </>
    ) : null;
  return (
    <div
      ref={studioViewport}
      className="app-shell zen-shell event-shell studio-shell"
      data-route={route?.kind ?? 'home'}
      data-screen={eventRoute?.screen}
    >
      <StudioNotifications />
      <StudioNavigationPrefetch />
      <input
        ref={voiceUploadInput}
        className="sr-only"
        type="file"
        accept={IMAGE_ATTACHMENT_ACCEPT}
        multiple
        aria-label="Upload voice images"
        onChange={(event) => {
          void uploadVoiceImages(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <input
        ref={uploadInput}
        className="sr-only"
        type="file"
        accept={IMAGE_ATTACHMENT_ACCEPT}
        multiple
        aria-label="Upload image"
        onChange={(e) => {
          void upload(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <StudioHeader
        route={route}
        isPhone={isPhone}
        title={headerTitle}
        eventActions={eventActions}
        inboxUnread={inboxUnread}
        backHref={route?.kind === 'settings' ? settingsBackHref : eventBackHref}
        onNew={startNewEvent}
        onSearch={openPalette}
        onSearchIntent={() => void loadCommandPalette().catch(() => {})}
        searchKeybind={keybindings.search}
      />
      {paletteMounted && (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteOpen}
            onOpenChange={setPaletteOpen}
            index={sidebarIndex}
            eventId={eventRoute && eventRoute.eventId !== 'draft' ? eventRoute.eventId : null}
            organizationId={routeContext.organizationId ?? null}
            teamId={routeContext.teamId ?? null}
            places={cache.peekState<string[]>(STUDIO_PLACES) ?? []}
          />
        </Suspense>
      )}
      {loadingCampaign && (
        <output className="campaign-loading">Opening event…</output>
      )}
      <main
        className="workspace zen-workspace event-workspace studio-workspace"
        data-screen={eventRoute?.screen ?? route?.kind ?? 'home'}
        data-composer={composerScreen || undefined}
        data-chat-panel={(eventRoute && hasActiveCampaign && chatOpen) || undefined}
        aria-busy={loadingCampaign || undefined}
      >
        {!chatOpen && runningPanel}
        {(!route || route.kind === 'home') && (
          <StudioPageScroll
            key="home"
            page="home"
            className="studio-home-scroll"
          >
            <StudioHome
              index={sidebarIndex}
              loading={workspace.loading}
              error={workspace.error}
              onRetry={workspace.refresh}
              onNew={startNewEvent}
              failures={eventProblems}
            />
          </StudioPageScroll>
        )}
        {route?.kind === 'inbox' && (
          <StudioPageScroll
            key={'inbox:' + route.view}
            page={'inbox:' + route.view}
            className="studio-inbox-scroll"
          >
            <StudioInbox
              view={route.view}
              query={route.query}
              notices={notices}
              onManageAccounts={() => {
                window.location.hash = '#settings/accounts';
              }}
            />
          </StudioPageScroll>
        )}
        {route?.kind === 'settings' && (
          <StudioPageScroll
            key={'settings:' + route.path.join('/')}
            page={'settings:' + route.path.join('/')}
            className="settings-scroll"
          >
            <Suspense
              fallback={<LoadingIndicator label="Opening Settings" page />}
            >
              <StudioSettings
                path={route.path}
                settings={settings}
                onChange={updateSettings}
                index={{ ...workspace.index, campaigns: settingsOrganizations }}
                onRestore={(id) => campaignAction(id, 'archive')}
                onNewOrganization={() => createCampaign()}
                organizationTeam={settingsPlaceTeam}
                organizationContent={
                  settingsOrganizationRecord && settingsOrganization && (
                    <Suspense fallback={<ReadPlaceholder label="Opening organization settings" />}>
                      {settingsOrganizationTab.success && settingsOrganizationTab.data === 'accounts' && !accountsLoaded ? (
                        <ReadPlaceholder label="Loading accounts" />
                      ) : settingsOrganizationTab.success ? (
                        <OrganizationSettings
                          key={settingsOrganizationRecord.id}
                          organization={settingsOrganizationRecord}
                          section={settingsOrganizationTab.data}
                          services={services}
                          accounts={accounts}
                          onRefreshAccounts={refreshAccounts}
                          onRefresh={workspace.refresh}
                          onSaved={async (group) => {
                            cache.invalidate('/api/workspace');
                            cache.remember('/api/campaign-groups/' + encodeURIComponent(group.id), group);
                            cache.rememberState('organization-saved:' + group.id, group);
                            workspace.rememberCampaign(group);
                            workspace.refresh();
                          }}
                          onManagePlaces={(organizationId, teamId) => {
                            window.location.hash = '#settings/organizations/' + encodeURIComponent(organizationId) + '/places' + (teamId ? '?team=' + encodeURIComponent(teamId) : '');
                          }}
                        />
                      ) : settingsOrganization.tab === 'places' ? (
                        <SavedPlaces
                          key={settingsOrganization.id + ':' + settingsOrganization.teamId}
                          organizationId={settingsOrganization.id}
                          teamId={settingsOrganization.teamId}
                          teams={workspace.index.teams ?? []}
                        />
                      ) : null}
                    </Suspense>
                  )
                }
                accounts={
                  <Suspense
                    fallback={<ReadPlaceholder label="Loading accounts" />}
                  >
                    {!accountsLoaded ? (
                      <ReadPlaceholder label="Loading accounts" />
                    ) : (
                      <AccountList
                        accounts={accounts}
                        services={services}
                        onRefresh={refreshAccounts}
                      />
                    )}
                  </Suspense>
                }
              />
            </Suspense>
          </StudioPageScroll>
        )}
        {isCampaign && !hasActiveCampaign && (
          <section
            className="campaign-required"
            inert={loadingCampaign || undefined}
            aria-label="Choose an organization"
            data-welcome={
              (!workspace.loading && !workspace.error && !hasCampaigns) ||
              undefined
            }
          >
            {workspace.loading ? (
              <LoadingIndicator label="Loading organizations" />
            ) : workspace.error ? (
              <>
                <p role="alert">{workspace.error}</p>
                <Button onClick={workspace.refresh}>Try again</Button>
              </>
            ) : hasCampaigns ? (
              <LoadingIndicator label="Opening organization" />
            ) : (
              <CampaignWelcome onCreate={() => createCampaign(true)} />
            )}
          </section>
        )}
        {slot && eventScreen === 'page' && (
          <StudioPageScroll
            key={'page' + campaign.id}
            page={'event:' + campaign.id}
            className="event-page-scroll"
            inert={loadingCampaign || undefined}
          >
            <Suspense
              fallback={<LoadingIndicator label="Opening event" page />}
            >
              <EventPageSlot
                {...slot}
                onRename={renameEvent}
                onCopy={() => setCopyEventId(campaign.id)}
                onPublish={() => setPublishReview('event')}
                onReopen={() => void reopenEvent()}
                moreItems={eventMenuItems}
                onPrepareRequest={setBrief}
                posterMaking={activeBusy}
                onChoosePoster={choosePosterForEvent}
                onOpenPoster={(id) => {
                  activateCanvas(id);
                  navigate('design');
                }}
                guestView={guestView}
                onGuestView={(guest) => {
                  window.location.hash = studioRouteHref({
                    ...eventRoute!,
                    query: new URLSearchParams(guest ? 'as=guest' : ''),
                  });
                }}
              />
            </Suspense>
          </StudioPageScroll>
        )}
        {slot && eventScreen === 'manage' && (
          <StudioPageScroll
            key={'manage' + campaign.id + (routedManageRow ?? '')}
            page={'manage:' + (routedManageRow ?? '')}
            className="event-product-scroll"
            inert={loadingCampaign || undefined}
          >
            <Suspense
              fallback={<LoadingIndicator label="Opening Manage" page />}
            >
              <ManageSlot
                {...slot}
                row={routedManageRow}
                tool={manageTool}
                onCopy={() => setCopyEventId(campaign.id)}
                onLifecycle={(action) =>
                  void campaignAction(campaign.id, action).catch(
                    (error: unknown) =>
                      toast.error(
                        error instanceof Error
                          ? error.message
                          : 'Could not open event controls.',
                      ),
                  )
                }
              />
            </Suspense>
          </StudioPageScroll>
        )}
        {slot && (eventScreen === 'plan' || eventScreen === 'guests') && (
          <StudioPageScroll
            key={eventScreen + campaign.id}
            page={eventScreen}
            className="event-product-scroll"
            inert={loadingCampaign || undefined}
          >
            <StudioBackLink href={eventBackHref} label="Event page" />
            {guestsTool}
          </StudioPageScroll>
        )}
        {slot && eventScreen === 'invite' && (
          <StudioPageScroll
            key={'invite' + campaign.id}
            page="invite"
            className="event-product-scroll"
          >
            <StudioBackLink href={eventBackHref} label="Event page" />
            <Suspense
              fallback={<LoadingIndicator label="Opening Invite" page />}
            >
              <InviteSlot {...slot} />
            </Suspense>
          </StudioPageScroll>
        )}
        {slot && eventScreen === 'message' && (
          <StudioPageScroll
            key={'message' + campaign.id}
            page="message"
            className="event-product-scroll"
          >
            <StudioBackLink href={eventBackHref} label="Event page" />
            <Suspense
              fallback={<LoadingIndicator label="Opening Message" page />}
            >
              <MessageSlot {...slot} />
            </Suspense>
          </StudioPageScroll>
        )}
        {eventScreen === 'poster' && (
          <div className="studio-poster-screen">
            <StudioBackLink href={eventBackHref} label="Event page" />
            <ImageDropTarget
              className="zen-design"
              inert={loadingCampaign || undefined}
              workspace
              disabled={busy || loadingCampaign}
              onImages={(files) => void upload(files)}
              data-empty={!hasCanvas || undefined}
              data-board={hasCanvas || undefined}
            >
              <div className="zen-canvas-toolbar">
                <div className="zen-canvas-actions">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Undo"
                    title="Undo"
                    disabled={!canUndo}
                    onClick={undo}
                  >
                    <Undo2 size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Redo"
                    title="Redo"
                    disabled={!canRedo}
                    onClick={redo}
                  >
                    <Redo2 size={16} />
                  </Button>
                </div>
              </div>
              <div className="zen-canvas">
                {hasCanvas ? (
                  <Suspense
                    fallback={<LoadingIndicator label="Opening poster" page />}
                  >
                    <CenteredCanvas
                      key={'board-' + getSession()}
                      designId={campaign.id}
                      canvases={boardCanvases}
                      activeId={
                        activeBusy &&
                        workingCanvas?.id === pendingCanvasSelection
                          ? pendingCanvasSelection
                          : activeCanvasId
                      }
                      annotationTool={annotationTool}
                      onAnnotationTool={setAnnotationTool}
                      reduceMotion={settings.reduceMotion}
                      onActivate={activateCanvas}
                      onRename={(id, name) =>
                        change((c) => renameCanvas(c, id, name), 'force')
                      }
                      work={
                        previewCanvas
                          ? {
                              canvasId: previewCanvas.id,
                              progress: designProgress,
                              image: visiblePreview?.image,
                              ready: !!visiblePreview?.document,
                            }
                          : undefined
                      }
                      actions={
                        <>
                          {hasCanvas && (
                            <ExportMenu
                              key={campaign.id}
                              campaign={campaign}
                              format={format}
                              open={exportOpen}
                              onOpenChange={setExportOpen}
                            />
                          )}
                          <CanvasActions
                            onGroups={() => setCarouselGroupsOpen(true)}
                            onHistory={() => setModal('history')}
                            onUndo={undo}
                            onRedo={redo}
                            canUndo={canUndo}
                            canRedo={canRedo}
                            canvas={activeCanvas}
                            count={canvases.length}
                            disabled={
                              !!activeCanvasWorking ||
                              (activeBusy &&
                                workingCanvas?.id === pendingCanvasSelection)
                            }
                            aiBusy={busy}
                            connected={services.ai}
                            onFormat={(value, customSize) => {
                              if (activeCanvas.document.layers.length)
                                void generateFormat(
                                  value,
                                  activeCanvasId,
                                  customSize,
                                );
                              else setFormat(value, customSize);
                            }}
                            onCustom={() => setModal('size')}
                            onDuplicate={() => {
                              change(
                                (c) =>
                                  addCanvas(
                                    c,
                                    activeCanvasId,
                                    format,
                                    true,
                                    undefined,
                                    true,
                                  ),
                                'force',
                              );
                            }}
                            onAdd={(value, customSize) => {
                              change((c) => {
                                const next = addCanvas(
                                  c,
                                  activeCanvasId,
                                  value,
                                  false,
                                  undefined,
                                  true,
                                );
                                return customSize
                                  ? {
                                      ...next,
                                      document: {
                                        ...next.document,
                                        customSize,
                                      },
                                    }
                                  : next;
                              }, 'force');
                            }}
                            onDelete={() => {
                              change(
                                (c) => removeCanvas(c, activeCanvasId),
                                'force',
                              );
                            }}
                          />
                        </>
                      }
                      renderPoster={(canvas, interactive) => (
                        <ImageComments
                          key={canvas.id + canvasImageKey(canvas)}
                          canvas={canvas}
                          comments={commentsForCanvas(
                            campaign.imageComments,
                            canvas,
                          )}
                          tool={
                            annotationTool === 'lasso' ? 'lasso' : 'comment'
                          }
                          interactive={interactive}
                          onActivate={() => activateCanvas(canvas.id)}
                          onSave={saveImageComment}
                        >
                          <Poster
                            document={canvas.document}
                            format={canvas.format}
                          />
                        </ImageComments>
                      )}
                    />
                  </Suspense>
                ) : (
                  <div className="event-canvas-empty">
                    <p>No poster generated yet.</p>
                  </div>
                )}
              </div>
            </ImageDropTarget>
          </div>
        )}
        {eventScreen === 'share' && (
          <section className="studio-share-sheet" aria-label="Share">
            <div
              className="zen-page-scroll"
              inert={loadingCampaign || undefined}
            >
              <Suspense
                fallback={<LoadingIndicator label="Opening Share" page />}
              >
                <PublishPanel
                  key={campaign.id}
                  campaign={campaign}
                  accountChoice={shareAccountChoice}
                  onRetryAccountChoice={() => organizationDefaults.load(true)}
                  onManageGroups={() => setCarouselGroupsOpen(true)}
                  renderLocation={(props) => (
                    <Suspense
                      fallback={<LoadingIndicator label="Opening location" />}
                    >
                      <LocationPicker
                        {...props}
                        teams={workspace.index.teams}
                      />
                    </Suspense>
                  )}
                  onChange={change}
                  accounts={accounts}
                  services={services}
                  onRefreshAccounts={refreshAccounts}
                  onSave={save}
                  onDetails={openEventDetails}
                  onBack={() => navigate('plan')}
                  onExport={() => {
                    setExportOpen(true);
                    navigate('design');
                  }}
                  hasActivity={hasSocialActivity}
                  onActivityCreated={() => {
                    cache.remember('has-activity:' + campaign.id, true);
                    cache.invalidatePrefix('/api/social/analytics?');
                    setActivityState({
                      designId: campaign.id,
                      hasActivity: true,
                    });
                  }}
                  generatingDesign={busy}
                  actionSlot={isPhone ? shareActions : null}
                  onGenerateFormat={(nextFormat, sourceId, destinationId) => {
                    if (busy || jobLock.current || !services.ai) {
                      toast.error(
                        'Image generation is unavailable right now. Your sharing draft is saved.',
                      );
                      return;
                    }
                    void generateFormat(
                      nextFormat,
                      sourceId,
                      undefined,
                      undefined,
                      { destinationId },
                    );
                  }}
                />
              </Suspense>
            </div>
            <div
              className="studio-share-actions"
              ref={setShareActions}
              inert={loadingCampaign || undefined}
            />
          </section>
        )}
        {(composerScreen || voice.active) && !chatOpen && composerBlock && (
          <ComposerSlot
            composer={composerBlock}
            onConversation={openChat}
            unread={chatUnread || !!agent.confirmation}
          />
        )}
        {eventRoute && hasActiveCampaign && (
          <Suspense fallback={null}>
            <ChatSheetSlot
              open={chatOpen}
              onClose={closeChat}
              composer={composerBlock}
              running={chatOpen ? runningPanel : null}
              chat={
                <Suspense
                  fallback={<LoadingIndicator label="Opening conversation" />}
                >
                  <EventChat
                    campaign={campaign}
                    posterMaking={activeBusy}
                    onChoosePoster={choosePosterForEvent}
                    busy={activeBusy || agent.busy}
                    progress={
                      agent.busy ? agent.activity.label : designProgress
                    }
                    error={agent.error}
                    runs={agent.runs}
                    onStopChild={agent.stopChild}
                    onVisibleActivity={setVisibleActivity}
                    focusActivity={focusActivity}
                    openedAt={chatOpenedAt}
                    runHistoryError={agent.runHistoryError}
                    runHistoryNextCursor={agent.runHistoryNextCursor}
                    onRetryRuns={() => {
                      void agent.loadRuns(
                        agent.runHistoryNextCursor ?? undefined,
                      );
                    }}
                    voiceActive={voice.active}
                    voiceMessages={
                      voiceJournal?.session === assistantSession
                        ? voiceJournal.messages
                        : []
                    }
                    clarification={brandClarificationValue}
                    nativeControl={
                      agentNativeControl?.eventId === campaign.id
                        ? {
                            label: agentNativeControl.control.replaceAll(
                              '_',
                              ' ',
                            ),
                            onDismiss: () => setAgentNativeControl(null),
                            onOpen: () => {
                              const request = agentNativeControl;
                              setAgentNativeControl(null);
                              if (request.eventId !== getCurrent().id) return;
                              if (request.control === 'event_delete') {
                                void campaignAction(
                                  request.targetId ?? campaign.id,
                                  'delete',
                                ).catch((error: unknown) =>
                                  toast.error(
                                    error instanceof Error
                                      ? error.message
                                      : 'Could not open event controls.',
                                  ),
                                );
                              } else if (
                                request.control === 'organization_delete'
                              ) {
                                const group = workspace.index.campaigns.find(
                                  (group) =>
                                    group.id ===
                                    (request.targetId ?? campaign.campaignId),
                                );
                                if (group)
                                  void groupAction(group, 'delete').catch(
                                    (error: unknown) =>
                                      toast.error(
                                        error instanceof Error
                                          ? error.message
                                          : 'Could not open organization controls.',
                                      ),
                                  );
                              } else if (
                                [
                                  'account',
                                  'security',
                                  'account_delete',
                                ].includes(request.control)
                              ) {
                                window.location.hash = '#settings/account';
                              } else if (request.control === 'order_payment') {
                                window.location.hash =
                                  '#guests/' + campaign.id + '?view=orders';
                              } else if (request.control === 'plan') {
                                window.location.hash =
                                  '#plan/' + (request.targetId ?? campaign.id);
                              } else if (
                                request.control === 'registration' ||
                                request.control === 'ticketing'
                              ) {
                                window.location.hash =
                                  '#guests/' +
                                  (request.targetId ?? campaign.id) +
                                  '?view=' +
                                  (request.control === 'registration'
                                    ? 'form'
                                    : 'tickets');
                              } else if (
                                request.control === 'guests' ||
                                request.control === 'guest_import'
                              ) {
                                window.location.hash =
                                  '#guests/' +
                                  (request.targetId ?? campaign.id) +
                                  '?view=guests';
                              } else {
                                const organizationId =
                                  request.organizationId ??
                                  (request.control === 'team_delete'
                                    ? workspace.index.teams?.find(
                                        (team) => team.id === request.targetId,
                                      )?.organizationId
                                    : request.targetId);
                                setOrganizationTarget(
                                  organizationId ?? campaign.campaignId ?? null,
                                );
                                setOrganizationOpen(
                                  request.control === 'organizer_payments'
                                    ? 'payments'
                                    : request.control === 'organizer_profile'
                                      ? 'public'
                                      : request.control === 'team_delete'
                                        ? 'teams'
                                        : 'brand',
                                );
                              }
                            },
                          }
                        : undefined
                    }
                    confirmation={agent.confirmation}
                    onStarter={
                      !brief.trim() && !campaign.archived
                        ? (text) => {
                            setBrief(text);
                            requestAnimationFrame(() =>
                              document
                                .getElementById('direction-prompt')
                                ?.focus(),
                            );
                          }
                        : undefined
                    }
                    onConfirm={agent.confirm}
                    onDecline={agent.decline}
                    onCanvas={(id) => {
                      activateCanvas(id);
                      navigate('design');
                    }}
                  />
                </Suspense>
              }
            />
          </Suspense>
        )}
      </main>
      {overlaysMounted && (
        <Suspense fallback={<LoadingIndicator label="Opening options" />}>
          <Overlays
            modal={visibleModal}
            setModal={(value) => {
              setModal(value);
              if (!value) closeRoutedPanel();
            }}
            campaign={campaign}
            change={change}
            onLoad={openCampaign}
            services={services}
            onGenerate={generate}
            onResize={async (width, height) => {
              if (campaign.document.layers.length)
                await generateFormat('custom', activeCanvasId, {
                  width,
                  height,
                });
              else {
                change(
                  (c) => ({
                    ...c,
                    canvasFormat: 'custom',
                    document: { ...c.document, customSize: { width, height } },
                  }),
                  'force',
                );
                setModal('');
                closeRoutedPanel();
              }
            }}
          />
        </Suspense>
      )}
      {workspaceDialog && (
        <WorkspaceDialog
          key={workspaceDialog.kind + workspaceDialog.id}
          action={workspaceDialog}
          onClose={() => setWorkspaceDialog(null)}
          onConfirm={confirmWorkspaceAction}
        />
      )}
      {copyEventId && (
        <Suspense fallback={<LoadingIndicator label="Opening event copy" />}>
          <EventCopyDialog
            key={copyEventId}
            eventId={copyEventId}
            onClose={() => setCopyEventId(null)}
            onCopied={async (copy) => {
              workspace.refresh();
              await openCampaign(copy);
              setCopyEventId(null);
              navigateStudio('plan', copy.id);
              toast.success('Event copied. Set its new date in Event details.');
            }}
          />
        </Suspense>
      )}
      {(createRequested || createMounted) && (
        <Suspense fallback={null}>
          <CreateEvent
            open={
              createRequested &&
              (publishReview === null || createReviewWaiting)
            }
            handover={publishReview === 'create'}
            onClose={closeCreate}
            onClosed={() => setCreateMounted(false)}
            organization={
              createActiveOrganization
                ? {
                    id: createActiveOrganization.id,
                    name: createActiveOrganization.name,
                  }
                : null
            }
            onCreateOrganization={async (name) => {
              const group = await api<CampaignGroup>('/api/campaign-groups', {
                method: 'POST',
                body: JSON.stringify({ name }),
              });
              workspace.rememberCampaign(group);
              selectCampaign(group.id);
              workspace.refresh();
            }}
            campaign={createDraft}
            poster={
              createPosterUrl && createDraft
                ? {
                    kind: 'ready',
                    url: createPosterUrl,
                    alt: createDraft.name + ' poster',
                  }
                : createDraft && busy && workingDesignId === createDraft.id
                  ? { kind: 'making' }
                  : { kind: 'none' }
            }
            posterChoices={(() => {
              const choice = createDraft && pendingPosterChoice(createDraft);
              return choice
                ? {
                    candidates: choice.candidates,
                    making: busy && workingDesignId === createDraft!.id,
                  }
                : null;
            })()}
            onChoosePoster={choosePosterForEvent}
            tickets={
              createTickets
                ? (createTickets.some((ticket) => ticket.price > 0)
                    ? 'Paid'
                    : 'Free') +
                  ' · ' +
                  (createTicketCapacity
                    ? createTicketCapacity + ' spots'
                    : 'Unlimited')
                : null
            }
            planCount={createPlan.data?.plan.tasks.length ?? 0}
            published={createDraft ? createPublished : null}
            onCreateDraft={saveCreateDraft}
            onRename={renameEvent}
            onSentence={(text) =>
              new Promise<void>((done, failed) =>
                setCreateSentence({ text, done, failed }),
              )
            }
            onMakePoster={() =>
              setCreateSentence({
                text: 'Make a poster for this event.',
                done: () => {},
                failed: (error) =>
                  toast.error(
                    error instanceof Error
                      ? error.message
                      : 'Could not start the poster.',
                  ),
              })
            }
            onPublish={() => setPublishReview('create')}
            onVoice={
              voice.assistantAvailable ? () => void voice.start() : undefined
            }
            onEditRow={(row) => {
              if (!createDraft) return;
              window.location.hash = studioNavigationHref(
                CREATE_ROW_DESTINATIONS[row],
                navigationContext(createDraft),
              );
            }}
            onOpenEvent={(id) => {
              window.location.hash = '#event/' + id;
            }}
            onShare={(id) => {
              window.location.hash = '#event/' + id + '/share';
            }}
          />
        </Suspense>
      )}
      {(publishReview || publishReviewMounted) && shownPublishReview && campaign.revision > 0 && (
        <Suspense fallback={null}>
          <PublicationReview
            key={campaign.id}
            open={!!publishReview && !createReviewWaiting}
            onClosed={() => setPublishReviewMounted(false)}
            campaign={campaign}
            onClose={() => setPublishReview(null)}
            onDetails={() => {
              setPublishReview(null);
              openEventDetails();
            }}
            onTickets={() => {
              setPublishReview(null);
              window.location.hash = studioNavigationHref(
                'guests.tickets',
                navigationContext(campaign),
              );
            }}
            onShare={
              shownPublishReview === 'create'
                ? undefined
                : () => {
                    window.location.hash = studioNavigationHref('share', {
                      eventId: campaign.id,
                    });
                  }
            }
            onSaved={(next) => {
              setPublishReview(null);
              // Home's rows read the page state from the workspace index; refresh it so the row
              // behind the success card no longer says Draft.
              workspace.refresh();
              if (next.state !== 'open') return;
              const url =
                window.location.origin + '/e/' + (next.publicSlug ?? next.slug);
              if (shownPublishReview === 'create') setCreatePublished({ url });
              else toast.success('Your event page is live.');
            }}
          />
        </Suspense>
      )}
      {campaignDialog ? (
        <Suspense fallback={<LoadingIndicator label="Opening organization" />}>
          <CampaignDialog
            key={campaignDialog === 'new' ? 'new' : campaignDialog.id}
            group={campaignDialog}
            onClose={() => setCampaignDialog(null)}
            onSaved={(group) => {
              const created = campaignDialog === 'new';
              setCampaignDialog(null);
              workspace.rememberCampaign(group);
              workspace.refresh();
              if (created && route?.kind === 'settings') {
                selectCampaign(group.id);
                window.location.hash = '#settings/organizations/' + encodeURIComponent(group.id);
              } else if (created) {
                if (createCampaignForDraft) chooseDraftCampaign(group.id);
                else
                  void newDesign(group.id).catch((e) => toast.error(e.message));
              }
            }}
          />
        </Suspense>
      ) : null}
      {teamDialog && selectedCampaignId && (
        <Suspense fallback={<LoadingIndicator label="Opening team" />}>
          <TeamDialog
            organizationId={selectedCampaignId}
            onClose={() => setTeamDialog(false)}
            onSaved={(team) => {
              setSelectedTeamId(team.id);
              setTeamDialog(false);
              workspace.refresh();
            }}
          />
        </Suspense>
      )}
      {visibleCarouselGroups && (
        <Suspense
          fallback={<LoadingIndicator label="Opening carousel groups" />}
        >
          <CarouselGroupsDialog
            campaign={campaign}
            open={visibleCarouselGroups}
            onOpenChange={(open) => {
              setCarouselGroupsOpen(open);
              if (!open) closeRoutedPanel();
            }}
            onChange={change}
            onSave={save}
          />
        </Suspense>
      )}
      {visibleOrganizationTab && (
        <Suspense fallback={<LoadingIndicator label="Opening organizations" />}>
          <OrganizationManager
            open={!!visibleOrganizationTab}
            initialTab={visibleOrganizationTab}
            onOpenChange={(open) => {
              setOrganizationOpen(open ? (organizationOpen ?? 'brand') : null);
              if (!open) {
                closeRoutedPanel();
                setOrganizationTarget(null);
                void organizationDefaults.load(true);
              }
            }}
            index={workspace.index}
            selectedOrganizationId={
              organizationTarget ??
              settingsOrganization?.id ??
              selectedCampaignId
            }
            onSelectOrganization={(id) => {
              selectCampaign(id);
              setSelectedTeamId(null);
            }}
            onRefresh={workspace.refresh}
            services={services}
            accounts={accounts}
            onRefreshAccounts={refreshAccounts}
            onManagePlaces={(organizationId, teamId) =>
              setPlacesScope({ organizationId, teamId })
            }
          />
        </Suspense>
      )}
      {visiblePlacesScope && (
        <Suspense fallback={<LoadingIndicator label="Opening saved places" />}>
          <LocationLibraryDialog
            key={
              visiblePlacesScope.organizationId +
              ':' +
              visiblePlacesScope.teamId
            }
            {...visiblePlacesScope}
            organizationName={
              workspace.index.campaigns.find(
                (organization) =>
                  organization.id === visiblePlacesScope.organizationId,
              )?.name ?? 'Organization'
            }
            teams={workspace.index.teams ?? []}
            onClose={() => {
              setPlacesScope(null);
              closeRoutedPanel();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
