/**
 * Axe baseline comparison (#490).
 *
 * The baseline lists pre-existing serious/critical violations, one
 * entry per (screen, language, theme, rule, target) with an owner
 * note. It is shrink-only:
 *  - a violation not in the baseline fails CI (new regression),
 *  - a baseline entry that no longer occurs fails CI too, so fixed
 *    entries must be removed instead of silently rotting (that is
 *    what makes the baseline shrink rather than grow),
 *  - duplicate baseline entries fail, so the file cannot be padded.
 *
 * Only serious/critical impacts are gated; moderate/minor findings
 * are reported in the artifact but do not fail the build.
 */

export interface AxeNodeLike {
  target: unknown[];
  html?: string;
  failureSummary?: string;
}

export interface AxeViolationLike {
  id: string;
  impact?: string | null;
  help?: string;
  helpUrl?: string;
  nodes: AxeNodeLike[];
}

export interface BaselineEntry {
  screen: string;
  lang: string;
  theme: string;
  rule: string;
  target: string;
  note: string;
}

export interface FlattenedViolation {
  screen: string;
  lang: string;
  theme: string;
  rule: string;
  impact: string;
  target: string;
  help: string;
  helpUrl: string;
  html: string;
}

export const GATED_IMPACTS = new Set(['serious', 'critical']);

export function targetKey(target: unknown[]): string {
  return target
    .map((part) =>
      Array.isArray(part) ? part.join(' ') : String(part),
    )
    .join(' >> ');
}

export function flattenViolations(
  screen: string,
  lang: string,
  theme: string,
  violations: AxeViolationLike[],
): FlattenedViolation[] {
  const out: FlattenedViolation[] = [];
  for (const violation of violations) {
    if (!violation.impact || !GATED_IMPACTS.has(violation.impact)) continue;
    for (const node of violation.nodes) {
      out.push({
        screen,
        lang,
        theme,
        rule: violation.id,
        impact: violation.impact,
        target: targetKey(node.target),
        help: violation.help ?? '',
        helpUrl: violation.helpUrl ?? '',
        html: node.html ?? '',
      });
    }
  }
  return out;
}

const keyOf = (v: {
  screen: string;
  lang: string;
  theme: string;
  rule: string;
  target: string;
}) => [v.screen, v.lang, v.theme, v.rule, v.target].join('|');

export interface BaselineComparison {
  /** Serious/critical violations not covered by the baseline. */
  newViolations: FlattenedViolation[];
  /** Baseline entries that no longer occur (must be removed). */
  staleEntries: BaselineEntry[];
  /** Baseline entries listed more than once. */
  duplicateEntries: BaselineEntry[];
}

export function compareToBaseline(
  found: FlattenedViolation[],
  baseline: BaselineEntry[],
): BaselineComparison {
  const baselineKeys = new Map<string, BaselineEntry>();
  const duplicateEntries: BaselineEntry[] = [];
  for (const entry of baseline) {
    const key = keyOf(entry);
    if (baselineKeys.has(key)) duplicateEntries.push(entry);
    else baselineKeys.set(key, entry);
  }
  const foundKeys = new Set(found.map(keyOf));
  return {
    newViolations: found.filter((v) => !baselineKeys.has(keyOf(v))),
    staleEntries: [...baselineKeys.entries()]
      .filter(([key]) => !foundKeys.has(key))
      .map(([, entry]) => entry),
    duplicateEntries,
  };
}

/** Human-readable report written to the CI artifact. */
export function formatReport(
  found: FlattenedViolation[],
  comparison: BaselineComparison,
): string {
  const lines: string[] = [
    '# Axe accessibility report (#490)',
    '',
    `Serious/critical violations found: ${found.length}`,
    `New (not in baseline): ${comparison.newViolations.length}`,
    `Stale baseline entries (fixed, remove them): ${comparison.staleEntries.length}`,
    `Duplicate baseline entries: ${comparison.duplicateEntries.length}`,
    '',
  ];
  const section = (
    title: string,
    rows: (FlattenedViolation | BaselineEntry)[],
  ) => {
    lines.push(`## ${title}`, '');
    if (rows.length === 0) lines.push('None.', '');
    for (const row of rows) {
      lines.push(
        `- ${row.screen} ${row.lang} ${row.theme} \`${row.rule}\` \`${row.target}\``,
      );
      if ('help' in row && row.help) lines.push(`  ${row.help} ${row.helpUrl}`);
      if ('note' in row && row.note) lines.push(`  Note: ${row.note}`);
    }
    lines.push('');
  };
  section('New violations (fail)', comparison.newViolations);
  section('Stale baseline entries (fail, shrink the baseline)', comparison.staleEntries);
  section('Duplicate baseline entries (fail)', comparison.duplicateEntries);
  section('All serious/critical violations', found);
  return lines.join('\n');
}
