/**
 * A loaded image can be drawn to canvas synchronously. Image.decode() may stay
 * pending in a background Electron preview even after load/naturalWidth succeed.
 * Waiting on load also gives callers a bounded failure instead of a stuck job.
 */
export function loadBrowserImage(src: string, timeoutMs = 20000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => finish(new Error('The image could not finish loading. Retry the preview or export.')), timeoutMs);
    const finish = (error?: Error) => {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      if (error) reject(error);
      else if (!image.naturalWidth || !image.naturalHeight) reject(new Error('The image has no usable dimensions.'));
      else resolve(image);
    };
    image.onload = () => finish();
    image.onerror = () => finish(new Error('A poster image could not be loaded.'));
    image.src = src;
    if (image.complete && image.naturalWidth) finish();
  });
}
