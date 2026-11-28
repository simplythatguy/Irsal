import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import ts from 'typescript';
import { blankCampaign, FORMATS } from '../../lib/document.ts';
import {
  availableBrandParts,
  BRAND_LABELS,
  companyLogoOptions,
  readBrandKit,
  resolveBrandRequest,
  selectedCompanyLogo,
} from '../../lib/campaign-brand.ts';
import {
  addCanvas,
  canvasesFor,
  choosePoster,
  selectCanvas,
  syncCanvases,
  syncPosterChoice,
  withoutPosterChoice,
} from '../../lib/canvases.ts';
import { posterChoiceSlots } from '../../lib/poster-choices.ts';
import {
  canvasId,
  applyCanvasResult,
  appendCanvasResult,
} from '../../lib/canvas-workspace.ts';
import {
  appendDesignResult,
  canApplyDesignResult,
  generatedEventFacts,
} from '../../lib/design-recovery.ts';
import { eventFingerprint } from '../../lib/event-content.ts';
import { imageDocument } from '../../lib/image-design.ts';
import {
  canvasImageKey,
  commentsForCanvas,
  commentInstructions,
  canSendImageRequest,
} from '../../lib/image-comments.ts';
import { studioRequestKey } from '../../lib/studio-request.ts';
import { ReadCache } from '../../lib/read-cache.ts';
import { parseStudioRoute } from '../../lib/studio-route.ts';
import { eventTitleFromConversation } from '../../lib/workspace.ts';
import {
  STUDIO_NAVIGATION,
  STUDIO_NAVIGATION_DESTINATIONS,
  studioNavigationFromHash,
  studioNavigationHref,
  studioVoiceNavigationDecisionSchema,
} from '../../lib/studio-navigation.ts';

export const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const messageId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const operationId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
export const attachment = {
  name: 'Logo',
  url: '/api/assets/dddddddd-dddd-4ddd-8ddd-dddddddddddd',
};
export const laterAttachment = {
  name: 'Later',
  url: '/api/assets/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
};
export const tick = () => new Promise((resolve) => setImmediate(resolve));
export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Run the actual TypeScript body with explicit offline dependencies only. */
export function loadModule(path, dependencies, environment = {}) {
  const source = readFileSync(
    new URL('../../' + path, import.meta.url),
    'utf8',
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  });
  const exports = {};
  const require = (name) => {
    if (!(name in dependencies))
      throw new Error('Unexpected test dependency: ' + name);
    return dependencies[name];
  };
  compileFunction(outputText, [
    'require',
    'exports',
    ...Object.keys(environment),
  ])(require, exports, ...Object.values(environment));
  return exports;
}

export function posterEvent() {
  const event = syncCanvases({
    ...blankCampaign(),
    id: eventId,
    revision: 1,
    campaignId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    brief: 'Original event brief',
    composerDraft: 'Apply my comments.',
    document: imageDocument(
      '/api/assets/11111111-1111-4111-8111-111111111111',
      'portrait',
    ),
    attachments: [attachment],
    messages: [
      {
        id: messageId,
        role: 'user',
        text: 'Apply my comments.',
        attachments: [attachment],
      },
    ],
  });
  event.imageComments = [
    {
      id: 'region-one',
      canvasId: 'main',
      sourceKey: canvasImageKey(canvasesFor(event)[0]),
      point: { x: 0.2, y: 0.3 },
      text: 'Make this title larger',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.2 },
        { x: 0.4, y: 0.4 },
      ],
    },
  ];
  return event;
}

const source = ts.createSourceFile(
  'main.tsx',
  readFileSync(
    new URL('../../components/studio/main.tsx', import.meta.url),
    'utf8',
  ),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const studio = source.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'Studio',
);
const functions = [
  'generate',
  'generateFormat',
  'consumeGenerationInputs',
  'storeDesignResult',
  'reviewBrandAndGenerate',
  'finishBrandReview',
  'executeStudioCommand',
  'makePosterChoices',
  'choosePosterForEvent',
  'assertAssistantEvent',
  'dispatchAgentMessage',
  'sendAgentMessage',
  'currentVoiceDestination',
];
const completionFunctions = [
  'completedResult',
  'generationReceipt',
  'storeGenerationFailure',
  'settleGenerationJob',
];
const selected = studio.body.statements.filter(
  (node) =>
    (ts.isFunctionDeclaration(node) && functions.includes(node.name?.text)) ||
    (ts.isVariableStatement(node) &&
      node.declarationList.declarations.some((declaration) =>
        ['agent', 'voice'].includes(declaration.name.getText(source)),
      )),
);
const compiled = ts.transpileModule(
  selected.map((node) => node.getText(source)).join('\n'),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  },
).outputText;
const compiledCompletion = ts.transpileModule(
  studio.body.statements
    .filter(
      (node) =>
        ts.isFunctionDeclaration(node) &&
        completionFunctions.includes(node.name?.text),
    )
    .map((node) => node.getText(source))
    .join('\n'),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  },
).outputText;

