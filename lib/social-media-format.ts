/** One feed frame keeps carousel images aligned; a Story frame is always 9:16. */
export function socialImageFrame(
  presentation: 'feed' | 'story',
  first: { width: number; height: number },
) {
  const ratio =
    presentation === 'story'
      ? 9 / 16
      : Math.min(1.91, Math.max(0.8, first.width / first.height));
  return { width: 1080, height: Math.round(1080 / ratio) };
}

/** Contain the entire poster. Never crop lettering to fill a social frame. */
export function fitSocialImage(
  source: { width: number; height: number },
  frame: { width: number; height: number },
) {
  const scale = Math.min(
    frame.width / source.width,
    frame.height / source.height,
  );
  const width = source.width * scale,
    height = source.height * scale;
  return {
    x: (frame.width - width) / 2,
    y: (frame.height - height) / 2,
    width,
    height,
  };
}

/** Read container metadata without trusting a browser-provided MIME type. */
export function inspectSocialMedia(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 8 < bytes.length) {
      if (bytes[at++] !== 0xff) break;
      while (bytes[at] === 0xff) at++;
      const marker = bytes[at++];
      if (marker === 0xda || marker === 0xd9) break;
      const size = view.getUint16(at);
      if (size < 2 || at + size > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        const height = view.getUint16(at + 3),
          width = view.getUint16(at + 5);
        if (
          !width ||
          !height ||
          width > 8192 ||
          height > 8192 ||
          width * height > 16_000_000
        )
          throw Error('Use an image smaller than 16 megapixels.');
        if (
          bytes[bytes.length - 2] !== 0xff ||
          bytes[bytes.length - 1] !== 0xd9
        )
          throw Error('This JPEG is incomplete. Export it again.');
        return {
          kind: 'image' as const,
          contentType: 'image/jpeg' as const,
          width,
          height,
        };
      }
      at += size;
    }
    throw Error('This JPEG could not be read.');
  }
  const text = (at: number, length: number) =>
    String.fromCharCode(...bytes.subarray(at, at + length));
  type Box = { type: string; start: number; end: number };
  const boxes = (start: number, end: number): Box[] => {
    const result: Box[] = [];
    for (let at = start; at + 8 <= end;) {
      let size = view.getUint32(at),
        header = 8;
      if (size === 1) {
        if (at + 16 > end) throw Error('The MP4 container is incomplete.');
        const wide = view.getBigUint64(at + 8);
        if (wide > BigInt(Number.MAX_SAFE_INTEGER))
          throw Error('Invalid MP4 box size.');
        size = Number(wide);
        header = 16;
      }
      if (!size) size = end - at;
      if (size < header || at + size > end)
        throw Error('The MP4 container is incomplete.');
      result.push({
        type: text(at + 4, 4),
        start: at + header,
        end: at + size,
      });
      if (result.length > 10000)
        throw Error('This MP4 container is too complex.');
      at += size;
    }
    return result;
  };
  const root = boxes(0, bytes.length);
  if (
    !root.some((b) => b.type === 'ftyp') ||
    !root.some((b) => b.type === 'mdat')
  )
    throw Error('Choose a JPEG image or an MP4 video.');
  const moov = root.find((b) => b.type === 'moov');
  if (!moov) throw Error('This video is incomplete. Export it as MP4 again.');
  const children = boxes(moov.start, moov.end);
  const mvhd = children.find((b) => b.type === 'mvhd');
  if (!mvhd) throw Error('This video has no readable duration.');
  const v1 = bytes[mvhd.start] === 1;
  if (mvhd.end - mvhd.start < (v1 ? 32 : 20))
    throw Error('Invalid MP4 duration.');
  const scale = view.getUint32(mvhd.start + (v1 ? 20 : 12));
  const ticks = v1
    ? Number(view.getBigUint64(mvhd.start + 24))
    : view.getUint32(mvhd.start + 16);
  const duration = ticks / scale;
  let width = 0,
    height = 0,
    h264 = false,
    audioOkay = true;
  for (const track of children.filter((b) => b.type === 'trak')) {
    const parts = boxes(track.start, track.end);
    const tkhd = parts.find((b) => b.type === 'tkhd');
    const mdia = parts.find((b) => b.type === 'mdia');
    if (!mdia || !tkhd) continue;
    const media = boxes(mdia.start, mdia.end);
    const handler = media.find((b) => b.type === 'hdlr');
    const minf = media.find((b) => b.type === 'minf');
    if (!handler || handler.start + 12 > handler.end || !minf) continue;
    const type = text(handler.start + 8, 4);
    const stbl = boxes(minf.start, minf.end).find((b) => b.type === 'stbl');
    const stsd =
      stbl && boxes(stbl.start, stbl.end).find((b) => b.type === 'stsd');
    const codecs =
      stsd && stsd.start + 8 < stsd.end
        ? boxes(stsd.start + 8, stsd.end).map((b) => b.type)
        : [];
    if (type === 'soun' && !codecs.every((c) => c === 'mp4a'))
      audioOkay = false;
    if (type !== 'vide') continue;
    if (width) throw Error('Use an MP4 with one video track.');
    const headerV1 = bytes[tkhd.start] === 1,
      minLength = headerV1 ? 96 : 84;
    if (tkhd.end - tkhd.start < minLength)
      throw Error('Invalid MP4 dimensions.');
    width = Math.round(view.getUint32(tkhd.start + minLength - 8) / 65536);
    height = Math.round(view.getUint32(tkhd.start + minLength - 4) / 65536);
    const matrix = tkhd.start + (headerV1 ? 52 : 40);
    if (Math.abs(view.getInt32(matrix + 4)) === 65536)
      [width, height] = [height, width];
    h264 =
      codecs.length > 0 && codecs.every((c) => c === 'avc1' || c === 'avc3');
  }
  if (!h264 || !audioOkay)
    throw Error(
      'Export an MP4 with H.264 video and AAC audio for social publishing.',
    );
  if (
    !width ||
    !height ||
    width > 8192 ||
    height > 8192 ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > 14400
  )
    throw Error('This video has unsupported dimensions or duration.');
  return {
    kind: 'video' as const,
    contentType: 'video/mp4' as const,
    width,
    height,
    duration,
  };
}

export function parseByteRange(value: string | null, size: number) {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) throw Error('Invalid range');
  const start = match[1]
    ? Number(match[1])
    : Math.max(0, size - Number(match[2]));
  const end =
    match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= size ||
    end < start
  )
    throw Error('Invalid range');
  return { offset: start, length: end - start + 1 };
}
