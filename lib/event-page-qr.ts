export async function createEventPageQr(slug: string) {
  const qrcode = await import('qrcode');
  const modules = qrcode.create(location.origin + '/e/' + slug, {
    errorCorrectionLevel: 'H',
  }).modules;
  const logo = await loadQrLogo();
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The QR image could not be created.');

  const size = modules.size;
  const center = size / 2;
  const designScale = size / 29;
  const extent = size + 8 * designScale;
  const markerSize = 7;
  const markers = [
    { x: 0, y: 0, sharpCorner: 2 },
    { x: size - markerSize, y: 0, sharpCorner: 3 },
    { x: 0, y: size - markerSize, sharpCorner: 1 },
  ];
  context.scale(canvas.width / extent, canvas.height / extent);
  context.translate(4 * designScale, 4 * designScale);

  const gradient = context.createRadialGradient(
    center,
    center,
    0,
    center,
    center,
    size * 0.66,
  );
  gradient.addColorStop(0, '#3B4DCC');
  gradient.addColorStop(0.54, '#4558E0');
  gradient.addColorStop(1, '#5266EB');
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const inMarker = markers.some(
        ({ x, y }) =>
          column + 0.5 >= x &&
          column + 0.5 < x + markerSize &&
          row + 0.5 >= y &&
          row + 0.5 < y + markerSize,
      );
      const inLogo =
        Math.hypot(row + 0.5 - center, column + 0.5 - center) <
        3.9 * designScale;
      if (!modules.get(row, column) || inMarker || inLogo) continue;
      context.beginPath();
      const structural = modules.isReserved(row, column);
      context.fillStyle = structural ? '#5266EB' : gradient;
      if (structural) context.rect(column, row, 1, 1);
      else context.arc(column + 0.5, row + 0.5, 0.55, 0, Math.PI * 2);
      context.fill();
    }
  }

  context.fillStyle = '#5266EB';
  for (const { x, y, sharpCorner } of markers) {
    context.save();
    context.translate(x + markerSize / 2, y + markerSize / 2);
    context.translate(-3.5, -3.5);
    const [tl, tr, br, bl] = [0, 1, 2, 3].map((corner) =>
      corner === sharpCorner ? 0 : 1,
    );
    context.fill(
      new Path2D(
        `M${tl} 0H${7 - tr}Q7 0 7 ${tr}V${7 - br}Q7 7 ${7 - br} 7H${bl}Q0 7 0 ${7 - bl}V${tl}Q0 0 ${tl} 0Z M1 1H6V6H1Z`,
      ),
      'evenodd',
    );
    context.fillRect(2, 2, 3, 3);
    context.restore();
  }
  context.drawImage(
    logo,
    center - 2.9 * designScale,
    center - 2.5 * designScale,
    5.8 * designScale,
    5.08 * designScale,
  );
  return canvas;
}

async function loadQrLogo() {
  const logo = new Image();
  await new Promise<void>((resolve, reject) => {
    logo.onload = () => resolve();
    logo.onerror = () =>
      reject(new Error('The QR image could not be created.'));
    logo.src = '/irsal-icon.png';
  });
  return logo;
}

export async function downloadEventPageQr(slug: string) {
  const canvas = await createEventPageQr(slug);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (value) =>
        value
          ? resolve(value)
          : reject(new Error('The QR image could not be created.')),
      'image/png',
    ),
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'irsal-rsvp-qr.png';
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
