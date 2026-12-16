import { Map as MapLibreMap, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

let workerConfigured = false;
function ensureWorker() {
  if (!workerConfigured) {
    setWorkerUrl(maplibreWorkerUrl);
    workerConfigured = true;
  }
}

interface RawStyleLayer {
  id: string;
  type: string;
  source?: string;
  'source-layer'?: string;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
  filter?: unknown;
  minzoom?: number;
  maxzoom?: number;
}

interface RawStyleJson {
  version: 8;
  name?: string;
  sources: Record<string, unknown>;
  sprite?: string;
  glyphs?: string;
  layers: RawStyleLayer[];
}

const STYLE_URLS = [
  'https://tiles.openfreemap.org/styles/dark',
  'https://tiles.openfreemap.org/styles/liberty',
  'https://tiles.openfreemap.org/styles/bright',
];

let cachedBaseStylePromise: Promise<RawStyleJson> | null = null;

async function loadBaseOpenFreeMapStyle(): Promise<RawStyleJson> {
  if (!cachedBaseStylePromise) {
    cachedBaseStylePromise = (async () => {
      let lastErr: unknown;
      for (const url of STYLE_URLS) {
        try {
          const res = await fetch(url, { mode: 'cors' });
          if (res.ok) {
            const json = (await res.json()) as RawStyleJson;
            if (json && Array.isArray(json.layers) && json.sources) {
              return json;
            }
          }
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error('無法載入免費向量地圖樣式');
    })();
  }
  return cachedBaseStylePromise;
}

/**
 * Transforms OpenFreeMap's OpenMapTiles style into a crisp, clutter-free
 * Strava-inspired Dark Night style:
 *   - Slate night land (#252C36)
 *   - Rich emerald parks & woods (#1D5A47 / #17493A)
 *   - Deep steel-blue rivers & water (#1A476B)
 *   - Clean dark-slate roads (#3A4454 - #5D6B82)
 *   - Removes noisy shop/business POIs; keeps crisp road & park labels in zh-Hant
 */
function buildStravaDarkStyle(base: RawStyleJson, showLabels: boolean): StyleSpecification {
  const layers: RawStyleLayer[] = [];

  for (const orig of base.layers) {
    const id = orig.id.toLowerCase();
    const sl = (orig['source-layer'] || '').toLowerCase();
    const layer: RawStyleLayer = {
      ...orig,
      layout: orig.layout ? { ...orig.layout } : undefined,
      paint: orig.paint ? { ...orig.paint } : undefined,
    };

    // Hide noisy commercial POIs, house numbers, highway shields/icons & 3D extrusions
    if (
      id.includes('housenumber') ||
      id.includes('house_number') ||
      id.includes('shield') ||
      id.includes('airport') ||
      id.includes('ferry') ||
      id.includes('oneway') ||
      id.includes('arrow') ||
      layer.type === 'fill-extrusion'
    ) {
      continue;
    }

    // Filter POI layer to ONLY keep parks/gardens/playgrounds when labels are enabled
    if (sl === 'poi' || id.includes('poi')) {
      const isParkPoi = id.includes('park') || id.includes('garden') || id.includes('recreation');
      if (!showLabels || !isParkPoi) {
        continue;
      }
      layer.layout = {
        ...layer.layout,
        'icon-image': '',
        'icon-size': 0,
        'text-size': 11.5,
      };
      layer.paint = {
        ...layer.paint,
        'text-color': '#74E0AE',
        'text-halo-color': '#132620',
        'text-halo-width': 1.6,
      };
      layers.push(layer);
      continue;
    }

    // Symbol layers (road names, park names, neighborhood names)
    if (layer.type === 'symbol') {
      if (!showLabels) continue;

      // Remove distracting map sprite icons so only crisp text labels remain
      if (layer.layout && 'icon-image' in layer.layout) {
        delete layer.layout['icon-image'];
      }

      if (sl === 'park' || id.includes('park')) {
        layer.paint = {
          ...layer.paint,
          'text-color': '#74E0AE',
          'text-halo-color': '#122620',
          'text-halo-width': 1.6,
        };
      } else if (sl === 'water_name' || id.includes('water')) {
        layer.paint = {
          ...layer.paint,
          'text-color': '#6BA8D9',
          'text-halo-color': '#112233',
          'text-halo-width': 1.4,
        };
      } else if (sl === 'transportation_name' || id.includes('road') || id.includes('street')) {
        layer.paint = {
          ...layer.paint,
          'text-color': '#E2E8F0',
          'text-halo-color': '#141923',
          'text-halo-width': 1.6,
        };
      } else {
        layer.paint = {
          ...layer.paint,
          'text-color': '#CBD5E1',
          'text-halo-color': '#141923',
          'text-halo-width': 1.6,
        };
      }
      layers.push(layer);
      continue;
    }

    // Background -> Strava dark slate
    if (layer.type === 'background') {
      layer.paint = { ...layer.paint, 'background-color': '#252C36' };
      layers.push(layer);
      continue;
    }

    // Parks, woods, forests, grass -> rich Strava emerald green
    if (
      sl === 'park' ||
      sl === 'landcover' ||
      id.includes('park') ||
      id.includes('wood') ||
      id.includes('forest') ||
      id.includes('grass') ||
      id.includes('green') ||
      id.includes('wetland') ||
      id.includes('garden') ||
      id.includes('cemetery') ||
      id.includes('pitch')
    ) {
      if (layer.type === 'fill') {
        const isDeepForest = id.includes('wood') || id.includes('forest') || id.includes('wetland');
        layer.paint = {
          ...layer.paint,
          'fill-color': isDeepForest ? '#174A3B' : '#1E5D4A',
          'fill-opacity': 0.92,
        };
      } else if (layer.type === 'line') {
        layer.paint = {
          ...layer.paint,
          'line-color': '#27725B',
          'line-opacity': 0.55,
        };
      }
      layers.push(layer);
      continue;
    }

    // General landuse (residential/commercial/industrial) -> subtle slate tones
    if (sl === 'landuse' && layer.type === 'fill') {
      if (id.includes('park') || id.includes('recreation') || id.includes('stadium')) {
        layer.paint = { ...layer.paint, 'fill-color': '#1E5D4A', 'fill-opacity': 0.85 };
      } else if (id.includes('school') || id.includes('hospital') || id.includes('university')) {
        layer.paint = { ...layer.paint, 'fill-color': '#2B3544', 'fill-opacity': 0.7 };
      } else {
        layer.paint = { ...layer.paint, 'fill-color': '#272F3A', 'fill-opacity': 0.55 };
      }
      layers.push(layer);
      continue;
    }

    // Water & Rivers (e.g. Love River) -> deep steel blue
    if (sl === 'water' || sl === 'waterway' || id.includes('water') || id.includes('river')) {
      if (layer.type === 'fill') {
        layer.paint = { ...layer.paint, 'fill-color': '#1A476B', 'fill-opacity': 1 };
      } else if (layer.type === 'line') {
        layer.paint = { ...layer.paint, 'line-color': '#1E527A' };
      }
      layers.push(layer);
      continue;
    }

    // Buildings -> subtle clean dark urban blocks
    if (sl === 'building' || id.includes('building')) {
      if (layer.type === 'fill') {
        layer.paint = {
          ...layer.paint,
          'fill-color': '#2D3644',
          'fill-outline-color': '#202733',
          'fill-opacity': 0.72,
        };
      }
      layers.push(layer);
      continue;
    }

    // Transportation (Roads, Highways, Park Paths, Rail)
    if (sl === 'transportation' || id.includes('road') || id.includes('highway') || id.includes('rail') || id.includes('path')) {
      if (layer.type === 'line') {
        if (id.includes('casing') || id.includes('outline')) {
          layer.paint = { ...layer.paint, 'line-color': '#181E28' };
        } else if (id.includes('path') || id.includes('footway') || id.includes('pedestrian') || id.includes('track')) {
          layer.paint = {
            ...layer.paint,
            'line-color': 'rgba(203, 213, 225, 0.34)',
            'line-dasharray': [2, 2],
          };
        } else if (id.includes('rail') || id.includes('transit') || id.includes('subway')) {
          layer.paint = { ...layer.paint, 'line-color': '#4F5D73' };
        } else if (id.includes('motorway') || id.includes('trunk')) {
          layer.paint = { ...layer.paint, 'line-color': '#5F6E85' };
        } else if (id.includes('primary') || id.includes('secondary')) {
          layer.paint = { ...layer.paint, 'line-color': '#4E5B70' };
        } else {
          layer.paint = { ...layer.paint, 'line-color': '#3C4656' };
        }
      }
      layers.push(layer);
      continue;
    }

    // Boundaries -> very subtle
    if (sl === 'boundary' || id.includes('boundary')) {
      if (layer.type === 'line') {
        layer.paint = { ...layer.paint, 'line-color': '#3E4B5E', 'line-opacity': 0.45 };
      }
      layers.push(layer);
      continue;
    }

    layers.push(layer);
  }

  return {
    version: 8,
    name: 'LifeButler Strava Dark',
    sources: base.sources,
    sprite: base.sprite,
    glyphs: base.glyphs,
    layers,
  } as unknown as StyleSpecification;
}

export interface StravaMapSnapshotInput {
  width: number;
  height: number;
  points: { lat: number; lng: number }[];
  padding: { top: number; bottom: number; left: number; right: number };
  showLabels: boolean;
}

export interface StravaMapSnapshotResult {
  canvas: HTMLCanvasElement;
  projected: { x: number; y: number }[];
}

const snapshotCache = new Map<string, StravaMapSnapshotResult>();

function buildCacheKey(input: StravaMapSnapshotInput): string {
  const first = input.points[0];
  const last = input.points[input.points.length - 1];
  const mid = input.points[Math.floor(input.points.length / 2)];
  return [
    input.width,
    input.height,
    input.showLabels ? 'L' : 'N',
    input.padding.top,
    input.padding.bottom,
    input.padding.left,
    input.padding.right,
    input.points.length,
    first.lat.toFixed(4),
    first.lng.toFixed(4),
    mid.lat.toFixed(4),
    mid.lng.toFixed(4),
    last.lat.toFixed(4),
    last.lng.toFixed(4),
  ].join('|');
}

/**
 * Renders a crisp Strava-style clean dark vector map snapshot into a 2D Canvas
 * and returns pixel-exact projected coordinates for every GPS track point.
 */
export async function renderStravaDarkMapSnapshot(
  input: StravaMapSnapshotInput
): Promise<StravaMapSnapshotResult> {
  const cacheKey = buildCacheKey(input);
  const cached = snapshotCache.get(cacheKey);
  if (cached) return cached;

  ensureWorker();
  const baseStyle = await loadBaseOpenFreeMapStyle();
  const style = buildStravaDarkStyle(baseStyle, input.showLabels);

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of input.points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  // Create hidden offscreen container with exact target CSS pixel dimensions
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-99999px';
  container.style.top = '0';
  container.style.width = `${input.width}px`;
  container.style.height = `${input.height}px`;
  container.style.pointerEvents = 'none';
  container.style.opacity = '0';
  document.body.appendChild(container);

  return new Promise<StravaMapSnapshotResult>((resolve, reject) => {
    let settled = false;
    let map: MapLibreMap | null = null;

    const cleanup = () => {
      if (map) {
        try {
          map.remove();
        } catch {
          // ignore
        }
        map = null;
      }
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
    };

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error('向量地圖載入逾時'));
      }
    }, 12000);

    try {
      map = new MapLibreMap({
        container,
        style,
        center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2],
        zoom: 14,
        interactive: false,
        attributionControl: false,
        fadeDuration: 0,
        pixelRatio: 1,
        localIdeographFontFamily:
          "'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif",
        canvasContextAttributes: {
          antialias: true,
          preserveDrawingBuffer: true,
        },
      });

      map.on('error', (e) => {
        // Ignore non-fatal tile/sprite warnings; only fail if style itself fails to load
        if (!settled && e?.error && String(e.error.message || '').includes('Failed to fetch')) {
          // Allow timeout or fallback to handle total offline failures
        }
      });

      map.once('load', () => {
        if (!map || settled) return;
        map.fitBounds(
          [
            [minLng, minLat],
            [maxLng, maxLat],
          ],
          {
            padding: input.padding,
            animate: false,
            maxZoom: 16.5,
          }
        );

        map.once('idle', () => {
          if (!map || settled) return;
          settled = true;
          window.clearTimeout(timer);

          try {
            const glCanvas = map.getCanvas();
            const outCanvas = document.createElement('canvas');
            outCanvas.width = input.width;
            outCanvas.height = input.height;
            const outCtx = outCanvas.getContext('2d');
            if (outCtx) {
              outCtx.drawImage(glCanvas, 0, 0, input.width, input.height);
            }

            const projected = input.points.map((p) => {
              const pt = map!.project([p.lng, p.lat]);
              return { x: pt.x, y: pt.y };
            });

            const result: StravaMapSnapshotResult = {
              canvas: outCanvas,
              projected,
            };

            // Keep cache bounded (max 12 snapshots)
            if (snapshotCache.size >= 12) {
              const firstKey = snapshotCache.keys().next().value;
              if (firstKey) snapshotCache.delete(firstKey);
            }
            snapshotCache.set(cacheKey, result);
            cleanup();
            resolve(result);
          } catch (err) {
            cleanup();
            reject(err);
          }
        });
      });
    } catch (err) {
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      reject(err);
    }
  });
}
