/**
 * Avatar3D — real-3D Joya / Joy renderer (opt-in beta, NOT default).
 *
 * CompanionPrototype keeps using Avatar2D (2.5D portraits) until
 * Abid approves the 3D screenshot gate (docs/companion-3d-avatar.md).
 * Nothing renders in 3D unless a caller passes an explicit
 * `modelUrl` (or `enable3D`, which uses the per-companion GLB (base64 text) under
 * public/companion/3d/). Props mirror Avatar2DProps so the
 * coordinator can swap renderers without changing its wiring:
 * spokenText + progressRef + mouthRef (live voice amplitude) drive
 * the lip-sync exactly as they drive Avatar2D.
 *
 * Lazy by construction: the WebGL2 engine is reached only via
 * dynamic import() after mount (separate lazy chunk, no three.js,
 * never in the entry bundle or PWA precache) and the model file is
 * fetched only for the chosen companion.
 *
 * Entry states (avatar3dEntry.ts): every outcome is visible in
 * place, never a silent dead toggle — a loading pill with progress
 * over the Direction-A poster, a gate-reason pill when Low data /
 * offline keeps the picture, and an error pill with a Retry button
 * when the load fails. One automatic retry heals the transient
 * first-load race (Joya first switch stayed 2D until manual
 * off→on); failure never latches across a companion/model change.
 * `onStatus3D` reports the same status for the coordinator's chip.
 * Until the model is ready — and on any failure — the 2.5D Avatar2D
 * portrait renders instead, so the stage never blanks and the
 * single 999 + Kaan pill / composer layout are untouched.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Avatar2D, { type Avatar2DProps, type MouthShape } from '../Avatar2D';
import type {
  Avatar3DEngineHandle,
  Avatar3DFrameState,
} from './avatar3dEngine';
import {
  AVATAR3D_AUTO_RETRY_DELAY_MS,
  avatar3dGate,
  avatar3dRetryLabel,
  avatar3dStatusText,
  shouldAutoRetry3D,
  type Avatar3DStatus,
} from './avatar3dEntry';

export type { Avatar3DStatus } from './avatar3dEntry';

export interface Avatar3DProps extends Avatar2DProps {
  /**
   * Explicit model to load (.glb, morph-target face rig — see
   * docs/companion-3d-avatar.md). Omit to stay on 2.5D unless
   * `enable3D` is set.
   */
  modelUrl?: string;
  /** Opt-in 3D beta: use /companion/3d/<companion>.glb.b64. Default off. */
  enable3D?: boolean;
  onReady3D?: () => void;
  onError3D?: (error: unknown) => void;
  /** Entry status for the coordinator's stage chip / status line. */
  onStatus3D?: (status: Avatar3DStatus) => void;
  /** Mouth-shape changes from the 3D rig (proof/debug hook). */
  onShapeChange?: (shape: MouthShape) => void;
  /** Headless/screenshot only — never set in the app. */
  disableWatchdog?: boolean;
  /** Screenshot/proof hook: freeze blink/gaze. */
  freezePose?: { blink?: number; gazeX?: number; gazeY?: number };
  /** True briefly after user interrupts speech (barge-in / Stop). */
  interrupted?: boolean;
}

const companion3dModelUrl = (companion: Avatar2DProps['companion']): string =>
  `/companion/3d/${companion}.glb.b64`;

/**
 * Direction-A (soft realistic, Abid's pick) poster shown while
 * loading. Binary assets travel as base64 text in this repo (same
 * posture as the GLB models), so the poster ships as
 * `<companion>-poster.webp.b64` and is decoded to a data URI here.
 */
const posterCache = new Map<string, string>();

const useCompanionPosterSrc = (
  companion: Avatar2DProps['companion'],
  active: boolean,
): string | undefined => {
  const [src, setSrc] = useState<string | undefined>(() =>
    posterCache.get(companion),
  );
  useEffect(() => {
    if (!active) return;
    const cached = posterCache.get(companion);
    if (cached) {
      setSrc(cached);
      return;
    }
    let cancelled = false;
    fetch(`/companion/${companion}-poster.webp.b64`)
      .then((res) => (res.ok ? res.text() : Promise.reject(res.status)))
      .then((text) => {
        const uri = `data:image/webp;base64,${text.replace(/\s+/g, '')}`;
        posterCache.set(companion, uri);
        if (!cancelled) setSrc(uri);
      })
      .catch(() => {
        // Poster is decorative while loading; Avatar2D stays visible.
      });
    return () => {
      cancelled = true;
    };
  }, [companion, active]);
  return src;
};

