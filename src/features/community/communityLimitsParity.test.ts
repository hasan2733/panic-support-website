// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUTO_HIDE_REPORT_THRESHOLD,
  COMMENT_COOLDOWN_MS,
  POST_COOLDOWN_MS,
  REPORT_COOLDOWN_MS,
} from './communityLimits';

const rules = readFileSync(resolve('firestore.rules'), 'utf8');

function expectCooldown(name: string, expected: number) {
  const match = rules.match(
    new RegExp(
      `request\\.time\\.toMillis\\(\\) - get\\(path\\)\\.data\\.${name}At >= (\\d+)`,
    ),
  );
  expect(
    match,
    `${name} cooldown drifted between src/features/community/communityLimits.ts and firestore.rules`,
  ).not.toBeNull();
  expect(Number(match?.[1]), `${name} cooldown must match both files`).toBe(
    expected,
  );
}

describe('community limits parity', () => {
  it('keeps client cooldowns aligned with Firestore rules', () => {
    expectCooldown('lastPost', POST_COOLDOWN_MS);
    expectCooldown('lastComment', COMMENT_COOLDOWN_MS);
    expectCooldown('lastReport', REPORT_COOLDOWN_MS);
  });

  it('keeps the auto-hide report threshold aligned', () => {
    const match = rules.match(
      /autoHideThreshold\(\)\s*\{[\s\S]*?\.get\('autoHideThreshold', (\d+)\)/,
    );
    expect(
      match,
      'auto-hide threshold drifted between src/features/community/communityLimits.ts and firestore.rules',
    ).not.toBeNull();
    expect(
      Number(match?.[1]),
      'auto-hide threshold must match both files',
    ).toBe(AUTO_HIDE_REPORT_THRESHOLD);
  });
});
