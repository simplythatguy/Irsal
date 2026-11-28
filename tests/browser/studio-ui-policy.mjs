// Calibrated to docs/STUDIO-UI.md and AGENTS.md, rather than the package defaults.
// checkPage measures the current page. The viewport/theme matrix lives in the suite.
export function studioUiPolicy(width) {
  return {
    fonts: ['Inter', 'Inter Variable', 'sans-serif'],
    fontSizes: [12, 14],
    typeRules: [
      // Design v2 display and count sizes (docs/DESIGN-SYSTEM.md, Type).
      { selector: '.ep-title', sizes: [width <= 640 ? 34 : 44] },
      { selector: '.ep-recap-count', sizes: [width <= 640 ? 34 : 44] },
      { selector: '.studio-home-lead-title', sizes: [width <= 640 ? 28 : 34] },
      { selector: '.ep-stat-number, .studio-home-lead-number', sizes: [width <= 640 ? 24 : 28] },
      { selector: '.ep-facts, .ep-about, .ep-recap-line, .ep-stat-lead, .ep-section h2', sizes: [16] },
      { selector: '.studio-home-lead-when, .studio-home-lead-place, .studio-home-text > strong', sizes: width <= 640 ? [14] : [16] },
      { selector: '.studio-home-day > h2', sizes: [14] },
      { selector: '.create-event-card-title', sizes: [width <= 640 ? 24 : 28] },
      { selector: '.event-checklist > header h2, .event-checklist > header h2 *, .event-door-progress p, .event-door-progress p *', sizes: [20] },
      // Manage → Posts leads with its count at the same 20px as the other tools' leading counts.
      { selector: '.v2m-posts-summary, .v2m-posts-summary *', sizes: [20] },
      { selector: '.event-guest-sheet [data-slot="dialog-title"]', sizes: [width <= 640 ? 24 : 28] },
      // Poster's name is the shared screen title.
      { selector: '.event-poster-title .editable-title, .event-poster-title .editable-title-text', sizes: [width <= 640 ? 24 : 28] },
      // Notes and Message are documents at reading size.
      { selector: '.event-plan-page .event-reflection, .event-message-text', sizes: [16] },
      { selector: '.event-composer textarea', sizes: [14, 16] },
      { selector: '.account-code-input', sizes: [20] },
      { selector: '.sr-only, input[type="file"]', sizes: [12, 14, 16] },
      // One person row across Guests, Invite and Contacts: the name at 16px, its detail at 14px.
      { selector: '.ds-person-name', sizes: [16] },
      { selector: '.ds-person-detail', sizes: [14] },
      {
        selector:
          'small, .text-xs, .event-task-count, .event-field-hint, .share-receipts-count',
        sizes: [12],
      },
      {
        selector:
          '.event-monitoring .inbox-page h2, .event-monitoring .audience-page h2',
        sizes: [16],
      },
      { selector: '.social-connection .ds-value-row-label', sizes: [14] },
      // Design v2 Inbox: names, including an Activity row's event, are 16px; what happened under it
      // and group labels are 14px.
      {
        selector:
          '.ibx-row-top > strong, .inbox-thread-who h2, .social-delivery-title, .studio-inbox .audience-row-copy strong, .studio-inbox .overview-attention-row .overview-row-copy strong',
        sizes: [16],
      },
      { selector: '.social-delivery-sentence, .social-delivery-sentence span', sizes: [14] },
      {
        selector: '.ibx-section-heading h2, .ibx-day-label, .social-calendar-day h3',
        sizes: [14],
      },
      { selector: '.create-event-name', sizes: [width <= 640 ? 24 : 28] },
      { selector: '.create-event-field textarea', sizes: [16] },
      { selector: '.ibx-compose textarea', sizes: [16] },
      // Create's empty poster slot sets the name as poster type in one size, under the title's.
      { selector: '.create-event-cover-name', sizes: [width <= 640 ? 20 : 24] },
      {
        selector:
          'input:not([type="checkbox"]):not([type="radio"]), textarea, select',
        sizes: width <= 640 ? [14, 16] : [14],
      },
      {
        selector: '[data-slot="select-trigger"], [role="combobox"]',
        sizes: width <= 640 ? [14, 16] : [14],
      },
      {
        selector: 'input[type="checkbox"], input[type="radio"]',
        sizes: [12, 14, 16],
      },
      { selector: '.event-plan-story h2', sizes: [width <= 640 ? 24 : 28] },
      { selector: '.event-task-column h3', sizes: [14] },
      {
        selector:
          '.overview-performance strong, .event-wrap-stats strong, .event-guest-counts strong',
        sizes: [28],
      },
      { selector: '.event-phase-track strong', sizes: [20] },
      {
        selector: '.event-budget-summary strong',
        sizes: [width <= 760 ? 24 : 28],
      },
      // Reports leads with one number and its phrase at 20; the registration count is 12px secondary text.
      {
        selector: '[class*="reportLead"] > p > :first-child, [class*="reportLead"] > p > :first-child *',
        sizes: [width <= 640 ? 34 : 44],
      },
      { selector: '[class*="reportLead"] > p > span:last-child', sizes: [20] },
      { selector: '.event-post-metrics dd', sizes: [24] },
      {
        selector:
          '.settings-card [data-slot="card-title"] h2, .social-calendar-heading h2',
        sizes: [20],
      },
      { selector: '.v2m-publication-state, .settings-identity strong', sizes: [16] },
      { selector: '.studio-value-group > h2, .event-manage-tool .event-product-empty h3, .studio-inbox .social-empty h3', sizes: [14] },
      { selector: '.v2m-readiness-summary .ds-count', sizes: [24] },
      // Manage by job: every job (This event included) is named at 20, and the leading job's
      // progress sits beside its name at the same size.
      {
        selector:
          '.event-manage .manage-lead-head h2, .event-manage :is(.manage-group, .manage-event) > h2, .manage-lead-count, .manage-lead-count *',
        sizes: [20],
      },
      // A Manage tool's sections are named by the same quiet 14px group heading as Settings' groups.
      {
        selector:
          '.event-manage-tool .event-product-section > header h2, .event-manage-tool .event-management-section > h2, .v2m-section-head h2',
        sizes: [14],
      },
      { selector: '.settings-card [data-slot="avatar-fallback"]', sizes: [28] },
      {
        selector:
          '[data-slot="dialog-title"], [data-slot="alert-dialog-title"]',
        sizes: [20],
      },
      // The Chat panel's title is a frame title at the dialog title's 20px.
      { selector: '.studio-chat-sheet-heading > h2', sizes: [20] },
      { selector: '.event-shell h1', sizes: [width <= 640 ? 24 : 28] },
      // Share's step question is a 20px prompt under the Share title; its finished result keeps the title size.
      { selector: '.share-review-page:not([data-finished]) .share-review-heading h2', sizes: [20] },
      { selector: '.share-review-page[data-finished] .share-review-heading h2', sizes: [width <= 640 ? 24 : 28] },
      { selector: 'h2, h3', sizes: [16] },
      { selector: '.event-home .overview-design > strong', sizes: [16] },
      {
        selector:
          '[data-slot="button"], [role="tab"], input, textarea, select, label',
        sizes: [14],
      },
    ],
    minControlSize: 40,
    // Four pixels is the smallest documented Studio spacing token. Touch targets
    // and negative gaps still fail independently of this compact spacing rule.
    minControlGap: 4,
    controlSizeRules: [
      {
        selector:
          'button, [role="button"], input:not([type="checkbox"]):not([type="radio"]), select, textarea, [role="combobox"]',
        minSize: 44,
        maxViewportWidth: 640,
      },
      {
        selector: '[data-size="sm"], [data-size="icon-sm"]',
        minSize: 36,
        minViewportWidth: 641,
      },
      {
        selector: '.event-poster-actions button, .event-canvas-pager button',
        minSize: 44,
      },
      // Design v2 (docs/DESIGN-SYSTEM.md): a segment is 36px inside its 40px
      // track and a text filter is 32px; phones keep 44px through the rule above.
      {
        selector:
          ':is(.ds-segmented, .studio-segmented) > :is(a, button), [data-slot="tabs-list"][data-variant="default"] > [data-slot="tabs-trigger"]',
        minSize: 36,
        minViewportWidth: 641,
      },
      {
        selector: '.ds-filters > :is(a, button)',
        minSize: 32,
        minViewportWidth: 641,
      },
    ],
    viewports: [320, 390, 768, 1440].map((width) => ({ width, height: 844 })),
    colorSchemes: ['light', 'dark'],
    exceptions: [
      {
        selector: ':is(.studio-value-row, .ds-value-row)',
        rules: ['control-gap'],
        reason:
          'Value rows are one list parted by an inset hairline (docs/DESIGN-SYSTEM.md); each row is still a full-size target. Segmented controls meet the 4px gap rule themselves and stay checked.',
      },
      {
        selector: '[data-slot="calendar"] td',
        rules: ['numeric-alignment'],
        reason:
          'Calendar day cells are a spatial date grid and intentionally center each day. Metric and numeric report table columns remain right-aligned.',
      },
      {
        selector: '[data-base-ui-focus-guard][aria-hidden="true"]',
        rules: ['keyboard-operation'],
        reason:
          'Base UI focus sentinels redirect focus and have no interactive content. Existing keyboard tests separately verify chooser focus entry, return and Escape. App controls remain checked.',
      },
      {
        selector: '.studio-inbox-heading > h1',
        rules: ['content-clipping'],
        reason:
          'On phones the header names the Inbox, so the screen keeps its h1 only as visually hidden accessible text; desktop shows it and remains checked.',
      },
      {
        selector: '.sr-only, .sr-only *, input[type="file"]',
        rules: ['content-clipping', 'font-size'],
        reason:
          'Intentionally hidden accessible text and native file inputs. Programmatic names and labels remain checked.',
      },
      {
        selector: 'input[aria-hidden="true"][tabindex="-1"][id^="base-ui-"]',
        rules: ['form-label'],
        reason:
          'Base UI generates an aria-hidden, non-tabbable 1px proxy input. The visible named ChoiceSelect trigger is checked independently.',
      },
      {
        selector:
          '.event-nav-title, .inbox-conversation-copy > span, .event-topbar .editable-title, .event-topbar .editable-title-text, .overview-row-copy > strong, .overview-row-copy > small, .overview-row-detail, .overview-design > strong, .overview-design > small, .overview-design > small > span, .ibx-row-top > strong, .inbox-thread-who > *, .social-delivery-name span, .social-delivery-title, .audience-row-copy > *, .event-guest-email, .event-poster-title .editable-title-text, .share-type-name strong, .event-post-caption',
        rules: ['content-clipping'],
        reason:
          'The documented quiet operational rows truncate long identity/preview text, including guest emails and post captions, with ellipsis inside their own columns. These exact title/preview elements retain their complete text in the accessible control; editor fields and other nested content remain checked.',
      },
      {
        selector: '#studio-fixture-label',
        rules: ['font-family', 'font-size', 'text-contrast'],
        reason:
          'This synthetic browser-fixture marker is test instrumentation outside the Studio app. It remains visible in screenshots and suppressed reports.',
      },
      {
        selector: '.editable-title',
        rules: ['control-size'],
        reason:
          'The documented inline title editor preserves the existing title typography and geometry.',
      },
      {
        selector:
          '.event-outer-rail button, .studio-switcher button, .event-mobile-tabs button, .event-canvas-pager button, .event-poster-actions button, .event-composer button',
        rules: ['control-gap'],
        reason:
          'The documented compact navigation and Canvas/composer utilities retain full independent hitboxes. Their target size and overlap remain checked.',
      },
    ],
  };
}

export const studioUiEvidence =
  process.env.IRSAL_STUDIO_UI_EVIDENCE || 'work/studio-lintapple';
