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
 * fetched only for the chosen companion. Until the model is ready —
 * and on any failure (no WebGL2, model 404, parse error), on
 * lowData/Save-Data/offline, or sustained <20 fps — the 2.5D
 * Avatar2D portrait renders instead, so the stage never blanks and
 * the single 999 + Kaan pill / composer layout are untouched.
 */
import { useEffect, useRef, useState } from 'react';
import Avatar2D, { type Avatar2DProps, type MouthShape } from '../Avatar2D';
import type { Avatar3DEngineHandle, Avatar3DFrameState } from './avatar3dEngine';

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
  const modelUrl = props.modelUrl ?? (props.enable3D ? companion3dModelUrl(props.companion) : undefined);
  const { lowData, offline } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Avatar3DEngineHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const use3D = Boolean(modelUrl) && !lowData && !offline && !failed;

  useEffect(() => {
    if (!use3D || !modelUrl || !canvasRef.current) return;
    let cancelled = false;
    setReady(false);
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
          onReady: () => {
            if (!cancelled) {
              setReady(true);
              propsRef.current.onReady3D?.();
            }
          },
          onShapeChange: (shape) => {
            wrapperRef.current?.setAttribute('data-mouth-shape', shape);
            propsRef.current.onShapeChange?.(shape);
          },
          onSlowPerformance: () => {
            if (!cancelled) setFailed(true);
          },
          onContextLost: () => {
            if (!cancelled) {
              setFailed(true);
              propsRef.current.onError3D?.(new Error('WebGL context lost'));
            }
          },
        });
        if (cancelled) {
          engine.dispose();
          return;
        }
        engineRef.current = engine;
      } catch (error) {
        if (!cancelled) {
          setFailed(true);
          propsRef.current.onError3D?.(error);
        }
      }
    })();
    return () => {
      cancelled = true;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [use3D, modelUrl]);

  useEffect(() => {
    engineRef.current?.setFrameState(frameStateOf(props));
  });

  return (
    <div
      ref={wrapperRef}
      data-avatar3d={use3D ? (ready ? 'ready' : 'loading') : 'fallback-2d'}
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
    </div>
  );
}
