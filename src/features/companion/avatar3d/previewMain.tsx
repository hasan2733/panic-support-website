/* eslint-disable react-refresh/only-export-components -- dev-only gate harness, not shipped */
/**
 * Avatar3D preview/gate harness (NOT shipped in the app bundle —
 * nothing imports this file; run via `vite` and open
 * /src/features/companion/avatar3d/preview.html?companion=joya&state=speaking
 * to screenshot the 3D model against the 2.5D portrait for Abid's
 * approval gate. Query params: companion, expression, state,
 * guide=1, text, amp (0..1 fixed amplitude), progress (0..1 fixed),
 * blink, gazeX, gazeY, compare=1 (3D | 2.5D side by side),
 * model (override GLB URL).
 */
import { createRoot } from 'react-dom/client';
import { useEffect, useRef } from 'react';
import Avatar2D from '../Avatar2D';
import Avatar3D from './Avatar3D';
import type { AvatarExpression, CompanionId } from '../companionTypes';

const q = new URLSearchParams(location.search);
const companion = (q.get('companion') === 'joy' ? 'joy' : 'joya') as CompanionId;
const expression = (q.get('expression') ?? 'neutral') as AvatarExpression;
const speaking = q.get('state') === 'speaking';
const guide = q.get('guide') === '1';
const listening = q.get('listening') === '1';
const thinking = q.get('thinking') === '1';
const compare = q.get('compare') === '1';
const text = q.get('text') ?? 'আমি আছি, আপনি একা নন। ধীরে ধীরে শ্বাস নিন।';
const amp = q.get('amp');
const progress = q.get('progress');

function Stage({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <figure style={{ margin: 0, flex: 1, minWidth: 0 }}>
      <div
        style={{
          position: 'relative',
          aspectRatio: '4/5',
          borderRadius: 24,
          overflow: 'hidden',
          background:
            'radial-gradient(ellipse at 38% 18%, #2a6a5a 0%, #17453c 48%, #0b241f 100%)',
        }}
      >
        {children}
        <div
          style={{
            position: 'absolute', left: 12, bottom: 12, display: 'flex', gap: 8,
            fontFamily: 'system-ui', fontSize: 13, fontWeight: 700,
          }}
        >
          <span style={{ background: '#c62828', color: '#fff', borderRadius: 999, padding: '6px 12px' }}>
            999
          </span>
          <span style={{ background: 'rgba(255,255,255,.92)', color: '#123', borderRadius: 999, padding: '6px 12px' }}>
            Kaan Pete Roi
          </span>
        </div>
      </div>
      <figcaption style={{ fontFamily: 'system-ui', fontSize: 13, padding: '6px 2px' }}>
        {label}
      </figcaption>
    </figure>
  );
}

function Preview() {
  const mouthRef = useRef(0);
  const progressRef = useRef<number | null>(progress != null ? Number(progress) : null);
  const startedAt = useRef(performance.now());
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const t = (performance.now() - startedAt.current) / 1000;
      mouthRef.current = amp != null
        ? Number(amp)
        : speaking
          ? 0.35 + 0.45 * Math.abs(Math.sin(t * 5.1)) * (0.6 + 0.4 * Math.sin(t * 1.3))
          : 0;
      if (progress == null && speaking) {
        progressRef.current = (t % 6) / 6;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const shared = {
    companion,
    language: 'bn' as const,
    expression,
    state: speaking ? ('speaking' as const) : ('idle' as const),
    mouthRef,
    progressRef,
    spokenText: speaking ? text : undefined,
    guideMode: guide,
    listening,
    thinking,
    reducedMotion: false,
    lowData: false,
    fit: 'contain' as const,
    ariaLabel: `${companion} preview`,
  };
  return (
    <main style={{ display: 'flex', gap: 16, padding: 16, maxWidth: compare ? 820 : 430, margin: '0 auto' }}>
      <Stage label={`${companion} 3D — ${expression}${speaking ? ' speaking' : ''}${guide ? ' guide' : ''}`}>
        <Avatar3D
          {...shared}
          modelUrl={q.get('model') ?? `/companion/3d/${companion}.glb.b64`}
          disableWatchdog
          freezePose={{
            blink: q.get('blink') != null ? Number(q.get('blink')) : undefined,
            gazeX: q.get('gazeX') != null ? Number(q.get('gazeX')) : undefined,
            gazeY: q.get('gazeY') != null ? Number(q.get('gazeY')) : undefined,
          }}
          onReady3D={() => { document.body.dataset.ready3d = '1'; }}
          onError3D={(e) => { document.body.dataset.error3d = String(e); }}
        />
      </Stage>
      {compare && (
        <Stage label={`${companion} 2.5D (shipped)`}>
          <Avatar2D {...shared} />
        </Stage>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Preview />);
