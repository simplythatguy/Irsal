export function jevResponse(body, overrides = {}) {
  const answers = Object.fromEntries(
    Object.entries(body.questions).map(([id, question]) => {
      if (question.type === 'noul')
        return [id, { type: 'noul', noul: overrides[id] ?? 0.01 }];
      const keys =
        question.type === 'choice'
          ? Object.keys(question.criteria)
          : question.criteria.map((_, index) => String(index));
      const selected =
        overrides[id] ??
        (keys.includes('none')
          ? 'none'
          : keys.includes('unknown')
            ? 'unknown'
            : keys[0]);
      const probabilities = Object.fromEntries(
        keys.map((key) => [
          key,
          key === selected ? 0.99 : 0.01 / (keys.length - 1),
        ]),
      );
      return [
        id,
        question.type === 'choice'
          ? {
              type: 'choice',
              choice: selected,
              probabilities,
              confidence: 0.98,
            }
          : {
              type: 'score',
              score: Number(selected),
              probabilities,
              confidence: 0.98,
              legend: Object.fromEntries(
                question.criteria.map((criterion, index) => [
                  String(index),
                  criterion,
                ]),
              ),
            },
      ];
    }),
  );
  return { model: body.model, answers, usage: { input_tokens: 123 } };
}
