// Balance automatically wrapped display text while retaining its line count.
// Call separately for each explicit newline: authored line breaks stay intact.
export function balanceTitleLines(
  text: string,
  maxWidth: number,
  measure: (text: string) => number,
  greedy: string[],
): string[] {
  const words = text.trim().split(/\s+/);
  const count = greedy.length;
  if (count < 2 || count > 6 || words.length > 35) return greedy;
  const target = measure(words.join(' ')) / count;
  const cache = new Map<string, { cost: number; lines: string[] } | null>();
  function solve(start: number, remaining: number): { cost: number; lines: string[] } | null {
    if (!remaining) return start === words.length ? { cost: 0, lines: [] } : null;
    const key = `${start}:${remaining}`;
    if (cache.has(key)) return cache.get(key)!;
    let best: { cost: number; lines: string[] } | null = null;
    for (let end = start + 1; end <= words.length - remaining + 1; end++) {
      const line = words.slice(start, end).join(' ');
      const width = measure(line);
      if (width > maxWidth) break;
      const rest = solve(end, remaining - 1);
      if (!rest) continue;
      const cost = (width - target) ** 2 + rest.cost;
      if (!best || cost < best.cost) best = { cost, lines: [line, ...rest.lines] };
    }
    cache.set(key, best);
    return best;
  }
  return solve(0, count)?.lines ?? greedy;
}
