import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import {
  Crosshair,
  EyeOff,
  Film,
  Image as ImageIcon,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import type { GarminTrackPoint, GarminWorkoutMetrics } from '../types/butler';

interface GarminRouteReplayModalProps {
  title: string;
  workoutDate: string;
  sportName: string;
  durationMin: number;
  metrics: GarminWorkoutMetrics;
  series: GarminTrackPoint[];
  onClose: () => void;
}

type AspectPreset = 'story' | 'post' | 'square';
type RouteTheme = 'pace' | 'hr' | 'cyan' | 'orange' | 'violet' | 'emerald';
type CameraMode = 'static' | 'follow' | 'orbit3d';

const CAMERA_MODES: { id: CameraMode; label: string }[] = [
  { id: 'static', label: '全景固定' },
  { id: 'follow', label: '動態跟拍' },
  { id: 'orbit3d', label: '3D 航拍' },
];

const ASPECT_CONFIG: Record<AspectPreset, { label: string; w: number; h: number }> = {
  story: { label: '限動 9:16', w: 720, h: 1280 },
  post: { label: '貼文 4:5', w: 720, h: 900 },
  square: { label: '方形 1:1', w: 720, h: 720 },
};

const ROUTE_THEMES: { id: RouteTheme; label: string; color: string; glow: string }[] = [
  { id: 'pace', label: '配速漸層', color: '#38BDF8', glow: '#34D399' },
  { id: 'hr', label: '心率漸層', color: '#F97316', glow: '#EF4444' },
  { id: 'cyan', label: '霓虹冰藍', color: '#38BDF8', glow: '#0EA5E9' },
  { id: 'orange', label: '熾熱螢橘', color: '#FB923C', glow: '#F97316' },
  { id: 'violet', label: '賽博薰紫', color: '#C084FC', glow: '#A855F7' },
  { id: 'emerald', label: '電光極光', color: '#34D399', glow: '#10B981' },
];

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function kmhToPace(kmh?: number): string {
  if (!kmh || kmh <= 0.5) return '—';
  const secPerKm = Math.round(3600 / kmh);
  if (secPerKm <= 0 || secPerKm > 3600) return '—';
  return `${Math.floor(secPerKm / 60)}'${String(secPerKm % 60).padStart(2, '0')}"`;
}

const GRADIENT_STOPS: [number, [number, number, number]][] = [
  [0.0, [56, 189, 248]], // #38BDF8 Sky Blue (slow)
  [0.33, [52, 211, 153]], // #34D399 Aurora Emerald (steady)
  [0.66, [250, 204, 21]], // #FACC15 Warm Yellow (tempo)
  [0.85, [251, 146, 60]], // #FB923C Neon Orange (fast)
  [1.0, [244, 63, 94]], // #F43F5E Hot Crimson (sprint)
];

function ratioToGradientColor(rawRatio: number): string {
  const r = Math.max(0, Math.min(1, rawRatio));
  for (let i = 0; i < GRADIENT_STOPS.length - 1; i += 1) {
    const [t0, c0] = GRADIENT_STOPS[i];
    const [t1, c1] = GRADIENT_STOPS[i + 1];
    if (r >= t0 && r <= t1) {
      const f = t1 > t0 ? (r - t0) / (t1 - t0) : 0;
      const rr = Math.round(c0[0] + (c1[0] - c0[0]) * f);
      const gg = Math.round(c0[1] + (c1[1] - c0[1]) * f);
      const bb = Math.round(c0[2] + (c1[2] - c0[2]) * f);
      return `rgb(${rr}, ${gg}, ${bb})`;
    }
  }
  return 'rgb(244, 63, 94)';
}

function valueToGradientColor(val: number | undefined, minVal: number, maxVal: number): string {
  if (typeof val !== 'number' || !Number.isFinite(val) || maxVal <= minVal) {
    return '#38BDF8';
  }
  return ratioToGradientColor((val - minVal) / (maxVal - minVal));
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function GarminRouteReplayModal({
  title,
  workoutDate,
  sportName,
  durationMin,
  metrics,
  series,
  onClose,
}: GarminRouteReplayModalProps) {
  const [aspect, setAspect] = useState<AspectPreset>('story');
  const [routeTheme, setRouteTheme] = useState<RouteTheme>('pace');
  const [cameraMode, setCameraMode] = useState<CameraMode>('static');
  const [animDurationSec, setAnimDurationSec] = useState<number>(8);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(true);
  const [progress, setProgress] = useState<number>(0);
  const [mapReady, setMapReady] = useState<boolean>(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [recording, setRecording] = useState<boolean>(false);
  const [recordMsg, setRecordMsg] = useState<string | null>(null);
  const [cleanMode, setCleanMode] = useState<boolean>(false);
  const [mapTick, setMapTick] = useState<number>(0);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<MapLibreMap | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRef = useRef<number>(0);
  const cameraModeRef = useRef<CameraMode>('static');
  const recordingRef = useRef<boolean>(false);
  const overviewCamRef = useRef<{ center: [number, number]; zoom: number } | null>(null);
  const drawOverlayRef = useRef<((ctx: CanvasRenderingContext2D, p: number, clearFirst: boolean) => void) | null>(
    null
  );

  progressRef.current = progress;
  cameraModeRef.current = cameraMode;
  recordingRef.current = recording;
  const { w: canvasW, h: canvasH } = ASPECT_CONFIG[aspect];

  // Enrich GPS track with cumulative distances, smoothed camera coordinates & percentile pace/HR bounds
  const track = useMemo(() => {
    const gps = series.filter(
      (p): p is GarminTrackPoint & { lat: number; lng: number } =>
        typeof p.lat === 'number' && typeof p.lng === 'number'
    );
    if (gps.length < 2) return null;

    let cumDist = 0;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    const enriched = gps.map((p, i) => {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;

      let segKm = 0;
      let derivedSpd = p.spd;
      if (i > 0) {
        segKm = haversineKm(gps[i - 1].lat, gps[i - 1].lng, p.lat, p.lng);
        cumDist += segKm;
        if (!derivedSpd || derivedSpd <= 0) {
          const dt = Math.max(1, p.t - gps[i - 1].t);
          derivedSpd = (segKm / dt) * 3600;
        }
      }
      return { ...p, spd: derivedSpd, cumKm: cumDist };
    });

    // Moving-average smoothed coordinates so follow-cam glides smoothly around corners
    const smoothRadius = Math.min(6, Math.max(2, Math.floor(enriched.length / 25)));
    const smoothCoords: [number, number][] = enriched.map((_, idx) => {
      let sumLng = 0;
      let sumLat = 0;
      let count = 0;
      const lo = Math.max(0, idx - smoothRadius);
      const hi = Math.min(enriched.length - 1, idx + smoothRadius);
      for (let j = lo; j <= hi; j += 1) {
        sumLng += enriched[j].lng;
        sumLat += enriched[j].lat;
        count += 1;
      }
      return [sumLng / count, sumLat / count];
    });

    const totalGpsKm = cumDist;
    const targetKm = metrics.distanceKm && metrics.distanceKm > 0 ? metrics.distanceKm : totalGpsKm;
    const distScale = totalGpsKm > 0.01 ? targetKm / totalGpsKm : 1;

    const hrs = enriched.map((p) => p.hr).filter((v): v is number => typeof v === 'number' && v > 0);
    const minHr = hrs.length ? Math.min(...hrs) : 110;
    const maxHr = hrs.length ? Math.max(...hrs) : 185;

    const movingSpds = enriched
      .map((p) => p.spd)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 2.0)
      .sort((a, b) => a - b);
    const minSpd =
      movingSpds.length >= 4
        ? movingSpds[Math.floor(movingSpds.length * 0.1)]
        : movingSpds[0] ?? 6;
    const maxSpd =
      movingSpds.length >= 4
        ? movingSpds[Math.min(movingSpds.length - 1, Math.floor(movingSpds.length * 0.95))]
        : movingSpds[movingSpds.length - 1] ?? 14;

    return {
      points: enriched.map((p) => ({ ...p, distKm: p.cumKm * distScale })),
      smoothCoords,
      bounds: [
        [minLng, minLat],
        [maxLng, maxLat],
      ] as [[number, number], [number, number]],
      center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2] as [number, number],
      totalKm: targetKm,
      totalSec: metrics.durationSec || enriched[enriched.length - 1].t || durationMin * 60,
      minHr,
      maxHr,
      minSpd,
      maxSpd: maxSpd > minSpd + 0.5 ? maxSpd : minSpd + 2,
    };
  }, [series, metrics.distanceKm, metrics.durationSec, durationMin]);

  const getSafePadding = useCallback(() => {
    const el = mapContainerRef.current;
    if (!el) return { top: 60, bottom: 110, left: 24, right: 24 };
    const rect = el.getBoundingClientRect();
    const topRatio = aspect === 'story' ? 190 / 1280 : 120 / canvasH;
    const bottomRatio = aspect === 'story' ? 320 / 1280 : 230 / canvasH;
    const sideRatio = 68 / canvasW;
    return {
      top: Math.round(rect.height * topRatio),
      bottom: Math.round(rect.height * bottomRatio),
      left: Math.round(rect.width * sideRatio),
      right: Math.round(rect.width * sideRatio),
    };
  }, [aspect, canvasW, canvasH]);

  const computeOverviewCamera = useCallback(() => {
    const map = mapInstanceRef.current;
    const el = mapContainerRef.current;
    if (!map || !el || !track) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const padding = getSafePadding();
    const cam = map.cameraForBounds(track.bounds, { padding, maxZoom: 16.5 });
    if (cam?.center && typeof cam.zoom === 'number') {
      const c: [number, number] = Array.isArray(cam.center)
        ? [cam.center[0], cam.center[1]]
        : ['lng' in cam.center ? cam.center.lng : cam.center.lon, cam.center.lat];
      overviewCamRef.current = { center: c, zoom: cam.zoom };
      return { ...overviewCamRef.current, padding };
    }
    return { center: track.center, zoom: 14.5, padding };
  }, [track, getSafePadding]);

  const fitRouteInView = useCallback(
    (animate = true) => {
      const map = mapInstanceRef.current;
      if (!map || !track) return;
      const ov = computeOverviewCamera();
      if (!ov) return;
      if (animate) {
        map.easeTo({
          center: ov.center,
          zoom: ov.zoom,
          pitch: 0,
          bearing: 0,
          padding: ov.padding,
          duration: 360,
        });
      } else {
        map.jumpTo({
          center: ov.center,
          zoom: ov.zoom,
          pitch: 0,
          bearing: 0,
          padding: ov.padding,
        });
      }
    },
    [track, computeOverviewCamera]
  );

  // Move live MapLibre camera for dynamic follow-cam or 3D aerial orbit
  const applyCameraForProgress = useCallback(
    (p: number, modeOverride?: CameraMode) => {
      const mode = modeOverride ?? cameraModeRef.current;
      if (mode === 'static') return;
      const map = mapInstanceRef.current;
      if (!map || !track) return;

      const padding = getSafePadding();
      const ov = overviewCamRef.current || computeOverviewCamera() || { center: track.center, zoom: 14.4 };
      const clampedP = Math.max(0, Math.min(1, p));

      if (mode === 'orbit3d') {
        const bearing = -34 + clampedP * 68;
        map.jumpTo({
          center: ov.center,
          zoom: Math.max(10.5, ov.zoom - 0.14),
          pitch: 56,
          bearing,
          padding,
        });
        return;
      }

      // mode === 'follow': close-up tilted chase cam along smoothed runner path,
      // then dramatic smooth zoom-out reveal during the final 15% (0.85 -> 1.0)
      const coords = track.smoothCoords;
      const maxF = clampedP * (coords.length - 1);
      const i0 = Math.floor(maxF);
      const i1 = Math.min(coords.length - 1, i0 + 1);
      const frac = maxF - i0;
      const headLng = coords[i0][0] + (coords[i1][0] - coords[i0][0]) * frac;
      const headLat = coords[i0][1] + (coords[i1][1] - coords[i0][1]) * frac;

      const followZoom = Math.min(16.6, Math.max(ov.zoom + 1.35, 15.6));
      const revealStart = 0.85;

      if (clampedP <= revealStart) {
        const t = clampedP / revealStart;
        map.jumpTo({
          center: [headLng, headLat],
          zoom: followZoom,
          pitch: 44,
          bearing: -12 + t * 24,
          padding,
        });
      } else {
        const k = easeInOutCubic((clampedP - revealStart) / (1 - revealStart));
        const cx = headLng + (ov.center[0] - headLng) * k;
        const cy = headLat + (ov.center[1] - headLat) * k;
        const z = followZoom + (ov.zoom - followZoom) * k;
        const pitch = 44 * (1 - k);
        const bearing = 12 * (1 - k);
        map.jumpTo({
          center: [cx, cy],
          zoom: z,
          pitch,
          bearing,
          padding,
        });
      }
    },
    [track, getSafePadding, computeOverviewCamera]
  );

  // Mount live interactive Strava-style dark vector MapLibre instance inside the preview frame
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || !track) return;

    let cancelled = false;
    let map: MapLibreMap | null = null;
    setMapReady(false);
    setMapError(null);

    import('../lib/stravaDarkMap')
      .then(async (mod) => {
        const style = await mod.getStravaDarkStyle(true);
        if (cancelled) return;

        map = mod.createLiveStravaMap({
          container,
          style,
          center: track.center,
          zoom: 14.5,
          interactive: true,
        });
        mapInstanceRef.current = map;

        // Keep transparent route canvas 100% pixel-locked to WebGL map on every render frame
        const syncOverlayCanvas = () => {
          if (recordingRef.current) return;
          const c = overlayCanvasRef.current;
          const ctx = c?.getContext('2d');
          if (ctx && drawOverlayRef.current) {
            drawOverlayRef.current(ctx, progressRef.current, true);
          }
        };

        map.on('render', syncOverlayCanvas);
        map.on('resize', () => {
          computeOverviewCamera();
          setMapTick((n) => n + 1);
        });

        map.once('load', () => {
          if (cancelled || !map) return;
          setMapReady(true);
          fitRouteInView(false);
          if (cameraModeRef.current !== 'static') {
            applyCameraForProgress(progressRef.current);
          }
          setMapTick((n) => n + 1);
        });

        map.on('error', (ev) => {
          const msg = ev?.error?.message || '';
          if (msg && !msg.includes('sprite') && !msg.includes('glyph')) {
            setMapError(`地圖載入異常：${msg}`);
          }
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setMapError(err instanceof Error ? err.message : '無法初始化向量地圖');
        }
      });

    return () => {
      cancelled = true;
      mapInstanceRef.current = null;
      if (map) {
        try {
          map.remove();
        } catch {
          // ignore
        }
      }
    };
    // Only recreate map if the underlying track changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track]);

  // Resize & re-fit map smoothly when aspect ratio or cleanMode changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;
    const id = window.setTimeout(() => {
      map.resize();
      computeOverviewCamera();
      if (cameraModeRef.current === 'static') {
        fitRouteInView(false);
      } else {
        applyCameraForProgress(progressRef.current);
      }
      setMapTick((n) => n + 1);
    }, 60);
    return () => window.clearTimeout(id);
  }, [aspect, cleanMode, mapReady, computeOverviewCamera, fitRouteInView, applyCameraForProgress]);

  // Toggle road/park labels instantly without reloading map or losing zoom/pan!
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;
    try {
      const style = map.getStyle();
      if (!style?.layers) return;
      for (const layer of style.layers) {
        if (layer.type === 'symbol') {
          map.setLayoutProperty(layer.id, 'visibility', showLabels ? 'visible' : 'none');
        }
      }
    } catch {
      // ignore if style still transitioning
    }
  }, [showLabels, mapReady]);

  // Project track points into target canvasW x canvasH coordinates using the LIVE map viewport
  const projectPointsToCanvas = useCallback((): {
    x: number;
    y: number;
    t: number;
    hr?: number;
    cad?: number;
    spd?: number;
    distKm: number;
  }[] => {
    if (!track) return [];
    const map = mapInstanceRef.current;
    const el = mapContainerRef.current;

    if (map && el) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const sx = canvasW / rect.width;
        const sy = canvasH / rect.height;
        return track.points.map((p) => {
          const pt = map.project([p.lng, p.lat]);
          return {
            x: pt.x * sx,
            y: pt.y * sy,
            t: p.t,
            hr: p.hr,
            cad: p.cad,
            spd: p.spd,
            distKm: p.distKm,
          };
        });
      }
    }

    // Fallback normalized projection before map finishes loading
    const [[minLng, minLat], [maxLng, maxLat]] = track.bounds;
    const topSafe = aspect === 'story' ? 190 : 120;
    const bottomSafe = aspect === 'story' ? 320 : 230;
    const sideSafe = 68;
    const availW = canvasW - sideSafe * 2;
    const availH = canvasH - topSafe - bottomSafe;
    const spanLng = Math.max(0.0001, maxLng - minLng);
    const spanLat = Math.max(0.0001, maxLat - minLat);
    const cosLat = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const scale = Math.min(availW / (spanLng * cosLat), availH / spanLat);
    const midLng = (minLng + maxLng) / 2;
    const midLat = (minLat + maxLat) / 2;
    const cx = canvasW / 2;
    const cy = topSafe + availH / 2;

    return track.points.map((p) => ({
      x: cx + (p.lng - midLng) * cosLat * scale,
      y: cy - (p.lat - midLat) * scale,
      t: p.t,
      hr: p.hr,
      cad: p.cad,
      spd: p.spd,
      distKm: p.distKm,
    }));
  }, [track, canvasW, canvasH, aspect]);

  // Draw route + glowing comet + top header + legend + bottom frosted HUD card onto any 2D canvas
  const drawOverlay = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      p: number,
      clearFirst: boolean,
      projectedOverride?: ReturnType<typeof projectPointsToCanvas>
    ) => {
      if (!track) return;
      const pts = projectedOverride || projectPointsToCanvas();
      if (pts.length < 2) return;

      const themeSpec = ROUTE_THEMES.find((t) => t.id === routeTheme) || ROUTE_THEMES[0];

      if (clearFirst) {
        ctx.clearRect(0, 0, canvasW, canvasH);
      }

      // 1. Top & bottom subtle cinematic dark gradients for crisp text contrast
      const topH = aspect === 'story' ? 235 : 165;
      const topGrad = ctx.createLinearGradient(0, 0, 0, topH);
      topGrad.addColorStop(0, 'rgba(10, 14, 22, 0.88)');
      topGrad.addColorStop(0.6, 'rgba(10, 14, 22, 0.42)');
      topGrad.addColorStop(1, 'rgba(10, 14, 22, 0)');
      ctx.fillStyle = topGrad;
      ctx.fillRect(0, 0, canvasW, topH);

      const botH = aspect === 'story' ? 355 : 260;
      const botGrad = ctx.createLinearGradient(0, canvasH - botH, 0, canvasH);
      botGrad.addColorStop(0, 'rgba(10, 14, 22, 0)');
      botGrad.addColorStop(0.35, 'rgba(10, 14, 22, 0.65)');
      botGrad.addColorStop(1, 'rgba(10, 14, 22, 0.94)');
      ctx.fillStyle = botGrad;
      ctx.fillRect(0, canvasH - botH, canvasW, botH);

      // 2. Faint ghost preview of full route
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 1) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
        else ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // 3. Animated glowing neon route up to progress p
      const maxFloatIdx = Math.max(0, Math.min(pts.length - 1, p * (pts.length - 1)));
      const wholeIdx = Math.floor(maxFloatIdx);
      const frac = maxFloatIdx - wholeIdx;
      const nextIdx = Math.min(pts.length - 1, wholeIdx + 1);

      const headX = pts[wholeIdx].x + (pts[nextIdx].x - pts[wholeIdx].x) * frac;
      const headY = pts[wholeIdx].y + (pts[nextIdx].y - pts[wholeIdx].y) * frac;
      const headPoint = pts[wholeIdx];
      const interpDistKm =
        pts[wholeIdx].distKm + (pts[nextIdx].distKm - pts[wholeIdx].distKm) * frac;
      const interpSec = pts[wholeIdx].t + (pts[nextIdx].t - pts[wholeIdx].t) * frac;

      const getPointColor = (pt: { hr?: number; spd?: number }) => {
        if (routeTheme === 'pace') {
          return valueToGradientColor(pt.spd, track.minSpd, track.maxSpd);
        }
        if (routeTheme === 'hr') {
          return valueToGradientColor(pt.hr, track.minHr, track.maxHr);
        }
        return themeSpec.color;
      };

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (routeTheme === 'pace' || routeTheme === 'hr') {
        for (let i = 0; i < wholeIdx; i += 1) {
          const segColor = getPointColor(pts[i + 1]);
          ctx.beginPath();
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
          ctx.shadowColor = segColor;
          ctx.shadowBlur = 14;
          ctx.strokeStyle = segColor;
          ctx.lineWidth = 7;
          ctx.stroke();
        }
        if (frac > 0.001) {
          const segColor = getPointColor(headPoint);
          ctx.beginPath();
          ctx.moveTo(pts[wholeIdx].x, pts[wholeIdx].y);
          ctx.lineTo(headX, headY);
          ctx.shadowColor = segColor;
          ctx.shadowBlur = 14;
          ctx.strokeStyle = segColor;
          ctx.lineWidth = 7;
          ctx.stroke();
        }
      } else {
        const drawActivePath = () => {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i <= wholeIdx; i += 1) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.lineTo(headX, headY);
        };
        drawActivePath();
        ctx.shadowColor = themeSpec.glow;
        ctx.shadowBlur = 22;
        ctx.strokeStyle = themeSpec.color;
        ctx.lineWidth = 7.5;
        ctx.stroke();

        drawActivePath();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#FFFFFF';
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
      ctx.restore();

      // 4. Start marker (green glow)
      ctx.save();
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = '#22C55E';
      ctx.shadowColor = '#22C55E';
      ctx.shadowBlur = 14;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
      ctx.restore();

      // 5. Leading comet dot
      const headColor = p >= 0.995 ? '#F43F5E' : getPointColor(headPoint);
      ctx.save();
      const pulseR = 14 + Math.sin(p * Math.PI * 16) * 3;
      ctx.beginPath();
      ctx.arc(headX, headY, pulseR, 0, Math.PI * 2);
      ctx.fillStyle = headColor;
      ctx.globalAlpha = 0.34;
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(headX, headY, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = headColor;
      ctx.shadowBlur = 18;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = headColor;
      ctx.stroke();
      ctx.restore();

      // 6. Top Header Typography
      const padX = 42;
      const topY = aspect === 'story' ? 68 : 42;

      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      drawRoundedRect(ctx, padX, topY, 134, 34, 17);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.font = '700 17px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(`⌚ ${sportName}`, padX + 16, topY + 23);

      ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
      ctx.font = '600 18px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(
        `${workoutDate}${metrics.startTime ? ` · ${metrics.startTime}` : ''}`,
        padX + 148,
        topY + 23
      );

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 32px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      const displayTitle = title.length > 18 ? `${title.slice(0, 18)}…` : title;
      ctx.fillText(displayTitle, padX, topY + 76);
      ctx.restore();

      // 7. Bottom Frosted Night Stats Card + Pace Sparkline
      const cardH = aspect === 'story' ? 248 : 194;
      const cardY = canvasH - cardH - (aspect === 'story' ? 48 : 28);
      const cardW = canvasW - padX * 2;

      if (routeTheme === 'pace' || routeTheme === 'hr') {
        const legW = 216;
        const legH = 26;
        const legX = padX + cardW - legW;
        const legY = cardY - legH - 12;
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.76)';
        drawRoundedRect(ctx, legX, legY, legW, legH, 13);
        ctx.fill();

        const barX = legX + 44;
        const barY = legY + 10;
        const barW = 126;
        const barGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
        barGrad.addColorStop(0, '#38BDF8');
        barGrad.addColorStop(0.33, '#34D399');
        barGrad.addColorStop(0.66, '#FACC15');
        barGrad.addColorStop(0.85, '#FB923C');
        barGrad.addColorStop(1, '#F43F5E');
        ctx.fillStyle = barGrad;
        drawRoundedRect(ctx, barX, barY, barW, 6, 3);
        ctx.fill();

        ctx.fillStyle = '#CBD5E1';
        ctx.font = '600 12px system-ui, -apple-system, "Noto Sans TC", sans-serif';
        ctx.fillText(routeTheme === 'pace' ? '慢' : '低', legX + 16, legY + 17);
        ctx.textAlign = 'right';
        ctx.fillText(routeTheme === 'pace' ? '快' : '高', legX + legW - 14, legY + 17);
        ctx.restore();
      }

      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, padX, cardY, cardW, cardH, 24);
      ctx.fill();
      ctx.stroke();

      const innerX = padX + 26;
      const row1Y = cardY + 52;
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 44px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(interpDistKm.toFixed(2), innerX, row1Y);
      const distWidth = ctx.measureText(interpDistKm.toFixed(2)).width;
      ctx.fillStyle = '#94A3B8';
      ctx.font = '700 20px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText('km', innerX + distWidth + 8, row1Y - 2);

      const rightX = padX + cardW - 26;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '700 32px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(formatClock(p >= 0.995 ? track.totalSec : interpSec), rightX, row1Y - 4);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '600 14px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText('運動時間', rightX, row1Y + 18);
      ctx.textAlign = 'left';

      const row2Y = cardY + (aspect === 'story' ? 114 : 100);
      const livePace =
        p >= 0.995
          ? metrics.avgPaceLabel || kmhToPace(metrics.avgSpeedKmh)
          : kmhToPace(headPoint.spd || metrics.avgSpeedKmh);
      const liveHr = p >= 0.995 ? metrics.averageHR || headPoint.hr : headPoint.hr || metrics.averageHR;
      const liveCad =
        p >= 0.995 ? metrics.avgCadence || headPoint.cad : headPoint.cad || metrics.avgCadence;

      const statCols = [
        { label: '配速', value: livePace.replace('/km', ''), unit: '/km', accent: '#38BDF8' },
        { label: '心率', value: liveHr ? String(Math.round(liveHr)) : '—', unit: 'bpm', accent: '#F43F5E' },
        {
          label: metrics.cadenceUnit === 'rpm' ? '踏頻' : '步頻',
          value: liveCad ? String(Math.round(liveCad)) : '—',
          unit: metrics.seriesCadenceUnit || metrics.cadenceUnit || 'spm',
          accent: '#C084FC',
        },
        {
          label: '消耗',
          value: metrics.calories ? String(Math.round(metrics.calories * Math.max(0.05, p))) : '—',
          unit: 'kcal',
          accent: '#FB923C',
        },
      ];

      const colW = (cardW - 52) / statCols.length;
      statCols.forEach((col, i) => {
        const cx = innerX + i * colW;
        ctx.fillStyle = '#94A3B8';
        ctx.font = '600 13px system-ui, -apple-system, "Noto Sans TC", sans-serif';
        ctx.fillText(col.label, cx, row2Y);
        ctx.fillStyle = col.accent;
        ctx.font = '800 22px system-ui, -apple-system, "Noto Sans TC", sans-serif';
        ctx.fillText(col.value, cx, row2Y + 26);
        const vw = ctx.measureText(col.value).width;
        ctx.fillStyle = '#94A3B8';
        ctx.font = '600 12px system-ui, -apple-system, "Noto Sans TC", sans-serif';
        ctx.fillText(col.unit, cx + vw + 3, row2Y + 25);
      });

      // Bottom glowing Pace Curve
      if (aspect === 'story' || aspect === 'post') {
        const spX = innerX;
        const spW = cardW - 52;
        const spH = aspect === 'story' ? 56 : 36;
        const spY = cardY + cardH - spH - 22;

        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        drawRoundedRect(ctx, spX, spY, spW, spH, 10);
        ctx.fill();

        const spdRange = Math.max(1.5, track.maxSpd - track.minSpd);
        const padBottomSp = 7;
        const padTopSp = aspect === 'story' ? 16 : 8;
        const usableH = Math.max(8, spH - padTopSp - padBottomSp);

        const spCoords: { x: number; y: number }[] = [];
        for (let i = 0; i <= wholeIdx; i += 1) {
          const sVal = pts[i].spd;
          if (typeof sVal !== 'number' || !Number.isFinite(sVal) || sVal <= 0.3) continue;
          const clampedRatio = Math.max(0, Math.min(1, (sVal - track.minSpd) / spdRange));
          const sx = spX + 8 + (i / (pts.length - 1)) * (spW - 16);
          const sy = spY + spH - padBottomSp - clampedRatio * usableH;
          spCoords.push({ x: sx, y: sy });
        }

        if (spCoords.length >= 2) {
          const strokeGrad = ctx.createLinearGradient(0, spY + spH - padBottomSp, 0, spY + padTopSp);
          strokeGrad.addColorStop(0, '#38BDF8');
          strokeGrad.addColorStop(0.35, '#34D399');
          strokeGrad.addColorStop(0.68, '#FACC15');
          strokeGrad.addColorStop(0.88, '#FB923C');
          strokeGrad.addColorStop(1, '#F43F5E');

          const areaGrad = ctx.createLinearGradient(0, spY + padTopSp, 0, spY + spH);
          areaGrad.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
          areaGrad.addColorStop(1, 'rgba(56, 189, 248, 0.01)');

          ctx.beginPath();
          spCoords.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.lineTo(spCoords[spCoords.length - 1].x, spY + spH - 3);
          ctx.lineTo(spCoords[0].x, spY + spH - 3);
          ctx.closePath();
          ctx.fillStyle = areaGrad;
          ctx.fill();

          ctx.beginPath();
          spCoords.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.strokeStyle = strokeGrad;
          ctx.lineWidth = 2.6;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.shadowColor = '#38BDF8';
          ctx.shadowBlur = 8;
          ctx.stroke();
          ctx.shadowBlur = 0;

          const tip = spCoords[spCoords.length - 1];
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, 3.6, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.shadowColor = '#38BDF8';
          ctx.shadowBlur = 10;
          ctx.fill();
          ctx.shadowBlur = 0;
        }

        if (aspect === 'story') {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
          ctx.font = '600 10.5px system-ui, -apple-system, "Noto Sans TC", sans-serif';
          ctx.fillText('配速曲線（越高越快）', spX + 10, spY + 13);
        }
      }

      ctx.fillStyle = 'rgba(148, 163, 184, 0.52)';
      ctx.font = '600 12px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('生活管家 · Garmin 夜景路線', padX + cardW - 22, cardY + cardH - 8);
      ctx.restore();
    },
    [track, projectPointsToCanvas, routeTheme, canvasW, canvasH, aspect, sportName, workoutDate, metrics, title]
  );

  drawOverlayRef.current = drawOverlay;

  // Playback loop on transparent overlay canvas + live animated camera
  useEffect(() => {
    const drawCurrent = (p: number) => {
      const c = overlayCanvasRef.current;
      const ctx = c?.getContext('2d');
      if (ctx) drawOverlay(ctx, p, true);
    };

    if (!playing || recording) {
      drawCurrent(progressRef.current);
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dtSec = (now - lastTs) / 1000;
      lastTs = now;

      let next = progressRef.current + dtSec / animDurationSec;
      if (next >= 1) {
        next = 1;
        progressRef.current = 1;
        setProgress(1);
        applyCameraForProgress(1);
        drawCurrent(1);
        setPlaying(false);
        return;
      }

      progressRef.current = next;
      setProgress(next);
      applyCameraForProgress(next);
      drawCurrent(next);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, recording, animDurationSec, drawOverlay, applyCameraForProgress, mapTick]);

  // Redraw overlay whenever user pans/zooms map or scrubs progress while paused
  useEffect(() => {
    if (!playing && !recording) {
      const c = overlayCanvasRef.current;
      const ctx = c?.getContext('2d');
      if (ctx) drawOverlay(ctx, progress, true);
    }
  }, [progress, playing, recording, drawOverlay, mapTick]);

  function handleReplay(modeOverride?: CameraMode) {
    progressRef.current = 0;
    setProgress(0);
    if ((modeOverride ?? cameraModeRef.current) !== 'static') {
      applyCameraForProgress(0, modeOverride);
    }
    setPlaying(true);
  }

  function handleCameraModeChange(nextMode: CameraMode) {
    cameraModeRef.current = nextMode;
    setCameraMode(nextMode);
    if (nextMode === 'static') {
      fitRouteInView(true);
    } else {
      handleReplay(nextMode);
    }
  }

  function captureMapBackdrop(): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = canvasW;
    out.height = canvasH;
    const ctx = out.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#252C36';
      ctx.fillRect(0, 0, canvasW, canvasH);
      const map = mapInstanceRef.current;
      if (map) {
        try {
          map.triggerRepaint();
          const glCanvas = map.getCanvas();
          ctx.drawImage(glCanvas, 0, 0, canvasW, canvasH);
        } catch {
          // keep slate background if WebGL canvas unavailable
        }
      }
    }
    return out;
  }

  function handleDownloadPng() {
    setProgress(1);
    setPlaying(false);
    if (cameraModeRef.current !== 'static') {
      applyCameraForProgress(1);
    }
    const backdrop = captureMapBackdrop();
    const ctx = backdrop.getContext('2d');
    if (!ctx) return;
    drawOverlay(ctx, 1, false);
    try {
      const dataUrl = backdrop.toDataURL('image/png');
      const a = document.createElement('a');
      const safeName = `${workoutDate}-${title}`.replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
      a.href = dataUrl;
      a.download = `${safeName}-night-route.png`;
      a.click();
      setRecordMsg('已依目前視角下載高畫質夜景圖（PNG）！');
    } catch {
      setRecordMsg('匯出失敗，請改用「純淨」直接截圖');
    }
  }

  async function handleRecordVideo() {
    if (typeof MediaRecorder === 'undefined') {
      setRecordMsg('此瀏覽器不支援直接錄影，可點「純淨」用手機內建螢幕錄影！');
      return;
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

    const activeCamera = cameraModeRef.current;
    const isDynamicCam = activeCamera !== 'static';
    const modeLabel =
      activeCamera === 'follow' ? '動態跟拍' : activeCamera === 'orbit3d' ? '3D 航拍' : '夜景';

    setRecording(true);
    recordingRef.current = true;
    setPlaying(false);
    setRecordMsg(`正在錄製 ${animDurationSec} 秒${modeLabel}動態影片…`);

    try {
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = canvasW;
      exportCanvas.height = canvasH;
      const exportCtx = exportCanvas.getContext('2d');
      if (!exportCtx || typeof exportCanvas.captureStream !== 'function') {
        throw new Error('瀏覽器不支援 Canvas 錄影');
      }

      const mapBackdrop = !isDynamicCam ? captureMapBackdrop() : null;
      const lockedProjected = !isDynamicCam ? projectPointsToCanvas() : undefined;

      const stream = exportCanvas.captureStream(30);
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 4_500_000,
      });

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const stoppedPromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
        };
      });

      const waitForMapRender = (m: MapLibreMap) =>
        new Promise<void>((res) => {
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            m.off('render', done);
            res();
          };
          m.once('render', done);
          window.setTimeout(done, 45);
        });

      const waitNextRaf = () => new Promise<number>((res) => requestAnimationFrame(res));

      recorder.start();

      const totalAnimMs = animDurationSec * 1000;
      const holdEndMs = 1200;
      const startMs = performance.now();

      if (!isDynamicCam && mapBackdrop) {
        await new Promise<void>((resolve) => {
          const tick = (now: number) => {
            const elapsed = now - startMs;
            const p = Math.min(1, elapsed / totalAnimMs);
            progressRef.current = p;
            setProgress(p);

            exportCtx.drawImage(mapBackdrop, 0, 0, canvasW, canvasH);
            drawOverlay(exportCtx, p, false, lockedProjected);

            const prevCtx = overlayCanvasRef.current?.getContext('2d');
            if (prevCtx) drawOverlay(prevCtx, p, true, lockedProjected);

            if (elapsed < totalAnimMs + holdEndMs) {
              requestAnimationFrame(tick);
            } else {
              resolve();
            }
          };
          requestAnimationFrame(tick);
        });
      } else {
        // Dynamic follow-cam or 3D aerial orbit: move live WebGL camera & composite pixel-locked frames
        const map = mapInstanceRef.current;
        while (true) {
          const now = await waitNextRaf();
          const elapsed = now - startMs;
          const p = Math.min(1, elapsed / totalAnimMs);
          progressRef.current = p;
          setProgress(p);

          if (map) {
            applyCameraForProgress(p, activeCamera);
            map.triggerRepaint();
            await waitForMapRender(map);
          }

          exportCtx.fillStyle = '#252C36';
          exportCtx.fillRect(0, 0, canvasW, canvasH);
          if (map) {
            try {
              exportCtx.drawImage(map.getCanvas(), 0, 0, canvasW, canvasH);
            } catch {
              // ignore WebGL transient read failure
            }
          }
          drawOverlay(exportCtx, p, false);

          const prevCtx = overlayCanvasRef.current?.getContext('2d');
          if (prevCtx) drawOverlay(prevCtx, p, true);

          if (elapsed >= totalAnimMs + holdEndMs) {
            break;
          }
        }
      }

      recorder.stop();
      const blob = await stoppedPromise;
      const ext = (mimeType || '').includes('mp4') ? 'mp4' : 'webm';
      const url = URL.createObjectURL(blob);
      const safeName = `${workoutDate}-${title}`.replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName}-night-run.${ext}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);

      setRecordMsg(`已下載${modeLabel}影片（.${ext}），可直接發 IG 限動／Reels！`);
    } catch (err) {
      setRecordMsg(
        err instanceof Error
          ? `錄影失敗（${err.message}），可改用「純淨播放」搭配手機螢幕錄影`
          : '錄影失敗，可改用「純淨播放」搭配手機螢幕錄影'
      );
    } finally {
      recordingRef.current = false;
      setRecording(false);
    }
  }

  if (!track) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'rgba(4, 7, 15, 0.94)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: cleanMode ? 0 : '10px 12px calc(14px + env(safe-area-inset-bottom, 0px))',
        overflowY: 'auto',
      }}
      onClick={() => {
        if (cleanMode) setCleanMode(false);
      }}
    >
      {/* Top Bar */}
      {!cleanMode && (
        <div
          style={{
            width: '100%',
            maxWidth: 440,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
            color: '#F8FAFC',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 15 }}>
              <Sparkles size={15} style={{ color: '#38BDF8' }} />
              動態夜景 PO 文
            </div>
            <span style={{ fontSize: 11, color: '#64748B', paddingLeft: 21 }}>
              {cameraMode === 'static'
                ? '雙指縮放 · 拖曳調整擷取範圍'
                : cameraMode === 'follow'
                  ? '鏡頭動態跟拍中 · 尾段自動拉遠揭曉全路線'
                  : '3D 俯視航拍中 · 錄製影片會同步保留運鏡'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉夜景動畫"
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.16)',
              background: 'rgba(255,255,255,0.08)',
              color: '#FFFFFF',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={17} />
          </button>
        </div>
      )}

      {/* Live Interactive Vector Map + Transparent Glowing Route Canvas Frame */}
      <div
        style={{
          position: 'relative',
          height: cleanMode ? '94dvh' : '56dvh',
          maxWidth: cleanMode ? '100vw' : 'calc(100vw - 24px)',
          aspectRatio: `${canvasW} / ${canvasH}`,
          borderRadius: cleanMode ? 0 : 18,
          overflow: 'hidden',
          background: '#252C36',
          boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
          border: cleanMode ? 'none' : '1px solid rgba(148,163,184,0.22)',
          flexShrink: 0,
        }}
        onClick={(e) => {
          if (!cleanMode) e.stopPropagation();
        }}
      >
        {/* Layer 1: Real visible interactive MapLibre vector map (drag & pinch-to-zoom!) */}
        <div
          ref={mapContainerRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            zIndex: 1,
          }}
        />

        {/* Layer 2: Transparent glowing animated route + HUD overlay */}
        <canvas
          ref={overlayCanvasRef}
          width={canvasW}
          height={canvasH}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            zIndex: 2,
            pointerEvents: 'none',
            display: 'block',
          }}
        />

        {/* Floating Zoom In / Zoom Out / Recenter Controls (shown in static mode, never exported) */}
        {!cleanMode && !recording && cameraMode === 'static' && (
          <div
            style={{
              position: 'absolute',
              right: 10,
              top: '34%',
              zIndex: 4,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <button
              type="button"
              onClick={() => mapInstanceRef.current?.zoomIn({ duration: 220 })}
              aria-label="放大地圖"
              title="放大擷取範圍"
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(15, 23, 42, 0.76)',
                color: '#F8FAFC',
                display: 'grid',
                placeItems: 'center',
                backdropFilter: 'blur(6px)',
                cursor: 'pointer',
              }}
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              onClick={() => mapInstanceRef.current?.zoomOut({ duration: 220 })}
              aria-label="縮小地圖"
              title="縮小擷取範圍"
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(15, 23, 42, 0.76)',
                color: '#F8FAFC',
                display: 'grid',
                placeItems: 'center',
                backdropFilter: 'blur(6px)',
                cursor: 'pointer',
              }}
            >
              <Minus size={16} />
            </button>
            <button
              type="button"
              onClick={() => fitRouteInView(true)}
              aria-label="重置置中"
              title="自動置中路線"
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(15, 23, 42, 0.76)',
                color: '#38BDF8',
                display: 'grid',
                placeItems: 'center',
                backdropFilter: 'blur(6px)',
                cursor: 'pointer',
              }}
            >
              <Crosshair size={15} />
            </button>
          </div>
        )}

        {/* Loading or Error badge */}
        {!mapReady && !mapError && (
          <div
            style={{
              position: 'absolute',
              top: 10,
              right: 10,
              zIndex: 4,
              padding: '3px 9px',
              borderRadius: 999,
              background: 'rgba(15,23,42,0.8)',
              color: '#94A3B8',
              fontSize: 10.5,
              pointerEvents: 'none',
            }}
          >
            載入夜景街道中…
          </div>
        )}
        {mapError && (
          <div
            style={{
              position: 'absolute',
              top: 10,
              left: 10,
              right: 10,
              zIndex: 5,
              padding: '6px 10px',
              borderRadius: 10,
              background: 'rgba(127, 29, 29, 0.9)',
              color: '#FECACA',
              fontSize: 11,
            }}
          >
            {mapError}
          </div>
        )}
      </div>

      {cleanMode && (
        <div
          style={{
            position: 'fixed',
            bottom: 18,
            left: '50%',
            transform: 'translateX(-50%)',
            fontSize: 11,
            color: 'rgba(255,255,255,0.45)',
            pointerEvents: 'none',
          }}
        >
          點一下畫面退出純淨模式
        </div>
      )}

      {/* Clean Organized Controls */}
      {!cleanMode && (
        <div
          style={{
            width: '100%',
            maxWidth: 440,
            marginTop: 10,
            background: 'rgba(15, 23, 42, 0.92)',
            border: '1px solid rgba(148, 163, 184, 0.18)',
            borderRadius: 18,
            padding: '11px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 9,
            color: '#E2E8F0',
          }}
        >
          {/* Row 1: Playback Scrubber */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              disabled={recording}
              onClick={() => {
                if (progress >= 0.995) handleReplay();
                else setPlaying((p) => !p);
              }}
              style={{
                width: 32,
                height: 32,
                borderRadius: 10,
                border: 'none',
                background: '#38BDF8',
                color: '#082F49',
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              aria-label={playing ? '暫停' : '播放'}
            >
              {playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <button
              type="button"
              disabled={recording}
              onClick={() => handleReplay()}
              style={{
                width: 32,
                height: 32,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.12)',
                background: 'rgba(255,255,255,0.06)',
                color: '#CBD5E1',
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              aria-label="重播"
              title="重播"
            >
              <RotateCcw size={14} />
            </button>
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(progress * 1000)}
              disabled={recording}
              onChange={(e) => {
                setPlaying(false);
                const val = Number(e.target.value) / 1000;
                progressRef.current = val;
                setProgress(val);
                if (cameraModeRef.current !== 'static') {
                  applyCameraForProgress(val);
                }
              }}
              style={{ flex: 1, accentColor: '#38BDF8' }}
              aria-label="動畫進度"
            />
            <span
              style={{
                fontSize: 11,
                fontVariantNumeric: 'tabular-nums',
                color: '#94A3B8',
                minWidth: 34,
                textAlign: 'right',
              }}
            >
              {Math.round(progress * 100)}%
            </span>
          </div>

          {/* Row 2: Camera Mode Switcher (全景固定 / 動態跟拍 / 3D 航拍) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11.5,
                fontWeight: 600,
                color: '#94A3B8',
                whiteSpace: 'nowrap',
              }}
            >
              <Video size={13} style={{ color: '#38BDF8' }} />
              鏡頭
            </span>
            <div
              style={{
                flex: 1,
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                padding: 2,
                borderRadius: 10,
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(148,163,184,0.14)',
              }}
            >
              {CAMERA_MODES.map((m) => {
                const active = cameraMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={recording}
                    onClick={() => handleCameraModeChange(m.id)}
                    style={{
                      padding: '5px 6px',
                      borderRadius: 8,
                      fontSize: 11.5,
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      background: active
                        ? 'linear-gradient(135deg, rgba(14,165,233,0.32), rgba(99,102,241,0.32))'
                        : 'transparent',
                      color: active ? '#F8FAFC' : '#94A3B8',
                      boxShadow: active ? 'inset 0 0 0 1px rgba(56,189,248,0.45)' : 'none',
                    }}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: Aspect + Duration + Labels Toggle (single neat aligned bar) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
            {/* Segmented Aspect Ratio */}
            <div
              style={{
                display: 'inline-flex',
                padding: 2,
                borderRadius: 10,
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(148,163,184,0.14)',
              }}
            >
              {(Object.keys(ASPECT_CONFIG) as AspectPreset[]).map((k) => {
                const shortLabel = k === 'story' ? '9:16' : k === 'post' ? '4:5' : '1:1';
                const active = aspect === k;
                return (
                  <button
                    key={k}
                    type="button"
                    disabled={recording}
                    onClick={() => setAspect(k)}
                    title={ASPECT_CONFIG[k].label}
                    style={{
                      padding: '4px 9px',
                      borderRadius: 8,
                      fontSize: 11.5,
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      background: active ? 'rgba(56,189,248,0.22)' : 'transparent',
                      color: active ? '#7DD3FC' : '#94A3B8',
                    }}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Segmented Duration */}
            <div
              style={{
                display: 'inline-flex',
                padding: 2,
                borderRadius: 10,
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(148,163,184,0.14)',
              }}
            >
              {[5, 8, 12].map((sec) => {
                const active = animDurationSec === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    disabled={recording}
                    onClick={() => {
                      setAnimDurationSec(sec);
                      handleReplay();
                    }}
                    style={{
                      padding: '4px 8px',
                      borderRadius: 8,
                      fontSize: 11.5,
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      background: active ? 'rgba(167,139,250,0.24)' : 'transparent',
                      color: active ? '#DDD6FE' : '#94A3B8',
                    }}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>

            {/* Crisp Street Labels Toggle */}
            <button
              type="button"
              disabled={recording}
              onClick={() => setShowLabels((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '5px 9px',
                borderRadius: 10,
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
                border: showLabels
                  ? '1px solid rgba(52,211,153,0.45)'
                  : '1px solid rgba(148,163,184,0.2)',
                background: showLabels ? 'rgba(52,211,153,0.16)' : 'rgba(255,255,255,0.04)',
                color: showLabels ? '#6EE7B7' : '#94A3B8',
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: showLabels ? '#34D399' : '#64748B',
                }}
              />
              路名
            </button>
          </div>

          {/* Row 3: Route Color Palette (2 gradient pills + 4 neon swatches on ONE crisp row) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '6px 9px',
              borderRadius: 12,
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(148,163,184,0.12)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {ROUTE_THEMES.filter((t) => t.id === 'pace' || t.id === 'hr').map((t) => {
                const active = routeTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={recording}
                    onClick={() => setRouteTheme(t.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: active
                        ? '1.5px solid #38BDF8'
                        : '1px solid rgba(148,163,184,0.2)',
                      background: active ? 'rgba(56,189,248,0.18)' : 'transparent',
                      color: active ? '#FFFFFF' : '#94A3B8',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: '50%',
                        background:
                          'linear-gradient(135deg, #38BDF8, #34D399, #FACC15, #F43F5E)',
                      }}
                    />
                    {t.id === 'pace' ? '配速' : '心率'}
                  </button>
                );
              })}
            </div>

            <div
              style={{
                width: 1,
                height: 18,
                background: 'rgba(148,163,184,0.2)',
                flexShrink: 0,
              }}
            />

            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              {ROUTE_THEMES.filter((t) => t.id !== 'pace' && t.id !== 'hr').map((t) => {
                const active = routeTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={recording}
                    onClick={() => setRouteTheme(t.id)}
                    title={t.label}
                    aria-label={t.label}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      padding: 0,
                      border: active ? '2.5px solid #FFFFFF' : '1.5px solid rgba(255,255,255,0.22)',
                      background: t.color,
                      boxShadow: active ? `0 0 10px ${t.glow}` : 'none',
                      transform: active ? 'scale(1.12)' : 'scale(1)',
                      transition: 'transform 0.15s ease',
                      cursor: 'pointer',
                    }}
                  />
                );
              })}
            </div>
          </div>

          {recordMsg && (
            <div style={{ fontSize: 11.5, color: '#7DD3FC', textAlign: 'center', lineHeight: 1.35 }}>
              {recordMsg}
            </div>
          )}

          {/* Row 4: Primary Export Actions */}
          <div style={{ display: 'flex', gap: 7 }}>
            <button
              type="button"
              disabled={recording}
              onClick={() => void handleRecordVideo()}
              style={{
                flex: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '9px 12px',
                borderRadius: 12,
                border: 'none',
                background: 'linear-gradient(135deg, #0EA5E9, #6366F1)',
                color: '#FFFFFF',
                fontWeight: 700,
                fontSize: 13,
                cursor: recording ? 'wait' : 'pointer',
              }}
            >
              <Film size={15} />
              {recording ? '錄製影片中…' : '下載動態影片'}
            </button>

            <button
              type="button"
              disabled={recording}
              onClick={handleDownloadPng}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                padding: '9px 12px',
                borderRadius: 12,
                border: '1px solid rgba(148,163,184,0.24)',
                background: 'rgba(255,255,255,0.07)',
                color: '#F8FAFC',
                fontWeight: 600,
                fontSize: 12.5,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <ImageIcon size={14} /> 存圖
            </button>

            <button
              type="button"
              disabled={recording}
              onClick={() => {
                setCleanMode(true);
                handleReplay();
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                padding: '9px 11px',
                borderRadius: 12,
                border: '1px solid rgba(148,163,184,0.24)',
                background: 'rgba(255,255,255,0.07)',
                color: '#CBD5E1',
                fontWeight: 600,
                fontSize: 12.5,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              title="隱藏按鈕全螢幕重播，方便用手機內建螢幕錄影"
            >
              <EyeOff size={14} /> 純淨
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
