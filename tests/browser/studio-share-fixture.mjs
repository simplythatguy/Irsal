// Supply decodable private fixture media without installing a service worker or
// calling the real media endpoint. Use only after installStudio's API isolation.
export async function prepareShareMedia(page) {
  await page.evaluate(async () => {
    if (!window.__eventQA)
      throw Error('Install the isolated Studio fixture first.');
    const converted = new Map();
    for (const event of window.__eventQA.events.values()) {
      for (const posterDocument of new Set(
        [
          event.document,
          ...(event.canvases ?? []).map((canvas) => canvas.document),
        ].filter(Boolean),
      )) {
        for (const layer of new Set([
          ...posterDocument.layers,
          ...Object.values(posterDocument.overrides ?? {}).flat(),
        ])) {
          if (layer.type !== 'image' || !layer.src?.startsWith('blob:'))
            continue;
          if (!converted.has(layer.src)) {
            const image = new Image();
            image.src = layer.src;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            canvas.getContext('2d').drawImage(image, 0, 0);
            const blob = await new Promise((resolve) =>
              canvas.toBlob(resolve, 'image/jpeg', 0.9),
            );
            if (!blob) throw Error('Fixture image conversion failed.');
            converted.set(layer.src, URL.createObjectURL(blob));
          }
          layer.src = converted.get(layer.src);
        }
      }
    }
    window.__eventQA.storePreparedMedia = async () => {};
  });
  await page.route('**/api/assets/*', async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    const bytes = await page.evaluate(async (key) => {
      const blob = window.__eventQA.preparedMedia.get(key);
      return blob ? [...new Uint8Array(await blob.arrayBuffer())] : null;
    }, id);
    if (!bytes) return route.fallback();
    return route.fulfill({
      body: Buffer.from(bytes),
      contentType: 'image/jpeg',
    });
  });
}
