import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EyeOff,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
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

const TILE_SIZE = 256;

function projectWorld(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clampedSin = Math.max(-0.9999, Math.min(0.9999, sinLat));
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + clampedSin) / (1 - clampedSin)) / (4 * Math.PI)) * scale;
  return { x, y };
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
  [0.0, [56, 189, 248]], // #38BDF8 Sky Blue (slow / easy)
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

function valueToGradientColor(
  val: number | undefined,
  minVal: number,
  maxVal: number
): string {
  if (typeof val !== 'number' || !Number.isFinite(val) || maxVal <= minVal) {
    return '#38BDF8';
  }
  return ratioToGradientColor((val - minVal) / (maxVal - minVal));
}

interface LoadedTile {
  img: HTMLImageElement;
  x: number;
  y: number;
  needsInvert: boolean;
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
  const [animDurationSec, setAnimDurationSec] = useState<number>(6);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [playing, setPlaying] = useState<boolean>(true);
  const [progress, setProgress] = useState<number>(0);
  const [tilesReady, setTilesReady] = useState<boolean>(false);
  const [recording, setRecording] = useState<boolean>(false);
  const [recordMsg, setRecordMsg] = useState<string | null>(null);
  const [cleanMode, setCleanMode] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tilesRef = useRef<LoadedTile[]>([]);
  const vectorSnapRef = useRef<{
    canvas: HTMLCanvasElement;
    projected: { x: number; y: number }[];
  } | null>(null);
  const progressRef = useRef<number>(0);
  const playingRef = useRef<boolean>(true);

  progressRef.current = progress;
  playingRef.current = playing;

  const { w: canvasW, h: canvasH } = ASPECT_CONFIG[aspect];

  // Filter GPS points & precompute cumulative distances + pace/HR gradient bounds
  const track = useMemo(() => {
    const gps = series.filter(
      (p): p is GarminTrackPoint & { lat: number; lng: number } =>
        typeof p.lat === 'number' && typeof p.lng === 'number'
    );
    if (gps.length < 2) return null;

    let cumDist = 0;
    const enriched = gps.map((p, i) => {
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

    const totalGpsKm = cumDist;
    const targetKm = metrics.distanceKm && metrics.distanceKm > 0 ? metrics.distanceKm : totalGpsKm;
    const distScale = totalGpsKm > 0.01 ? targetKm / totalGpsKm : 1;

    const hrs = enriched.map((p) => p.hr).filter((v): v is number => typeof v === 'number' && v > 0);
    const minHr = hrs.length ? Math.min(...hrs) : 110;
    const maxHr = hrs.length ? Math.max(...hrs) : 185;

    // Use 10th-95th percentile of moving speeds so traffic-light stops don't flatten the pace gradient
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
      totalKm: targetKm,
      totalSec: metrics.durationSec || enriched[enriched.length - 1].t || durationMin * 60,
      minHr,
      maxHr,
      minSpd,
      maxSpd: maxSpd > minSpd + 0.5 ? maxSpd : minSpd + 2,
    };
  }, [series, metrics.distanceKm, metrics.durationSec, durationMin]);

  // Compute Web Mercator viewport & fallback tile URLs + padding for Strava Dark Vector Map
  const mapPlan = useMemo(() => {
    if (!track) return null;

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    for (const p of track.points) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }

    // Reserve top header + bottom HUD card area so route centers in the clean map zone
    const topSafe = aspect === 'story' ? 190 : 120;
    const bottomSafe = aspect === 'story' ? 320 : 230;
    const sideSafe = 68;
    const availW = canvasW - sideSafe * 2;
    const availH = canvasH - topSafe - bottomSafe;

    const maxZoomAllowed = showLabels ? 17 : 16;
    let zoom = maxZoomAllowed;
    for (let z = maxZoomAllowed; z >= 10; z -= 1) {
      const nw = projectWorld(maxLat, minLng, z);
      const se = projectWorld(minLat, maxLng, z);
      if (Math.abs(se.x - nw.x) <= availW && Math.abs(se.y - nw.y) <= availH) {
        zoom = z;
        break;
      }
      zoom = z;
    }

    const nw = projectWorld(maxLat, minLng, zoom);
    const se = projectWorld(minLat, maxLng, zoom);
    const routeCenterX = (nw.x + se.x) / 2;
    const routeCenterY = (nw.y + se.y) / 2;
    const targetCenterX = canvasW / 2;
    const targetCenterY = topSafe + availH / 2;
    const originX = routeCenterX - targetCenterX;
    const originY = routeCenterY - targetCenterY;

    const projected = track.points.map((p) => {
      const w = projectWorld(p.lat, p.lng, zoom);
      return {
        ...p,
        x: w.x - originX,
        y: w.y - originY,
      };
    });

    const maxTileIdx = Math.pow(2, zoom) - 1;
    const tileMinX = Math.max(0, Math.floor(originX / TILE_SIZE));
    const tileMaxX = Math.min(maxTileIdx, Math.floor((originX + canvasW) / TILE_SIZE));
    const tileMinY = Math.max(0, Math.floor(originY / TILE_SIZE));
    const tileMaxY = Math.min(maxTileIdx, Math.floor((originY + canvasH) / TILE_SIZE));

    const tileSpecs: { url: string; x: number; y: number; needsInvert: boolean }[] = [];
    for (let tx = tileMinX; tx <= tileMaxX; tx += 1) {
      for (let ty = tileMinY; ty <= tileMaxY; ty += 1) {
        tileSpecs.push({
          url: showLabels
            ? `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`
            : `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${zoom}/${ty}/${tx}`,
          x: tx * TILE_SIZE - originX,
          y: ty * TILE_SIZE - originY,
          needsInvert: showLabels,
        });
      }
    }

    return {
      projected,
      tileSpecs,
      padding: { top: topSafe, bottom: bottomSafe, left: sideSafe, right: sideSafe },
    };
  }, [track, aspect, canvasW, canvasH, showLabels]);

