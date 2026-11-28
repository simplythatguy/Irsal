---
version: alpha
name: Irsal-Studio-Linear
description: 'Linear-derived working surfaces for Irsal Studio: near-black dark mode, white light mode, neutral layers, precise hairline borders, compact Inter typography and Irsal blue actions. Applies only to Studio and its native portals.'
colors:
  brand: '#5266EB'
  primary: '#5266EB'
  primary-hover: '#4558E0'
  on-primary: '#ffffff'
  canvas: '#010102'
  surface-1: '#0f1011'
  surface-2: '#141516'
  surface-3: '#18191a'
  selected: '#23252a'
  ink: '#f7f8f8'
  ink-muted: '#8a8f98'
  hairline: '#23252a'
  input-border: '#34343a'
  light-canvas: '#ffffff'
  light-surface-1: '#fafbfb'
  light-surface-2: '#ffffff'
  light-surface-3: '#f5f6f6'
  light-selected: '#e9eaec'
  light-ink: '#17191c'
  light-ink-muted: '#62666d'
  light-hairline: '#e4e6e8'
  light-input-border: '#cdd0d5'
  danger: '#FF2C2C'
  on-danger: '#18181b'
  success: '#6acb80'
  light-success: '#227438'
  brand-text: '#9AA7FF'
  light-brand-text: '#4558E0'
typography:
  event-title:
    fontFamily: Inter
    fontSize: 40px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -1.2px
  screen-title:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: -0.7px
  phone-screen-title:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: -0.6px
  section-title:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: -0.2px
  body:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.43
    letterSpacing: 0
  secondary:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0
  button:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.43
    letterSpacing: 0
rounded:
  status: 6px
  navigation: 8px
  control: 10px
  panel: 12px
  menu: 14px
  composer: 16px
  icon: 9999px
spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  xxl: 48px
components:
  primary-action:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.on-primary}'
    typography: '{typography.button}'
    rounded: '{rounded.control}'
  divider:
    backgroundColor: '{colors.hairline}'
    height: 1px
  light-divider:
    backgroundColor: '{colors.light-hairline}'
    height: 1px
  input-outline:
    backgroundColor: '{colors.input-border}'
    size: 1px
  light-input-outline:
    backgroundColor: '{colors.light-input-border}'
    size: 1px
  workspace:
    backgroundColor: '{colors.canvas}'
    textColor: '{colors.ink}'
  composer:
    backgroundColor: '{colors.surface-2}'
    textColor: '{colors.ink}'
    rounded: '{rounded.composer}'
  supporting-surface:
    backgroundColor: '{colors.surface-3}'
    textColor: '{colors.ink-muted}'
  selected-navigation:
    backgroundColor: '{colors.selected}'
    textColor: '{colors.ink}'
    rounded: '{rounded.navigation}'
  light-workspace:
    backgroundColor: '{colors.light-canvas}'
    textColor: '{colors.light-ink}'
  light-working-panel:
    backgroundColor: '{colors.light-surface-1}'
    textColor: '{colors.light-ink}'
    rounded: '{rounded.panel}'
  light-composer:
    backgroundColor: '{colors.light-surface-2}'
    textColor: '{colors.light-ink}'
    rounded: '{rounded.composer}'
  light-supporting-surface:
    backgroundColor: '{colors.light-surface-3}'
    textColor: '{colors.light-ink-muted}'
  light-selected-navigation:
    backgroundColor: '{colors.light-selected}'
    textColor: '{colors.light-ink}'
    rounded: '{rounded.navigation}'
  destructive-confirmation:
    backgroundColor: '{colors.danger}'
    textColor: '{colors.on-danger}'
    rounded: '{rounded.control}'
  active-status-dot:
    backgroundColor: '{colors.success}'
    rounded: '{rounded.icon}'
  light-active-status-dot:
    backgroundColor: '{colors.light-success}'
    rounded: '{rounded.icon}'
  brand-link:
    textColor: '{colors.brand-text}'
  light-brand-link:
    textColor: '{colors.light-brand-text}'
  status:
    backgroundColor: '{colors.surface-1}'
    textColor: '{colors.ink-muted}'
    rounded: '{rounded.status}'
  working-panel:
    backgroundColor: '{colors.surface-1}'
    textColor: '{colors.ink}'
    rounded: '{rounded.panel}'
    padding: 24px
---

# Irsal Studio and Landing · Linear reference

The user requested `npx getdesign@latest add linear.app` for Studio on 11 October 2026. The command installed the full reference at linear.app/DESIGN.md; that original remains intact. This file adapts its visual principles to Irsal's event workspace and public landing page. It supersedes the previous Notion-inspired Studio palette.

## Scope and interpretation

The imported reference describes Linear's public marketing system, not its authenticated application. Apply its neutral surface hierarchy, thin borders, measured typography and restrained colour to Irsal's native workflows and landing page. Do not copy Linear branding or marketing content. Contact, authentication and public RSVP presentation remain outside this pass.

Irsal retains Inter rather than Linear's proprietary fonts, blue (#5266EB) rather than Linear's lavender as its action accent, and the established 10px text-control / 14px menu geometry. Preserve Light, Dark and System preferences; do not force dark mode or reset a saved theme. Light mode uses the reference's inverse neutral palette, with accessible muted text. Existing public invitations may retain Instrument Serif.

## Surface hierarchy

