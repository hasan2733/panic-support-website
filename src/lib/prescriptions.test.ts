import { beforeEach, describe, expect, it } from 'vitest';
import { __resetActiveDataScopeForTests, activateDataScope } from './dataStores';
import {
  buildRoutineNoteFromMedicine,
  cautionGenericMatch,
  clearPrescriptionVault,
  deletePrescriptionRecord,
  isAsNeededCautionMedicine,
  readPrescriptionVault,
  savePatientProfile,
  savePrescriptionRecord,
  setPrescriptionStatus,
} from './prescriptions';

describe('prescriptions vault & PRN caution helpers', () => {
  beforeEach(async () => {
    __resetActiveDataScopeForTests();
    await clearPrescriptionVault(null);
    await clearPrescriptionVault('user-1');
  });

  it('flags commonly habit-forming as-needed sedatives in EN/Banglish/BN without flagging regular medicines', () => {
    expect(isAsNeededCautionMedicine('Rivotril 0.5 mg')).toBe(true);
    expect(isAsNeededCautionMedicine('revotril')).toBe(true);
    expect(isAsNeededCautionMedicine('Lonazep MD')).toBe(true);
    expect(isAsNeededCautionMedicine('clonazepam')).toBe(true);
    expect(isAsNeededCautionMedicine('cloroepan')).toBe(true);
    expect(isAsNeededCautionMedicine('রাইভোট্রিল ০.৫')).toBe(true);
    expect(isAsNeededCautionMedicine('লোনাজেপ')).toBe(true);
    expect(isAsNeededCautionMedicine('ক্লোনাজেপাম')).toBe(true);
    expect(isAsNeededCautionMedicine('Sertraline 50 mg')).toBe(false);
    expect(isAsNeededCautionMedicine('Vitamin D3')).toBe(false);
    // Any unfamiliar brand name whose generic is clonazepam must still trigger caution.
    expect(isAsNeededCautionMedicine('AnyLocalBrand 0.5', 'clonazepam')).toBe(
      true,
    );
    expect(cautionGenericMatch('AnyLocalBrand 0.5', 'clonazepam')).toBe(
      'clonazepam',
    );
    expect(cautionGenericMatch('NightTab', 'zolpidem')).toBe('sedative');
    expect(cautionGenericMatch('Sertraline', 'sertraline')).toBeNull();
  });

  it('archives previous active prescription on new doctor visit, supports restore & remove', async () => {
    const first = await savePrescriptionRecord({
      doctorName: 'Dr. Old',
      specialty: 'Medicine',
      hospital: 'City Clinic',
      visitDate: '2026-10-01',
      nextVisitDate: '',
      notes: '',
      status: 'active',
      medicines: [
        {
          id: 'm1',
          name: 'Sertraline',
          doseText: '50 mg',
          times: ['09:00'],
          food: 'after',
          durationLabel: '30 days',
          endDate: '',
          note: '',
        },
      ],
    });
    expect(first.prescriptions).toHaveLength(1);
    const oldId = first.prescriptions[0].id;

    const second = await savePrescriptionRecord({
      doctorName: 'Dr. New',
      specialty: 'Psychiatry',
      hospital: 'Central Hospital',
      visitDate: '2027-01-01',
      nextVisitDate: '2027-02-01',
      notes: 'Follow up in 4 weeks',
      status: 'active',
      archivePrevious: true,
      medicines: [
        {
          id: 'm2',
          name: 'Lonazep MD',
          doseText: '0.25 mg',
          times: ['08:00'],
          food: 'after',
          durationLabel: 'PRN',
          endDate: '',
          note: '',
          asNeeded: true,
          limitNote: 'Only if severe attack, max per doctor sheet',
        },
      ],
    });
    expect(second.prescriptions).toHaveLength(2);
    expect(second.prescriptions.find((p) => p.id === oldId)?.status).toBe(
      'archived',
    );
    expect(
      second.prescriptions.find((p) => p.doctorName === 'Dr. New')?.status,
    ).toBe('active');

    const reactivated = await setPrescriptionStatus(oldId, 'active');
    expect(reactivated.prescriptions.find((p) => p.id === oldId)?.status).toBe(
      'active',
    );

    const deleted = await deletePrescriptionRecord(oldId);
    expect(deleted.prescriptions).toHaveLength(1);
    expect(deleted.prescriptions[0].doctorName).toBe('Dr. New');
  });

  it('keeps guest and signed-in vaults strictly separate and clears on wipe', async () => {
    await savePatientProfile(
      {
        fullName: 'Guest Name',
        ageText: '25',
        bloodGroup: 'O+',
        allergies: 'None',
        emergencyNote: '',
      },
      null,
    );
    activateDataScope('user-1');
    expect((await readPrescriptionVault()).profile.fullName).toBe('');
    await savePatientProfile({
      fullName: 'Signed In',
      ageText: '28',
      bloodGroup: 'B+',
      allergies: 'Penicillin',
      emergencyNote: '',
    });
    await clearPrescriptionVault('user-1');
    expect((await readPrescriptionVault('user-1')).profile.fullName).toBe('');
    expect((await readPrescriptionVault(null)).profile.fullName).toBe(
      'Guest Name',
    );
  });

  it('preserves user-entered dose and doctor limit wording verbatim in routine notes', () => {
    const note = buildRoutineNoteFromMedicine(
      {
        id: 'm',
        name: 'Rivotril',
        doseText: '0.5 mg',
        times: [],
        food: '',
        durationLabel: 'Short course',
        endDate: '',
        note: 'Evening only if needed',
        asNeeded: true,
        limitNote: 'Max per doctor note',
      },
      'Dr. A',
    );
    expect(note).toContain('As prescribed: 0.5 mg');
    expect(note).toContain('As-needed (follow doctor limit)');
    expect(note).toContain('Doctor note: Max per doctor note');
    expect(note).toContain('Dr: Dr. A');
  });
});
