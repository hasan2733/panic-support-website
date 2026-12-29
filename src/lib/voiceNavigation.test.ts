import { describe, expect, it, vi } from 'vitest';
import {
  VOICE_NAV_COMMANDS,
  decideVoiceNavigation,
  installOnDeviceRecognition,
  matchVoiceCommand,
  probeOnDeviceRecognition,
} from './voiceNavigation';

describe('voice navigation grammar (#455)', () => {
  it('covers only the six core screens, in EN, BN and Roman Bangla', () => {
    expect(VOICE_NAV_COMMANDS.map((c) => c.target)).toEqual([
      'home',
      'breathing',
      'grounding',
      'helpline',
      'journal',
      'emergency',
    ]);
    for (const command of VOICE_NAV_COMMANDS) {
      expect(command.phrases.en.length).toBeGreaterThan(0);
      expect(command.phrases.bn.length).toBeGreaterThan(0);
      expect(command.phrases.roman.length).toBeGreaterThan(0);
      // Bangla phrases are real Bengali script.
      expect(command.phrases.bn.join(' ')).toMatch(/[\u0980-\u09FF]/);
    }
  });

  it('matches English, Bangla and Roman Bangla commands', () => {
    expect(matchVoiceCommand('open breathing')).toMatchObject({
      target: 'breathing',
      lang: 'en',
    });
    expect(matchVoiceCommand('শ্বাস নেওয়ার ব্যায়াম খোলো')).toMatchObject({
      target: 'breathing',
      lang: 'bn',
    });
    expect(matchVoiceCommand('breathing kholo')).toMatchObject({
      target: 'breathing',
      lang: 'roman',
    });
    expect(matchVoiceCommand('গ্রাউন্ডিং খোলো।')).toMatchObject({
      target: 'grounding',
    });
    expect(matchVoiceCommand('helpline dekhao')).toMatchObject({
      target: 'helpline',
    });
    expect(matchVoiceCommand('ডায়েরি খোলো')).toMatchObject({
      target: 'journal',
    });
    expect(matchVoiceCommand('shanto jayga')).toMatchObject({
      target: 'home',
    });
    expect(matchVoiceCommand('জরুরি সাহায্য')).toMatchObject({
      target: 'emergency',
    });
  });

  it('has no close/back/stop/dismiss command: voice can never dismiss emergency guidance', () => {
    for (const phrase of [
      'close',
      'go back',
      'stop',
      'dismiss',
      'বন্ধ করো',
      'ফিরে যাও',
      'bondho koro',
    ]) {
      expect(matchVoiceCommand(phrase).target).toBeNull();
    }
  });

  it('fails safe on empty, unknown, negated and ambiguous speech', () => {
    expect(matchVoiceCommand('')).toMatchObject({
      target: null,
      reason: 'empty',
    });
    expect(matchVoiceCommand('the weather is nice')).toMatchObject({
      target: null,
      reason: 'no-match',
    });
    expect(matchVoiceCommand("don't open breathing")).toMatchObject({
      target: null,
      reason: 'negated',
    });
    expect(matchVoiceCommand('শ্বাসের ব্যায়াম খুলো না')).toMatchObject({
      target: null,
      reason: 'negated',
    });
    expect(matchVoiceCommand('breathing kholo na')).toMatchObject({
      target: null,
      reason: 'negated',
    });
    expect(matchVoiceCommand('open breathing and helpline')).toMatchObject({
      target: null,
      reason: 'ambiguous',
    });
  });
});

describe('voice navigation safety decisions (#455)', () => {
  it('navigates directly only outside a crisis screen', () => {
    expect(
      decideVoiceNavigation(matchVoiceCommand('open breathing'), 'other'),
    ).toEqual({ action: 'navigate', target: 'breathing', autoDial: false });
  });

  it('requires on-screen confirmation before leaving a crisis screen', () => {
    expect(
      decideVoiceNavigation(matchVoiceCommand('open journal'), 'crisis'),
    ).toEqual({
      action: 'confirm-leaving-crisis',
      target: 'journal',
      autoDial: false,
    });
  });

  it('"call 999" only shows the emergency screen and never auto-dials', () => {
    for (const current of ['crisis', 'other'] as const) {
      expect(
        decideVoiceNavigation(matchVoiceCommand('call 999'), current),
      ).toEqual({
        action: 'show-emergency',
        target: 'emergency',
        autoDial: false,
      });
    }
  });

  it('ambiguous speech containing an emergency phrase surfaces help first', () => {
    const match = matchVoiceCommand('helpline 999');
    expect(match).toMatchObject({ target: null, reason: 'ambiguous' });
    expect(decideVoiceNavigation(match, 'other')).toEqual({
      action: 'show-emergency',
      target: 'emergency',
      autoDial: false,
    });
  });

  it('no match leaves the current screen untouched', () => {
    expect(
      decideVoiceNavigation(matchVoiceCommand('hello there'), 'crisis'),
    ).toEqual({ action: 'none', target: null, autoDial: false });
  });
});

describe('on-device recognition probe (#455)', () => {
  it('reports unsupported-browser when there is no on-device API (no cloud fallback)', async () => {
    await expect(probeOnDeviceRecognition('bn-BD', null)).resolves.toBe(
      'unsupported-browser',
    );
    await expect(probeOnDeviceRecognition('bn-BD', {})).resolves.toBe(
      'unsupported-browser',
    );
  });

  it('always probes with processLocally and passes the status through', async () => {
    const available = vi.fn(async () => 'downloadable');
    await expect(
      probeOnDeviceRecognition('bn-BD', { available }),
    ).resolves.toBe('downloadable');
    expect(available).toHaveBeenCalledWith({
      langs: ['bn-BD'],
      processLocally: true,
    });
  });

  it('maps errors and unknown statuses to unavailable', async () => {
    await expect(
      probeOnDeviceRecognition('bn-BD', {
        available: async () => {
          throw new Error('nope');
        },
      }),
    ).resolves.toBe('unavailable');
    await expect(
      probeOnDeviceRecognition('bn-BD', {
        available: async () => 'something-else',
      }),
    ).resolves.toBe('unavailable');
  });

  it('installs only through the explicit install call, with processLocally', async () => {
    const install = vi.fn(async () => true);
    await expect(
      installOnDeviceRecognition('bn-BD', { install }),
    ).resolves.toBe(true);
    expect(install).toHaveBeenCalledWith({
      langs: ['bn-BD'],
      processLocally: true,
    });
    await expect(installOnDeviceRecognition('bn-BD', null)).resolves.toBe(
      false,
    );
  });
});