/** Extract the real native callbacks, avoiding a second implementation of their races. */
export function studioFixture(
  initial = posterEvent(),
  { completeJobs = false } = {},
) {
  let current = structuredClone(initial),
    session = 1;
  const saved = [],
    errors = [],
    infos = [],
    submissions = [],
    results = [],
    accepted = [];
  const scope = {
    cache: new ReadCache(),
    undo: () => {},
    redo: () => {},
    canUndo: false,
    canRedo: false,
    busy: false,
    hasActiveCampaign: true,
    selectedCampaignId: initial.campaignId,
    services: { ai: true },
    activeGroup: { name: 'Organization' },
    get activeCanvas() {
      return canvasesFor(current).find(
        (canvas) => canvas.id === canvasId(current),
      );
    },
    assistantSession: session,
    loadingCampaign: false,
    uploadingImages: false,
    activeBusy: false,
    designProgress: '',
    recordVoiceMessages: async () => {},
    studioVoiceContext: () => '',
    window: { location: { hash: '#event/' + initial.id + '?chat=open' } },
    chatOpen: true,
    openChat: () => {},
    parseStudioRoute,
    voiceRouteVersion: { current: 0 },
    STUDIO_NAVIGATION,
    STUDIO_NAVIGATION_DESTINATIONS,
    studioNavigationFromHash,
    studioNavigationHref,
    studioVoiceNavigationDecisionSchema,
    ensureVoiceEvent: async () => current,
    uploadingSession: { current: null },
    jobLock: { current: false },
    jobSession: { current: session },
    commandLock: { current: false },
    agentOperations: { current: new Map() },
    settled: [],
    settleAgentTool: { current: (operationId, result) => scope.settled.push([operationId, result.status]) },
    agentGenerationMessages: { current: new Set() },
    createSend: { current: false },
    brief: initial.composerDraft ?? '',
    getCurrent: () => current,
    getSession: () => session,
    change(update) {
      current = syncCanvases(
        typeof update === 'function' ? update(current) : update,
      );
    },
    save: async () => {
      const snapshot = structuredClone(current),
        capturedSession = session;
      const gate = scope.saveGate;
      scope.saveGate = null;
      if (gate) {
        scope.saveStarted?.resolve();
        await gate.promise;
      }
      const persisted = {
        ...snapshot,
        id: snapshot.id === 'draft' ? eventId : snapshot.id,
        revision: snapshot.revision + 1,
      };
      saved.push(persisted);
      if (session === capturedSession)
        current = {
          ...current,
          id: persisted.id,
          revision: persisted.revision,
        };
      return persisted;
    },
    setBusy: () => {},
    setWorkingCanvas: () => {},
    setGenerationPreview: () => {},
    setWorkingDesignId: () => {},
    setDesignProgress: () => {},
    setModal: () => {},
    closeRoutedPanel: () => {},
    setInterpreting: () => {},
    setEventSuggestion: () => {},
    setBrandReview: () => {},
    setSubmittedDesignSession: () => {},
    revealDraft: () => {},
    revealWorkspace: () => {},
    setBrief: (value) => {
      scope.brief = typeof value === 'function' ? value(scope.brief) : value;
    },
    workspace: { refresh: () => {} },
    toast: {
      error: (text) => errors.push(text),
      info: (text) => infos.push(text),
      success: () => {},
    },
    api: async (url) => {
      if (url === '/api/voice/navigation') return { destination: 'none' };
      throw new Error('Unexpected request: ' + url);
    },
    canvasId,
    canvasesFor,
    selectCanvas,
    syncCanvases,
    syncPosterChoice,
    withoutPosterChoice,
    choosePoster,
    posterChoiceSlots,
    addCanvas,
    blankCampaign,
    FORMATS,
    canApplyDesignResult,
    appendDesignResult,
    generatedEventFacts,
    applyCanvasResult,
    appendCanvasResult,
    eventFingerprint,
    commentsForCanvas,
    commentInstructions,
    canSendImageRequest,
    availableBrandParts,
    BRAND_LABELS,
    companyLogoOptions,
    readBrandKit,
    resolveBrandRequest,
    selectedCompanyLogo,
    eventTitleFromConversation,
    sessionRequestKey: (value, text) =>
      studioRequestKey(value, text, String(session)),
    interruptedDesignBrief: () => '',
    designTranscript: (all, message) => [...(all ?? []), message],
    reconcileEventContent: (_before, after) => after,
    resolvedDesignTitle: (value) => value,
    GenerationStatusUnknownError: class extends Error {},
    settleGenerationJob: async (job) => results.push(job),
    storeDesignResult: async (_original, _result, update) => {
      current = update(current);
    },
    useStudioAgent: (options) => {
      scope.agentOptions = options;
      return scope.agent;
    },
    useStudioVoice: (options) => {
      scope.voiceOptions = options;
      return {};
    },
    agent: { busy: false, stop: () => {}, send: async () => null },
    campaign: initial,
    require: async (name) => {
      if (name !== '@/lib/design-pipeline')
        throw new Error('Unexpected import: ' + name);
      if (scope.importGate) {
        scope.importStarted?.resolve();
        await scope.importGate.promise;
      }
      return scope.pipeline;
    },
    pipeline: {
      async generateDesign(
        campaign,
        text,
        _isNew,
        _progress,
        _master,
        _retry,
        options,
      ) {
        submissions.push({ campaign, text, options });
        options.onAccepted?.({
          id: operationId,
          status: 'queued',
          designId: campaign.id,
        });
        return {
          job: { id: operationId },
          document: campaign.document,
          event: campaign.event,
          message: 'Ready',
        };
      },
      async adaptDesign(...args) {
        submissions.push(args);
        return { job: { id: operationId } };
      },
    },
  };
  const callbacks = compileFunction(
    `with (scope) { ${compiled}\n${completeJobs ? compiledCompletion : ''}\nreturn { ${[...functions, ...(completeJobs ? completionFunctions : [])].join(', ')} }; }`,
    ['scope'],
  )(scope);
  return {
    scope,
    ...callbacks,
    saved,
    errors,
    infos,
    submissions,
    results,
    accepted,
    current: () => current,
    switchEvent(event) {
      current = structuredClone(event);
      session++;
    },
    execution(controller = new AbortController()) {
      return {
        requestId: operationId,
        userMessageId: messageId,
        attachments: structuredClone(initial.attachments ?? []),
        signal: controller.signal,
        onResult: (result) => results.push(result),
        onAccepted: (job) => accepted.push(job),
      };
    },
  };
}
