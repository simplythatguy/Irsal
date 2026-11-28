# Irsal typography library

Expanded on 10 September 2026 from 50 to **203 distinct families**, including **30 Arabic families**. Weights and italics are not counted as extra families.

The Arabic count includes Rubik, which has an Arabic subset while appearing in the Sans category; 29 families appear in the Arabic category. All 203 families were loaded, measured and exported to 17 PNG/SVG specimen sheets. This exposed and fixed a pre-existing CSS parsing bug: unquoted names containing numbers, including Source Sans 3 and Source Serif 4, silently used a fallback font in both the editor and export. Family names now use the same valid quoted CSS everywhere. The corrected complete export check is saved under `work/benchmark/round-72/font-library`.

The library covers professional sans, editorial and literary serif, condensed display, playful display, handwriting, connected Latin script, Arabic, mono and pixel styles. Examples include Figtree, Plus Jakarta Sans, Literata, Young Serif, Fredoka, DynaPuff, Bungee, Caveat, Pacifico, Tajawal, Alexandria, Lalezar and Lemonada. Display-only families are excluded from automatically generated supporting copy. Existing documents keep their font IDs.

All font bytes and licenses are local in `public/fonts`. The catalog records exact source packages, weights, styles and subsets. New Fontsource packages are pinned with SHA-512 integrity in `scripts/font-sources.lock.json`; `npm run fonts:vendor` reproduces the catalog and CSS. Archives remain under the Irsal workspace. No font CDN is needed in the running app or exports.

The picker searches names, categories, descriptions and mood tags. Off-screen specimens do not request their font files. Highlighting a candidate loads its real supported face before temporarily previewing it; closing the picker restores the stored font. SVG exports embed the actual used font faces, and PNG uses the same typography pipeline.

The AI receives a compact full-family index and a bounded shortlist with character, supported weights and text/display suitability. Shortlists consider script, event tone, structural variety and selected art-direction fonts. The composition schema uses the same bounded selection to avoid multiplying hundreds of font enums for every copy block. A larger catalog expands the available vocabulary; it does not by itself establish poster quality.

Primary sources: [Fontsource project and licensing](https://github.com/fontsource/fontsource), [Fontsource metadata API](https://fontsource.org/docs/api/fonts). Package licenses are distributed alongside the actual assets rather than inferred from a marketing font's appearance.
