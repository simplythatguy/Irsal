/** "4 tasks": a count joined to its noun by a non-breaking space, so a line never splits them. */
export function countLabel(count: number, one: string, many = one + 's') {
  return `${count} ${count === 1 ? one : many}`;
}
