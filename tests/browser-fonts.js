// Run in a fresh agent-browser session on the local dev server:
// Get-Content -Raw tests/browser-fonts.js | npx agent-browser --session font-check eval --stdin
// A fresh browser context is required: cached embedded fonts can hide the regression.
// oxlint-disable-next-line typescript/no-floating-promises -- agent-browser awaits this evaluated promise.
(async () => {
  const [
    { exportPng, exportSvg },
    { blankCampaign },
    { FONT_FAMILIES, FONT_CATALOG },
  ] = await Promise.all([
    import('/lib/export.ts'),
    import('/lib/document.ts'),
    import('/lib/fonts.ts'),
  ]);
  const results = [];
  for (const font of [
    'amiri',
    'cairo',
    'noto-sans-arabic',
    'changa',
    'arabic',
    'pixel-line',
    'plex-serif',
    'source-sans',
    'source-serif',
    'baloo-bhaijaan-2',
  ]) {
    const arabic = FONT_CATALOG[font].category === 'Arabic';
    if (!CSS.supports('font-family', FONT_FAMILIES[font]))
      throw Error(
        `${font}: invalid CSS family silently substitutes another font`,
      );
    const doc = blankCampaign().document;
    doc.layers = [
      {
        id: 'type',
        name: 'Type',
        type: 'text',
        font,
        color: '#163b2e',
        text: arabic ? 'أفكار تستحق أن تُرى' : 'Design & <Culture>',
        x: 0.07,
        y: 0.3,
        width: 0.86,
        height: 0.3,
        fontSize: 0.09,
        weight: font === 'plex-serif' ? 625 : 400,
        italic: font === 'plex-serif',
        align: arabic ? 'right' : 'left',
      },
    ];
    // PNG must be the first export; an earlier SVG export can warm the font cache.
    const png = await exportPng(doc, 'portrait');
    const bitmap = await createImageBitmap(png);
    if (bitmap.width !== 1080 || bitmap.height !== 1350)
      throw new Error(`${font}: wrong dimensions`);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let ink = 0;
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] < 100 && pixels[i + 3] > 200) ink++;
    bitmap.close();
    if (ink < 2000)
      throw new Error(
        `${font}: lettering missing from first PNG (${ink} pixels)`,
      );
    const svg = await exportSvg(doc, 'portrait');
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    if (parsed.querySelector('parsererror'))
      throw new Error(`${font}: invalid SVG`);
    if (!svg.includes('data:font/'))
      throw new Error(`${font}: unembedded font`);
    if (font === 'plex-serif' && !svg.includes('font-weight:600;'))
      throw new Error('Missing actual intermediate weight');
    results.push({ font, ink, pngBytes: png.size, svgBytes: svg.length });
  }
  return { passed: results.length, results };
})();
