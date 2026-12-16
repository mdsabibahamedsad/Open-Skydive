import { useEffect, useRef, useState, type CSSProperties, type JSX } from 'react';
import { DEFAULT_OVERLAY } from '../../shared/defaults';
import type {
  Annotation,
  Guide,
  OnScreenResponse,
  OverlayEvent,
  OverlayStyle,
  ReviewRequest,
  Shape,
} from '../../shared/types';
import { overlayApi } from './api';

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#0f172a';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function useViewport(): { w: number; h: number } {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const onResize = (): void => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

function line(a: number, b: number): string {
  return `M ${a.toFixed(1)} ${b.toFixed(1)}`;
}

/** Renders one non-text shape with a dark halo so it stays visible on any screen. */
function SvgShape({ shape, accent, w, h }: { shape: Shape; accent: string; w: number; h: number }): JSX.Element | null {
  const color = shape.color || accent;
  const x = (shape.x / 1000) * w;
  const y = (shape.y / 1000) * h;
  const x2 = ((shape.x2 ?? shape.x) / 1000) * w;
  const y2 = ((shape.y2 ?? shape.y) / 1000) * h;

  if (shape.shape === 'circle' || shape.shape === 'rect') {
    const hasBox = shape.x2 != null && shape.y2 != null;
    const left = hasBox ? Math.min(x, x2) : x - 44;
    const right = hasBox ? Math.max(x, x2) : x + 44;
    const top = hasBox ? Math.min(y, y2) : y - 44;
    const bottom = hasBox ? Math.max(y, y2) : y + 44;
    if (shape.shape === 'circle') {
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;
      const rx = Math.max(8, (right - left) / 2);
      const ry = Math.max(8, (bottom - top) / 2);
      return (
        <g>
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="rgba(255,255,255,0.92)" strokeWidth={9} />
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke={color} strokeWidth={3.5} />
        </g>
      );
    }
    const rw = Math.max(10, right - left);
    const rh = Math.max(10, bottom - top);
    return (
      <g>
        <rect x={left} y={top} width={rw} height={rh} rx={10} fill="none" stroke="rgba(255,255,255,0.92)" strokeWidth={9} />
        <rect x={left} y={top} width={rw} height={rh} rx={10} fill="none" stroke={color} strokeWidth={3.5} />
      </g>
    );
  }

  if (shape.shape === 'arrow') {
    const endX = shape.x2 != null ? x2 : x + 110;
    const endY = shape.y2 != null ? y2 : y;
    const angle = Math.atan2(endY - y, endX - x);
    const size = 16;
    const a1x = endX - size * Math.cos(angle - 0.45);
    const a1y = endY - size * Math.sin(angle - 0.45);
    const a2x = endX - size * Math.cos(angle + 0.45);
    const a2y = endY - size * Math.sin(angle + 0.45);
    const head = `M ${a1x.toFixed(1)} ${a1y.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)} L ${a2x.toFixed(1)} ${a2y.toFixed(1)}`;
    const shaft = line(x, y) + ` L ${endX.toFixed(1)} ${endY.toFixed(1)}`;
    return (
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={shaft} stroke="rgba(255,255,255,0.92)" strokeWidth={10} />
        <path d={head} stroke="rgba(255,255,255,0.92)" strokeWidth={10} />
        <path d={shaft} stroke={color} strokeWidth={4} />
        <path d={head} stroke={color} strokeWidth={4} />
      </g>
    );
  }

  return null;
}

function AnnotationLayer({
  annotation,
  w,
  h,
  fading,
}: {
  annotation: Annotation;
  w: number;
  h: number;
  fading: boolean;
}): JSX.Element {
  const anchor = annotation.shapes[0];
  const texts = annotation.shapes.filter((s) => s.shape === 'text');
  const graphics = annotation.shapes.filter((s) => s.shape !== 'text');
  return (
    <>
      {graphics.length > 0 && (
        <svg
          className={'ov-svg' + (fading ? ' fading' : '')}
          viewBox={`0 0 ${w} ${h}`}
          width={w}
          height={h}
          aria-hidden="true"
        >
          {graphics.map((s, i) => (
            <SvgShape key={i} shape={s} accent={annotation.accent} w={w} h={h} />
          ))}
        </svg>
      )}
      {texts.map((s, i) => (
        <div
          key={`t-${i}`}
          className={'ov-shape-text' + (fading ? ' fading' : '')}
          style={{ left: `${s.x / 10}%`, top: `${s.y / 10}%`, borderColor: s.color || annotation.accent }}
        >
          {s.text}
        </div>
      ))}
      {anchor && (
        <button
          type="button"
          className="anno-x"
          data-hotspot="true"
          title="Remove drawing"
          aria-label="Remove drawing"
          style={{ left: `${anchor.x / 10}%`, top: `${anchor.y / 10}%` }}
          onClick={() => overlayApi.removeAnnotation(annotation.id)}
        >
          ✕
        </button>
      )}
    </>
  );
}

