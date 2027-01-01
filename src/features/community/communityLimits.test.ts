import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUTO_HIDE_REPORT_THRESHOLD,
  COMMENT_COOLDOWN_MS,
  POST_COOLDOWN_MS,
  REPORT_COOLDOWN_MS,
} from './communityLimits';

const FIRESTORE_RULES = readFileSync(
  resolve(process.cwd(), 'firestore.rules'),
  'utf8',
);

function expectRuleNumber(name: string, value: number, pattern: RegExp) {
  const match = FIRESTORE_RULES.match(pattern);
  expect(match, `${name} is missing from firestore.rules`).not.toBeNull();
  expect(
    Number(match?.[1]),
    `${name} differs between communityLimits.ts and firestore.rules`,
  ).toBe(value);
}

describe('community limit parity (#825)', () => {
  it('keeps client cooldowns aligned with Firestore enforcement', () => {
    expectRuleNumber(
      'POST_COOLDOWN_MS',
      POST_COOLDOWN_MS,
      /request\.time\.toMillis\(\)\s*-\s*get\(path\)\.data\.lastPostAt\s*>=\s*(\d+)/,
    );
    expectRuleNumber(
      'COMMENT_COOLDOWN_MS',
      COMMENT_COOLDOWN_MS,
      /request\.time\.toMillis\(\)\s*-\s*get\(path\)\.data\.lastCommentAt\s*>=\s*(\d+)/,
    );
    expectRuleNumber(
      'REPORT_COOLDOWN_MS',
      REPORT_COOLDOWN_MS,
      /request\.time\.toMillis\(\)\s*-\s*get\(path\)\.data\.lastReportAt\s*>=\s*(\d+)/,
    );
  });

  it('keeps the default auto-hide threshold aligned with the rules', () => {
    expectRuleNumber(
      'AUTO_HIDE_REPORT_THRESHOLD',
      AUTO_HIDE_REPORT_THRESHOLD,
      /function autoHideThreshold\(\)\s*\{\s*return communityConfig\(\)\.get\('autoHideThreshold',\s*(\d+)\)/,
    );
  });
});