  // Primary: render clean Strava-style dark vector map via MapLibre + OpenFreeMap
  // Fallback: raster tiles if WebGL or OpenFreeMap is unavailable
  useEffect(() => {
    if (!mapPlan || !track) return;
    let cancelled = false;
    setTilesReady(false);
    vectorSnapRef.current = null;
    tilesRef.current = [];

    const loadFallbackTiles = () => {
      const loaded: LoadedTile[] = [];
      let settled = 0;
      const total = mapPlan.tileSpecs.length;
      const finishOne = () => {
        settled += 1;
        if (!cancelled) {
          tilesRef.current = [...loaded];
          if (settled >= total) {
            setTilesReady(true);
          }
        }
      };
      for (const spec of mapPlan.tileSpecs) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          loaded.push({ img, x: spec.x, y: spec.y, needsInvert: spec.needsInvert });
          finishOne();
        };
        img.onerror = () => {
          finishOne();
        };
        img.src = spec.url;
      }
    };

    import('../lib/stravaDarkMap')
      .then((m) =>
        m.renderStravaDarkMapSnapshot({
          width: canvasW,
          height: canvasH,
          points: track.points,
          padding: mapPlan.padding,
          showLabels,
        })
      )
      .then((snap) => {
        if (cancelled) return;
        vectorSnapRef.current = snap;
        setTilesReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          loadFallbackTiles();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mapPlan, track, canvasW, canvasH, showLabels]);

