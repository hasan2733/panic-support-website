import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildRoleProfile,
  clearPendingRoleIntent,
  defaultPatientProfile,
  homeHashForRole,
  isPendingVerification,
  isProfessionalRole,
  isVerifiedProfessional,
  parseRoleProfile,
  readPendingRoleIntent,
  roleFromHash,
  sanitizeEditableFields,
  verificationStatusForNewRole,
  writePendingRoleIntent,
} from './roleProfile';

describe('roleProfile creation rules', () => {
  it('self-selected professionals start pending, never verified', () => {
    for (const role of ['doctor', 'psychologist'] as const) {
      const profile = buildRoleProfile(
        'uid-1',
        {
          role,
          displayName: 'Dr A',
          specialty: 'Psychiatry',
          qualification: 'MBBS',
        },
        1000,
      );
      expect(profile.verificationStatus).toBe('pending');
      expect(profile.createdAt).toBe(1000);
      expect(profile.updatedAt).toBe(1000);
      expect(isPendingVerification(profile)).toBe(true);
      expect(isVerifiedProfessional(profile)).toBe(false);
    }
    expect(verificationStatusForNewRole('patient')).toBe('not_required');
  });

  it('patient profile drops professional claims', () => {
    const profile = buildRoleProfile('uid-1', {
      role: 'patient',
      displayName: ' A ',
      specialty: 'Psychiatry',
      qualification: 'MBBS',
    });
    expect(profile).toMatchObject({
      role: 'patient',
      verificationStatus: 'not_required',
      displayName: 'A',
      specialty: '',
      qualification: '',
    });
  });

  it('existing/no-document default is patient', () => {
    expect(defaultPatientProfile('uid-9', 'Old User')).toMatchObject({
      uid: 'uid-9',
      role: 'patient',
      verificationStatus: 'not_required',
      displayName: 'Old User',
    });
  });

  it('unknown role in a choice falls back to patient', () => {
    const profile = buildRoleProfile('uid-1', {
      // @ts-expect-error deliberately invalid role
      role: 'admin',
    });
    expect(profile.role).toBe('patient');
    expect(isProfessionalRole(profile.role)).toBe(false);
  });
});

describe('parseRoleProfile', () => {
  const stored = {
    uid: 'uid-1',
    role: 'doctor',
    verificationStatus: 'verified',
    displayName: 'Dr A',
    specialty: 'Psychiatry',
    qualification: 'MBBS, FCPS',
    createdAt: 1000,
    updatedAt: 2000,
    verifiedBy: 'owner',
    verifiedAt: 3000,
  };

  it('parses a stored verified professional with audit fields', () => {
    expect(parseRoleProfile(stored, 'uid-1')).toEqual(stored);
  });

  it('rejects non-objects, uid mismatch and unknown roles', () => {
    expect(parseRoleProfile(null, 'uid-1')).toBeNull();
    expect(parseRoleProfile('doctor', 'uid-1')).toBeNull();
    expect(parseRoleProfile(stored, 'uid-2')).toBeNull();
    expect(parseRoleProfile({ ...stored, role: 'admin' }, 'uid-1')).toBeNull();
  });

  it('unknown status downgrades to pending, never verified', () => {
    const parsed = parseRoleProfile(
      { ...stored, verificationStatus: 'approved-ish' },
      'uid-1',
    );
    expect(parsed?.verificationStatus).toBe('pending');
    expect(parsed?.verifiedBy).toBeUndefined();
  });

  it('normalises contradictory statuses to the safe side', () => {
    expect(
      parseRoleProfile(
        { ...stored, role: 'patient', verificationStatus: 'verified' },
        'uid-1',
      )?.verificationStatus,
    ).toBe('not_required');
    expect(
      parseRoleProfile(
        { ...stored, verificationStatus: 'not_required' },
        'uid-1',
      )?.verificationStatus,
    ).toBe('pending');
  });

  it('keeps rejection note only for rejected profiles', () => {
    const rejected = parseRoleProfile(
      { ...stored, verificationStatus: 'rejected', rejectionNote: 'No proof' },
      'uid-1',
    );
    expect(rejected?.rejectionNote).toBe('No proof');
    const pending = parseRoleProfile(
      { ...stored, verificationStatus: 'pending', rejectionNote: 'stale' },
      'uid-1',
    );
    expect(pending?.rejectionNote).toBeUndefined();
  });

  it('accepts Firestore Timestamp-like createdAt/updatedAt', () => {
    const parsed = parseRoleProfile(
      {
        ...stored,
        createdAt: { seconds: 10, nanoseconds: 500_000_000 },
        updatedAt: { toMillis: () => 20_000 },
      },
      'uid-1',
    );
    expect(parsed?.createdAt).toBe(10_500);
    expect(parsed?.updatedAt).toBe(20_000);
  });
});

describe('home route per role', () => {
  it('patients use the plain root, professionals their hash home', () => {
    expect(homeHashForRole('patient')).toBe('');
    expect(homeHashForRole('doctor')).toBe('#/doctor');
    expect(homeHashForRole('psychologist')).toBe('#/psychologist');
  });

  it('parses role deep links and ignores other hashes', () => {
    expect(roleFromHash('#/patient')).toBe('patient');
    expect(roleFromHash('#/doctor')).toBe('doctor');
    expect(roleFromHash('#/psychologist/')).toBe('psychologist');
    expect(roleFromHash('#/about')).toBeNull();
    expect(roleFromHash('#panic')).toBeNull();
    expect(roleFromHash('')).toBeNull();
  });
});

describe('pending OAuth role intent', () => {
  beforeEach(() => sessionStorage.clear());

  it('round-trips a professional choice through sessionStorage', () => {
    writePendingRoleIntent({
      role: 'psychologist',
      specialty: 'Clinical psychology',
      qualification: 'MSc',
    });
    expect(readPendingRoleIntent()).toEqual({
      role: 'psychologist',
      displayName: '',
      specialty: 'Clinical psychology',
      qualification: 'MSc',
    });
    clearPendingRoleIntent();
    expect(readPendingRoleIntent()).toBeNull();
  });

  it('ignores corrupt or unknown-role intent', () => {
    sessionStorage.setItem('psw_pending_role_signup', '{nope');
    expect(readPendingRoleIntent()).toBeNull();
    sessionStorage.setItem(
      'psw_pending_role_signup',
      JSON.stringify({ role: 'admin' }),
    );
    expect(readPendingRoleIntent()).toBeNull();
  });
});

describe('sanitizeEditableFields', () => {
  it('only returns provided editable fields, trimmed', () => {
    expect(sanitizeEditableFields({ specialty: ' Psychiatry ' })).toEqual({
      specialty: 'Psychiatry',
    });
    expect(
      sanitizeEditableFields({
        displayName: ' Dr A ',
        qualification: ' MBBS ',
        // @ts-expect-error role/status are not editable fields
        role: 'doctor',
        verificationStatus: 'verified',
      }),
    ).toEqual({ displayName: 'Dr A', qualification: 'MBBS' });
  });
});
