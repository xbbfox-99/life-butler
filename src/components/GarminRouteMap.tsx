import { useMemo } from 'react';
import { Download, MapPin } from 'lucide-react';
import { downloadGpxFile } from '../lib/garminFitParser';
import type { GarminTrackPoint } from '../types/butler';

interface GarminRouteMapProps {
  title: string;
  workoutDate: string;
  startTime?: string;
  series: GarminTrackPoint[];
  activeTimeSec?: number | null;
}

const TILE_SIZE = 256;
const VIEW_W = 440;
const VIEW_H = 230;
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
  startTime,
  series,
  activeTimeSec,
}: GarminRouteMapProps) {
  const gpsPoints = useMemo(
    () =>
      series.filter(
        (p): p is GarminTrackPoint & { lat: number; lng: number } =>
          typeof p.lat === 'number' && typeof p.lng === 'number'
      ),
    [series]
  );

  const mapLayout = useMemo(() => {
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

    // Pick best integer zoom so route fits nicely inside VIEW_W x VIEW_H with padding
    let zoom = 16;
    for (let z = 17; z >= 10; z -= 1) {
      const nw = projectWorld(maxLat, minLng, z);
      const se = projectWorld(minLat, maxLng, z);
      const spanX = Math.abs(se.x - nw.x);
      const spanY = Math.abs(se.y - nw.y);
      if (spanX <= VIEW_W - PAD * 2 && spanY <= VIEW_H - PAD * 2) {
        zoom = z;
        break;
      }
      zoom = z;
    }

    const nw = projectWorld(maxLat, minLng, zoom);
    const se = projectWorld(minLat, maxLng, zoom);
    const centerX = (nw.x + se.x) / 2;
    const centerY = (nw.y + se.y) / 2;
    const originX = centerX - VIEW_W / 2;
    const originY = centerY - VIEW_H / 2;

    const projected = gpsPoints.map((p) => {
      const w = projectWorld(p.lat, p.lng, zoom);
      return {
        ...p,
        x: w.x - originX,
        y: w.y - originY,
      };
    });

    const maxTileIdx = Math.pow(2, zoom) - 1;
    const tileMinX = Math.max(0, Math.floor(originX / TILE_SIZE));
    const tileMaxX = Math.min(maxTileIdx, Math.floor((originX + VIEW_W) / TILE_SIZE));
    const tileMinY = Math.max(0, Math.floor(originY / TILE_SIZE));
    const tileMaxY = Math.min(maxTileIdx, Math.floor((originY + VIEW_H) / TILE_SIZE));

    const tiles: { url: string; x: number; y: number; key: string }[] = [];
    const subDomains = ['a', 'b', 'c', 'd'];
    for (let tx = tileMinX; tx <= tileMaxX; tx += 1) {
      for (let ty = tileMinY; ty <= tileMaxY; ty += 1) {
        const sub = subDomains[(tx + ty) % subDomains.length];
        tiles.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager/${zoom}/${tx}/${ty}.png`,
          x: tx * TILE_SIZE - originX,
          y: ty * TILE_SIZE - originY,
        });
      }
    }

    const pathD = projected
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');

    return {
      projected,
      tiles,
      pathD,
      start: projected[0],
      end: projected[projected.length - 1],
    };
  }, [gpsPoints]);

  const activeDot = useMemo(() => {
    if (!mapLayout || activeTimeSec == null) return null;
    let best = mapLayout.projected[0];
    let bestDiff = Math.abs(best.t - activeTimeSec);
    for (const pt of mapLayout.projected) {
      const d = Math.abs(pt.t - activeTimeSec);
      if (d < bestDiff) {
        bestDiff = d;
        best = pt;
      }
    }
    return best;
  }, [mapLayout, activeTimeSec]);

  if (!mapLayout) return null;

  return (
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
          gap: 8,
          padding: '7px 10px',
          borderBottom: '1px solid var(--border)',
          fontSize: 12,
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
          GPS 運動路線圖
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          style={{ padding: '3px 8px', fontSize: 11, minHeight: 24, gap: 4 }}
          onClick={() => downloadGpxFile(title, workoutDate, series, startTime)}
        >
          <Download size={11} /> 匯出 GPX
        </button>
      </div>

      <div style={{ position: 'relative', background: '#E9EEF5' }}>
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label="GPS 跑步路線圖"
        >
          {/* Fallback subtle grid if tiles are loading or offline */}
          <defs>
            <pattern id="map-grid" width="28" height="28" patternUnits="userSpaceOnUse">
              <path
                d="M 28 0 L 0 0 0 28"
                fill="none"
                stroke="rgba(100,116,139,0.14)"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect width={VIEW_W} height={VIEW_H} fill="url(#map-grid)" />

          {/* Street map tiles */}
          {mapLayout.tiles.map((tile) => (
            <image
              key={tile.key}
              href={tile.url}
              x={tile.x}
              y={tile.y}
              width={TILE_SIZE}
              height={TILE_SIZE}
              preserveAspectRatio="none"
            />
          ))}

          {/* Route white halo + bold brand route line */}
          <path
            d={mapLayout.pathD}
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.88"
          />
          <path
            d={mapLayout.pathD}
            fill="none"
            stroke="#2563EB"
            strokeWidth="3.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Start marker (green) */}
          <circle
            cx={mapLayout.start.x}
            cy={mapLayout.start.y}
            r="6"
            fill="#16A34A"
            stroke="#FFFFFF"
            strokeWidth="2.2"
          />

          {/* End marker (red) */}
          <circle
            cx={mapLayout.end.x}
            cy={mapLayout.end.y}
            r="6"
            fill="#DC2626"
            stroke="#FFFFFF"
            strokeWidth="2.2"
          />

          {/* Live synchronized scrub position dot */}
          {activeDot && (
            <g>
              <circle
                cx={activeDot.x}
                cy={activeDot.y}
                r="11"
                fill="#EF4444"
                opacity="0.24"
              />
              <circle
                cx={activeDot.x}
                cy={activeDot.y}
                r="5.5"
                fill="#EF4444"
                stroke="#FFFFFF"
                strokeWidth="2.2"
              />
            </g>
          )}
        </svg>

        {/* Legend & attribution */}
        <div
          style={{
            position: 'absolute',
            left: 8,
            bottom: 6,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '2px 7px',
            borderRadius: 999,
            background: 'rgba(255,255,255,0.88)',
            color: '#1E293B',
            fontSize: 10,
            fontWeight: 600,
            backdropFilter: 'blur(4px)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#16A34A' }} />
            起點
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#DC2626' }} />
            終點
          </span>
        </div>
        <div
          style={{
            position: 'absolute',
            right: 6,
            bottom: 4,
            fontSize: 8.5,
            color: '#475569',
            background: 'rgba(255,255,255,0.75)',
            padding: '1px 4px',
            borderRadius: 4,
          }}
        >
          © OSM · CARTO
        </div>
      </div>
    </div>
  );
}