  // Render a single animation frame at progress p in [0, 1]
  const drawFrame = useCallback(
    (p: number) => {
      const canvas = canvasRef.current;
      if (!canvas || !mapPlan || !track) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const vecSnap = vectorSnapRef.current;
      const pts =
        vecSnap && vecSnap.projected.length === mapPlan.projected.length
          ? mapPlan.projected.map((orig, idx) => ({
              ...orig,
              x: vecSnap.projected[idx].x,
              y: vecSnap.projected[idx].y,
            }))
          : mapPlan.projected;
      const themeSpec = ROUTE_THEMES.find((t) => t.id === routeTheme) || ROUTE_THEMES[0];

      // 1. Deep Strava night slate base background
      ctx.fillStyle = '#252C36';
      ctx.fillRect(0, 0, canvasW, canvasH);

      // 2. Crisp Strava-style vector map snapshot (or raster fallback)
      if (vecSnap) {
        ctx.drawImage(vecSnap.canvas, 0, 0, canvasW, canvasH);
      } else if (tilesRef.current.length > 0) {
        ctx.save();
        if (tilesRef.current[0]?.needsInvert) {
          ctx.filter =
            'invert(100%) hue-rotate(180deg) brightness(0.78) contrast(1.08) saturate(0.65)';
        } else {
          ctx.filter = 'brightness(0.88) contrast(1.12)';
        }
        for (const tile of tilesRef.current) {
          ctx.drawImage(tile.img, tile.x, tile.y, TILE_SIZE, TILE_SIZE);
        }
        ctx.restore();
        ctx.fillStyle = 'rgba(10, 20, 44, 0.28)';
        ctx.fillRect(0, 0, canvasW, canvasH);
      } else {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.lineWidth = 1;
        for (let gx = 0; gx < canvasW; gx += 40) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, canvasH);
          ctx.stroke();
        }
        for (let gy = 0; gy < canvasH; gy += 40) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(canvasW, gy);
          ctx.stroke();
        }
      }

      // 3. Top & bottom cinematic dark gradients for crisp readable typography
      const topGrad = ctx.createLinearGradient(0, 0, 0, aspect === 'story' ? 250 : 170);
      topGrad.addColorStop(0, 'rgba(6, 10, 20, 0.92)');
      topGrad.addColorStop(0.65, 'rgba(6, 10, 20, 0.52)');
      topGrad.addColorStop(1, 'rgba(6, 10, 20, 0)');
      ctx.fillStyle = topGrad;
      ctx.fillRect(0, 0, canvasW, aspect === 'story' ? 250 : 170);

      const botH = aspect === 'story' ? 370 : 270;
      const botGrad = ctx.createLinearGradient(0, canvasH - botH, 0, canvasH);
      botGrad.addColorStop(0, 'rgba(6, 10, 20, 0)');
      botGrad.addColorStop(0.35, 'rgba(6, 10, 20, 0.72)');
      botGrad.addColorStop(1, 'rgba(6, 10, 20, 0.96)');
      ctx.fillStyle = botGrad;
      ctx.fillRect(0, canvasH - botH, canvasW, botH);

      // 4. Ghost preview of full route (faint glowing track ahead)
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 1) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
        else ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // 5. Animated neon route up to current progress p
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

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const getPointColor = (pt: { hr?: number; spd?: number }) => {
        if (routeTheme === 'pace') {
          return valueToGradientColor(pt.spd, track.minSpd, track.maxSpd);
        }
        if (routeTheme === 'hr') {
          return valueToGradientColor(pt.hr, track.minHr, track.maxHr);
        }
        return themeSpec.color;
      };

      if (routeTheme === 'pace' || routeTheme === 'hr') {
        // Segment-by-segment smooth gradient with neon glow
        for (let i = 0; i < wholeIdx; i += 1) {
          const segColor = getPointColor(pts[i + 1]);
          ctx.beginPath();
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
          ctx.shadowColor = segColor;
          ctx.shadowBlur = 14;
          ctx.strokeStyle = segColor;
          ctx.lineWidth = 6.8;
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
          ctx.lineWidth = 6.8;
          ctx.stroke();
        }
      } else {
        // Outer neon bloom + bright core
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

      // 6. Start marker (green glow)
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

      // 7. Animated leading comet dot (or finish red marker at 100%)
      const headColor = p >= 0.995 ? '#F43F5E' : getPointColor(headPoint);

      ctx.save();
      const pulseR = 14 + Math.sin(p * Math.PI * 16) * 3;
      ctx.beginPath();
      ctx.arc(headX, headY, pulseR, 0, Math.PI * 2);
      ctx.fillStyle = headColor;
      ctx.globalAlpha = 0.32;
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

      // 8. Top Header Typography (Date + Sport + Title)
      const padX = 42;
      const topY = aspect === 'story' ? 68 : 42;

      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      drawRoundedRect(ctx, padX, topY, 134, 34, 17);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.font = '700 17px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(`⌚ ${sportName}`, padX + 16, topY + 23);

      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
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

      // 9. Bottom Frosted Night Stats Card + Mini Live Sparkline
      const cardH = aspect === 'story' ? 248 : 194;
      const cardY = canvasH - cardH - (aspect === 'story' ? 48 : 28);
      const cardW = canvasW - padX * 2;

      // Subtle Pace / HR Gradient Legend floating just above bottom card
      if (routeTheme === 'pace' || routeTheme === 'hr') {
        const legW = 216;
        const legH = 26;
        const legX = padX + cardW - legW;
        const legY = cardY - legH - 12;
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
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
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, padX, cardY, cardW, cardH, 24);
      ctx.fill();
      ctx.stroke();

      // Big Hero Distance + Time row
      const innerX = padX + 26;
      const row1Y = cardY + 52;
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 44px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(interpDistKm.toFixed(2), innerX, row1Y);
      const distWidth = ctx.measureText(interpDistKm.toFixed(2)).width;
      ctx.fillStyle = '#94A3B8';
      ctx.font = '700 20px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText('km', innerX + distWidth + 8, row1Y - 2);

      // Right side: Time
      const rightX = padX + cardW - 26;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '700 32px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(formatClock(p >= 0.995 ? track.totalSec : interpSec), rightX, row1Y - 4);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '600 14px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText('運動時間', rightX, row1Y + 18);
      ctx.textAlign = 'left';

      // Row 2: Live Pace / HR / Cadence / Calories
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

      // Row 3: Mini live Pace sparkline (higher = faster pace, matching the Pace Gradient palette)
      if (aspect === 'story' || aspect === 'post') {
        const spX = innerX;
        const spW = cardW - 52;
        const spH = aspect === 'story' ? 56 : 36;
        const spY = cardY + cardH - spH - 22;

        // Subtle container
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
          // Vertical gradient matching the Pace Gradient (bottom=slow blue -> top=fast red/orange)
          const strokeGrad = ctx.createLinearGradient(0, spY + spH - padBottomSp, 0, spY + padTopSp);
          strokeGrad.addColorStop(0, '#38BDF8');
          strokeGrad.addColorStop(0.35, '#34D399');
          strokeGrad.addColorStop(0.68, '#FACC15');
          strokeGrad.addColorStop(0.88, '#FB923C');
          strokeGrad.addColorStop(1, '#F43F5E');

          // Soft area glow underneath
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

          // Glowing pace curve line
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

          // Live moving dot at current tip
          const tip = spCoords[spCoords.length - 1];
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, 3.6, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.shadowColor = '#38BDF8';
          ctx.shadowBlur = 10;
          ctx.fill();
          ctx.shadowBlur = 0;
        }

        // Subtle label
        if (aspect === 'story') {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
          ctx.font = '600 10.5px system-ui, -apple-system, "Noto Sans TC", sans-serif';
          ctx.fillText('配速曲線（越高越快）', spX + 10, spY + 13);
        }
      }

      // Subtle watermark
      ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.font = '600 12px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('生活管家 · Garmin 夜景路線', padX + cardW - 22, cardY + cardH - 8);
      ctx.restore();
    },
    [mapPlan, track, routeTheme, canvasW, canvasH, aspect, sportName, workoutDate, metrics, title]
  );

  // Playback animation loop
  useEffect(() => {
    if (!playing || recording) {
      drawFrame(progressRef.current);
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
        drawFrame(1);
        setPlaying(false);
        return;
      }

      progressRef.current = next;
      setProgress(next);
      drawFrame(next);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, recording, animDurationSec, drawFrame, tilesReady]);

  // Redraw when static props or slider change while paused
  useEffect(() => {
    if (!playing && !recording) {
      drawFrame(progress);
    }
  }, [progress, playing, recording, drawFrame, tilesReady]);

  function handleReplay() {
    progressRef.current = 0;
    setProgress(0);
    setPlaying(true);
  }

  function handleDownloadPng() {
    drawFrame(1);
    setProgress(1);
    setPlaying(false);
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      const safeName = `${workoutDate}-${title}`.replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
      a.href = dataUrl;
      a.download = `${safeName}-night-route.png`;
      a.click();
      setRecordMsg('已下載高畫質夜景路線圖（PNG）！');
    } catch {
      setRecordMsg('無法匯出圖片，請直接截圖或重新整理後再試');
    }
  }

  async function handleRecordVideo() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      setRecordMsg('此瀏覽器不支援直接錄影，可點「純淨播放」後用手機內建螢幕錄影！');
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

    setRecording(true);
    setPlaying(false);
    setRecordMsg(`正在錄製 ${animDurationSec} 秒夜景動態影片，請稍候…`);

    try {
      const stream = canvas.captureStream(30);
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

      recorder.start();

      // Drive smooth 30fps animation from 0 -> 1, plus 1.2s freeze on final frame
      const totalAnimMs = animDurationSec * 1000;
      const holdEndMs = 1200;
      const startMs = performance.now();

      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          const elapsed = now - startMs;
          const p = Math.min(1, elapsed / totalAnimMs);
          progressRef.current = p;
          setProgress(p);
          drawFrame(p);
          if (elapsed < totalAnimMs + holdEndMs) {
            requestAnimationFrame(tick);
          } else {
            resolve();
          }
        };
        requestAnimationFrame(tick);
      });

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

      setRecordMsg(`已下載動態夜景影片（.${ext}），可直接發 IG 限動／Reels！`);
    } catch (err) {
      setRecordMsg(
        err instanceof Error
          ? `錄影失敗（${err.message}），可改用「純淨播放」搭配手機螢幕錄影`
          : '錄影失敗，可改用「純淨播放」搭配手機螢幕錄影'
      );
    } finally {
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
        padding: cleanMode ? 0 : '12px 12px calc(14px + env(safe-area-inset-bottom, 0px))',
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
            maxWidth: 460,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
            color: '#F8FAFC',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 15 }}>
            <Sparkles size={16} style={{ color: '#38BDF8' }} />
            動態夜景路線 PO 文模式
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉夜景動畫"
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(255,255,255,0.1)',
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

      {/* Live Night Canvas Preview */}
      <div
        style={{
          width: '100%',
          maxWidth: cleanMode ? 480 : 390,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          flexShrink: 1,
          minHeight: 0,
        }}
      >
        <canvas
          ref={canvasRef}
          width={canvasW}
          height={canvasH}
          style={{
            width: 'auto',
            height: 'auto',
            maxWidth: '100%',
            maxHeight: cleanMode ? '94dvh' : '54dvh',
            borderRadius: cleanMode ? 0 : 18,
            boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
            border: cleanMode ? 'none' : '1px solid rgba(148,163,184,0.25)',
          }}
        />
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

      {/* Controls */}
      {!cleanMode && (
        <div
          style={{
            width: '100%',
            maxWidth: 460,
            marginTop: 12,
            background: 'rgba(15, 23, 42, 0.9)',
            border: '1px solid rgba(148, 163, 184, 0.22)',
            borderRadius: 18,
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            color: '#E2E8F0',
          }}
        >
          {/* Scrubber + Play/Replay */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              disabled={recording}
              onClick={() => {
                if (progress >= 0.995) {
                  handleReplay();
                } else {
                  setPlaying((p) => !p);
                }
              }}
              style={{
                width: 34,
                height: 34,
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
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button
              type="button"
              disabled={recording}
              onClick={handleReplay}
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.16)',
                background: 'rgba(255,255,255,0.08)',
                color: '#E2E8F0',
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
              aria-label="重播"
              title="重播"
            >
              <RotateCcw size={15} />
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
              }}
              style={{ flex: 1, accentColor: '#38BDF8' }}
              aria-label="動畫進度"
            />
            <span style={{ fontSize: 11.5, color: '#94A3B8', minWidth: 36, textAlign: 'right' }}>
              {Math.round(progress * 100)}%
            </span>
          </div>

          {/* Aspect + Duration + Labels */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            {(Object.keys(ASPECT_CONFIG) as AspectPreset[]).map((k) => (
              <button
                key={k}
                type="button"
                disabled={recording}
                onClick={() => setAspect(k)}
                style={{
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  border:
                    aspect === k
                      ? '1.5px solid #38BDF8'
                      : '1px solid rgba(148,163,184,0.28)',
                  background: aspect === k ? 'rgba(56,189,248,0.18)' : 'transparent',
                  color: aspect === k ? '#38BDF8' : '#CBD5E1',
                }}
              >
                {ASPECT_CONFIG[k].label}
              </button>
            ))}

            {[5, 8, 12].map((sec) => (
              <button
                key={sec}
                type="button"
                disabled={recording}
                onClick={() => {
                  setAnimDurationSec(sec);
                  handleReplay();
                }}
                style={{
                  padding: '4px 9px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  border:
                    animDurationSec === sec
                      ? '1.5px solid #A78BFA'
                      : '1px solid rgba(148,163,184,0.28)',
                  background: animDurationSec === sec ? 'rgba(167,139,250,0.18)' : 'transparent',
                  color: animDurationSec === sec ? '#C4B5FD' : '#CBD5E1',
                }}
              >
                {sec}秒
              </button>
            ))}

            <button
              type="button"
              disabled={recording}
              onClick={() => setShowLabels((v) => !v)}
              style={{
                padding: '4px 9px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                border: showLabels
                  ? '1.5px solid #34D399'
                  : '1px solid rgba(148,163,184,0.28)',
                background: showLabels ? 'rgba(52,211,153,0.16)' : 'transparent',
                color: showLabels ? '#6EE7B7' : '#94A3B8',
              }}
            >
              {showLabels ? '顯示路名' : '純淨無字'}
            </button>
          </div>

          {/* Route Color Themes */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {ROUTE_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                disabled={recording}
                onClick={() => setRouteTheme(t.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 9px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  border:
                    routeTheme === t.id
                      ? `1.5px solid ${t.color}`
                      : '1px solid rgba(148,163,184,0.25)',
                  background: routeTheme === t.id ? `${t.color}22` : 'transparent',
                  color: routeTheme === t.id ? '#FFFFFF' : '#CBD5E1',
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background:
                      t.id === 'pace' || t.id === 'hr'
                        ? 'linear-gradient(90deg, #38BDF8, #34D399, #FACC15, #FB923C, #F43F5E)'
                        : t.color,
                  }}
                />
                {t.label}
              </button>
            ))}
          </div>

          {recordMsg && (
            <div style={{ fontSize: 12, color: '#7DD3FC', lineHeight: 1.4 }}>{recordMsg}</div>
          )}

          {/* Export / Share Buttons */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={recording}
              onClick={() => void handleRecordVideo()}
              style={{
                flex: 1,
                minWidth: 130,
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
                border: '1px solid rgba(148,163,184,0.32)',
                background: 'rgba(255,255,255,0.08)',
                color: '#F8FAFC',
                fontWeight: 600,
                fontSize: 12.5,
                cursor: 'pointer',
              }}
            >
              <ImageIcon size={14} /> 存成圖片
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
                padding: '9px 10px',
                borderRadius: 12,
                border: '1px solid rgba(148,163,184,0.32)',
                background: 'rgba(255,255,255,0.08)',
                color: '#CBD5E1',
                fontWeight: 600,
                fontSize: 12,
                cursor: 'pointer',
              }}
              title="隱藏按鈕全螢幕重播，方便用手機內建螢幕錄影"
            >
              <EyeOff size={14} /> 純淨播放
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
