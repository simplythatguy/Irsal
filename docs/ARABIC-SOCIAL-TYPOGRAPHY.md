# Arabic social typography: Thmanyah research

Researched 10 September 2026. Scope: actual Instagram artwork and YouTube thumbnails, not the CSS font on Thmanyah's website.

## Verified identification and limits

- [Wael Morcos / Morcos Key's 12 January 2024 Instagram announcement](https://www.instagram.com/p/C2AaYucrtCl/) explicitly credits **Lyon Arabic, Lyon Arabic Slanted, and IBM Plex Arabic** in the identity's Arabic type palette. The logo is custom Naskh lettering, not a text font to substitute into posters. This primary source confirms the palette, not the precise font/weight of every thumbnail.
- A [community question about Thmanyah's podcast font](https://www.facebook.com/groups/1designer/posts/2833189240224040/) surfaced a Lyon identification in the search snippet. The designer's direct credit is stronger evidence; do not treat community answers as exact image-level attribution.
- [Thmanyah's official 2026 release](https://font.thmanyah.com/) names **Thmanyah Serif Display**, **Thmanyah Serif Text**, and **Thmanyah Sans**, each with five weights. Display is explicitly intended for headlines. It supports OpenType stylistic alternates. This is a newer release; do not conflate it with the 2024 palette or claim that all older thumbnails use it.
- The live [Instagram grid](https://www.instagram.com/thmanyah/) was visually inspected, including the 10 September Apple storytelling post, the negativity-bias card, and the AI interview cover. The pinned [font launch](https://www.instagram.com/thmanyah/p/DXb_aOFDdcB/) is visible in that grid. Opening it in a modal required login, so its full caption was not independently read.
- Actual YouTube search-result thumbnails inspected: [relationships episode](https://www.youtube.com/watch?v=pJ0auP7dbcY), [distraction episode](https://www.youtube.com/watch?v=6GI89f8TuCc). They use different headline treatments; the Fنجان program mark must not be confused with the headline font. Exact per-thumbnail weight/family remains unconfirmed.

## Useful visual principles

These are observations from the artwork, not claims copied from a brand manual:

1. Expressive, substantial Arabic headlines with calligraphic stroke contrast; controlled elongated forms provide rhythm. Supporting copy has a quieter texture.
2. Short editorial hooks and intentional word groups. Line breaks form a considered silhouette, not a mechanically filled rectangle.
3. Text has its own quiet field. Flat pale backgrounds on editorial cards, and short colored strips on photographic interview covers, separate lettering from visual noise.
4. Asymmetric, right-aligned compositions work with the script and subject. A portrait and a headline occupy complementary regions.
5. Identity consistency does not require one layout: article cards, quotes, photo covers, and program identities differ.

## Irsal implications

- Keep Arabic as real editable Unicode text. Do not use image generation to conceal inadequate typography.
- Expand the Arabic catalog beyond its present Noto / Cairo / Amiri / Changa choices. A proper display face and a modern supporting face serve different roles. IBM Plex Sans Arabic is a candidate supported by the historical identity credit; it is not a substitute for Lyon's expressive display character.
- Preserve contextual shaping, zero Arabic letter spacing, real available weights, appropriate leading and room for dots/diacritics. Never fake calligraphy by splitting letters or stretching whole glyphs horizontally.
- Test mixed Arabic/Latin dates and URLs separately; do not reverse strings manually.
- Permit purposefully composed headline line breaks and supported OpenType alternates rather than forcing the default Latin title treatment onto Arabic.
- Assess full-resolution exports and phone-size images for both readability and craft. No new font alone establishes quality.

## Font distribution constraint

The [official Thmanyah license](https://font.thmanyah.com/licenses) permits personal/commercial design, but restricts redistribution, hosting downloadable font files, modification, and end-user extraction. Irsal currently serves font assets to browsers and embeds fonts in SVG export; do not copy these fonts into that pipeline merely because the release is free. Obtain an appropriate written license/clarification or use a font whose license supports the editor/export architecture. No Thmanyah or Lyon font files were downloaded or installed during this research.
