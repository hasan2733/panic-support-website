import { describe, expect, it } from 'vitest';
import {
  buildApproveRoleVerificationPayload,
  buildRejectRoleVerificationPayload,
  decidedRoleProfiles,
  doctorBadgePrefillFor,
  isPendingVerification,
  parseRoleProfile,
  pendingVerificationQueue,
  roleTimestampToMillis,
  type RoleProfile,
} from './roleVerification';

function profile(over: Partial<RoleProfile> = {}): RoleProfile {
  return {
    uid: 'u1',
    role: 'doctor',
    verificationStatus: 'pending',
    displayName: 'Dr A',
    specialty: 'Psychiatry',
    qualification: 'MBBS',
    createdAt: 1000,
    updatedAt: 1000,
    ...over,
  };
}

describe('parseRoleProfile', () => {
  it('parses a contract document, doc id wins as uid', () => {
    expect(
      parseRoleProfile('uid-9', {
        uid: 'other',
        role: 'psychologist',
        verificationStatus: 'pending',
        displayName: 'P',
        specialty: 'CBT',
        qualification: 'MPhil',
        createdAt: 123,
        updatedAt: 456,
      }),
    ).toEqual({
      uid: 'uid-9',
      role: 'psychologist',
      verificationStatus: 'pending',
      displayName: 'P',
      specialty: 'CBT',
      qualification: 'MPhil',
      createdAt: 123,
      updatedAt: 456,
    });
  });

  it('rejects malformed role/status and missing docs', () => {
    expect(parseRoleProfile('u', null)).toBeNull();
    expect(
      parseRoleProfile('u', { role: 'admin', verificationStatus: 'pending' }),
    ).toBeNull();
    expect(
      parseRoleProfile('u', { role: 'doctor', verificationStatus: 'maybe' }),
    ).toBeNull();
    expect(
      parseRoleProfile('', { role: 'doctor', verificationStatus: 'pending' }),
    ).toBeNull();
  });

  it('defaults optional strings and keeps decision fields', () => {
    const parsed = parseRoleProfile('u', {
      role: 'doctor',
      verificationStatus: 'rejected',
      verifiedBy: 'admin-1',
      verifiedAt: 999,
      rejectionNote: 'no licence',
    });
    expect(parsed).toMatchObject({
      displayName: '',
      specialty: '',
      qualification: '',
      verifiedBy: 'admin-1',
      verifiedAt: 999,
      rejectionNote: 'no licence',
    });
  });
});

describe('roleTimestampToMillis', () => {
  it('handles millis, ISO strings and Timestamp-like values', () => {
    expect(roleTimestampToMillis(42)).toBe(42);
    expect(roleTimestampToMillis('2027-01-01T00:00:00.000Z')).toBe(
      Date.parse('2027-01-01T00:00:00.000Z'),
    );
    expect(roleTimestampToMillis({ toMillis: () => 77 })).toBe(77);
    expect(roleTimestampToMillis({ seconds: 2, nanoseconds: 5_000_000 })).toBe(
      2005,
    );
    expect(roleTimestampToMillis(undefined)).toBe(0);
    expect(roleTimestampToMillis('not a date')).toBe(0);
  });
});

describe('queue filtering', () => {
  const all = [
    profile({ uid: 'doc-new', createdAt: 3000 }),
    profile({ uid: 'psy-old', role: 'psychologist', createdAt: 1000 }),
    profile({
      uid: 'patient',
      role: 'patient',
      verificationStatus: 'not_required',
    }),
    profile({ uid: 'patient-pending', role: 'patient' }),
    profile({
      uid: 'doc-verified',
      verificationStatus: 'verified',
      verifiedAt: 5000,
      updatedAt: 5000,
    }),
    profile({
      uid: 'psy-rejected',
      role: 'psychologist',
      verificationStatus: 'rejected',
      updatedAt: 4000,
    }),
  ];

  it('pending queue is doctor+psychologist pending only, oldest first', () => {
    expect(pendingVerificationQueue(all).map((p) => p.uid)).toEqual([
      'psy-old',
      'doc-new',
    ]);
    expect(isPendingVerification(profile({ role: 'patient' }))).toBe(false);
  });

  it('decided list is verified/rejected only, newest first, capped', () => {
    expect(decidedRoleProfiles(all).map((p) => p.uid)).toEqual([
      'doc-verified',
      'psy-rejected',
    ]);
    expect(decidedRoleProfiles(all, 1)).toHaveLength(1);
  });
});

describe('decision payloads', () => {
  it('approve sets verified + admin + time and clears rejection note', () => {
    expect(buildApproveRoleVerificationPayload(' admin-1 ', 12345)).toEqual({
      verificationStatus: 'verified',
      verifiedBy: 'admin-1',
      verifiedAt: 12345,
      updatedAt: 12345,
      rejectionNote: '',
    });
    expect(() => buildApproveRoleVerificationPayload('  ')).toThrow(
      'admin-uid-required',
    );
  });

  it('reject requires a note and trims it', () => {
    expect(
      buildRejectRoleVerificationPayload('admin-1', '  no licence ', 99),
    ).toEqual({
      verificationStatus: 'rejected',
      verifiedBy: 'admin-1',
      verifiedAt: 99,
      updatedAt: 99,
      rejectionNote: 'no licence',
    });
    expect(() => buildRejectRoleVerificationPayload('admin-1', '   ')).toThrow(
      'rejection-note-required',
    );
  });
});

describe('doctorBadgePrefillFor', () => {
  it('prefills uid/name/specialty for doctors only', () => {
    expect(doctorBadgePrefillFor(profile())).toEqual({
      uid: 'u1',
      displayName: 'Dr A',
      specialty: 'Psychiatry',
    });
    expect(doctorBadgePrefillFor(profile({ role: 'psychologist' }))).toBeNull();
    expect(doctorBadgePrefillFor(profile({ role: 'patient' }))).toBeNull();
  });
});