const frameStateOf = (props: Avatar3DProps): Avatar3DFrameState => ({
  expression: props.expression,
  state: props.state,
  spokenText: props.spokenText,
  language: props.language,
  mouthRef: props.mouthRef,
  progressRef: props.progressRef,
  speechStartedAt: props.speechStartedAt,
  speechDurationMs: props.speechDurationMs,
  listening: props.listening,
  thinking: props.thinking,
  interrupted: props.interrupted,
  guideMode: props.guideMode,
  paused: props.paused,
  expressionState: props.expressionState,
  darkTheme: props.darkTheme,
  reducedMotion: props.reducedMotion,
});

export default function Avatar3D(props: Avatar3DProps) {
  const modelUrl =
    props.modelUrl ??
    (props.enable3D ? companion3dModelUrl(props.companion) : undefined);
  const { lowData, offline, language } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Avatar3DEngineHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [status, setStatus] = useState<Avatar3DStatus>('off');
  const [loadFraction, setLoadFraction] = useState<number | null>(null);
  // Bumping attempt re-runs the load effect (manual + auto retry).
  const [attempt, setAttempt] = useState(0);
  const failuresRef = useRef(0);

  const gate = avatar3dGate({ enabled: Boolean(modelUrl), lowData, offline });
  const use3D = gate === 'load' && status !== 'error';
  const ready = status === 'ready';
  const posterSrc = useCompanionPosterSrc(
    props.companion,
    status === 'loading',
  );

  const reportStatus = useCallback((next: Avatar3DStatus) => {
    setStatus(next);
    propsRef.current.onStatus3D?.(next);
  }, []);

  const retry = useCallback(() => {
    failuresRef.current = 0;
    setLoadFraction(null);
    // Back to loading first so the canvas remounts before the load
    // effect re-runs (error state unmounts it).
    reportStatus('loading');
    setAttempt((a) => a + 1);
  }, [reportStatus]);

  // A new companion/model must never inherit the previous failure
  // latch (switching Joy→Joya after a Joy error stayed 2D forever).
  const modelKeyRef = useRef(modelUrl);
  useEffect(() => {
    if (modelKeyRef.current !== modelUrl) {
      modelKeyRef.current = modelUrl;
      failuresRef.current = 0;
      setLoadFraction(null);
      setAttempt((a) => a + 1);
    }
  }, [modelUrl]);

  useEffect(() => {
    if (gate !== 'load') {
      reportStatus(gate);
      return;
    }
    if (!modelUrl || !canvasRef.current) return;
    // Generation guard: only the latest load may set state or own
    // the canvas. A superseded load (StrictMode double-mount,
    // companion switch mid-download) disposes only its own engine;
    // the engine's canvas-owner guard stops it losing the shared
    // WebGL context out from under the live engine (first-load race).
    let cancelled = false;
    let ownEngine: Avatar3DEngineHandle | null = null;
    let autoRetryTimer = 0;
    reportStatus('loading');
    setLoadFraction(null);
    const fail = (error: unknown) => {
      if (cancelled) return;
      failuresRef.current += 1;
      if (shouldAutoRetry3D(failuresRef.current - 1)) {
        autoRetryTimer = window.setTimeout(() => {
          if (!cancelled) setAttempt((a) => a + 1);
        }, AVATAR3D_AUTO_RETRY_DELAY_MS);
        return; // stay 'loading' during the silent retry
      }
      ownEngine?.dispose();
      reportStatus('error');
      propsRef.current.onError3D?.(error);
    };
    void (async () => {
      try {
        const { createAvatar3DEngine } = await import('./avatar3dEngine');
        if (cancelled || !canvasRef.current) return;
        const engine = await createAvatar3DEngine({
          canvas: canvasRef.current,
          modelUrl,
          disableWatchdog: propsRef.current.disableWatchdog,
          freezePose: propsRef.current.freezePose,
          initial: frameStateOf(propsRef.current),
          onLoadProgress: (fraction) => {
            if (!cancelled) setLoadFraction(fraction);
          },
          onReady: () => {
            // Engine fires this only after its first rendered frame,
            // so the crossfade never lands on a transparent canvas.
            if (!cancelled) {
              failuresRef.current = 0;
              reportStatus('ready');
              propsRef.current.onReady3D?.();
            }
          },
          onShapeChange: (shape) => {
            wrapperRef.current?.setAttribute('data-mouth-shape', shape);
            propsRef.current.onShapeChange?.(shape);
          },
          onSlowPerformance: () => {
            // Sustained slow fps: picture is better than janky 3D.
            // No auto-retry (same device would fail again); the
            // error pill's Retry lets the user decide.
            if (!cancelled) {
              failuresRef.current = Number.MAX_SAFE_INTEGER;
              ownEngine?.dispose();
              reportStatus('error');
            }
          },
          onContextLost: () => {
            fail(new Error('WebGL context lost'));
          },
        });
        ownEngine = engine;
        if (cancelled) {
          engine.dispose();
          return;
        }
        engineRef.current = engine;
      } catch (error) {
        fail(error);
      }
    })();
    return () => {
      cancelled = true;
      if (autoRetryTimer) window.clearTimeout(autoRetryTimer);
      ownEngine?.dispose();
      if (engineRef.current === ownEngine) engineRef.current = null;
    };
  }, [gate, modelUrl, attempt, reportStatus]);

  useEffect(() => {
    engineRef.current?.setFrameState(frameStateOf(props));
  });

  const showPill =
    status === 'loading' ||
    status === 'error' ||
    status === 'blocked-low-data' ||
    status === 'blocked-offline';

  return (
    <div
      ref={wrapperRef}
      data-avatar3d={ready ? 'ready' : use3D ? 'loading' : 'fallback-2d'}
      data-avatar3d-status={status}
      data-avatar-state={props.paused ? 'paused' : props.state}
      data-expression-state={props.expressionState ?? props.expression}
      data-mouth-shape="closed"
      // Class-based sizing (like Avatar2D), NOT inline width/height:
      // inline 100%×100% overrode the companion stage geometry
      // (.cp-stage-avatar > div height/width), so the 3D canvas ran
      // full-viewport tall, the face filled the phone screen and the
      // chin hid behind the chips. h-full/w-full loses to the stage
      // rule in-app and still fills the preview harness box.
      className="relative h-full w-full"
    >
      <div
        aria-hidden={ready}
        style={{
          position: 'absolute',
          inset: 0,
          opacity: ready ? 0 : 1,
          transition: 'opacity 400ms ease',
          pointerEvents: 'none',
        }}
      >
        <Avatar2D {...props} />
      </div>
      {status === 'loading' && props.state !== 'speaking' && (
        // Direction-A poster while the model downloads: the face the
        // user chose, instead of a frozen picture with no signal.
        <img
          data-companion-poster={props.companion}
          src={posterSrc}
          alt=""
          aria-hidden
          draggable={false}
          decoding="async"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: '50% 18%',
            pointerEvents: 'none',
          }}
        />
      )}
      {use3D && (
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={props.ariaLabel}
          aria-hidden={!ready}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            display: 'block',
            opacity: ready ? 1 : 0,
            transition: 'opacity 400ms ease',
          }}
        />
      )}
      {showPill && (
        <div
          role="status"
          data-avatar3d-pill={status}
          style={{
            position: 'absolute',
            left: '50%',
            bottom: '12%',
            transform: 'translateX(-50%)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            maxWidth: '92%',
            padding: '8px 14px',
            borderRadius: 999,
            background: 'rgba(10, 26, 22, 0.78)',
            color: '#f4efe4',
            fontSize: 14,
            lineHeight: 1.35,
            textAlign: 'center',
            backdropFilter: 'blur(6px)',
            zIndex: 2,
          }}
        >
          <span>{avatar3dStatusText(status, language, loadFraction)}</span>
          {status === 'error' && (
            <button
              type="button"
              onClick={retry}
              style={{
                minHeight: 44,
                padding: '8px 16px',
                borderRadius: 999,
                border: '1px solid rgba(244,239,228,0.55)',
                background: 'rgba(244,239,228,0.14)',
                color: '#f4efe4',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {avatar3dRetryLabel(language)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
