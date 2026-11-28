export function revealChoice(button: HTMLButtonElement) {
  const row = button.closest('ul');
  if (!row) return;
  const frame = row.getBoundingClientRect();
  const scale = frame.width / row.clientWidth;
  const inset = 8 * scale;
  const choice = button.getBoundingClientRect();
  if (choice.left < frame.left + inset) {
    row.scrollLeft += (choice.left - frame.left - inset) / scale;
  } else if (choice.right > frame.right - inset) {
    row.scrollLeft += (choice.right - frame.right + inset) / scale;
  }

  const tooltip = button.querySelector<HTMLElement>('[role="tooltip"]');
  if (!tooltip) return;
  tooltip.style.transform = '';
  const label = tooltip.getBoundingClientRect();
  const shift =
    label.left < frame.left + inset
      ? frame.left + inset - label.left
      : label.right > frame.right - inset
        ? frame.right - inset - label.right
        : 0;
  if (shift) tooltip.style.transform = `translateX(${shift / scale}px)`;
}
