/**
 * Lazy-loaded dev-only sync debug overlay (?companionDebug=1).
 * Never mounted in normal companion UI; reads shared timeline refs
 * on a calm 100ms interval so it adds zero per-frame React churn.
 */
import { useEffect, useState } from 'react';
import type { SpeechTimelineClock } from './speechTimeline';

export interface CompanionDebugOverlayProps {
  clockRef: React.RefObject<SpeechTimelineClock>;
  mouthRef: React.RefObject<number>;
  audioProgressRef: React.RefObject<number | null>;
  driftMsRef: React.RefObject<number>;
  avatarRootRef: React.RefObject<HTMLDivElement | null>;
}

interface DebugView {
  segIdx: number;
  segText: string;
  clockMs: number;
  totalMs: number;
  phraseIdx: number;
  status: string;
  mouthState: string;
  amp: string;
  expression: string;
  driftMs: number;
}

export default function CompanionDebugOverlay({
  clockRef,
  mouthRef,
  audioProgressRef,
  driftMsRef,
  avatarRootRef,
}: CompanionDebugOverlayProps) {
  const [info, setInfo] = useState<DebugView>({
    segIdx: -1,
    segText: '—',
    clockMs: 0,
    totalMs: 0,
    phraseIdx: -1,
    status: 'idle',
    mouthState: 'closed',
    amp: '0.00',
    expression: 'idle',
    driftMs: 0,
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      const snap = clockRef.current.snapshot();
      const mouthEl = avatarRootRef.current?.querySelector('[data-mouth-shape]');
      const shape = mouthEl?.getAttribute('data-mouth-shape') ?? 'closed';
      const audioP = audioProgressRef.current;
      const measuredDrift =
        typeof audioP === 'number' && snap.totalDurationMs > 0
          ? Math.round(snap.elapsedMs - audioP * snap.totalDurationMs)
          : Math.round(driftMsRef.current ?? 0);
      setInfo({
        segIdx: snap.segmentIndex,
        segText: snap.segment ? snap.segment.displayText.slice(0, 44) : '—',
        clockMs: Math.round(snap.elapsedMs),
        totalMs: Math.round(snap.totalDurationMs),
        phraseIdx: snap.phraseIndex,
        status: snap.status + (snap.inPause ? ' (pause)' : ''),
        mouthState: `${shape}${snap.mouthAllowed ? '' : ' [shut]'}`,
        amp: (mouthRef.current ?? 0).toFixed(2),
        expression: snap.expressionState,
        driftMs: measuredDrift,
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [clockRef, mouthRef, audioProgressRef, driftMsRef, avatarRootRef]);

  return (
    <aside
      data-companion-debug="1"
      aria-label="Companion sync debug overlay"
      className="pointer-events-none fixed left-2 top-14 z-[60] max-w-[260px] rounded-xl border border-white/25 bg-black/80 px-2.5 py-2 font-mono text-[11px] leading-snug text-white shadow-lg"
    >
      <div>seg: {info.segIdx} · {info.status}</div>
      <div className="truncate">txt: {info.segText}</div>
      <div>clock: {info.clockMs}/{info.totalMs}ms</div>
      <div>phrase: {info.phraseIdx} · drift: {info.driftMs}ms</div>
      <div>mouth: {info.mouthState} (amp {info.amp})</div>
      <div>expr: {info.expression}</div>
    </aside>
  );
}
