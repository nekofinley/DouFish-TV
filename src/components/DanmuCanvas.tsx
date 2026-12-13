import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import type { PlayerSettings } from '../types/douyu';

export interface DanmuCanvasHandle {
  push: (text: string, color: string) => void;
  clear: () => void;
}

interface DanmuCanvasProps {
  enabled: boolean;
  paused: boolean;
  settings: PlayerSettings;
}

interface ActiveBullet {
  text: string;
  color: string;
  x: number;
  y: number;
  width: number;
  speedPxPerSec: number;
  lane: number;
}

const SPEED_MULTIPLIER: Record<PlayerSettings['danmuSpeed'], number> = {
  slow: 0.72,
  normal: 1,
  fast: 1.38,
};

export const DanmuCanvas = forwardRef<DanmuCanvasHandle, DanmuCanvasProps>(
  function DanmuCanvas({ enabled, paused, settings }, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const bulletsRef = useRef<ActiveBullet[]>([]);
    const sizeRef = useRef({ width: 0, height: 0 });
    const settingsRef = useRef(settings);
    settingsRef.current = settings;

    const enabledRef = useRef(enabled);
    enabledRef.current = enabled;

    const pausedRef = useRef(paused);
    pausedRef.current = paused;

    useImperativeHandle(ref, () => ({
      clear() {
        bulletsRef.current = [];
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          ctx?.clearRect(0, 0, canvas.width, canvas.height);
        }
      },
      push(text: string, color: string) {
        if (!enabledRef.current || pausedRef.current || document.hidden) return;
        const canvas = canvasRef.current;
        const { width, height } = sizeRef.current;
        if (!canvas || width <= 0 || height <= 0) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const cfg = settingsRef.current;
        const fontSize = Math.max(14, Math.min(36, cfg.danmuFontSize));
        const laneHeight = Math.round(fontSize * 1.42);
        const usableHeight = Math.max(laneHeight, Math.floor(height * cfg.danmuArea));
        const maxLanes = Math.max(1, Math.floor(usableHeight / laneHeight));

        ctx.font = `600 ${fontSize}px "PingFang SC", "Microsoft YaHei UI", sans-serif`;
        const textWidth = ctx.measureText(text).width;

        const baseSpeed = (145 + Math.min(textWidth * 0.25, 110)) * SPEED_MULTIPLIER[cfg.danmuSpeed];

        // Pick the first collision-free lane
        let chosenLane = -1;
        for (let lane = 0; lane < maxLanes; lane++) {
          const laneBullets = bulletsRef.current.filter((b) => b.lane === lane);
          if (laneBullets.length === 0) {
            chosenLane = lane;
            break;
          }
          const rightmost = laneBullets.reduce((acc, b) =>
            b.x + b.width > acc.x + acc.width ? b : acc,
          );
          const gap = width - (rightmost.x + rightmost.width);
          if (gap < 28) continue;

          // Ensure new bullet won't catch up with rightmost before it exits
          const timeToExit = (rightmost.x + rightmost.width) / rightmost.speedPxPerSec;
          const timeToReachRightEdge = (width - gap) / baseSpeed;
          if (baseSpeed <= rightmost.speedPxPerSec || timeToReachRightEdge >= timeToExit) {
            chosenLane = lane;
            break;
          }
        }

        if (chosenLane === -1) {
          // Drop cleanly if all lanes are saturated to avoid messy overlaps
          if (bulletsRef.current.length > 90) return;
          chosenLane = Math.floor(Math.random() * maxLanes);
        }

        bulletsRef.current.push({
          text,
          color: color || '#FFFFFF',
          x: width + 12,
          y: 14 + chosenLane * laneHeight + fontSize,
          width: textWidth,
          speedPxPerSec: baseSpeed,
          lane: chosenLane,
        });
      },
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const updateSize = () => {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        sizeRef.current = { width: rect.width, height: rect.height };
        canvas.width = Math.max(1, Math.floor(rect.width * dpr));
        canvas.height = Math.max(1, Math.floor(rect.height * dpr));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      };

      updateSize();
      const observer = new ResizeObserver(updateSize);
      observer.observe(canvas);

      return () => observer.disconnect();
    }, []);

    useEffect(() => {
      let rafId = 0;
      let lastTime = performance.now();

      const tick = (now: number) => {
        const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
        lastTime = now;

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        const { width, height } = sizeRef.current;

        if (canvas && ctx && width > 0 && height > 0) {
          ctx.clearRect(0, 0, width, height);

          if (enabledRef.current && bulletsRef.current.length > 0) {
            const cfg = settingsRef.current;
            const fontSize = Math.max(14, Math.min(36, cfg.danmuFontSize));
            ctx.font = `600 ${fontSize}px "PingFang SC", "Microsoft YaHei UI", sans-serif`;
            ctx.globalAlpha = Math.max(0.15, Math.min(1, cfg.danmuOpacity));
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';

            const next: ActiveBullet[] = [];
            for (const b of bulletsRef.current) {
              if (!pausedRef.current) {
                b.x -= b.speedPxPerSec * dt;
              }
              if (b.x + b.width < -20) continue;

              ctx.strokeText(b.text, b.x, b.y);
              ctx.fillStyle = b.color;
              ctx.fillText(b.text, b.x, b.y);
              next.push(b);
            }
            bulletsRef.current = next;
            ctx.globalAlpha = 1;
          } else if (!enabledRef.current) {
            bulletsRef.current = [];
          }
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }, []);

    return <canvas ref={canvasRef} className="danmu-canvas" aria-hidden="true" />;
  },
);
