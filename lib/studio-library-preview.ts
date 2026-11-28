/** Fixed native media playback only; no model-supplied browser code or URLs. */
export async function playLibraryPreview(url: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const audio = new Audio(url);
  const stop = () => {
    audio.pause();
    audio.removeAttribute('src');
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  };
  const timer = setTimeout(stop, 30_000);
  audio.addEventListener('ended', stop, { once: true });
  audio.addEventListener('error', stop, { once: true });
  signal.addEventListener('abort', stop, { once: true });
  try {
    await audio.play();
    signal.throwIfAborted();
  } catch (cause) {
    stop();
    throw cause;
  }
}
