import { describe, expect, it } from 'vitest';
import {
  MAX_SYNCED_ATTACHMENT_CHARS,
  fromCloudRecord,
  mergePrescriptionStates,
  toCloudRecord,
} from './prescriptionSync';
import {
  EMPTY_PATIENT_PROFILE,
  type PrescriptionRecord,
} from './prescriptions';

const record = (patch: Partial<PrescriptionRecord> = {}): PrescriptionRecord => ({
  id: 'rx_1',
  doctorName: 'Dr Example',
  specialty: '',
  hospital: '',
  visitDate: '2027-01-01',
  nextVisitDate: '',
  notes: '',
  status: 'active',
  medicines: [],
  createdAt: 1,
  updatedAt: 10,
  ...patch,
});

describe('prescription cloud sync mapping', () => {
  it('syncs a small attachment inline', () => {
    const cloud = toCloudRecord(
      record({
        attachment: {
          name: 'rx.jpg',
          mimeType: 'image/jpeg',
          size: 10,
          dataUrl: 'data:image/jpeg;base64,abc',
        },
      }),
    );
    expect(cloud.attachment?.dataUrl).toContain('base64');
    expect(cloud.attachmentLocalOnly).toBe(false);
  });

  it('keeps an oversized attachment device-only and says so', () => {
    const cloud = toCloudRecord(
      record({
        attachment: {
          name: 'rx.pdf',
          mimeType: 'application/pdf',
          size: 5_000_000,
          dataUrl: 'x'.repeat(MAX_SYNCED_ATTACHMENT_CHARS + 1),
        },
      }),
    );
    expect(cloud.attachment).toBeUndefined();
    expect(cloud.attachmentLocalOnly).toBe(true);
  });

  it('merge: newer wins, local-only attachment survives a cloud win', () => {
    const local = {
      profile: { ...EMPTY_PATIENT_PROFILE, fullName: 'Local', updatedAt: 5 },
      prescriptions: [
        record({
          updatedAt: 10,
          attachment: {
            name: 'rx.jpg',
            mimeType: 'image/jpeg',
            size: 10,
            dataUrl: 'data:image/jpeg;base64,abc',
          },
        }),
      ],
    };
    const cloudRecord = fromCloudRecord({
      ...toCloudRecord(record({ updatedAt: 20, doctorName: 'Dr Cloud' })),
    });
    expect(cloudRecord).not.toBeNull();
    const merged = mergePrescriptionStates(local, [cloudRecord!], {
      ...EMPTY_PATIENT_PROFILE,
      fullName: 'Cloud',
      updatedAt: 9,
    });
    expect(merged.prescriptions[0].doctorName).toBe('Dr Cloud');
    expect(merged.prescriptions[0].attachment?.name).toBe('rx.jpg');
    expect(merged.profile.fullName).toBe('Cloud');
  });
});