Design system v2 ([docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md)) supersedes the values in this section where they differ. The content area uses `--ds-surface` (`#FFFFFF` light, `#1A1917` dark). Studio navigation, meaning the top bar and app frame, uses `--ds-chrome` (`#F4F3EF` / `#121110`). The public landing, contact, Explore events and public invitations always use light mode, including their dialogs and product pictures. The landing header matches its content background. Supporting surfaces, borders and neutral selection keep their own subdued tokens for clear hierarchy.

Separate areas with one-pixel borders. Avoid coloured section backgrounds, decorative gradients, floating card stacks and ornamental shadows. The event's actual poster supplies visual identity. Native menus/dialogs still need clearly bounded surfaces and keyboard focus.

All tokens live in `app/tokens.css`, loaded on every page; `app/design-system.css` maps them to Studio roles through the lazy `app/studio-theme.css` cascade. `app/studio-preset.css` maps them onto the Studio shell and native portal surfaces. The public landing uses its own warm neutral palette in `components/landing/rebuild/landing.module.css` (see [LANDING-PAGE.md](docs/LANDING-PAGE.md)); its header matches the page background, and its Studio replica keeps the content and navigation colors above. Layout refinements live in `app/event-product.css`.

## Type and density

Use Inter at 14px for operational text and controls, 12px for metadata, and 28px for desktop screen headings (24px on phones). Event identity may reach 40px within Plan, reducing to 28px on narrow phones. Use weight 600 for titles and 500 for control labels. Negative tracking belongs to headings; small operational text stays naturally spaced.

The 56px top bar holds the Irsal mark, the open event's title and at the right the event's own actions (View as guest), New event, Search, Inbox and the profile picture; there is no screen switcher, outer rail or event sidebar. Icon-only controls keep accessible names and hover/keyboard-focus tooltips. Search and ⌘K open one palette, where a matching event appears once, first, as itself. Phones use one 56px header per screen with 44px targets; a screen with its own search field (the Inbox views, Invite) leaves Search out of its header. Keep the bottom composer slim. Page content uses measured 24–48px desktop insets and the existing phone containment rules.

Controls remain 40px by default, 36px small and at least 44px on phones. Navigation density must not shrink touch targets. Dialogs scroll internally without losing their close action. Keep shared headings and tabs mounted while dependent content changes.

## Workflow presentation

- Overview starts with complete event artwork, concise titles and outlined status labels; operational activity appears in quiet divided rows below. Attention rows use platform marks and distinct status symbols beside concise identity; full errors remain in tooltips and the existing detail view. Sandbox labels stay visible.
- Plan opens on its Checklist board (To do, In progress, Done) with Run of show, Budget and Notes beside it. An empty Run of show or Budget offers the usual first entries (Doors open, Welcome, Close; Venue, Food and drink, Sound, Printing), as suggestions in quiet ink with an open dashed ring and Add at the right, each opening its editor filled in, and ends that list in Add item or Add cost; Draft run of show and Estimate costs sit in the view's ··· menu. Every view starts 32px under the tabs. Checklist, run of show, budget and notes retain their native forms.
- Chat keeps one continuous event conversation. Above 640px it is a second content frame docked beside the screen, which narrows instead of being dimmed or covered; phones keep a sheet. Sent messages use Irsal blue with white text; assistant identity uses the existing Irsal mark. A finished run shows only its rows, and a transcript poster is its own link to Poster. The composer stays available across screens.
- A success moment (check-in, Event published, a confirmed Share receipt, You're in, a success toast) carries one blue `SuccessCheck`, never a green tick; progress and list ticks keep `DrawnTick`.
- Canvas remains exactly one complete centred poster, with secondary controls disclosed under Poster options. Do not add a patterned stage, decorative shadow or additional simultaneous posters.
- Share preserves the eight real platform icons in one horizontally scrolling row, neutral selection and no hover treatment. Accounts, post types and review keep exact native confirmation boundaries. The review's only button is Share; Skip, Schedule, Replace, Copy and Rewrite are quiet text.
- Guests uses a neutral RSVP setup panel, tabular counts, fine row dividers and outlined status labels. Small blue dots supplement actual active/going text; colour never carries status alone.
- Inbox's Messages, Activity and Contacts share the 1040 column, the same tonal layers and clear rows; at 900px and wider Activity's month sits in a 384px pane beside the posts. Unknown metrics stay unavailable and sandbox records stay labelled.
- Settings, organizations and connected accounts share compact forms and restrained borders. Appearance samples depict the actual neutral light and dark palettes.

## Actions and motion

The button decision table in [docs/STUDIO-UI.md](docs/STUDIO-UI.md) remains authoritative. Primary actions use the darker blue `#5266EB` with white labels and opaque `#4558E0` on hover. Irsal blue `#5266EB` remains the accent. Secondary actions are outlined, utilities transparent, and selection neutral. Destructive confirmations retain exact red `#FF2C2C` and charcoal labels. Never introduce a black-filled action style or copy Linear's purple action token.

Use accessible brand/danger ink tokens for small coloured text. Focus remains visible. Keep the existing brief colour/border transitions, reversible screen movement and reduced-motion support. Do not add perpetual animation or motion to platform circles. Loading remains a truthful spinner for uncached work, with known content retained during refresh.

## Verification boundary

Inspect light and dark themes at desktop, tablet and narrow phone widths, including expanded dialogs, keyboard focus, scrolling and actual native callbacks. Fixture data must be visibly labelled, with all writes intercepted. See [docs/STUDIO-DESIGN-VERIFICATION.md](docs/STUDIO-DESIGN-VERIFICATION.md) for the current evidence and limits. No design reference grants new backend, publishing, authentication or image-generation authority.
