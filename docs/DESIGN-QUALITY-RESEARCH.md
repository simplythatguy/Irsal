# Designing better Irsal campaigns

Irsal needs a stronger process for choosing visual ideas, composing them, and recognizing when they succeed. Better training data could help, but the immediate opportunity is to improve art direction, reference selection, typography, and evaluation together. A more capable image generator alone would still leave important parts of the job unfinished.

The aim is an original, editable campaign that an organizer would confidently publish: a clear reason to care, accurate event information, a memorable visual idea, and careful execution across sizes. The Irsal interface should stay quiet while the work it produces can be energetic, solemn, playful, technical, or restrained.

This research was reviewed on 9 September 2026. It combines official brand guidance, accessible book chapters, original papers, and an audit of the local engine. Brand rules describe particular organizations, not universal laws of beauty. Research findings are distinguished from the Irsal recommendations derived from them. The source register at the end records access limits; a publisher description is never presented as a book read in full.

## 1. What the best references actually teach

A palette and a font are only part of an identity. The more useful question is how a company assigns roles, establishes relationships, and leaves room for expression.

### Typography and color

| Reference | Verified typography | Verified color approach | Implication for Irsal |
| --- | --- | --- | --- |
| Apple | SF Pro and New York; optical variants and variable behavior accommodate different sizes. | HIG uses semantic, adaptive colors rather than one fixed marketing palette. It calls for testing contrast, lighting, displays, and cultural interpretation. | Design type for its actual viewing conditions. Do not equate “Apple quality” with white backgrounds or copy interface point sizes into posters. |
| Notion | Notion Inter is a custom cut of Inter v3. Regular and Semibold are primary weights. | Its published core includes black, white, gray #F6F5F4, red #F64932, yellow #FFB110, and blue #097FE8. | Plain typography can support a distinctive identity. “Notion style” is not simply monochrome Inter. |
| Google | Google Sans Flex includes weight, width, optical size, slant, grade, and roundedness axes. | Google's Material branding guidance encourages a product's own color, imagery, type, voice, and motion. | Variation can happen within a coherent type system. Google's logo colors are not a universal campaign palette. |
| Microsoft | Fluent uses Segoe UI, with native platform font stacks where appropriate. | Fluent distinguishes neutral, shared, and brand palettes, with semantic roles and contextual tokens. | Separate the editor's predictable controls from a campaign's expressive imagery. |
| IBM | Plex includes Sans, Serif, Mono, and Condensed subfamilies, plus multiple scripts. | Blue is central; Blue 60 is #0F62FE, alongside black, white, and gray families. Other hues have specific supporting roles. | A broad visual vocabulary can still have a recognizable center. |
| GitHub | Its current toolkit centers Mona Sans and Mona Sans Mono, including optical sizing. | GitHub Green #0FBF3E anchors neutrals; Copilot Purple #8534F3 and Security Blue #3094FF distinguish contexts. | Keep brand anchors while allowing subcampaign variation. |
| Spotify | Spotify Mix is a bespoke variable sans, combining angular and curved forms. | The partner guide uses a controlled green, black, and white identity; the design team's account describes wider expression across cultural moments. | Recognition and expressive campaign art can coexist. Partner integration rules are not its entire advertising system. |
| Claude / Anthropic | Live claude.com inspection showed anthropicSerif headings and anthropicSans supporting text. Its public artifact-styling skill separately prescribes Poppins/Lora. | That artifact guide specifies dark #141413, light #FAF9F5, and orange #D97757, with blue #6A9BCC and green #788C5D accents. | Identify the surface being studied. The artifact recipe does not establish what fonts the marketing website uses. |

