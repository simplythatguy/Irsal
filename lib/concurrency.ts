/** A rolling worker pool: a free slot does not wait for the slowest sibling. */
export async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1)
    throw new Error('Concurrency must be a positive integer.');
  const results: R[] = [];
  let next = 0;
  let failed = false;
  const jobs = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length && !failed) {
        const index = next++;
        try {
          results[index] = await task(items[index], index);
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    },
  );
  // Complete every in-flight operation before the request lifetime ends.
  const settled = await Promise.allSettled(jobs);
  const error = settled.find((result) => result.status === 'rejected');
  if (error?.status === 'rejected') throw error.reason;
  return results;
}
