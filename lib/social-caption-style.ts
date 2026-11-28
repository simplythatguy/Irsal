export function emojiCount(text: string) {
  return [
    ...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(text),
  ].filter(({ segment }) =>
    /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(segment),
  ).length;
}

export function plainCaption(text: string) {
  return [
    ...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(text),
  ]
    .filter(
      ({ segment }) =>
        !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(
          segment,
        ),
    )
    .map(({ segment }) => segment)
    .join('')
    .replace(/[\u2014\u2015\u2e3a\u2e3b]/g, ',')
    .replace(/(?:^|\s)--(?:\s|$)/g, '. ')
    .trim();
}

export function captionStyleIssues(text: string) {
  const issues: string[] = [];
  if (/[\u2014\u2015\u2e3a\u2e3b]|(?:^|\s)--(?:\s|$)/.test(text))
    issues.push('Replace the em dash with a period, comma or new sentence.');
  if (emojiCount(text) > 1) issues.push('Use at most one helpful emoji.');
  if (/#(?:fyp|viral|trending|foryoupage)\b/i.test(text))
    issues.push('Remove generic viral hashtags.');
  if (
    Array.from(text).some((c) =>
      [0, 11, 12, 0x202e, 0x202d].includes(c.codePointAt(0)!),
    )
  )
    issues.push('Remove unsupported control characters.');
  return issues;
}
