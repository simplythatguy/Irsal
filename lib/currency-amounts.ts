/** A bounded factual check, not a general-purpose financial/language parser. */
function amounts(text: string) {
  return [
    ...text.matchAll(
      /([$£€])\s*(\d+(?:[,.]\d+)*)(?:\s*(k|m|thousand|million)\b)?/giu,
    ),
  ].map((match) => {
    const raw = match[2];
    const decimal = Math.max(raw.lastIndexOf(','), raw.lastIndexOf('.'));
    const number = Number(
      /^\d{1,3}(?:[,.]\d{3})+$/.test(raw)
        ? raw.replace(/[,.]/g, '')
        : raw.includes(',') && raw.includes('.')
          ? raw.slice(0, decimal).replace(/[,.]/g, '') +
            '.' +
            raw.slice(decimal + 1)
          : raw.replace(',', '.'),
    );
    const multiplier = /^(?:k|thousand)$/i.test(match[3] ?? '')
      ? 1000
      : /^(?:m|million)$/i.test(match[3] ?? '')
        ? 1000000
        : 1;
    return {
      text: match[0],
      key: match[1] + ':' + Math.round(number * multiplier * 100),
    };
  });
}

export function unsupportedCurrencyAmounts(source: string, output: string) {
  const supplied = new Set(amounts(source).map((amount) => amount.key));
  return [
    ...new Set(
      amounts(output)
        .filter((amount) => !supplied.has(amount.key))
        .map((amount) => amount.text),
    ),
  ];
}