export function OverlayApp(): JSX.Element {
  const [active, setActive] = useState(false);
  const [style, setStyle] = useState<OverlayStyle>(DEFAULT_OVERLAY);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [response, setResponse] = useState<OnScreenResponse | null>(null);
  const [review, setReview] = useState<ReviewRequest | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const { w, h } = useViewport();
  const interactiveRef = useRef(false);
  const activeRef = useRef(false);
  const lastMouse = useRef({ x: -1, y: -1 });

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  // Main overlay event stream.
  useEffect(() => {
    let alive = true;
    const off = overlayApi.onEvent((ev: OverlayEvent) => {
      switch (ev.type) {
        case 'annotations-add':
          setAnnotations((prev) =>
            prev.some((a) => a.id === ev.annotation.id) ? prev : [...prev, ev.annotation]
          );
          break;
        case 'annotations-remove':
          setAnnotations((prev) => prev.filter((a) => a.id !== ev.id));
          break;
        case 'annotations-clear':
          setAnnotations([]);
          break;
        case 'style':
          setStyle(ev.style);
          break;
        case 'guide':
          setGuide(ev.guide);
          break;
        case 'response':
          setResponse(ev.response);
          break;
        case 'review':
          setReview(ev.review);
          break;
        case 'review-hide':
          setReview((prev) => (prev && prev.id === ev.id ? null : prev));
          break;
        case 'visibility':
          setActive(!!ev.active);
          break;
        case 'session-end':
          setAnnotations([]);
          setGuide(null);
          setResponse(null);
          setReview(null);
          setActive(false);
          break;
        default:
          break;
      }
    });
    overlayApi
      .snapshot()
      .then((snap) => {
        if (!alive) return;
        setActive(!!snap.active);
        setStyle(snap.style || DEFAULT_OVERLAY);
        setAnnotations(snap.annotations || []);
        setGuide(snap.guide ?? null);
        setResponse(snap.response ?? null);
        setReview(snap.review ?? null);
      })
      .catch(() => {
        // Keep the default empty overlay.
      });
    return () => {
      alive = false;
      off();
    };
  }, []);

  // Expire timed annotations locally, with a short fade-out before removal.
  useEffect(() => {
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      setAnnotations((prev) => {
        if (!prev.length) return prev;
        const next = prev.filter((a) => t - a.createdAt < a.ttlMs);
        return next.length === prev.length ? prev : next;
      });
    }, 150);
    return () => clearInterval(timer);
  }, []);

  // The overlay is click-through except when the pointer is over a hotspot.
  const setInteractive = (on: boolean): void => {
    if (on === interactiveRef.current) return;
    interactiveRef.current = on;
    overlayApi.setInteractive(on);
  };

  const checkPointer = (x: number, y: number): void => {
    if (!activeRef.current) {
      setInteractive(false);
      return;
    }
    const el = document.elementFromPoint(x, y);
    setInteractive(Boolean(el && el.closest('[data-hotspot]')));
  };

  useEffect(() => {
    const onMove = (e: MouseEvent): void => {
      lastMouse.current = { x: e.clientX, y: e.clientY };
      checkPointer(e.clientX, e.clientY);
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  // Re-check the pointer after hotspots are added or removed, so a stale
  // interactive state cannot block clicks on the desktop. A task end resets it.
  useEffect(() => {
    const { x, y } = lastMouse.current;
    if (!interactiveRef.current) return;
    if (!active || x < 0 || y < 0) {
      lastMouse.current = { x: -1, y: -1 };
      setInteractive(false);
    } else {
      checkPointer(x, y);
    }
  }, [annotations, review, active]);

  const rootStyle = {
    '--ov-text': style.textColor,
    '--ov-accent': style.accentColor,
    '--ov-bg': hexToRgba(style.backgroundColor, style.backgroundOpacity),
    '--ov-font': `${style.fontSize}px`,
  } as CSSProperties;

  return (
    <div className={'ov-root' + (active ? ' active' : '')} style={rootStyle}>
      {annotations.map((a) => (
        <AnnotationLayer
          key={a.id}
          annotation={a}
          w={w}
          h={h}
          fading={a.createdAt + a.ttlMs - now < 360}
        />
      ))}

      {guide && (
        <>
          {guide.steps.map((step, i) =>
            step.x != null && step.y != null ? (
              <div
                key={`m-${i}`}
                className="guide-marker"
                style={{ left: `${step.x / 10}%`, top: `${step.y / 10}%` }}
              >
                {i + 1}
              </div>
            ) : null
          )}
          <div className="guide-card">
            <div className="guide-title">{guide.title}</div>
            <ol className="guide-steps">
              {guide.steps.map((step, i) => (
                <li key={i}>{step.text}</li>
              ))}
            </ol>
          </div>
        </>
      )}

      {response && <div className="response-bubble">{response.text}</div>}

      {review && (
        <div
          key={review.id}
          className="review-card"
          data-hotspot="true"
          style={{ left: `${review.x / 10}%`, top: `${review.y / 10}%` }}
        >
          <div className="review-title">
            {review.title || (review.kind === 'usage' ? 'Usage' : 'Review')}
          </div>
          <div className="review-message">{review.message}</div>
          <div className="review-actions">
            <button type="button" className="ov-btn ghost" onClick={() => overlayApi.reviewResult(review.id, false)}>
              {review.kind === 'usage' ? 'Stop' : 'Cancel'}
            </button>
            <button type="button" className="ov-btn ok" onClick={() => overlayApi.reviewResult(review.id, true)}>
              {review.kind === 'usage' ? 'Continue' : 'Confirm'}
            </button>
          </div>
          {review.ms > 0 && (
            <div className="review-progress">
              <i style={{ animationDuration: review.ms + 'ms' }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
