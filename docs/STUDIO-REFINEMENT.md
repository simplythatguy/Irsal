# Studio refinement — 10 September 2026

The sidebar, campaign library and canvas now share a quieter interaction system. The two-row search/campaign selector layout remains intact. Selected cards use a moving left accent; drafts are amber and have a discard action. Actions sit at the top right. Settings and workspace analytics replace the archive entry.

Campaign cards have shared options menus and permanent deletion. The deletion dialog keeps designs by default, moving them to No campaign. Deleting a campaign and its contents requires the explicit checkbox. Revision checks reject stale deletes, and the campaign operation runs in an atomic D1 batch. D1 mutation metadata includes revision-history cascades, so affected design counts come from RETURNING rows. Legacy archived data is preserved and hidden.

## Canvas model

A design can contain up to 12 independently editable canvases. They appear vertically with aspect ratio, duplicate, add-below and delete controls beside each poster. At least one canvas remains. Canvas additions, deletions and layer ordering participate in undo history. The layer stack supports dragging, arrows and Alt-Up/Down; changes to its paint order apply to the selected format.

Older documents still open as a single Feed canvas. The existing design document remains the active canvas document, keeping generation and editing flows compatible. The optional canvases collection stores the other documents and each canvas format. Switching synchronizes the current document first. Autosave and source exports retain the full collection. Every canvas document and its asset references are validated on save.

The campaign breadcrumb links to its filtered library. A text navigation with a moving underline connects Design, Caption and Share. Export uses the orange brand palette. Save status uses a compact icon, retaining readable error text and accessible status labels. Alignment guides default on and can be changed in Settings. The canvas no longer displays the guides toggle or double-click instruction.

The Direction panel replaces the floating bot. It docks on the right at desktop widths, with a labeled toolbar control for expanding or collapsing it. The canvas resizes alongside it, and Layers can use the same workspace area. Mobile uses a right-side drawer that starts closed. The edit brief, reference attachments and refinement actions lead the interface; previous requests and updates remain available through Previous changes. The open state survives a reload in the same tab without changing other tabs. Quick refinements append to an existing brief.

## Export and motion references

The original simplythatguy/irsal prototype was reviewed locally, including its canvas-side controls and the ExportButton immediately before commit 63c9af8. The new export popover offers PNG, embedded-font SVG and editable source, plus selectable canvas thumbnails, individual downloads and selected canvases as a ZIP. PNGs retain the canvas dimensions. Multi-size packs remain available.

T3's draft, settled-row and selection patterns are documented with attribution in [T3-NAVIGATION.md](T3-NAVIGATION.md). Menus use a consistent transform/clip transition, and dialogs retain their contents while closing. Shared workspace menu actions wait for the menu exit before opening another surface. Notifications have no close X and dismiss on click or their existing timeout; action buttons remain usable. Settings includes reduced motion, in addition to the operating-system preference.

## Verification

- 51 unit tests passed, including independent canvas editing and format-specific layer ordering.
- 3 workspace API tests passed: validated multi-canvas saves, stale/cross-origin deletion rejection, keeping designs when deleting a campaign, and deleting a campaign with its designs and history.
- TypeScript and the production build passed. The existing large-chunk build warning remains.
- Desktop and 390 × 844 mobile checks covered campaign filtering and menus, rename and deletion dialogs, new conversation/draft states, canvas addition/duplication/ratios, layer ordering and undo, the assistant, export and notification dismissal.
- A downloaded ZIP was inspected: the selected Feed PNG is 1080 × 1350 and Story PNG is 1080 × 1920. Temporary test data was isolated from existing designs.

Analytics describes actual workspace counts and campaign activity. Social reach and engagement are not fabricated. These UI checks do not claim a new live AI-generation or social-publishing test. The application remains local at http://localhost:3000.

## Orange brand and Direction panel

The exact brand accent is #FF4500. Warm neutral surfaces replace the previous purple tints. White text on primary controls uses #C93600 (5.24:1 contrast); selected-card text on its peach surface measures 8.31:1. The logo accent, navigation indicator, workflow underline, focus treatment, selection guides and app icon use the orange system. Saved poster content is unchanged. Shared tokens live in app/brand.css.

The Direction panel uses a position transition together with canvas resizing, with reduced-motion support. It preserves reference attachments, saved input, generation progress and activity. Mobile does not open the keyboard until an input or refinement is selected. Keyboard focus is restored when the panel closes and when switching between the editor and previous changes. The existing generation service and persistence APIs are reused.
