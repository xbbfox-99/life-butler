import { useEffect, useMemo, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { Download, Film, MapPin, Moon, Sun } from 'lucide-react';
import { downloadGpxFile } from '../lib/garminFitParser';
import type { GarminTrackPoint, GarminWorkoutMetrics } from '../types/butler';
import { GarminRouteReplayModal } from './GarminRouteReplayModal';

interface GarminRouteMapProps {
  title: string;
  workoutDate: string;
  sportName: string;
  durationMin: number;
  metrics: GarminWorkoutMetrics;
  startTime?: string;
  series: GarminTrackPoint[];
  activeTimeSec?: number | null;
}

const TILE_SIZE = 256;
const VIEW_W = 440;
const VIEW_H = 240;
const PAD = 28;

function projectWorld(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clampedSin = Math.max(-0.9999, Math.min(0.9999, sinLat));
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + clampedSin) / (1 - clampedSin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function GarminRouteMap({
  title,
  workoutDate,
  sportName,
  durationMin,
  metrics,
  startTime,
  series,
  activeTimeSec,
}: GarminRouteMapProps) {
  const [nightMap, setNightMap] = useState(true);
  const [showReplay, setShowReplay] = useState(false);
  const [liveProjected, setLiveProjected] = useState<{ x: number; y: number }[] | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);

  const gpsPoints = useMemo(
    () =>
      series.filter(
        (p): p is GarminTrackPoint & { lat: number; lng: number } =>
          typeof p.lat === 'number' && typeof p.lng === 'number'
      ),
    [series]
  );

  const boundsInfo = useMemo(() => {
    if (gpsPoints.length < 2) return null;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of gpsPoints) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    return {
      minLat,
      maxLat,
      minLng,
      maxLng,
      bounds: [
        [minLng, minLat],
        [maxLng, maxLat],
      ] as [[number, number], [number, number]],
      center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2] as [number, number],
    };
  }, [gpsPoints]);

  // Mount real visible Strava-dark MapLibre map inside card when nightMap is true
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!nightMap || !container || !boundsInfo) {
      setLiveProjected(null);
      return;
    }

    let cancelled = false;
    let map: MapLibreMap | null = null;

    const syncProjection = () => {
      if (!map || !container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const sx = VIEW_W / rect.width;
      const sy = VIEW_H / rect.height;
      setLiveProjected(
        gpsPoints.map((p) => {
          const pt = map!.project([p.lng, p.lat]);
          return { x: pt.x * sx, y: pt.y * sy };
        })
      );
    };

    import('../lib/stravaDarkMap')
      .then(async (mod) => {
        const style = await mod.getStravaDarkStyle(true);
        if (cancelled) return;

        map = mod.createLiveStravaMap({
          container,
          style,
          center: boundsInfo.center,
          zoom: 14,
          interactive: false,
        });
        mapRef.current = map;

        map.once('load', () => {
          if (cancelled || !map) return;
          map.fitBounds(boundsInfo.bounds, {
            padding: PAD,
            maxZoom: 16.5,
            duration: 0,
          });
          syncProjection();
        });
        map.on('resize', syncProjection);
      })
      .catch(() => {
        if (!cancelled) setLiveProjected(null);
      });

    return () => {
      cancelled = true;
      mapRef.current = null;
      if (map) {
        try {
          map.remove();
        } catch {
          // ignore
        }
      }
    };
  }, [nightMap, boundsInfo, gpsPoints]);

  // Day-mode OpenStreetMap fallback layout
  const dayLayout = useMemo(() => {
    if (!boundsInfo) return null;
    const { minLat, maxLat, minLng, maxLng } = boundsInfo;

    let zoom = 16;
    for (let z = 17; z >= 10; z -= 1) {
      const nw = projectWorld(maxLat, minLng, z);
      const se = projectWorld(minLat, maxLng, z);
      if (Math.abs(se.x - nw.x) <= VIEW_W - PAD * 2 && Math.abs(se.y - nw.y) <= VIEW_H - PAD * 2) {
        zoom = z;
        break;
      }
      zoom = z;
    }

    const nw = projectWorld(maxLat, minLng, zoom);
    const se = projectWorld(minLat, maxLng, zoom);
    const originX = (nw.x + se.x) / 2 - VIEW_W / 2;
    const originY = (nw.y + se.y) / 2 - VIEW_H / 2;

    const projected = gpsPoints.map((p) => {
      const w = projectWorld(p.lat, p.lng, zoom);
      return { ...p, x: w.x - originX, y: w.y - originY };
    });

    const maxTileIdx = Math.pow(2, zoom) - 1;
    const tileMinX = Math.max(0, Math.floor(originX / TILE_SIZE));
    const tileMaxX = Math.min(maxTileIdx, Math.floor((originX + VIEW_W) / TILE_SIZE));
    const tileMinY = Math.max(0, Math.floor(originY / TILE_SIZE));
    const tileMaxY = Math.min(maxTileIdx, Math.floor((originY + VIEW_H) / TILE_SIZE));

    const tiles: { url: string; x: number; y: number; key: string }[] = [];
    for (let tx = tileMinX; tx <= tileMaxX; tx += 1) {
      for (let ty = tileMinY; ty <= tileMaxY; ty += 1) {
        tiles.push({
          key: `osm-${zoom}-${tx}-${ty}`,
          url: `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`,
          x: tx * TILE_SIZE - originX,
          y: ty * TILE_SIZE - originY,
        });
      }
    }

    return { projected, tiles };
  }, [boundsInfo, gpsPoints]);

  const activeProjected = useMemo(() => {
    if (!dayLayout) return null;
    if (nightMap && liveProjected && liveProjected.length === gpsPoints.length) {
      return gpsPoints.map((p, idx) => ({
        ...p,
        x: liveProjected[idx].x,
        y: liveProjected[idx].y,
      }));
    }
    return dayLayout.projected;
  }, [dayLayout, nightMap, liveProjected, gpsPoints]);

  const pathD = useMemo(() => {
    if (!activeProjected) return '';
    return activeProjected
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
  }, [activeProjected]);

  const activeDot = useMemo(() => {
    if (!activeProjected || activeTimeSec == null) return null;
    let best = activeProjected[0];
    let bestDiff = Math.abs(best.t - activeTimeSec);
    for (const pt of activeProjected) {
      const d = Math.abs(pt.t - activeTimeSec);
      if (d < bestDiff) {
        bestDiff = d;
        best = pt;
      }
    }
    return best;
  }, [activeProjected, activeTimeSec]);

  if (!dayLayout || !activeProjected) return null;

  const startPt = activeProjected[0];
  const endPt = activeProjected[activeProjected.length - 1];

  return (
    <>
      <div
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            padding: '7px 10px',
            borderBottom: '1px solid var(--border)',
            fontSize: 12,
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontWeight: 700,
              color: 'var(--ink)',
            }}
          >
            <MapPin size={13} style={{ color: 'var(--brand)' }} />
            GPS 路線圖
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{
                padding: '3px 9px',
                fontSize: 11,
                minHeight: 24,
                gap: 4,
                background: 'linear-gradient(135deg, #0EA5E9, #6366F1)',
                border: 'none',
              }}
              onClick={() => setShowReplay(true)}
            >
              <Film size={11} /> 動態夜景 PO 文
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '3px 7px', fontSize: 11, minHeight: 24, gap: 3 }}
              onClick={() => setNightMap((v) => !v)}
              title={nightMap ? '切換日間地圖' : '切換夜晚地圖'}
            >
              {nightMap ? <Sun size={11} /> : <Moon size={11} />}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '3px 7px', fontSize: 11, minHeight: 24, gap: 3 }}
              onClick={() => downloadGpxFile(title, workoutDate, series, startTime)}
              title="匯出 GPX"
            >
              <Download size={11} /> GPX
            </button>
          </div>
        </div>

        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: `${VIEW_W} / ${VIEW_H}`,
            overflow: 'hidden',
            background: nightMap ? '#252C36' : '#E9EEF5',
          }}
        >
          {nightMap ? (
            <div
              ref={mapContainerRef}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                zIndex: 0,
              }}
            />
          ) : (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
              }}
            >
              {dayLayout.tiles.map((tile) => (
                <img
                  key={tile.key}
                  src={tile.url}
                  alt=""
                  loading="eager"
                  style={{
                    position: 'absolute',
                    left: `${(tile.x / VIEW_W) * 100}%`,
                    top: `${(tile.y / VIEW_H) * 100}%`,
                    width: `${(TILE_SIZE / VIEW_W) * 100}%`,
                    height: `${(TILE_SIZE / VIEW_H) * 100}%`,
                    display: 'block',
                  }}
                />
              ))}
            </div>
          )}

          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            style={{
              position: 'relative',
              zIndex: 1,
              width: '100%',
              height: '100%',
              display: 'block',
              pointerEvents: 'none',
            }}
            role="img"
            aria-label="GPS 跑步路線圖"
          >
            <defs>
              <filter id="neon-glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="2.8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {nightMap ? (
              <>
                <path
                  d={pathD}
                  fill="none"
                  stroke="#FB923C"
                  strokeWidth="4.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  filter="url(#neon-glow)"
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke="#FFF7ED"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.7"
                />
              </>
            ) : (
              <>
                <path
                  d={pathD}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.88"
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth="3.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            )}

            <circle
              cx={startPt.x}
              cy={startPt.y}
              r="5.6"
              fill="#22C55E"
              stroke="#FFFFFF"
              strokeWidth="2.1"
            />

            <circle
              cx={endPt.x}
              cy={endPt.y}
              r="5.6"
              fill="#F43F5E"
              stroke="#FFFFFF"
              strokeWidth="2.1"
            />

            {activeDot && (
              <g>
                <circle cx={activeDot.x} cy={activeDot.y} r="10.5" fill="#38BDF8" opacity="0.32" />
                <circle
                  cx={activeDot.x}
                  cy={activeDot.y}
                  r="5.2"
                  fill="#38BDF8"
                  stroke="#FFFFFF"
                  strokeWidth="2.1"
                />
              </g>
            )}
          </svg>

          <div
            style={{
              position: 'absolute',
              left: 8,
              bottom: 6,
              zIndex: 2,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '2px 7px',
              borderRadius: 999,
              background: nightMap ? 'rgba(15,23,42,0.82)' : 'rgba(255,255,255,0.88)',
              color: nightMap ? '#E2E8F0' : '#1E293B',
              fontSize: 10,
              fontWeight: 600,
              backdropFilter: 'blur(4px)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#22C55E' }} />
              起點
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#F43F5E' }} />
              終點
            </span>
          </div>
          <div
            style={{
              position: 'absolute',
              right: 6,
              bottom: 4,
              zIndex: 2,
              fontSize: 8.5,
              color: nightMap ? '#94A3B8' : '#475569',
              background: nightMap ? 'rgba(15,23,42,0.72)' : 'rgba(255,255,255,0.75)',
              padding: '1px 4px',
              borderRadius: 4,
            }}
          >
            © OpenFreeMap · OSM
          </div>
        </div>
      </div>

      {showReplay && (
        <GarminRouteReplayModal
          title={title}
          workoutDate={workoutDate}
          sportName={sportName}
          durationMin={durationMin}
          metrics={metrics}
          series={series}
          onClose={() => setShowReplay(false)}
        />
      )}
    </>
  );
}
