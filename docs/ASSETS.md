# Bundled sample artwork

`public/assets/long-table.jpg`: original artwork generated through Irsal's Gemini 3 Pro Image integration for the local demonstration campaign. This file contains only the green linen and ceramic composition. The title, date, invitation and venue are separate editable layers in `lib/example-document.json`. The example was generated and reviewed through the design pipeline; it is not a template used for new campaigns.

`public/assets/gathering.jpg`: legacy orange poppy photograph by Phoebe Lynch, [source](https://unsplash.com/photos/a-bright-orange-flower-with-a-black-background-5el7DOFVv9Y), [Unsplash License](https://unsplash.com/license). Retained so older saved campaigns can still load their image.

Fonts: no font files are tracked. UI and public pages load Inter, Fraunces, Bodoni Moda, DM Sans and Instrument Serif from Fontsource npm packages, all under the SIL Open Font License 1.1. `lib/font-catalog.json` keeps legacy font IDs readable for saved documents, which render with system fallback fonts. See [PROVENANCE.md](PROVENANCE.md) for every tracked image and its source.
