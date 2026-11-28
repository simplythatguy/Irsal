# Irsal design system v2

Status: adopted 31 October 2026 for the redesign on `irsal-next`. The tokens live in `app/tokens.css` and load on every page. `--design-*`, the shadcn roles, `brand.css` public roles and the event page's `--ep-*` tokens alias them. [REDESIGN.md](REDESIGN.md) defines the screens; this document defines how they look and move. [STUDIO-UI.md](STUDIO-UI.md) keeps the button-role table.

The goal is that every screen looks deliberate: one neutral family, one type scale, one spacing grid, five radii, three elevations and one motion vocabulary. The event's own poster is the only source of colour beyond Irsal blue and status inks.

## Principles and their sources

Each rule below names the research behind it. The sources are listed at the end.

1. **Beauty buys patience, so craft is not optional** (aesthetic-usability effect). A coherent surface makes people more tolerant of small friction, and an incoherent one makes every flaw louder.
2. **One thing holds the eye** (NN/g visual hierarchy, Von Restorff, the owner's minimal-ui rules). Each screen has one largest element, one filled blue action and at most three text sizes and three greys.
3. **Closeness means belonging** (Gestalt proximity and common region). Space inside a group is at most half the space between groups. Prefer space to borders and boxes.
4. **Targets are big and near** (Fitts's law, Apple HIG). Controls are 40 px, 36 px small, and at least 44 px on phones; the main action sits where the thumb or eye already is.
5. **Fewer choices at once** (Hick's law). Show the next step, keep the rest one step away.
6. **Answer within 400 ms** (Doherty threshold). Every press changes something within 100 ms; anything longer shows progress in place.
7. **Progress pulls people forward** (goal-gradient, endowed progress, Zeigarnik). Show counts that climb and a track that fills; count work Irsal already did for the host.
8. **The end is remembered** (peak-end rule). Each journey ends on a crafted success state; the event's recap is the most careful screen in the product.
9. **Familiar patterns stay familiar** (Jakob's law). Lists, sheets, segmented controls and value rows behave like the platform's.
10. **Celebrate with restraint** (Things 3, Linear, Stripe, Apple Invites, Partiful). One peak per moment, no confetti, badges, points, streaks, mascots or sounds, and reduced motion keeps the final state and the copy.

## Colour

One warm neutral family on hue 60, shared by Studio, public pages and the landing. Text and fills are never pure black or pure grey.

| Role | Light | Dark | Use |
| --- | --- | --- | --- |
| `--ds-chrome` | `#f4f3ef` | `#121110` | App frame and top bar, landing page |
| `--ds-surface` | `#ffffff` | `#1a1917` | Content |
| `--ds-raised` | `#ffffff` | `#23221f` | Selected segments and lifted controls |
| `--ds-overlay` | `#ffffff` | `#2b2a26` | Menus, popovers, tooltips, cards inside a filled container (Plan's task cards) |
| `--ds-fill-1/2/3` | ink at 4/7/11% | ink at 5/9/14% | Hover, selected, pressed, wells |
| `--ds-line`, `--ds-line-strong` | ink at 9% / 18% | ink at 10% / 20% | Hairlines, field borders |
| `--ds-ink`, `--ds-ink-2`, `--ds-ink-3` | `#1a1915`, `#5f5c55`, `#8c887f` | `#f3f2ed`, `#bfbcb3`, `#8e8b83` | Primary, secondary, tertiary text |
| `--ds-success`, `--ds-warning` | `#1d7a3e`, `#8f5f00` | `#6acb80`, `#e3b341` | Status ink, with `-soft` fills |

- **Dark mode is built from elevation, not inversion** (Material 3 tonal surfaces). Each level is lighter: chrome, surface, raised, overlay. Fills and lines are translucent ink, so they read on every level. Shadows stay, darker, with a faint top highlight.
- **Sheets and dialogs sit on the screen's own surface** (owner, 31 October). The Chat panel, the publish review, Register, the ticket, the QR dialog, the ⌘K palette, confirmations and every sheet footer and composer area use `--ds-surface` in both themes, never a lighter grey than the screen beside them. A hairline (`--ds-edge`) and their shadow separate them, and a centred dialog also has the scrim. Above phones the Chat panel is the exception. It is a second content frame beside the screen, separated by the top bar's colour, with no hairline, shadow or dim. Every backdrop is the same plain `--ds-scrim` dim with no blur (owner review, 1 November): a blur smears coloured content behind it, such as Home's blue New event button, into a blue-violet haze, and one publish flow (Create, the publish review, Event published) must not switch backdrops between steps. Menus, popovers and tooltips keep the small lift of `--ds-overlay`, because they are small and must stay distinct from the sheet they open over.
- **Create is a sheet that hugs its content** (owner, 1 November, second review). New event opens a centred 760 px sheet over the shared plain dim on desktop, and on phones a bottom sheet that hugs its content and grows upward (no dead band above the action row; past the window's height only the body scrolls). The Event published card hugs its content the same way. The header holds only the event's name at the left and the × at the right, centred on the name's line. The 4:5 poster slot and the six value rows end on one line; the action row (a status line at the left only while work runs or something is missing, Publish at the right on the chevrons' edge) and the composer follow one 20 px gap below. The sheet's top stays put while it fills, and only the body scrolls past the window's height. There is no Save draft: a typed draft keeps itself, and closing says nothing (owner, 2 November: the Home row shows it, so a toast only narrates). The empty poster slot is a quiet typographic placeholder on the neutral `--ds-fill-2` with ink type: the name large at the top, a hairline, the date and, once there is one, the place at the foot, and "Make poster" as its one outlined 40 px button on the same left edge. It sits flat in both themes, with no icon, gradient or hue, and a made poster replaces it at the same size. Before there is a name it hands focus to the field. A name typed into the field fills the header and the slot together before Send, so the sheet never says two names at once; without a name the header reads Untitled event and the slot prints none. The slot sets every name in one size (`--ds-text-xl` 24 px, 20 px on phones), so typing never makes the lettering jump; a long name wraps and clamps. Home's New event button hides while this or any other dialog, confirmation, sheet or drawer is open, so no dimmed blue shape shows beside it. Once the host has started, an unavailable Publish says what it still needs in one quiet line at the left of the action row ("Add a place to publish."). What goes public is said only in the publish review.
- **Blue is for finding the action.** `#5266EB` (the owner's colour, 31 October) is both the accent and the filled-action colour: white labels reach 4.71:1 on it. Hover is `#4558E0`. Blue words use `--studio-brand-text`: `#4558E0` on light (5.64:1) and `#9AA7FF` on dark (7.8:1).
- **No AI clichés** (owner, 1 November: "this icon looks so ai slop and the gradient blue looks slop as well"). No sparkle, star or magic-wand glyph (lucide `Sparkles`, `Sparkle`, `WandSparkles`, `Wand2`, `Stars` and their kin) stands for the assistant, writing or generation: an action says what it does in a word, or uses a plain glyph such as `PenLine`. No gradient, glow or haze is blue or violet. Depth comes from elevation and hairlines, colour from the poster's own pixels (`.ds-poster-glow` blurs the poster, not a hue). Two owner contracts keep their blue: the voice orb's live fluid, which moves with measured audio and sits on a solid blue fill, and the public QR's dark blue dots, which keep their decoding checks. `tests/no-ai-cliche.test.mjs` fails if a banned icon is imported or a blue or violet gradient or blurred glow returns to app or component styles.
- **Status inks only where the person must notice.** Brand blue (`--ds-success`) for confirmed and done (going, checked in, live), amber for waiting, red for errors and destructive confirmation. A success sentence ("Guest checked in.", "1 post live.") is ink. A success moment (check-in, Event published, a confirmed Share receipt, You're in, a success toast) carries one mark, `SuccessCheck` (`components/ui/success-check.tsx`): an Irsal blue `--studio-brand-fill` disc with a white check, in both themes, never green. The disc springs in with a small overshoot (`--ds-ease-spring`), then the check draws on from its short stroke to its long one over about 320 ms (`--ds-ease-draw`), round caps and joins, stroke about 8.5% of the diameter; reduced motion shows the finished mark. Progress and list ticks (Plan cards, readiness rows, filled tracks) keep `DrawnTick`, the same blue disc and white check at small size. No status uses green.
- **The poster is the event's colour.** Event pages take no tint. The poster casts a soft blur of its own pixels beneath its frame (`.ds-poster-glow`), so each event has its own light while every word stays on a neutral surface. The glow image sits one `--ds-glow-blur` (20 px, 12 on phones) inside the poster's top and sides, so its light reaches one blur radius past those edges and two below. Every frame leaves that room free: no clipping ancestor and no divider inside it (`tests/browser/studio-geometry.spec.mjs`). A glow cut by an edge is worse than none. Nothing sits on a poster's artwork: pressing the poster opens Poster (a pointer lifts it 2 px), and the event page's More menu offers Poster too. This replaces "no poster tint" with "poster glow, never behind text". An ambient wash behind the whole page was mocked and rejected: it lowered secondary-text contrast in light mode and made colour decorative.
- **Contrast** (APCA). Body and 12 px meta reach Lc 75 against their surface; titles at 17 px or more reach Lc 60; placeholders use `--ds-ink-hint`, quieter than every content ink yet 4.5:1 on the surface and the chrome; hairlines Lc 15.

## Type

Inter Variable with its optical-size axis (`@fontsource-variable/inter/opsz.css`), so large titles use the display cut automatically. Weights are 400 body, 500 rows and buttons, 600 titles and counts. Nothing is lighter than 400.

| Token | Size / line | Tracking | Use |
| --- | --- | --- | --- |
| `--ds-text-xs` | 12 / 16 | 0 | Meta, captions, timestamps |
| `--ds-text-sm` | 14 / 20 | -0.006em | Operational text, buttons, rows |
| `--ds-text-md` | 16 / 24 | -0.011em | Row titles, reading text, phone fields |
| `--ds-text-lg` | 20 / 26 | -0.017em | Sheet titles, section titles |
| `--ds-text-xl` | 24 / 30 | -0.02em | Phone screen titles |
| `--ds-text-2xl` | 28 / 34 | -0.02em | Desktop screen titles, success titles |
| `--ds-text-3xl` | 34 / 40 | -0.024em | Phone event name, the leading Home event |
| `--ds-text-4xl` | 44 / 48 | -0.024em | Desktop event name, the recap count |

- Tracking follows Inter's size formula (rsms.me/inter): tighter as the size grows.
- **Every count that changes in place, every time and every price uses tabular figures** (`.ds-num` or `font-variant-numeric: tabular-nums`), so numbers climb without jitter.
- Measure: reading text stays between 45 and 75 characters (Butterick).
- Sentence case everywhere, no em dashes, no all-caps labels.

## Space

A 4 px base on an 8 px rhythm: `--ds-space-1` 4, `-2` 8, `-3` 12, `-4` 16, `-5` 20, `-6` 24, `-8` 32, `-10` 40, `-12` 48, `-16` 64, `-24` 96.

- Inside a group 4 to 12; between groups 24 on phones, 32 on desktop; between page sections 48 to 64.
- Page gutters: 20 on phones, 32 on tablets, centred columns on desktop.
- Content widths: 720 for lists and tools, 1040 for the event page (poster plus info) and every Inbox view (Messages, Activity with its month pane, Contacts), 760 for typing sheets, `clamp(360px, 30vw, 420px)` for the Chat panel. The composer aligns with the column above it.
- **One group, one width.** Controls stacked in one group share one width and one set of left and right edges: a field above a row of buttons spans the row, and buttons in that row split it evenly. The public link is the shared `LinkField` (`components/studio/link-field.tsx`): a 40 px field (44 px on phones) with the buttons' 10 px radius, the URL truncating inside it and Copy inside its end, concentric with the field (32 px, radius 6; 36 px on phones). `tests/browser/create-chat-sheet.spec.mjs` measures the Event published group at every Create size.
- Share's receipt is one such group: Done and its companion (Copy link or Invite guests) split half the tool column. The Share review is one 560 column with one left edge: the named account row, the post as one card (caption, link, poster, then Rewrite, Copy and the count as its footer) and one action row whose Skip and Share span the card's width. Share is the review's only filled button; Skip, Rewrite and Copy are quiet text, Schedule a quiet icon, and the poster's Replace and Download are icon circles on its corner, as is the Message and Invite reviews' Cancel ([STUDIO-UI.md](STUDIO-UI.md) button table). On phones the review's actions are the Share sheet's footer and the receipt's actions span the column. `tests/browser/post-attribution.spec.mjs` measures both.
- **Wrapped lines.** Text that wraps uses `text-wrap: pretty`, so no line ends on one lone word, and a meta or date line breaks before a " · " separator, never after one (`wrapBeforeSeparators` in `lib/moment-label.ts`, for display only).

## Shape

Five radii: `--ds-radius-xs` 6 (thumbnails up to 64 px, tags, tooltips), `-sm` 10 (buttons and fields), `-md` 14 (menus, highlighted rows, wells, cards), `-lg` 20 (sheets, dialogs, the event poster, the content frame), `-full` (avatars, icon buttons, progress tracks).

- **Concentric nesting.** When an inner element's corner sits inside its container's curve (its inset is smaller than the container's radius), its radius is the container's radius minus the inset: `inner = outer − inset`. A pill holds circles. The tokens carry the pairs: the composer (`--ds-composer-radius` 26, `--ds-composer-inset` 4, 44 px circular actions), the segmented control (`--ds-radius-md` track, `--ds-segmented-inset` 2, `--ds-segment-radius` 12), Plan's columns (radius 20, 8 px inset, cards 12), sheet footers (the sheet's bottom corners). An element whose inset is at least the container's radius uses its own role's radius. `tests/browser/studio-geometry.spec.mjs` measures the composers and the segmented control and fails when inner ≠ outer − inset.
- **Device frames match their field.** A drawn device frame around a screen (the landing replica's phone, phone mockups) takes the same corner radius as the chat field inside it, scaled with the frame, not a larger concentric one (owner, 1 November). Concentric nesting applies to controls inside a control.
- No box inside a box. Rows are separated by space or one hairline, never by a card each.

## Elevation

Three levels, one light source straight above, shadows tinted with the warm ink.

| Token | Use |
| --- | --- |
| `--ds-elev-1` | Posters on lists, lifted rows, the composer at rest |
| `--ds-elev-2` | Menus, popovers, the composer when focused, toasts |
| `--ds-elev-3` | Sheets and dialogs |

`--ds-edge` is a 1 px inner ring that defines white posters and images against white surfaces. The scrim is `--ds-scrim`.

## Motion

Motion shows where something came from and where it went. It is quick, it never blocks input, and every enter has a matching exit. `app/v2-motion.css` owns the shared surfaces (dialogs, the palette, phone sheets, menus, popovers, selects and tooltips); `tests/browser/motion.spec.mjs` guards them.

| Token | Duration | Use |
| --- | --- | --- |
| `--ds-dur-1` | 120 ms | Hover, press, check, toggle |
| `--ds-dur-2` | 200 ms | Small enters: menus, popovers, tooltips, list rows, a count's step |
| `--ds-dur-exit-2` | 140 ms | Small exits |
| `--ds-dur-3` | 240 ms | Cross-fades, toasts, colour changes |
| `--ds-dur-4` | 300 ms | Sheets, panels and dialogs opening, the Chat panel included (`--chat-panel-dur`) |
| `--ds-dur-exit-4` | 210 ms | Sheets, panels and dialogs closing, the Chat panel included |
| `--ds-dur-5` | 500 ms | Once-per-event reward entrances |
| `--ds-dur-count` | 600 ms | Counts climbing, progress tracks filling |

| Easing | Curve | Use |
| --- | --- | --- |
| `--ds-ease-out` | `cubic-bezier(0.2, 0, 0, 1)` | Enters |
| `--ds-ease` | `cubic-bezier(0.2, 0, 0, 1)` | Moves between two resting places |
| `--ds-ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | Exits |
| `--ds-ease-spring` (`--ds-ease-pop`) | a `linear()` spring that overshoots about 4% once | Success moments only: a tick, a count's pop |

Rules:

- **Only `transform` and `opacity` move.** Position stays on `translate` and `inset`, which never animate. Nothing animates `width`, `height`, `top` or margins: a progress track scales (`--ds-track-ratio`), it does not resize.
- **Exits run about 30% faster than enters**, on `--ds-ease-in`. Nothing disappears without its exit, and nothing appears without its enter.
- **Transitions, not keyframes, for open and close.** Base UI marks the first and last frames (`data-starting-style`, `data-ending-style`) and waits for the transition before unmounting. Every enter also declares `@starting-style`, because Base UI can clear its attribute before the browser's first style pass. A transition reverses from where it is, so reopening a closing sheet is clean.
- **Dialogs and the palette** rise 8 px from 98% scale and fade in; they leave 4 px down. The overlay fades with them.
- **Sheets slide from the edge they are attached to.** On phones every dialog except the palette is a bottom sheet that slides up fully opaque. Its content never re-flows while it moves.
- **A closing surface keeps its content.** A dialog opened from a value (`open={!!value}`) renders from `useHeldValue(value)` (`hooks/use-held-value.ts`), so it does not empty, change its title or collapse while it animates out. Key editors by the hook's `session`, so every reopening starts fresh.
- **Menus and tooltips grow from their trigger** (`--transform-origin`) at 97% scale.
- **New list items rise in** from slightly below with a fade (`ds-rise`); Chat rows also glide the pinned transcript to its end.
- **Counts tick with tabular numerals.** `ClimbingCount` climbs from the last value it showed, and each new number rises into place over `--ds-dur-2`; the pop uses the spring.
- **A theme change repaints at once.** `data-theme-switching` turns transitions off for two frames, so no control trails behind on its own colour fade.
- Nothing blocks input while it animates. Nothing loops while idle, except the voice orb and indicators of real ongoing work (spinners, generation progress).
- **Reduced motion** (the system setting or Settings → Appearance) sets every duration token to 0 and forces every finite animation and transition to 0 s, so each interaction lands on its final state at once. Only spinners (`[class*='spin']`) keep turning. Counts announce their full phrase to screen readers ("29 of 42 checked in").
- The landing keeps its rules: no smooth-scroll library, parallax, magnetic or tilt effects.

## Icons

Lucide at 1.75 stroke (`svg.lucide`). 16 px inside controls and rows, 20 px in the top bar and icon buttons. Icons are ink-2 by default and ink on hover; they are never coloured for decoration.

## Components

- **Buttons.** Roles and colours follow the [STUDIO-UI.md](STUDIO-UI.md) table. One filled blue action per screen. A disabled filled button is one neutral well in both themes: `--ds-fill-2` over the surface with `--ds-ink-disabled` text, never pale blue or lavender. Only the hover fill animates, so the moment the button becomes available (consent ticked, facts present) it is solid `--studio-brand-fill` at once instead of fading up. The rule is shared (`app/v2-shell.css`); screens never restyle a disabled primary.
- **Value rows.** Every setting that has a value is one `ValueRow` (`components/ui/value-row.tsx`): an optional 16 px icon, the label in ink at weight 500, the value in ink-2 at the right (or a status ink: blue for needs-you, blue for done, amber for waiting, red for failed), then a chevron in ink-3 at the column end when the row opens something, or the inline control (Switch, Checkbox) when it edits in place. Choices open from the row (`ValueChoice`), never from a bordered select. Rows are 52 px on desktop and 56 px on phones (Settings' Appearance row is 60 px on phones, keeping 6 px of row around its 48 px theme track). Each row after the first draws its hairline from its own label's edge, after the icon when it has one; one list-level rule in `app/v2-manage.css` does this for every value list, Settings and Connected accounts included (`tests/browser/value-list-hairlines.spec.mjs`). A hovered row's fill replaces its own line and the one below it. Inside `ValueList` the text sits on the column edge and the hover fill bleeds 12 px past it. No stacked label over value, no fixed label column, no chevron-down. A short text value (an event's Name, Settings' First name) edits in place inside its row with an "Add" placeholder when empty, and Enter commits it. The in-place field reads at the row's 14 px at rest and grows to 16 px only while focused on a phone, so iOS keeps the page's zoom. A long or structured value (Description, Place) is a `ValueDisclosure`: the row shows an excerpt as its value and opens its editor directly under the row. Manage → Details opens Place by default when it is empty, pinned, or asked for by "Edit date & location". On phones Manage → Event page's date row gives the place its own line under the date and time, up to three lines. A capability that is off is one row too: Invite, Message and Guest emails open on "Email · Off" in warning ink, whose popover says why and offers what still reaches people (`SendingBlocked` in `components/studio/event-outreach.tsx`).
- **Segmented control.** A `--ds-fill-1` track with radius 14; the selected segment is `--ds-segment-selected` with `--ds-segment-selected-shadow`, radius 12 (`--ds-segment-radius`, concentric with the 2 px `--ds-segmented-inset`). In light that is `--ds-raised` with `--ds-elev-1`; in dark, where raised sits below the track's tint, it is the `--ds-overlay` step with its hairline and `--ds-elev-1`: a light chip, never a heavy grey slab. Every segmented track uses these two tokens.
- **Composer.** One geometry for Create, the host composer (desktop and phone), the Chat panel and the Inbox reply: a 52 px pill (`--ds-composer-field`) on `--ds-surface` with a `--ds-line-strong` hairline, 4 px inset, 44 px circular actions and the text line centred in the same 44 px, so the placeholder, every action and the pill's curve share one centre line. In Create the pill spans the sheet's column, from the poster slot's left edge to the rows' chevrons.
- **Plan board.** Three columns on the 720 column, each one quiet `--ds-fill-1` container (radius 20, 8 px inset) of equal height, its header inside with the icon on the cards' text edge, cards on `--ds-overlay` at radius 12. On phones each column is the screen less the gutter and two 12 px steps, so only the next column's edge shows.
- **Run of show and Budget.** An empty view lists the usual first entries as suggestions (Doors open, Welcome, Close; Venue, Food and drink, Sound, Printing): each in quiet ink-2 with an open dashed ring where a saved item's mark would be, its time in ink-3 and Add at its right, opening its editor filled in and saving nothing on its own. The plain Add item or Add cost row follows in ink with its +. The header's Add appears with the first item. Draft run of show and Estimate costs live in the view's ··· menu (the phone header's More).
- **Sheets.** Radius 20, `--ds-surface` with `--ds-edge` and `--ds-elev-3`, 24 px padding on desktop and 20 on phones, the title at `--ds-text-lg` 600 centred, the close button at top right as a 36 px circular icon button. Phone sheets rise from the bottom with 20 px top corners.
- **Chat panel.** Above 640 px Chat is a second content frame docked beside the screen, not a sheet over it. It uses the same `--ds-surface` and 20 px top corners and is `--chat-panel-w` (`clamp(360px, 30vw, 420px)`) wide, with an 8 px strip of the top bar's colour (`--chat-panel-gap`) between the two frames. There is no overlay, no dim and no shadow; in dark mode the panel draws its top edge as the content frame does. The screen narrows by the panel and the strip, and its title and poster do not move up or down. Beside the panel the event page's poster column gives up width (420 to 280 px) while its body keeps 464 px, and from 641 to 1119 px the page is one column with the poster at 280 px over the body. From 900 px a tool screen's Back hangs left of its title; below that, and beside the panel up to a 1296 px window, the title indents 40 px to hold it. The panel's header has no divider. Its title, Conversation, sits at the panel's 24 px text edge in `--ds-text-lg` 600, 24 px from the panel's top as from its side (no empty band above it), with × at the right, and the transcript fades out over its top 32 px. Its composer is the page composer. While it is open the Running panel sits under its header instead of floating at the top right. Opening moves the screen's edge and the panel together over `--chat-panel-dur` (`--ds-dur-4`, 300 ms, `--ds-ease-out`) and closing over `--ds-dur-exit-4` (210 ms, `--ds-ease-in`), so the strip never changes width; focus returns to the Conversation button, and reduced motion switches at once. On phones it is a sheet in the same frame that rises to 12 px under the safe area with 20 px top corners over the plain dim, with the title at the left and × at the right.
- **Chat transcript.** Messages and tool rows are 14 px, authors 12 px, with a 32 px rhythm. A finished run shows only its rows, without its heading or elapsed time. A finished tool row hides "Completed" visually and keeps it for screen readers. A poster in the transcript is its own link to Poster, with ↗ on its corner, lifting on hover like the event page's poster; a message that carries a poster has no copy action.
- **Fields.** 40 px, radius 10, `--ds-line-strong` border, focus ring 2 px of `--brand-focus`. Outside a value list (the public Register form, editors in sheets) labels sit 8 px above. Native selects and checkboxes are always styled through the shared controls. A long text that is the screen's content (Notes, Message) is an unboxed document at 16 px with no border or fill, marked `data-writing-surface`. While it is on screen the composer folds to its 52 px conversation button, which opens the Chat panel, so the screen has one text input; active voice keeps the orb. An off Switch keeps its neutral track with an ink-3 ring, 3:1 against the surface in both themes (WCAG 1.4.11).
- **Search field.** `SearchField` (`components/studio/search-field.tsx`, `.ds-search` in `app/controls.css`) is the shared bordered input with the search glyph inside its start, 40 px and 44 px on phones. Inbox → Messages, Contacts and Invite use it. A phone screen with its own field (the Inbox views, Invite) has no Search in its header, because that field is its search.
- **⌘K rows.** Every palette row's icon, poster or initials sit centred in one 28 px leading slot, so every label starts on one edge. An event that matches the query appears once, first, as itself; its tools follow without an Event page row.
- **Person rows.** Guests, Invite and Contacts share one row: a 40 px face, the name at 16 px weight 500 (`.ds-person-name`) and its detail, an email or a relationship, at 14 px in ink-2 (`.ds-person-detail`), both defined once in `app/design-system.css` and held by the type policy. They are the only person-row type sizes; Guests and Contacts do not redeclare them.
- **Toasts.** Follow the theme, sit at the top centre on desktop and above the composer on phones, use `--ds-overlay` and `--ds-elev-2`.
- **Poster.** Uncropped in a frame of its own ratio, radius 20 on the event page (14 on cards, 6 on thumbnails), with `--ds-edge` and the glow on the event page.

- **Screen frame.** Every screen sits in `.ds-screen` on one of two columns, `--ds-column-tool` (720) or `--ds-column-event` (1040), with `--ds-gutter` (32 desktop, 20 phones). `.ds-screen-head` puts Back and the title at the same x on every screen, and every Plan view, the board included, starts its first box 32 px under the tabs at every width (`tests/browser/plan-view-gap.spec.mjs`). The composer takes the width of the column above it.
- **Composer clearance.** On host event screens the composer floats over the scroll area instead of ending it. `ComposerRow` publishes its measured height as `--studio-composer-h`; the scroll area runs beneath the composer, reserves that height plus 24 px at its end (and as scroll padding, so focused fields scroll clear), and fades into the surface behind it. Content is never cut by a hard band, and the last row always scrolls fully above the composer.
- **Phone sheets.** Every dialog on a phone is a bottom sheet with safe-area padding, so its footer is never clipped. The search palette is the one exception. A sheet's actions sit in one `.ds-sheet-footer`: pinned to the sheet's bottom on the opaque `--ds-surface`, with the sheet's bottom corners, with a 16 px fade above it so content scrolls softly behind it and never paints under or below it. On phones it uses the 20 px gutter, full-width buttons at least 44 px tall and `env(safe-area-inset-bottom) + 16px` beneath them. A sheet or screen shows at most one Back: on phones that is the header's.
- **Close.** One bare × icon button closes every sheet and dialog.
- **Names.** Posters without a given name are "Poster", "Poster 2" everywhere.
- **Dates and times.** `lib/moment-label.ts` prints every timestamp the same way ("31 Oct · 1:17 PM", list rows "3h", "Yesterday", "31 Oct"); an event's own date goes through its `formatEventDate` ("Saturday 14 November · 8:00 PM" on the event page, "Sat 14 Nov · 8:00 PM" in rows, Create and reviews); a time zone is printed only when it differs from the viewer's (`zone: 'auto'`). An event's start is saved as its clock time with an offset, and every surface prints that clock time through `lib/event-dates.ts` (`eventClockInstant`, `publicEventDate`), so a browser and the Worker print the same time even when their zone data differ.
- **Check-in card.** After admission the guest's initials give way to a 64 px `SuccessCheck`, and the card reads "Checked in · Now · By Maya" in ink (the host's first name; "By" appears only for the check-in this host just made) above Undo check in, then closes after 2 s; the screen title stays "Guests" while a visually hidden live region announces "Guest checked in.". A guest checked in earlier reads "Checked in · 1:17 PM". On desktop the card centres on the scan well (CSS anchor positioning). Keyboard focus inside the card holds it until focus leaves; a new scan replaces it.
- **Selection.** One neutral selection everywhere (`.ds-choice` in `app/v2-shell.css`). A chosen item takes ink and weight 600 plus one mark: a 2 px ink underline for text filters (`.ds-filters`), an ink check for choices in a set (options, recipients, Share's logo circles, which sit on a grey disc), or the `--ds-fill-2` well for the open item of a list beside its detail. Hover only deepens the ink (rows take the faintest `--ds-fill-1`), and Share's circles have no hover. Focus is the 2 px `--brand-focus` ring. Selection is never blue, never a filled chip and never a dark ring. Segmented controls switch views and keep their raised segment.
- **Review rows.** A review lists value rows only: rows that open their editor or chooser (value and chevron) and rows whose control edits in place. Visibility is a value ("Unlisted ›"), not a Switch beside a label. A field that edits in place still reads as a row: its value in value ink ("Unlimited") with the chevron, and the label focuses it (the publish review's Capacity). Consent below the list uses the shared Checkbox. The confirming button is solid as soon as consent and the required facts are present; while it cannot be, the footer says why in one line.
- **Saving.** Two models, chosen by consequence (`components/ui/save-state.tsx`):
  - *Small personal edits save themselves.* A name, a description, a note or a profile field saves when the field loses focus (single-line fields also on Enter) through `useAutosaveField`, and `SaveNote` shows "Saved." with a tick beside the screen or sheet title for 2.4 s. On the event page, whose name is renamed in place, the note sits at the end of the date line, and it appears only once the rename is saved. Nothing else moves. A failed save keeps the host's draft and leaves its reason with Retry in the same place. There is no Save button.
  - *Edits with consequences keep one button.* Anything that publishes, sends, charges or changes what guests see (tickets, the event page, the schedule) keeps one `SaveButton` named for its result ("Review and publish", "Review changes", "Save tickets"). Manage → Event page's is solid only when guests would see something new, and a published page's state line opens the same review, where the page closes, reopens or unpublishes. With nothing to save it is the same unavailable well every disabled primary uses (one look, shared by `SaveButton`), and it becomes the filled blue action as soon as there is an unsaved change. It is never solid blue with nothing to save. An unavailable outlined or ghost button draws its label in `--ds-ink-disabled` (and an outline its border in `--ds-line`) rather than fading the whole control.

## Reward moments

Frequency decides intensity: a once-per-event moment gets the full 500 ms entrance; a repeated one gets only the 100 ms state change and the climbing number.

Don't narrate a change the person can already see: the progress itself is the reward (owner, 2 November). When Create fills the name, date, place, tickets, tasks and poster, the rows light up and the poster arrives; no line repeats "Filled the name, date, …". A status line speaks only for what is missing (Publish's reason); work still running shows as the send button's spinner, and "Filling in" is only announced to screen readers (owner, 2 November).

| Moment | Peak | Copy |
| --- | --- | --- |
| Publish | Success card with the poster lifting and the `SuccessCheck` | **Event published.** "Welcome Back Night is live." Link with Copy. View page, Share |
| Share | Each account's receipt turns clock → spinner → `SuccessCheck`; the title follows the receipts and never reads done while one spins | **Sending 3 posts** "Going live on X (Twitter) and LinkedIn" (more platforms: "Posting now"), "Live on 1 of 3"; then **3 posts live.**, **2 of 3 posts live.** "1 failed", or **1 post failed.**; scheduled posts read **2 posts scheduled.** A line that repeats the title stays announced but hidden. |
| First RSVP and going | The going count climbs from its last seen value | "42 going · 108 left"; once, "First guest is in." |
| Check-in | The guest's name at 28 px under the `SuccessCheck`; the count ticks and the track grows | "Guest checked in." "29 of 42 in" |
| Finished checklist or stage | The last tick, then the track fills in the done blue | "4 of 9 done", "All 9 done." |
| Event day | The page changes job: Check in leads, the run of show is the next step (its cues, or "Run of show · Add ›") | "28 of 42 in", and once everyone is, "Everyone's in." at the end of the count's line, or on a line of its own where the column is narrow. Home and the event page say it the same way. |
| Recap | One peak: the came number at 44 px with "came." beside it at 24 px while the event's name steps down to 34 px (on phones the count is 34 px and the name 28 px), then which posts brought guests as rows in quiet ink | **118** came. "of 142 going · 83%"; Where they came from: "Instagram · @northgatesu  34 guests ›" |

The guest's ticket is their peak: the admission QR is the largest thing on the pass, the guest's name sits under it, and the typed code is one quiet "Ticket code" row in grouped tabular monospace ("3152 ef4b … f07d") that copies the exact, full code on tap; the host's Find ticket needs that full code. A raw 36-character identifier never prints as visible content. Directions and Add to calendar follow as outlined equals; Add to calendar appears for any published start (without an end, the entry marks the start alone) and uses only the reviewed public schedule. Directions and Add to calendar split their row evenly and stack at the same width where both labels cannot fit; Ticket options sits on the ticket's header. In the Register sheet, one free ticket type (with no unlock code) changes its count with a quiet Tickets stepper on the details step, shown only when the ticket allows more than one per order; one paid ticket type offers "More tickets" instead of "Change tickets".

Attribution appears only where a tracked share link recorded the registration. Missing metrics stay missing and sandbox metrics are never shown as real.

## Sources

- Laws of UX: https://lawsofux.com/aesthetic-usability-effect/, https://lawsofux.com/fittss-law/, https://lawsofux.com/hicks-law/, https://lawsofux.com/doherty-threshold/, https://lawsofux.com/peak-end-rule/, https://lawsofux.com/goal-gradient-effect/, https://lawsofux.com/zeigarnik-effect/, https://lawsofux.com/von-restorff-effect/, https://lawsofux.com/serial-position-effect/, https://lawsofux.com/jakobs-law/
- NN/g: https://www.nngroup.com/articles/visual-hierarchy-ux-definition/, https://www.nngroup.com/articles/gestalt-proximity/
- Refactoring UI: https://www.refactoringui.com/
- Apple Human Interface Guidelines: typography, motion and materials (developer.apple.com/design/human-interface-guidelines)
- Material 3: colour roles, tonal elevation and motion tokens (m3.material.io)
- Butterick's Practical Typography: https://practicaltypography.com/line-length.html, https://practicaltypography.com/line-spacing.html
- Every Layout: https://every-layout.dev/layouts/stack/, https://every-layout.dev/rudiments/axioms/
- APCA: https://git.apcacontrast.com/documentation/APCA_in_a_Nutshell.html
- Microinteractions (Saffer): https://smartdesignworldwide.com/ideas/microinteractions-details-matter/
- Inter: https://rsms.me/inter/
- Celebration with restraint: Things 3, Linear (https://linear.app/now/how-we-redesigned-the-linear-ui), Stripe, Apple Invites, Partiful
- Accessibility: https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html, https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html
