const PASTED_IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function withClipboardName(file: File, type = file.type) {
  if (file.name.trim()) return file;
  const extension = PASTED_IMAGE_EXTENSIONS[type.toLowerCase()] ?? 'image';
  return new File([file], `pasted-image.${extension}`, {
    type: file.type || type,
    lastModified: file.lastModified,
  });
}

/** Return an actual clipboard image while leaving ordinary text paste alone. */
export function clipboardImageFile(
  clipboard: Pick<DataTransfer, 'files' | 'items'>,
) {
  for (const file of Array.from(clipboard.files))
    if (file.type.toLowerCase().startsWith('image/'))
      return withClipboardName(file);

  for (const item of Array.from(clipboard.items)) {
    if (item.kind !== 'file' || !item.type.toLowerCase().startsWith('image/'))
      continue;
    const file = item.getAsFile();
    if (file) return withClipboardName(file, item.type);
  }
}