Sources for the table: Apple [fonts](https://developer.apple.com/fonts/), [typography](https://developer.apple.com/design/human-interface-guidelines/typography), and [color](https://developer.apple.com/design/human-interface-guidelines/color); Notion [typography](https://notion.notion.site/Typography-55a8984fad2f472eb14287b98d84010c) and [color](https://notion.notion.site/Color-efc1d469df5944c09a9bf527d08b8c51); Google [Sans Flex](https://design.google/library/google-sans-flex-font) and [Material branding](https://design.google/library/staying-true-to-your-identity-material-branding); Microsoft [Fluent type](https://fluent2.microsoft.design/typography) and [color](https://fluent2.microsoft.design/color); IBM [Plex](https://www.ibm.com/design/language/typography/typeface/) and [color](https://www.ibm.com/design/language/color/); GitHub [type](https://brand.github.com/foundations/typography) and [color](https://brand.github.com/foundations/color); Spotify [Mix](https://newsroom.spotify.com/2024-05-22/introducing-spotify-mix-our-new-and-exclusive-font/), [partner guide](https://developer.spotify.com/documentation/design), and [design history](https://newsroom.spotify.com/2026-04-23/spotify-design-history/); [Claude's live website](https://claude.com/) and [Anthropic's artifact guide](https://github.com/anthropics/skills/blob/main/skills/brand-guidelines/SKILL.md).

The Claude observation is a dated inspection, not a published universal rule: at the inspected desktop viewport the main heading used 72px type, 79.2px leading, weight 330, and normal tracking. Supporting copy used the sans at 23px with 34.5px leading. Those measurements describe that page state only. Proprietary brand fonts should not be bundled into Irsal merely because a download or website file is accessible.

### Good and bad design in the brands' own guidance

Notion gives unusually concrete spacing guidance: heading tracking −3%, subheading −1%, body 0%; corresponding leading is 105%, 120%, and 140%. These are settings for its specific type and hierarchy. Its illustration guidance also separates hero, spot, icon, and avatar artwork, and warns against mixing them at scales that produce inconsistent line weights. **Irsal application:** type and artwork need role-specific handling; enlarging an icon does not automatically turn it into a strong hero illustration. [Notion typography](https://notion.notion.site/Typography-55a8984fad2f472eb14287b98d84010c), [illustration](https://notion.notion.site/Illustration-1b7c83b93b2a4531a40c5c84e82f748b).

Apple emphasizes legibility, hierarchy, and adaptation when type becomes larger. Optical sizing changes letterform behavior rather than simply enlarging the same outlines. **Irsal application:** preview the actual face and weight at delivery size; increasing the font size should also trigger remeasurement and, when necessary, a new composition. This is a transfer from interface guidance, not an Apple poster specification. [Apple typography](https://developer.apple.com/design/human-interface-guidelines/typography).

IBM's 2x Grid offers a common structure across media, while its layout guidance starts from essential content and intentional negative space. Its Developer subbrand uses Plex Mono Light for expressive moments and Plex Sans for supporting information. **Irsal application:** structure can stay coherent while visual emphasis changes. Neither “always monospaced” nor “always centered” follows from IBM's system. [IBM grid](https://www.ibm.com/design/language/2x-grid/), [layout](https://www.ibm.com/design/language/layout/overview/), [Developer typography](https://www.ibm.com/brand/experience-guides/developer/brand/typography/).

GitHub explicitly treats its type sizes as starting points that depend on environment. Its current font guidance discourages manual letterspacing because the font supplies size-aware spacing. Its layouts deliberately reveal some grid boundaries with lines, then imply the rest through space. **Irsal application:** a global ban on borders, accent lines, or common fonts would reject legitimate design. The question is whether a device contributes to the specific concept. [GitHub typography](https://brand.github.com/foundations/typography), [layouts](https://brand.github.com/graphic-elements/layouts).

Microsoft's AI Expression system places people and their ideas within expressive imagery, including photographic and illustrated treatments. Its official case study is much broader than a series of isolated 3D objects. **Irsal application:** human stories, documentary assets, illustration, and abstraction must remain available routes. “Premium” must not become a synonym for a floating object on a gradient. [Chris Palazzo, Microsoft Design, 2025](https://microsoft.design/articles/humanity-in-focus/).

These systems disagree in useful ways. That is evidence against flattening their advice into one giant style prompt. Irsal should retrieve relevant principles for the brief, not combine every brand's surface treatment.

## 2. Books: craft, with context and exceptions

**Massimo Vignelli, The Vignelli Canon.** The relevant chapters connect meaning, internal consistency, and communication; discuss grids, scale, color, white space; and explicitly address identity versus diversity. The useful lesson is to maintain recognizable anchors while allowing variation. His preference for a small set of typefaces is a personal modernist practice, not a reason to force every audience into that style. I read the relevant chapters in the Vignelli Center's digital edition and inspected the contrasting-type and identity/diversity spreads. Its book-sized examples should not become phone-poster microtype. [RIT / Vignelli Center edition](https://www.rit.edu/vignellicenter/sites/rit.edu.vignellicenter/files/documents/The%20Vignelli%20Canon.pdf).

**Matthew Butterick, Practical Typography.** The accessible chapters distinguish tracking from kerning, connect line length with comfortable reading, and show how excessive hierarchy can create needless formatting complexity. His 45–90-character line-length range and body leading guidance concern sustained reading, not short display headlines. His examples are valuable for learning visual judgment; his taste in typefaces is an author's position, not an experimentally established ranking. [Introduction](https://practicaltypography.com/typography-in-ten-minutes.html), [kerning](https://practicaltypography.com/kerning.html), [tracking](https://practicaltypography.com/letterspacing.html), [line spacing](https://practicaltypography.com/line-spacing.html), [line length](https://practicaltypography.com/line-length.html), [headings](https://practicaltypography.com/headings.html).

**Josef Albers, Interaction of Color.** The Foundation's teaching essay and quoted book opening emphasize that perceived color depends on its surroundings. This is more useful to Irsal than a palette wheel treated as a guarantee: inspect colors together, at their actual area proportions and against the actual photograph. I read the Foundation's explanation and excerpt, not the complete paid interactive edition. [Albers Foundation](https://www.albersfoundation.org/alberses/teaching/interaction-of-color).

**Chip and Dan Heath, Made to Stick.** Their author-published framework links memorable communication with prioritization, surprise, concreteness, credibility, emotion, and narrative. It is a practitioner framework, not a validated formula for event conversion. Irsal should use it to explore a message, without forcing six devices into one poster. The public model was read; the linked first chapter required registration and was not accessed. [Author framework](https://heathbrothers.com/wp-content/uploads/resources/mts-made-to-stick-model.pdf), [book](https://heathbrothers.com/books/made-to-stick/).

**Ellen Lupton, Thinking with Type, third edition (2024).** The publisher describes expanded treatment of grouping, spacing, variable fonts, and writing systems. This is a strong next library acquisition, especially for a product with bilingual composition. Only the publisher overview was accessible in this review; the complete book was not read or used as evidence for detailed numerical rules. [Princeton Architectural Press](https://papress.com/products/thinking-with-type-3-edition).

## 3. What perception and marketing research can support

### Interesting structure can help; indiscriminate detail can hurt

Pieters, Wedel, and Batra studied 249 magazine advertisements using existing eye-tracking data, with attention observations from more than 3,500 participants across the underlying tests. They distinguished dense low-level visual features from structured design complexity. More feature complexity was associated with worse brand attention and ad attitudes; design complexity was associated with stronger image/ad attention and more favorable evaluations. This was an analysis of print advertising, not a randomized Instagram sales experiment. **Application:** retain an intriguing composition while reducing incidental noise around the message. Do not turn the finding into “more objects always helps” or use JPEG file size as Irsal's beauty score. [The Stopping Power of Advertising, 2010, author-uploaded full text](https://www.researchgate.net/publication/247837253_The_Stopping_Power_of_Advertising_Measures_and_Effects_of_Visual_Complexity).

### Ease of understanding matters, but minimalism is not the same thing

Reber, Schwarz, and Winkielman's review connects processing fluency with aesthetic pleasure. It also distinguishes literal simplicity from ease of processing: context can make a more complex stimulus easier to understand. Expertise and expectations matter. **Application:** make the event and its invitation readily understandable, while allowing a richer idea or image. A clean layout with an obscure message can still fail. A beautiful designer-facing evaluation also needs an organizer/audience check. [Processing Fluency and Aesthetic Pleasure, 2004, author PDF](https://dornsife.usc.edu/norbert-schwarz/wp-content/uploads/sites/231/2023/11/04_pspr_reber_et_al_beauty.pdf).

### Novelty should preserve enough familiarity to be understood

Hekkert, Snelders, and van Wieringen's three industrial-design studies found contributions from both novelty and typicality to aesthetic preference. The setting was consumer product design, so it supplies a useful hypothesis rather than a poster performance guarantee. **Application:** keep a recognizable event signal while making a distinctive compositional choice. A basketball event can suggest rhythm through repeated court arcs; it does not need a literal ball in every design or an unrelated sculpture to prove originality. [Most Advanced, Yet Acceptable, 2003](https://pubmed.ncbi.nlm.nih.gov/12648393/).

### Visual rhetoric offers more than one route to a memorable idea

McQuarrie and Mick examined visual rhyme, opposition, metaphor, and pun through experiments and interviews. Their results supported greater elaboration and more favorable ad attitudes for the studied figures, with important cultural-competence limits, especially for metaphor and pun. **Application:** vary the relationship expressed by a design, not just the material used to render it. Test whether people understand the connection. A culturally obscure joke should not be rewarded merely because the model can explain it. [Visual Rhetoric in Advertising, 1999, author PDF](https://dgmick.weebly.com/uploads/2/5/1/0/25106811/mcquarrie_and_mick_1999_visual_rhetoric.pdf).

### Simple language is a good starting point, not a demand for dull language

Shulman, Markowitz, and Rogers report more than 30,000 headline field experiments across The Washington Post and Upworthy. Readers favored simpler wording; follow-up work identified differences between general readers and professional writers. The abstract and author publication record were available here; the full article was access-blocked. **Application:** prefer familiar words and direct syntax, then test copy on the intended audience. The study does not establish a universal poster word count, or that short headlines increase ticket sales by a particular percentage. [Reading Dies in Complexity, 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11152133/), [author record](https://toddrogers.scholars.harvard.edu/publications/reading-dies-complexity-online-news-consumers-prefer-simple-writing).

### Color psychology is conditional

Elliot's review discusses evidence for color effects while highlighting methodological limitations, neglected lightness/chroma, and the importance of context. **Application:** select a palette for the audience, subject, brand, and visual relationship. Treat claims like “blue creates trust” as hypotheses tied to a context, not a universal color-to-emotion lookup table. The paper is a 2015 review, not a complete survey of every subsequent replication. [Color and Psychological Functioning, 2015](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2015.00368/full).

These studies measure different things: attention, liking, comprehension, and reading choices. None establishes Irsal's ability to increase event attendance. Product evaluation must measure that separately.

## 4. A practical craft standard for editable posters

The following is an Irsal design specification synthesized from the research, not a set of published universal thresholds.

### Hierarchy begins with decisions about content

Define the intended first, second, and third read before placing anything. Often that means the event or benefit, the main visual, and the practical details. A recognizable speaker or product may deserve the first read instead. The hierarchy should survive at a small preview size without making the date or venue unreadable.

Give each information group a clear role. Event title, organizer, date/time, location, supporting invitation, and response action should not all compete at the same weight. Group related information with proximity and alignment; do not give every field its own box or icon.

Preserve essential information rather than winning visual simplicity by deleting it. When a schedule is genuinely dense, use deliberate columns or a supporting page if the product supports one. Do not quietly create a carousel when the user requested one poster. The editor can expose that choice simply, without showing internal design terminology.

### Typography is a relationship, not a dropdown selection

| Decision | Better starting behavior | Failure to catch |
| --- | --- | --- |
| Typeface | Choose a voice and verify script coverage, available weights, and export behavior. | Picking a face because it is currently fashionable or calling every serif “luxury.” |
| Weight and size | Establish authority through a deliberate relationship; judge apparent size as well as numeric size. | Five nearly identical emphasis levels, or thin essential text. |
| Leading | Fit the actual glyphs, accents, and script. Tighter display and looser supporting text are options. | Applying 0.9 leading to Arabic or multi-line details without checking collisions. |
| Tracking | Respect the font's built-in spacing; tune only when the visible word needs it. | Applying the same negative pixel value to every font, size, and ratio. |
| Kerning | Keep pair positioning and shaping enabled through canvas and export. | Moving whole strings uniformly to compensate for one awkward letter pair. |
| Line breaks | Break at meaningful phrases; inspect the resulting silhouette. | Separating a person's name awkwardly, orphaning a short word, or changing factual wording to fit. |
| Alignment | Use a deliberate common axis, with optical adjustment where geometry looks wrong. | Centering unrelated blocks independently or aligning text boxes while the visible type looks misaligned. |
| Font pairing | Give each face a role, with enough distinction to justify the pairing. | Adding a new family for each text block. |
| Editorial punctuation | Use consistent dates, apostrophes, dashes, numeral conventions, and capitalization. | Mixed conventions or accidentally altering a supplied title. |
| Editability | Preserve text and logical grouping, even when the title is visually expressive. | An attractive raster headline that cannot be corrected or localized. |

Butterick's distinction between kerning and tracking and Apple's size-sensitive typography support the underlying mechanics; the table's failure checks are Irsal applications. [Kerning](https://practicaltypography.com/kerning.html), [letterspacing](https://practicaltypography.com/letterspacing.html), [Apple typography](https://developer.apple.com/design/human-interface-guidelines/typography).

The current engine exposes only five font families. That does not make good design impossible, but it limits voice. Expand the library by missing capabilities: a readable humanist sans, a useful width range, an editorial serif with reliable italics, and script-appropriate options. Each addition needs coverage, metric, weight, and export validation. Hundreds of uncurated fonts would make selection harder without supplying better judgment.

### Space should express relationships

Choose a few meaningful alignment axes and a repeatable spacing rhythm. Internal gaps within a date/time group should generally feel closer than the gap between that group and the event title. Equal distance between every object often obscures these relationships.

Treat negative space as a shape with a purpose: separating groups, balancing visual mass, leaving room for the eye, or establishing tension. It need not be white. A dark field or a quiet portion of a photograph can perform the same role.

Inspect the visible edges of type and artwork. Curved letters, italic overhangs, and irregular silhouettes can make mathematically identical insets look unequal. Detect near-tangencies where unrelated elements almost touch. They often appear accidental; either separate them clearly or make the overlap intentional.

A grid provides alignment possibilities, not fixed coordinates for a template. Its divisions should respond to the copy and artwork. IBM's grid is one practical example of reusable structure; its exact increments belong to IBM's applications. [IBM 2x Grid](https://www.ibm.com/design/language/2x-grid/).

### Color should be composed, not collected

Start by assigning roles: background, main text, secondary text, main artwork colors, and any accent. Judge their area, saturation, and luminance together. A restrained palette can be intense; a many-colored illustration can remain clear when its text area is quiet.

Analogous hues can provide continuity; complementary hues can establish opposition. Neither relationship guarantees readable text. A bright red and bright green can differ strongly in hue yet still provide weak light-dark separation. Neutral space can carry hierarchy without making the entire poster neutral.

Avoid hardcoding a 60/30/10 palette formula, “pastel equals premium,” or a fixed psychological meaning for each hue. Evaluate the actual composition, including how colors interact with images and neighboring colors. [Albers Foundation](https://www.albersfoundation.org/alberses/teaching/interaction-of-color), [Elliot review](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2015.00368/full).

For digital text, use WCAG contrast as a legibility floor: normally 4.5:1, with 3:1 for qualifying large text. Classify text at its delivered size, not simply by its pixel height inside a 1080px source file. Thin or unusual letterforms may remain weak despite a nominal pass. Contrast compliance is not an aesthetic score. [W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).

For gradients and images, inspect the least favorable area behind the text. A good average background color can conceal individual letters disappearing into highlights. Prefer a meaningful crop, relocation, or quiet color field before adding a heavy outline or a muddy overlay. IBM explicitly discusses lowest-contrast gradient checks. [IBM color](https://www.ibm.com/design/language/color/).

### Imagery must carry the idea and integrate with the type

Decide what the image contributes: evidence of a real event, a human story, an atmosphere, a subject illustration, a visual analogy, or nothing when typography is sufficient. Do not reject a useful literal photograph merely because it is literal.

For photography, inspect subject fidelity, lighting, skin, hands, shadows, materials, focus, and crop. For illustration, inspect line language, contour quality, shape logic, and detail density. For collage, give the cut edges, scale relationships, and image treatments a coherent reason. For generated artwork, reject unintended lettering, fake logos, malformed objects, or irrelevant decorative detail.

Use the supplied assets when factual identity matters. A speaker portrait must remain that speaker; a venue or product photograph must not be replaced with an invented lookalike. Atmosphere may be generated without presenting it as documentary evidence.

A strong image must survive integration. Plan the typography while planning the image, not after spending the entire budget on a beautiful standalone picture. Compare the finished poster against the intended composition, because arbitrary crops and oversized text can destroy what made the image useful.

### Arabic and multilingual work need native composition

Respect shaping, bidi order, punctuation, digits, diacritics, and script-appropriate spacing. Do not transfer Latin tracking rules to connected Arabic letterforms. Design equivalent emphasis across languages rather than forcing identical font sizes or line counts. Test long names and actual supplied copy.

The W3C Arabic/Persian layout draft explains why: Arabic text and embedded numbers can have different directional runs; Arabic stretching is not uniform Latin-style letterspacing; and mixed-script baselines need attention. This is a Group Draft Note focused on Standard Arabic and Persian, not a final W3C Recommendation or a universal specification for every language using Arabic script. [Arabic & Persian Layout Requirements](https://www.w3.org/TR/alreq/).

Community and masjid events may need prayer-relative timing, bilingual titles, multiple speakers, family logistics, or donation information. Those are optional brief requirements. Do not infer religion, icons, gender arrangements, prayer times, or venue rules from a generic community event. Brand and audience details should broaden Irsal's capability while its marketing remains general.

### Production quality continues after the canvas

Recompose for each ratio. Preserve the idea, typography, palette, copy, and asset identity while changing the geometry. Keep a relationship between the formats without pretending a portrait crop is a landscape design.

Check each destination at a realistic display size, including its current interface overlays and preview crops. The existing Story safe zone is an Irsal engineering default, not a permanent specification shared by every social network. Destination-specific requirements should be versioned separately.

For print, calculate effective image resolution at physical size. A 2K image may be adequate as a small panel and insufficient as a large full-bleed poster. Adobe's prepress guidance also covers missing fonts, overset text, output profiles, bleed, and PDF settings. A large RGB PNG is not automatically a press-ready package. Irsal's current export is suitable for everyday RGB printing; CMYK/PDF-X prepress is still separate work. [Adobe image resolution](https://helpx.adobe.com/indesign/desktop/troubleshoot/file-and-output-issues/pixelated-graphics.html), [print-ready PDF workflow](https://helpx.adobe.com/indesign/desktop/print/print-production-and-file-creation/produce-print-ready-pdf-files.html).

## 5. Copywriting that earns its space

Notion's voice guide favors human, direct language, useful information, and restrained wit; it also warns against assumptions about shared cultural references. Mailchimp distinguishes a stable voice from a tone that responds to the reader's emotional state, and gives clarity priority over entertainment. Microsoft recommends putting the key point first and writing for scanning. These are useful brand practices, not proof that one voice suits every event. [Notion voice](https://notion.notion.site/Voice-Tone-695f52ca68a249778d8f93ff0ef3e3a9), [Mailchimp voice and tone](https://styleguide.mailchimp.com/voice-and-tone/), [Microsoft voice](https://learn.microsoft.com/en-us/style-guide/brand-voice-above-all-simple-human).

Irsal should draft from a compact message brief:

| Question | What to establish |
| --- | --- |
| Who is this for? | The intended audience and its familiarity with the event. |
| Why would they attend? | One specific experience, benefit, or purpose grounded in the supplied information. |
| What must they know? | Confirmed title, date/time, venue, price, eligibility, speakers, and other requested essentials. |
| What should they do? | A supplied action and its real destination, or no transactional CTA when none was provided. |
| How should it feel? | Tone appropriate to the occasion: welcoming, exuberant, reflective, practical, formal, or another stated direction. |
| What belongs elsewhere? | Supporting detail that can live in the caption or another explicitly requested asset. |

Separate factual copy from creative language. A line such as “Good runs. Better company.” is an invitation; “Free entry” is a factual claim. A model must not invent the second while trying to make the first more persuasive.

Generate several different ways to express the same truth: direct information, a concrete benefit, a question the audience already has, a rhythmic phrase, or a visual/verbal connection. Do not make every headline a pun or every caption begin with “Join us for an unforgettable…”.

The following are original illustrative examples, not customer facts. Each replacement is valid only under the stated brief.

| Supplied brief | Weak copy | More useful direction |
| --- | --- | --- |
| Beginner pottery workshop; participants make a mug | “Unlock your creativity in an unforgettable experience.” | “Make your first mug.” |
| Open basketball session; explicitly all skill levels | “Experience an exhilarating sporting extravaganza.” | “Basketball Night” with “All levels. One court.” |
| Community dinner; everyone explicitly welcome | “A spectacular evening of culinary excellence and connection.” | “Community Dinner” with “A seat for everyone.” |
| Gardening workshop covering balcony herbs | “Transform your lifestyle with our innovative green solutions.” | “Grow herbs on your balcony.” |
| A reflective lecture with a supplied formal title | A forced pun or hype-heavy promise | Preserve the title and add one plain sentence about the topic. |

If the organizer supplied an event title, preserve it unless they ask for alternatives. A stronger benefit line can accompany it. Avoid unsupported superlatives, fake scarcity, invented social proof, and claims that attendance will transform someone's life. Specificity comes from actual details, not manufactured persuasion.

Check copy and image together. They can complement one another rather than repeat the same information. The image may establish atmosphere while text establishes purpose; a graphic metaphor may need plain supporting copy. Do not make the reader solve two unrelated puzzles.

For captions, retain the same factual source of truth. Put the main invitation first, then practical details, then the genuine next action. Respect language and platform context without inserting arbitrary hashtags or emojis everywhere. Spell-check names and places against the brief, not just a dictionary. Read the result aloud and remove words that add neither meaning nor voice.

## 6. Avoiding repeated concepts

Variety should change the idea, spatial relationship, and expression. Recoloring the same centered layout or replacing a ceramic ball with a ceramic flower is weak variety.

### Separate what must stay stable from what can vary

| Quality invariants | Creative variables |
| --- | --- |
| Accurate facts and faithful supplied assets | Literal image, visual analogy, human story, atmosphere, or type-led statement |
| Readable essential information | Symmetric, asymmetric, modular, panoramic, diagonal, or other deliberate composition |
| Coherent hierarchy and grouping | Image-led, type-led, or balanced visual emphasis |
| Reliable shaping and export | Documentary photography, vector work, illustration, collage, material study, or mixed media |
| Functional format adaptation | Quiet, dense, restrained, celebratory, intimate, or energetic expression |
| Editable text and dependable corrections | Typeface voice, width, weight, case, rhythm, and optical scale |
| User-supplied brand commitments | Palette relationships, cropping, lighting, texture, and use of space |

These are descriptive dimensions, not a menu of templates. Directions can combine them in new ways. The system should be able to explain a visible concept in one sentence tied to this event, without relying on “premium,” “modern,” or “stunning” as the explanation.

### Four substantially different ideas for the same brief

For an illustrative “Basketball Night” event:

| Direction | Visual idea | Composition and type relationship | What would make it fail |
| --- | --- | --- | --- |
| Court rhythm | Court arcs become a repeated visual rhythm. | Type participates in the geometry; practical details use a quiet shared axis. | Arbitrary lines with no readable relationship to the event. |
| After-hours atmosphere | A real supplied court photograph emphasizes light, space, and anticipation. | Cropped photography leads; a restrained title occupies genuine negative space. | Inventing the actual venue or burying information in shadows. |
| Human connection | An authorized photograph centers the social energy of playing together. | Image and invitation work together; text avoids faces and active gestures. | Generic stock enthusiasm, poor crop, or factual identity errors. |
| Typographic motion | The cadence and scale of the title convey movement without a hero image. | Editable lettering supplies the main visual structure. | Distorted unreadable text or decorative motion with no purpose. |

This is an example of concept-level difference, not four designs that have been generated or visually validated. A wider artwork library alone would not create this range if the director keeps choosing the same relationship between art and type.

### A practical diversity mechanism

1. **Read the brief and brand constraints.** Preserve requested continuity. A weekly series should not acquire a new identity on every date change.
2. **Choose a small, diverse reference set.** Retrieve for relevant craft and communication problems, not only subject labels. A sports brief can learn hierarchy from editorial work without inheriting its subject matter.
3. **Develop distinct short direction briefs.** Each records an idea, why it fits the audience, the type/image relationship, and its principal risk.
4. **Compare actual visual drafts.** Written concept descriptions are insufficient. Render low-cost candidates that include approximate typography and real copy density before committing to final artwork.
5. **Check difference before selection.** Compare semantic idea, layout silhouette, dominant visual medium, and typographic behavior. A different palette alone should not count as a new concept.
6. **Rank only candidates that satisfy essential constraints.** Selection must reward relevance and execution; diversity cannot excuse illegibility or wrong facts.
7. **Remember recent directions in the correct scope.** Track repetition across unrelated campaigns, while retaining approved anchors within a brand series.
8. **Permit a reasoned exception.** A repeated structure may be the correct choice for a lineup announcement or recurring event. Do not impose novelty quotas blindly.

An initial implementation can store a compact concept signature alongside a generation: message angle, visual relationship, layout arrangement, image medium, type treatment, palette family, density, and brand-series ID. Compare it with recent accepted campaigns and with sibling candidates. These tags describe work; they must not become preset coordinate layouts.

Later, image embeddings and layout geometry can supplement those tags. Calibrate similarity thresholds against human judgments of “these feel like the same concept.” Semantic embeddings alone can confuse shared subject matter with repetition; visual embeddings alone can overvalue color changes. No numerical threshold has been validated for Irsal yet.

Reference retrieval also needs diversity. If the first results all come from one studio or visual trend, the generator can inherit that bias. Retrieve complementary craft examples and include permissioned non-Western and multilingual work. Record what principle was learned from each reference, and avoid copying its specific composition.

## 7. What the current engine does—and what it does not yet do

The local implementation is described in [DESIGN-ENGINE.md](DESIGN-ENGINE.md). This audit inspected [design-prompts.ts](../lib/design-prompts.ts) and the documented pipeline.

| Current behavior | Why it limits the next quality step |
| --- | --- |
| The director considers three ideas in text, then selects one. | It never sees competing rendered concepts before choosing. A persuasive written description can conceal a weak visual result. |
| The prompt downranks literal photographs and promotes sculptural still lifes. | This can narrow output variety across unrelated subjects. The effect is a code-based hypothesis, not a measured frequency result. |
| Artwork is generated before final typography is composed. | The central image can constrain the layout before the finished relationship has been tested. |
| The title must occupy one text layer. | This preserves editing and factual checks but limits rich typographic arrangements. |
| Only five font families are exposed. | Some brand voices and language combinations remain difficult to express. |
| Native fit, contrast, preservation, and review checks repair a selected concept. | These establish important reliability, but do not measure originality, audience fit, or professional preference. |
| No persistent brand/reference retrieval or concept-history system is present. | The director lacks deliberate memory for continuity and repetition. |
| The benchmark contains development examples and repairs. | It does not establish first-pass professional quality or a customer publish-as-is rate. |

The current code has useful foundations: editable scene data, real font measurement, asset provenance, bounded review, and format adaptation. Research does not justify discarding those foundations. The next improvement should be isolated and compared with this baseline.

### What recent graphic-design AI research suggests

**Accordion (2025)** proposes starting with a coherent whole design and then recovering an editable layered structure. Its architecture offers a useful alternative to making independent parts and hoping they integrate. However, it uses a trained research system and an in-house dataset; it is not a drop-in replacement for Irsal. The practical experiment is to compare a holistic visual draft against the current artwork-first route, then reconstruct text and shapes without losing the visual idea. [Paper](https://arxiv.org/html/2507.05601v1).

**DesignSense (2026 preprint)** introduces 10,235 layout-preference pairs, including “both good” and “both bad” outcomes. Most judgments came from crowdworkers, not a panel of professional designers. Its candidate-selection results support testing a specialized judge, but the reported improvements are task-specific and do not establish agency-quality posters. Irsal's judge should be allowed to reject every candidate. [Paper](https://arxiv.org/html/2602.23438v1).

**TASTE (2026 preprint)** studies professional preferences across graphic-design criteria. On its benchmark, the tested general-purpose vision-language and aesthetic models aligned weakly with designers; a trained preference head improved agreement but remained below the reported human reference. Its limitations include English prompts and omitted dimensions such as brand consistency and audience appropriateness. The paper's body describes release upon acceptance, so immediate public dataset availability and commercial usability must be verified rather than assumed. [Paper](https://arxiv.org/html/2605.20731v1).

The inference is to calibrate evaluation against people who understand design and the customer's task. These papers do not show that a generic LLM saying “9/10” proves the work is good, or that the same judge will work equally well for Arabic event posters.

## 8. What training data would actually help

“More images” conflates several different needs.

| Data | Purpose | Useful contents |
| --- | --- | --- |
| Brand knowledge | Keep a customer's identity coherent. | Approved fonts and roles, colors, logos, image treatment, voice, examples, and exclusions. |
| Reference compositions | Ground a new design in relevant craft. | Brief, intended audience, visual idea, annotated hierarchy, language, medium, and permission to use. |
| Preference comparisons | Learn which candidate is better for a brief. | Two rendered designs, independent ratings, reason codes, confidence, and a “both bad” option. |
| Designer corrections | Learn how weak work becomes publishable. | Before/after editable scenes, visible renders, changes, reasons, and protected facts. |
| Production outcomes | Measure actual usefulness. | User edits, accepted exports, time to approval, failure rate, and cost per accepted campaign. |
| Audience response | Test communication and effectiveness. | Comprehension, recall, action rates, and the experiment conditions; separate these from aesthetic ratings. |

High-value examples include hard negatives: a gorgeous image with unusable copy space; a perfectly aligned but generic layout; an impressive metaphor nobody understands; an elegant font missing Arabic glyphs; a correct master ruined by a Story crop. A dataset containing only attractive finished images hides these distinctions.

Keep originals, rejected alternatives, and corrections linked to the same brief. Split evaluation by campaign or brand, not by individual format: placing a portrait in training and its square variant in testing leaks the solution. Deduplicate near-identical designs so one prolific style does not dominate the sample.

Use permissioned material and record its permitted uses. Reading a public brand guide, retrieving an example for reference, training on an image, and redistributing an asset are different operations. A useful source register should preserve provenance and usage status rather than assuming that everything publicly visible is training data.

### Retrieval first, tuning when the evidence supports it

Reference conditioning supplies relevant examples at generation time; fine-tuning changes model weights. They are different investments.

Google's Gemini API documentation currently states that its API and AI Studio do not have a model supporting fine-tuning after the retirement of Gemini 1.5 Flash tuning. The Google Cloud capability page for Gemini 3 Pro Image also lists tuning as unsupported. Therefore, the current Irsal setup cannot simply upload a poster collection and fine-tune its image model through the existing API. Availability should be rechecked before implementation. [Gemini API tuning](https://ai.google.dev/gemini-api/docs/model-tuning), [Gemini 3 Pro Image capabilities](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-pro-image).

Image references and iterative image editing are available routes without model training. Test them with permitted assets, while maintaining editable text separately. [Gemini image generation](https://ai.google.dev/gemini-api/docs/image-generation).

Adobe's custom-model guidance emphasizes clean, consistently styled examples with useful variation and captions. That illustrates a suitable narrow use case: learning an owned brand's illustration or subject treatment. It does not establish that a small style dataset teaches event hierarchy, copywriting, editable layers, or cross-format composition. [Adobe dataset preparation](https://helpx.adobe.com/firefly/web/work-with-enterprise-features/train-custom-models/best-practices-to-effectively-prepare-and-create-custom-models.html).

For Irsal, the recommended order is:

1. Curate references, capture brand context, and define a reliable quality evaluation.
2. Test competing visual concepts and preserve the chosen composition through editable reconstruction.
3. Collect paired preferences and designer correction traces during controlled development.
4. Train or adapt a specialized judge only after testing annotation consistency and generalization.
5. Consider generator/style tuning when repeated, measured failure remains and an appropriate provider/model and dataset are available.

This is a prioritization judgment. No Irsal-specific training experiment has yet established which dataset size or model would deliver the best return.

## 9. A benchmark that can distinguish progress from a nicer demo

Start with a proposed pilot of 24 realistic briefs spanning different information and art-direction problems. Twenty-four is a manageable starting set, not a statistically justified sample-size claim.

Include: sports, community gatherings, arts, education, product launches, food, professional events, fundraisers, and multilingual events. Cross those with long titles, weak source photographs, type-only requests, multiple speakers, dense schedules, established brand rules, and missing information. Include recurring series and unrelated campaigns to evaluate two different kinds of consistency.

Use three linked evaluations:

| Evaluation | What to record |
| --- | --- |
| Essential gates | Facts preserved, text legible, no severe clipping or collision, faithful assets, editable corrections, usable requested formats. |
| Independent preference | Blind comparisons by designers and organizers: brief fit, visual idea, typography, composition, image integration, distinctiveness, and willingness to publish. |
| Workflow performance | Time to publishable result, manual edits, generation latency, retries, and total cost per accepted campaign. |

Do not average a wrong date away with a high image score. A failure in an essential gate remains a failure. Likewise, a mechanically valid design can still lose a preference comparison or receive “neither is publishable.”

Show judges actual rendered designs at matched viewing conditions, without model names or confident explanations. Randomize left/right order, retain ties and disagreements, and ask for a concrete reason after the initial judgment. Separate the designer's craft assessment from the organizer's task judgment. Report outcomes by brief category and script, not only one aggregate score.

For repetition, show a contact sheet of unrelated campaigns and a separate sheet of an intentional series. Ask whether unrelated work shares the same concept too often, and whether the series remains recognizable. Compare semantic ideas and layout patterns as well as colors.

For communication, run a short-view comprehension exercise: what is the event, who is it for, when/where is it, and what action is available? Choose and document the exposure conditions; do not call a convenient “three-second test” a universal attention law.

Compare the existing pipeline with one change at a time: improved direction guidance, references, visual candidate selection, or a different composition route. Preserve a held-out set. A hand-repaired result should be labeled as repaired, and a later successful retry must not erase the first failure.

Cost per accepted campaign should include failed candidates, retries, reviews, and adaptations. Report median and slower-tail latency, not just the fastest demo. More model calls are justified only if the gain in accepted work outweighs their cost and delay.

## 10. Concrete implementation order

**First: remove unjustified global style biases in an experimental prompt version.** Replace the sculptural-still-life preference with brief-dependent image roles. Replace fixed tracking/leading assumptions with font- and script-aware defaults. Keep fact preservation, editability, and geometry safeguards. Run the baseline comparison before making this the default.

**Second: add compact brand context and curated reference retrieval.** Store font roles, palette roles, voice, supplied assets, and approved examples. Retrieve only a few relevant craft references for each stage. Do not put the entire research report into every request; that adds conflicting advice and latency.

**Third: introduce actual visual alternatives within a measured budget.** Draft whole compositions with real copy density. Compare the concept and layout before producing expensive final assets. Permit early acceptance when one candidate is clearly adequate, and avoid unbounded rerolls.

**Fourth: expand editable expressiveness deliberately.** Explore grouped title runs, consistent inline emphasis, masks/cutouts, and richer image/type relationships. Preserve a logical title field and exact fact checks. Do not solve editability by tracing all text into paths.

**Fifth: separate selection from repair.** Select the stronger idea before the final composition stage. Use the existing repair pass to fix visible defects without repeatedly redesigning accepted work. Maintain human-calibrated examples for both tasks.

**Sixth: add concept memory and evaluation telemetry.** Track variety across unrelated campaigns and continuity inside series. Record latency, cost, acceptance, and correction effort with every generation.

The companion [design knowledge file](design-knowledge.json) captures these principles as source-linked, scoped rules and evaluation fields. The subsequent [workspace and quality update](WORKSPACE-AND-QUALITY.md) connects a contextual selection of these rules to generation and records its initial live evaluation. This is prompting guidance, not a fine-tuned model or a collection of copied brand assets.

## 11. What changed in this work

The dropdown and font-preview improvements are implemented locally:

- Shared select/menu styling now follows the studio's restrained visual language.
- Typeface options display their own fonts, including an Arabic specimen.
- Hover and keyboard focus temporarily preview the font on the selected canvas text.
- Leaving or dismissing the menu restores the original; selecting commits an undoable edit.
- The desktop canvas remains visible beside the inspector so the preview can be judged.

Browser verification covered pointer preview, keyboard preview, Escape cancellation, selection/save, Undo restoration, and a 390 × 844 viewport. The test campaign's document was restored exactly after the commit/Undo check. Lint/type checking and the production build passed.

The research and knowledge file are complete. The generation experiments above remain proposed and are explicitly separated from implemented UI changes. No model was trained, no independent design panel was run, and no new “professional quality” success rate is claimed.

## Source register and reading scope

Dates below are publication dates where established; otherwise the guide was accessed on 9 September 2026. “Sections” means relevant substantive text was read, not every bibliography entry or linked resource.

| Source | Type and reading scope |
| --- | --- |
| [Apple HIG: Typography](https://developer.apple.com/design/human-interface-guidelines/typography) | Official guidance; main guidance read in browser, including size/optical behavior. |
| [Apple HIG: Color](https://developer.apple.com/design/human-interface-guidelines/color) | Official guidance; main guidance read in browser. |
| [Apple fonts](https://developer.apple.com/fonts/) | Official font descriptions and usage terms read. |
| [Notion public brand guide](https://notion.notion.site/Notion-Brand-Guidelines-db8fda2d1f0048bba1f4e547dfc48830) | Root verified; typography, color, illustration, voice pages read in browser; selected illustration visually inspected. |
| [Google Sans Flex](https://design.google/library/google-sans-flex-font) | Official type-design article read; product/design-team account. |
| [Google Material branding](https://design.google/library/staying-true-to-your-identity-material-branding) | Official guidance; branding principles read. |
| [Microsoft Fluent typography](https://fluent2.microsoft.design/typography) / [color](https://fluent2.microsoft.design/color) | Official interface guidance read; not a comprehensive Microsoft advertising manual. |
| [Microsoft: Humanity in Focus](https://microsoft.design/articles/humanity-in-focus/) | Chris Palazzo, 31 March 2025; official campaign-system case study, relevant text and examples described by source. |
| [Microsoft brand voice](https://learn.microsoft.com/en-us/style-guide/brand-voice-above-all-simple-human) | Updated 18 October 2022; official writing guidance read. |
| [IBM Plex](https://www.ibm.com/design/language/typography/typeface/) / [color](https://www.ibm.com/design/language/color/) | Official type, palette, and contrast guidance read. |
| [IBM 2x Grid](https://www.ibm.com/design/language/2x-grid/) / [layout](https://www.ibm.com/design/language/layout/overview/) | Official cross-media structure and layout guidance read. |
| [IBM Developer typography](https://www.ibm.com/brand/experience-guides/developer/brand/typography/) | Official subbrand typography guidance read. |
| [GitHub typography](https://brand.github.com/foundations/typography) / [color](https://brand.github.com/foundations/color) / [layouts](https://brand.github.com/graphic-elements/layouts) / [social](https://brand.github.com/brand-in-action/social) | Current official HTML toolkit read; PDF fetch failed, so the PDF is not counted as read. |
| [Spotify Mix](https://newsroom.spotify.com/2024-05-22/introducing-spotify-mix-our-new-and-exclusive-font/) | 22 May 2024; official design-team explanation read. |
| [Spotify design history](https://newsroom.spotify.com/2026-04-23/spotify-design-history/) / [partner guide](https://developer.spotify.com/documentation/design) | Official design account and relevant partner sections read; scopes kept distinct. |
| [Claude website](https://claude.com/) | Live DOM/computed typography inspection; observation at one desktop viewport and date. |
| [Anthropic artifact styling](https://github.com/anthropics/skills/blob/main/skills/brand-guidelines/SKILL.md) | Official repository's artifact recipe read; not substituted for observed website fonts. |
| [Mailchimp voice and tone](https://styleguide.mailchimp.com/voice-and-tone/) | Official public chapter read. |
| [The Vignelli Canon](https://www.rit.edu/vignellicenter/sites/rit.edu.vignellicenter/files/documents/The%20Vignelli%20Canon.pdf) | Massimo Vignelli; digital edition, relevant chapters across printed pp. 10–32, 40–54, 66–94; selected spreads rendered and inspected. |
| [Practical Typography](https://practicaltypography.com/typography-in-ten-minutes.html) | Matthew Butterick; linked online chapters read, not the entire online book. |
| [Interaction of Color teaching essay](https://www.albersfoundation.org/alberses/teaching/interaction-of-color) | Foundation explanation and excerpt of Josef Albers's 1963 work; full book not read. |
| [Made to Stick framework](https://heathbrothers.com/wp-content/uploads/resources/mts-made-to-stick-model.pdf) | Chip and Dan Heath; author-published 2008 summary of the 2007 book; summary read, registration-gated chapter not accessed. |
| [Thinking with Type, third edition](https://papress.com/products/thinking-with-type-3-edition) | Ellen Lupton, 2024; publisher overview only, retained as a library recommendation. |
| [Pieters, Wedel, Batra](https://www.researchgate.net/publication/247837253_The_Stopping_Power_of_Advertising_Measures_and_Effects_of_Visual_Complexity) | Journal of Marketing, 2010, 74(5), 48–60; author-uploaded introduction, definitions, methods, and results read. |
| [Reber, Schwarz, Winkielman](https://dornsife.usc.edu/norbert-schwarz/wp-content/uploads/sites/231/2023/11/04_pspr_reber_et_al_beauty.pdf) | Personality and Social Psychology Review, 2004; author PDF, theory, contrast, complexity, and expertise sections read. |
| [Hekkert, Snelders, van Wieringen](https://pubmed.ncbi.nlm.nih.gov/12648393/) | British Journal of Psychology, 2003; abstract read, full paper not assessed. |
| [McQuarrie and Mick](https://dgmick.weebly.com/uploads/2/5/1/0/25106811/mcquarrie_and_mick_1999_visual_rhetoric.pdf) | Journal of Consumer Research, 1999, 26(1), 37–54; abstract, conceptual framework, and cultural limits read; full experimental detail not independently audited. |
| [Shulman, Markowitz, Rogers](https://pmc.ncbi.nlm.nih.gov/articles/PMC11152133/) | Science Advances, 2024, eadn2555; indexed abstract and author record read; full text access failed. |
| [Elliot](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2015.00368/full) | Frontiers in Psychology, 2015, 6:368; theoretical and empirical review sections read. |
| [W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) | Official WCAG 2.2 explanation; requirements, size interpretation, and thin-font caveats read. |
| [Arabic & Persian Layout Requirements](https://www.w3.org/TR/alreq/) | W3C Group Draft Note, 2 October 2025; direction, bidi, spacing, baseline, scope, and status sections read. |
| [Adobe print workflow](https://helpx.adobe.com/indesign/desktop/print/print-production-and-file-creation/produce-print-ready-pdf-files.html) / [resolution](https://helpx.adobe.com/indesign/desktop/troubleshoot/file-and-output-issues/pixelated-graphics.html) | Official production guidance; relevant preflight/resolution sections read. |
| [Accordion](https://arxiv.org/html/2507.05601v1) | 2025 research paper; abstract, architecture, and evaluation sections read. |
| [DesignSense](https://arxiv.org/html/2602.23438v1) | 2026 preprint; data, annotation, selection experiment, and limitations read. |
| [TASTE](https://arxiv.org/html/2605.20731v1) | 2026 preprint; benchmark, judge comparison, limitations, and conditional release plan read. |
| [Gemini tuning](https://ai.google.dev/gemini-api/docs/model-tuning) / [image model](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-pro-image) | Official current capability documentation read; recheck before choosing a training route. |
| [Gemini image generation](https://ai.google.dev/gemini-api/docs/image-generation) | Official reference/editing guidance read. |
| [Adobe custom-model preparation](https://helpx.adobe.com/firefly/web/work-with-enterprise-features/train-custom-models/best-practices-to-effectively-prepare-and-create-custom-models.html) | Official training-data guidance read; style-training example, not an Irsal benchmark. |

The evidence base is substantial but not exhaustive. It overrepresents public English-language guidance and Western research settings. Large-company identity systems show disciplined practice; they do not by themselves prove audience preference or causal business results. The unanswered Irsal questions are empirical: which directions users accept, which principles transfer across audiences and scripts, and how much quality improvement each additional generation step buys.
