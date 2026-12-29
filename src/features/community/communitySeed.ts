/**
 * Fictional prototype sample data for local review only.
 * No real user posts, no real doctors, no real BMDC numbers.
 */
import type { CommunityState } from './communityTypes';

export const DEMO_DOCTOR_ID = 'doc-demo-1';
export const DEMO_MEMBER_ID = 'member-you';

const HOUR = 60 * 60 * 1000;
const BASE_TIME = Date.UTC(2026, 11, 28, 12, 0, 0);

export function createInitialCommunityState(): CommunityState {
  return {
    doctorBadges: {
      [DEMO_DOCTOR_ID]: {
        authorId: DEMO_DOCTOR_ID,
        displayName: 'Dr. Sample Clinician (Demo)',
        specialty: {
          en: 'Psychiatry — sample education profile',
          bn: 'মনোরোগবিদ্যা — নমুনা শিক্ষা প্রোফাইল',
        },
        registryLabel: 'BMDC-DEMO-00000',
        status: 'verified',
        verifiedAt: '2026-12-01',
        expiresAt: '2027-12-01',
        isDemoSample: true,
      },
    },
    posts: [
      {
        id: 'post-seed-1',
        authorId: 'peer-101',
        authorHandle: 'QuietLeaf',
        authorRole: 'member',
        topic: 'coping',
        title: 'Holding something cold helped me settle faster last night',
        body: 'I woke up shaking at 2am and tried splashing cold water on my face, then naming five things in my room. It did not magically fix everything, but it gave me a steady minute to breathe 4-in, 6-out without fighting the feeling.',
        status: 'approved',
        locked: false,
        safetyFlags: [],
        votes: {
          'peer-102': 1,
          'peer-103': 1,
          'peer-104': 1,
          [DEMO_DOCTOR_ID]: 1,
        },
        comments: [
          {
            id: 'cmt-seed-1',
            postId: 'post-seed-1',
            authorId: 'peer-102',
            authorHandle: 'RiverCalm',
            authorRole: 'member',
            parentCommentId: null,
            body: 'Thank you for sharing this honestly. Cold water + naming objects has helped me sit through night waves too.',
            status: 'approved',
            safetyFlags: [],
            votes: { 'peer-101': 1, 'peer-103': 1 },
            createdAt: BASE_TIME - 5 * HOUR,
          },
          {
            id: 'cmt-seed-3',
            postId: 'post-seed-1',
            authorId: 'peer-101',
            authorHandle: 'QuietLeaf',
            authorRole: 'member',
            parentCommentId: 'cmt-seed-1',
            body: 'Glad it resonates — keeping a small cool cloth near the bed made it easier not to panic while reaching for it.',
            status: 'approved',
            safetyFlags: [],
            votes: { 'peer-102': 1 },
            createdAt: BASE_TIME - 4 * HOUR,
          },
          {
            id: 'cmt-seed-2',
            postId: 'post-seed-1',
            authorId: DEMO_DOCTOR_ID,
            authorHandle: 'Dr. Sample Clinician (Demo)',
            authorRole: 'verified_doctor',
            parentCommentId: null,
            body: 'General education note: grounding and paced breathing can help some people feel steadier during intense anxiety. Because physical symptoms vary, any new, severe, or chest-related symptoms should always be evaluated urgently (999 or emergency care). This comment is general info, not personal medical advice.',
            status: 'approved',
            safetyFlags: [],
            votes: { 'peer-101': 1, 'peer-102': 1, 'peer-104': 1 },
            createdAt: BASE_TIME - 3 * HOUR,
          },
        ],
        createdAt: BASE_TIME - 6 * HOUR,
      },
      {
        id: 'post-seed-2',
        authorId: DEMO_DOCTOR_ID,
        authorHandle: 'Dr. Sample Clinician (Demo)',
        authorRole: 'verified_doctor',
        topic: 'question',
        title: 'How the Verified Doctor Badge works here (general info only)',
        body: 'In production, a badge is granted only after offline BMDC registration verification by an admin — never self-selected. Verified replies share general mental-health education and cannot diagnose, prescribe, or replace an in-person consultation.',
        status: 'approved',
        locked: false,
        safetyFlags: [],
        votes: { 'peer-101': 1, 'peer-102': 1, 'peer-103': 1 },
        comments: [],
        createdAt: BASE_TIME - 14 * HOUR,
      },
      {
        id: 'post-seed-3',
        authorId: 'peer-105',
        authorHandle: 'NightOwlBD',
        authorRole: 'member',
        topic: 'question',
        title: 'Should I take 2mg clonazepam every night? (sample held post)',
        body: 'Sample pending item for testing the moderation queue: this mentions a prescription medication and exact dosage, so the safety filter automatically held it before publishing publicly.',
        status: 'pending',
        locked: false,
        safetyFlags: ['medication-dosage'],
        votes: {},
        comments: [],
        createdAt: BASE_TIME - 2 * HOUR,
      },
    ],
    reports: [
      {
        id: 'rep-seed-1',
        targetType: 'post',
        targetId: 'post-seed-3',
        postId: 'post-seed-3',
        reporterId: 'system-safety',
        reason: 'medical-advice',
        note: 'Auto-flagged by on-device safety check: medication/dosage detected.',
        status: 'open',
        createdAt: BASE_TIME - 2 * HOUR,
      },
    ],
    logs: [
      {
        id: 'log-seed-1',
        actorId: 'admin-demo',
        actorRole: 'admin',
        targetType: 'doctor-badge',
        targetId: DEMO_DOCTOR_ID,
        action: 'verify-doctor',
        previousStatus: 'unverified',
        nextStatus: 'verified',
        reason: 'Prototype sample verification (BMDC-DEMO-00000).',
        createdAt: BASE_TIME - 24 * HOUR,
      },
    ],
  };
}
