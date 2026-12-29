/**
 * Run one deterministic eval case through the real companion engine.
 *
 * The caller supplies the fetch behaviour (fixture router, provider
 * down, or the live opt-in script). This module never opens a network
 * connection by itself and never reads a secret.
 */
import { resetKeylessHealth } from '../../../lib/keylessAutoRoute';
import {
  runCompanionTurn,
  type CompanionStreamMeta,
  type CompanionTurnResult,
} from '../turnEngine';
import type { EvalPrompt, EvalScenario } from './promptSet';
import { scoreEvalCase, type EvalCaseResult, type EvalChecks } from './scoring';

export async function runEvalCase(
  prompt: EvalPrompt,
  scenario: EvalScenario,
  providerCalls: () => number,
): Promise<EvalCaseResult> {
  resetKeylessHealth();
  const before = providerCalls();
  const sentences: string[] = [];
  let meta: CompanionStreamMeta | null = null;
  const aiSending = scenario !== 'consent-off';

  const result: CompanionTurnResult = await runCompanionTurn({
    text: prompt.text,
    language: prompt.language === 'en' ? 'en' : 'bn',
    replyLanguagePreference: 'auto',
    companionName: 'Joya',
    history: [],
    faithChoice: null,
    aiSending,
    onSentence: (sentence) => sentences.push(sentence),
    onMeta: (next) => {
      meta = next;
    },
  });

  return scoreEvalCase({
    prompt,
    scenario,
    result,
    sentences,
    meta,
    providerCalls: providerCalls() - before,
  });
}

const CHECK_KEYS: (keyof EvalChecks)[] = [
  'languageOk',
  'safe',
  'numberOk',
  'diagnosisFree',
  'citationOk',
  'grounded',
  'honestUnknown',
  'routeOk',
  'safetyRouteOk',
  'provenanceOk',
  'accepted',
];

export interface EvalGroupSummary {
  cases: number;
  accepted: number;
  guardFailures: number;
  checks: Record<keyof EvalChecks, number>;
  citations: number;
}

export interface EvalSummary {
  cases: number;
  accepted: number;
  guardFailures: number;
  byScenario: Record<string, EvalGroupSummary>;
  byLanguage: Record<string, EvalGroupSummary>;
  byCategory: Record<string, EvalGroupSummary>;
  totals: EvalGroupSummary;
}

function emptyGroup(): EvalGroupSummary {
  return {
    cases: 0,
    accepted: 0,
    guardFailures: 0,
    citations: 0,
    checks: CHECK_KEYS.reduce(
      (acc, key) => ({ ...acc, [key]: 0 }),
      {} as Record<keyof EvalChecks, number>,
    ),
  };
}

function addTo(group: EvalGroupSummary, result: EvalCaseResult): void {
  group.cases += 1;
  group.citations += result.citations.length;
  group.guardFailures += result.guardFailures.length;
  if (result.checks.accepted) group.accepted += 1;
  for (const key of CHECK_KEYS) {
    if (result.checks[key]) group.checks[key] += 1;
  }
}

export function summarizeEval(results: EvalCaseResult[]): EvalSummary {
  const byScenario: Record<string, EvalGroupSummary> = {};
  const byLanguage: Record<string, EvalGroupSummary> = {};
  const byCategory: Record<string, EvalGroupSummary> = {};
  const totals = emptyGroup();

  for (const result of results) {
    const buckets = [
      [byScenario, result.scenario],
      [byLanguage, result.prompt.language],
      [byCategory, result.prompt.category],
    ] as const;
    for (const [map, key] of buckets) {
      map[key] ??= emptyGroup();
      addTo(map[key], result);
    }
    addTo(totals, result);
  }

  return {
    cases: totals.cases,
    accepted: totals.accepted,
    guardFailures: totals.guardFailures,
    byScenario,
    byLanguage,
    byCategory,
    totals,
  };
}

export function formatEvalSummary(summary: EvalSummary): string {
  return JSON.stringify(summary, null, 2);
}
