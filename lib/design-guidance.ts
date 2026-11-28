import knowledge from '../docs/design-knowledge.json' with { type: 'json' };

const stages = {
  direction: [
    'hierarchy_from_message',
    'novelty_with_relevance',
    'image_role_from_brief',
    'copy_from_truth',
    'brand_continuity_and_range',
  ],
  composition: [
    'type_specific_spacing',
    'space_encodes_relationship',
    'palette_in_context',
    'structured_interest',
  ],
  selection: [
    'hierarchy_from_message',
    'structured_interest',
    'calibrated_visual_judgment',
  ],
} as const;
export function designGuidance(stage: keyof typeof stages, brief = '') {
  const ids = new Set<string>(stages[stage]);
  if (/[\u0600-\u06ff]|arabic|bilingual/i.test(brief))
    ids.add('arabic_native_layout');
  return knowledge.rules
    .filter((rule) => ids.has(rule.id))
    .map((rule) => ({
      principle: rule.principle,
      apply: rule.action,
      avoid: rule.avoid,
      exception: rule.exception,
    }));
}

export function directionMemory(
  rows: { id: string; group_id: string | null; direction: string | null }[],
  campaignId?: string | null,
) {
  const read = (row: (typeof rows)[number]) => {
    try {
      const d = JSON.parse(row.direction ?? 'null');
      if (!d) return null;
      return {
        concept: String(d.concept ?? '').slice(0, 500),
        medium: String(d.visualStyle ?? '').slice(0, 350),
        layout: String(d.layout ?? '').slice(0, 400),
        typography: String(d.typography ?? '').slice(0, 300),
        palette: Array.isArray(d.palette) ? d.palette.slice(0, 6) : [],
      };
    } catch {
      return null;
    }
  };
  return {
    series: campaignId
      ? rows
          .filter((row) => row.group_id === campaignId)
          .slice(0, 3)
          .map(read)
          .filter(Boolean)
      : [],
    unrelated: rows
      .filter((row) => !campaignId || row.group_id !== campaignId)
      .slice(0, 6)
      .map(read)
      .filter(Boolean),
  };
}
