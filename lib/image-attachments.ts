export const IMAGE_ATTACHMENT_ACCEPT = 'image/png,image/jpeg,image/webp';
export const MAX_IMAGE_ATTACHMENTS = 8;
export const MAX_IMAGE_ATTACHMENT_BYTES = 10_000_000;
export const IMAGE_ATTACHMENT_ERROR =
  'Only PNG, JPEG, and WebP images can be attached.';

export type ImageAttachment = { url: string; name: string };

const imageTypes = new Set(IMAGE_ATTACHMENT_ACCEPT.split(','));

export function isImageAttachmentFile(file: Pick<File, 'name' | 'type'>) {
  const type = file.type.toLowerCase();
  return (
    imageTypes.has(type) ||
    ((!type || type === 'application/octet-stream') &&
      /\.(png|jpe?g|webp)$/i.test(file.name))
  );
}

/** Drag data is protected before release; unknown types are checked on drop. */
export function imageFileDrag(transfer: Pick<DataTransfer, 'types' | 'items'>) {
  if (!Array.from(transfer.types).includes('Files')) return false;
  const items = Array.from(transfer.items).filter(
    (item) => item.kind === 'file',
  );
  return (
    !items.length ||
    items.every(
      (item) =>
        !item.type ||
        item.type === 'application/octet-stream' ||
        imageTypes.has(item.type.toLowerCase()),
    )
  );
}

export function imageAttachmentBatchError(files: File[], count: number) {
  if (!files.length || files.some((file) => !isImageAttachmentFile(file)))
    return IMAGE_ATTACHMENT_ERROR;
  if (
    files.some((file) => !file.size || file.size > MAX_IMAGE_ATTACHMENT_BYTES)
  )
    return 'Choose images smaller than 10 MB.';
  if (count + files.length > MAX_IMAGE_ATTACHMENTS)
    return 'You can attach up to 8 images. Remove an image or choose fewer files.';
}

/** Check bytes too: a renamed document must never become an image attachment. */
export function imageAttachmentType(bytes: Uint8Array) {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte))
    return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return 'image/jpeg';
  if (
    new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' &&
    new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP'
  )
    return 'image/webp';
  return null;
}
