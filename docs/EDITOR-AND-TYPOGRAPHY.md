# Editor and typography refresh

Research and implementation review: September 9, 2026.

Irsal keeps its canvas, compact prompt, and separate Caption and Share views. The changes make the poster itself editable, give every campaign its own place in navigation, and expand the typographic range available to both people and the generator.

## References inspected

The current GitHub version of [simplythatguy/Irsal](https://github.com/simplythatguy/Irsal) was inspected at `723770b3a240550dc154c8bc6024f733b99748f0`, including its inline text interaction in `frontend/src/App.tsx`. Its useful behavior was direct caret editing, ordinary text selection, plain paste, and nearby formatting controls. No source from that implementation was copied. The new editor uses the current scene document and shared SVG renderer.

[t3code's sidebar documentation](https://github.com/pingdotgg/t3code/blob/main/docs/user/thread-sidebar.md) and sidebar components informed the compact project tree, search, per-item actions, pins, and archive. Each Irsal campaign is an independent saved document with its own Design, Caption, and Share links. Developer-specific concepts such as terminals, branches, and worktrees would add no value here and were omitted.

These are live browser observations of computed CSS families, not assertions that a site's complete brand system uses only those fonts. Custom family aliases do not establish redistribution rights.

| Site inspected | Observed typography | Application to Irsal |
| --- | --- | --- |
| [Giga](https://giga.ai) | The requested headline uses `geistPixelLine` / Geist Pixel Line. | The actual open-licensed Geist Pixel Line is included, along with Square, Grid, Circle, and Triangle. |
| [OFFF Forum](https://offforum.com) | The requested description uses `Forvm`; other copy uses Baikal. | Forum and Cinzel offer inscriptional Roman character. They are alternatives, not the custom Forvm font. |
| [Questrade](https://www.questrade.com) | QuestradeSans and QuestradeFlare. | Restrained green, decisive hierarchy, and clear action emphasis informed the workspace. The custom fonts were not redistributed. |
| [Notion](https://www.notion.com) | NotionInter / Inter. | Inter is included. Consistent rhythm and tools shown in context informed the editor. |
| [Apple](https://www.apple.com) | SF Pro Text and SF Pro Display. | Studied hierarchy and legibility; SF Pro was not bundled as a general poster font. |
| [IBM](https://www.ibm.com) | IBM Plex Sans. | Plex Sans, Serif, Mono, and Sans Condensed are included. |
| [Lusion](https://lusion.co) | Aeonik. | Studied large, economical grotesk typography; included licensed options such as Manrope and Instrument Sans. |
| [Locomotive](https://locomotive.ca/en) | HelveticaNowDisplay and LocomotiveNew. | Studied scale and compact navigation; included flexible grotesk and display choices. |
| [Unseen](https://unseen.co) | Neue Montreal and Saol Display. | Studied contrasting editorial voices; included Instrument Serif, Newsreader, and Cormorant Garamond. |
| [Dogstudio](https://dogstudio.co) | Heebo, GT Sectra Display, and Gilroy. | The actual open Heebo family is included; the commercial families are not. |
| [Studio Freight](https://studiofreight.com) | Publico Text Mono and Jjannon aliases. | Studied deliberate mono/serif contrast; included several distinct mono and serif voices. |
| [Active Theory](https://activetheory.net) | NB Architekt. | Studied compact technical type; included Plex Mono and Space Mono. |
| [ToyFight](https://toyfight.co) | SpeziaCondensed, FKRasterGrotesk, and SpeziaMono. | Studied condensed and raster contrast; included Oswald, Bebas Neue, and Geist Pixel. |
| [Cuberto](https://cuberto.com) | Suisse Intl. | Studied strong scale with a restrained sans vocabulary. |
| [Baillat](https://baillatstudio.com/en) | NeueMontreal and Baillat Studio. | Studied expressive display typography and generous composition. |
| [Obys](https://obys.agency) | Obys custom family. | Studied oversized editorial type and deliberate rhythm. |
| [Resn](https://resn.co.nz) | Canvas-led presentation; no useful DOM font identification. | Visual reference only; no font identification is claimed. |

The award-site survey included these established design studios, with award references checked through Awwwards listings. It is a focused reference sample, not an exhaustive survey of award winners. Questrade and Giga were studied through their live sites; no public internal design manual was found for either.

## Principles applied

[Google Fonts' pairing guidance](https://fonts.google.com/knowledge/using_type/pairing_typefaces) recommends first exploring a single family's weights, styles, widths, and optical sizes. A second face needs a purpose: contrast, missing capabilities, language support, or a different tone. Similarity in apparent size and structure can connect distinct faces. Irsal's generation guidance therefore favors one or two intentional voices, readable supporting information, real styles, and script-appropriate fonts, rather than a list of fixed pair presets.

[IBM Carbon's typography strategy](https://carbondesignsystem.com/elements/typography/style-strategies/) separates compact typography for working with controls from expressive typography for reading and discovery. Irsal uses that distinction for the quiet workspace and the more expressive empty canvas. The poster remains free to use a much wider visual language. [Carbon's typography overview](https://carbondesignsystem.com/elements/typography/overview/) also informed the consistent UI scale.

[Notion's contextual AI design](https://www.notion.com/blog/the-design-thinking-behind-notion-ai) informed the placement of common tools near selected content. [Its page-design refresh](https://www.notion.com/en-gb/blog/updating-the-design-of-notion-pages) informed consistent spacing without forcing every surface into the same density. Text, typeface, size, alignment, and color are available at the canvas; layer order, crops, background, and detailed geometry remain in an optional inspector.

[Apple's typography guidance](https://developer.apple.com/design/human-interface-guidelines/typography) informed clear hierarchy and readable controls. Apple's [font distribution](https://developer.apple.com/fonts/) was treated separately from permission to redistribute those fonts in a poster product.

## Font implementation

The library contains **46 families** across Sans, Serif, Display, Mono, Pixel, and Arabic. It includes Inter, Geist, IBM Plex, Heebo, Source Sans/Serif, Instrument Sans/Serif, Manrope, Space Grotesk/Mono, Fraunces, Bricolage Grotesque, Bodoni Moda, Cormorant Garamond, Archivo, Archivo Black, Oswald, Syne, Unbounded, Dela Gothic One, DM Serif Display, Newsreader, Playfair Display, Libre Baskerville, Lora, Forum, Cinzel, Outfit, Work Sans, DM Sans, Bebas Neue, Noto Naskh Arabic, Noto Sans Arabic, Cairo, Amiri, and Changa. Plex and Geist variants account for separate families in the catalog.

- `npm run fonts:vendor` regenerates the registry, CSS, and assets from pinned installed Fontsource packages and the pinned Geist 1.7.2 distribution. Each family has its source and license recorded in `lib/font-catalog.json` and `public/fonts/licenses/`.
- Font names are rendered in their own faces. Search, category filtering, keyboard navigation, and temporary canvas previews help choose deliberately. Closing a preview restores the committed font without changing the document or undo history.
- Canvas metrics and export resolve the same actual weights and supported italics. SVG/PNG exports embed the chosen font faces and their script subsets. Arabic shaping and direction are preserved; Arabic tracking stays at zero in generation guidance.
- Every fresh AI direction receives the full catalog, a new exploration order, recent font choices, and explicit pairing/legibility guidance. This discourages habitual choices without imposing random font assignments or layout templates. Refinements preserve the existing direction unless the requested change requires more.

The generator is probabilistic. Expanded fonts and variation guidance improve its available choices; they do not guarantee every brief produces a successful or unique design. Existing rendered review and measured layout checks remain required.

## Editing and navigation behavior

- Fresh visits show an empty canvas invitation. Creating a campaign creates its own saved ID immediately. Opening an existing campaign uses an addressable hash URL, including after reload.
- Double-click text or press Enter on a selected text layer to write directly on the poster. Ctrl/Cmd+Enter or blur commits; Escape cancels. Native text selection, multiline input, paste, and text undo remain available.
- Dragging shows alignment guides for canvas edges, centers, margins, and neighboring elements. The snap threshold stays six screen pixels at every zoom. Alt bypasses guides; Shift constrains movement. Arrow keys nudge one document pixel, or ten with Shift.
- Corner handles resize frames. Shift preserves the aspect ratio, and QR frames always retain it. A completed gesture forms one undo step; Escape and pointer cancellation discard it.
- The scope control explicitly switches content/style changes between all sizes and the current size. Position and size changes remain local to the current format.
- Navigation includes search with Ctrl/Cmd+K, pinned campaigns, rename, duplicate, archive/restore, and independently collapsible campaign sections. Archiving is reversible.

## Verification record

The refresh passed 42 unit tests, five local API tests, TypeScript checking, lint, and a production build. The API cases include separate blank-campaign identities, durable font choices, archive/pin metadata, and stale-write rejection.

Browser checks exercised creation, direct text commit/cancel, font selection and temporary preview cancellation, center snapping, corner resizing, one-step gesture undo, zoom/fit, search shortcuts, rename, pin, duplicate, archive/restore, independent navigation expansion, campaign reload, cross-campaign Caption links, and browser Back. Desktop (1440 × 900), compact desktop with inspector (1024 × 768), and phone (390 × 844) were visually inspected. The phone layout had no horizontal page overflow. The final browser error checks were empty.

Five full-resolution PNG formats decoded at their expected dimensions. SVGs embedded their fonts and omitted editing handles. A cold-browser test exposed a real defect: SVG image decoding could complete before its embedded Arabic font subset was ready. The exporter now loads the exact embedded font data before decoding. `tests/browser-fonts.js` checks actual ink in the **first** PNG render for all five Arabic families, Geist Pixel Line, and IBM Plex Serif, including the real 600 weight selected for a requested weight of 625. All seven cases passed in a fresh browser context. The mixed Latin/Arabic specimen was also visually inspected after the fix.

Three live requests used the same typography-only event brief. Two completed rendered review across all five formats, selecting Dela Gothic One / Space Mono and Instrument Serif / Space Grotesk respectively, with different compositions. One earlier request exhausted its visual repair budget and was rejected; it is not counted as a successful design. This small check demonstrates variation, not a statistically established acceptance rate or a guarantee of unique output. Review caught and repaired contrast and small-detail issues in the accepted runs.

Development screenshots and rendered artifacts are in ignored `outputs/`. The production build retains the scaffold's non-blocking Vite configuration/chunk-size notices. Live publishing and the existing private-preview boundaries are unchanged.
