import { Map as MapLibreMap, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

let workerConfigured = false;
export function ensureMapLibreWorker(): void {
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

// Liberty is OpenFreeMap's actively maintained flagship style with full parks, footpaths,
// buildings, water, and zh-Hant road/park labels (unlike unfinished dark/fiord).
const STYLE_URLS = [
  'https://tiles.openfreemap.org/styles/liberty',
  'https://tiles.openfreemap.org/styles/bright',
  'https://tiles.openfreemap.org/styles/dark',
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
      throw lastErr instanceof Error ? lastErr : new Error('無法載入 OpenFreeMap 向量樣式');
    })();
  }
  return cachedBaseStylePromise;
}

/**
 * Safely transforms OpenFreeMap's Liberty style into a crisp, clutter-free
 * Strava-inspired Dark Night style:
 *   - Slate night land (#252C36)
 *   - Rich emerald parks & woods (#1D5A47 / #164738)
 *   - Deep steel-blue rivers & water (#1A476B)
 *   - Subtle dark urban blocks (#2C3542)
 *   - Clean dark-slate roads (#3C4656 - #5F6E85) + dashed park footpaths
 *   - Removes noisy business/shop POIs; keeps crisp road & park labels in Traditional Chinese
 */
export async function getStravaDarkStyle(showLabels: boolean): Promise<StyleSpecification> {
  const base = await loadBaseOpenFreeMapStyle();
  const layers: RawStyleLayer[] = [];

  for (const orig of base.layers) {
    const id = orig.id.toLowerCase();
    const sl = (orig['source-layer'] || '').toLowerCase();
    const layer: RawStyleLayer = { ...orig };
    if (orig.layout) layer.layout = { ...orig.layout };
    else delete layer.layout;
    if (orig.paint) layer.paint = { ...orig.paint };
    else delete layer.paint;

    // Strip clutter layers (3D extrusions, house numbers, highway shields, oneway arrows, commercial POIs)
    if (
      layer.type === 'fill-extrusion' ||
      id.includes('housenumber') ||
      id.includes('house_number') ||
      id.includes('shield') ||
      id.includes('oneway') ||
      id.includes('arrow') ||
      id.includes('airport') ||
      id.includes('aeroway') ||
      id.includes('ferry')
    ) {
      continue;
    }

    // POI layer: drop all commercial/shop/transit clutter; keep ONLY major parks/gardens/stadiums/museums
    if (sl === 'poi' || id.includes('poi')) {
      if (!showLabels || id !== 'poi_r1') {
        continue;
      }
      layer.filter = [
        'all',
        ['match', ['geometry-type'], ['MultiPoint', 'Point'], true, false],
        ['match', ['get', 'class'], ['park', 'garden', 'recreation_ground', 'stadium', 'museum'], true, false],
      ];
      if (layer.layout) {
        delete layer.layout['icon-image'];
        delete layer.layout['icon-size'];
        layer.layout['text-anchor'] = 'center';
        layer.layout['text-offset'] = [0, 0];
        layer.layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 12, 8.5, 15, 10];
        layer.layout['text-field'] = [
          'coalesce',
          ['get', 'name:zh-Hant'],
          ['get', 'name:zh'],
          ['get', 'name:nonlatin'],
          ['get', 'name'],
        ];
      }
      layer.paint = {
        ...(layer.paint || {}),
        'text-color': 'rgba(116, 224, 174, 0.85)',
        'text-halo-color': 'rgba(19, 38, 32, 0.9)',
        'text-halo-width': 1.1,
      };
      layers.push(layer);
      continue;
    }

    // Symbol layers (road names, park names, neighborhood names)
    if (layer.type === 'symbol') {
      if (!showLabels) continue;

      // Remove icon sprites and prefer crisp local Traditional Chinese names (matching Strava clean look)
      if (layer.layout) {
        delete layer.layout['icon-image'];
        delete layer.layout['icon-size'];
        if (layer.layout['text-field']) {
          layer.layout['text-field'] = [
            'coalesce',
            ['get', 'name:zh-Hant'],
            ['get', 'name:zh'],
            ['get', 'name:nonlatin'],
            ['get', 'name'],
          ];
        }
      }

      if (sl === 'park' || id.includes('park')) {
        if (layer.layout) {
          layer.layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 12, 8.5, 15, 10];
        }
        layer.paint = {
          ...(layer.paint || {}),
          'text-color': 'rgba(116, 224, 174, 0.85)',
          'text-halo-color': 'rgba(18, 38, 32, 0.9)',
          'text-halo-width': 1.1,
        };
      } else if (sl === 'water_name' || id.includes('water')) {
        if (layer.layout) {
          layer.layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 12, 8, 15, 9.5];
        }
        layer.paint = {
          ...(layer.paint || {}),
          'text-color': 'rgba(122, 184, 232, 0.8)',
          'text-halo-color': 'rgba(17, 34, 51, 0.9)',
          'text-halo-width': 1.0,
        };
      } else if (sl === 'transportation_name' || id.includes('road') || id.includes('street') || id.includes('highway')) {
        if (layer.layout) {
          const isMajor = id.includes('major');
          layer.layout['text-size'] = isMajor
            ? ['interpolate', ['linear'], ['zoom'], 12, 8.5, 14, 9.5, 16, 10.5]
            : ['interpolate', ['linear'], ['zoom'], 13, 8, 15, 9, 17, 10];
          if (layer.layout['symbol-placement'] === 'line') {
            layer.layout['symbol-spacing'] = 360;
          }
        }
        layer.paint = {
          ...(layer.paint || {}),
          'text-color': 'rgba(203, 213, 225, 0.78)',
          'text-halo-color': 'rgba(21, 27, 36, 0.88)',
          'text-halo-width': 1.1,
        };
      } else {
        if (layer.layout) {
          layer.layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 10, 8.5, 14, 9.5];
        }
        layer.paint = {
          ...(layer.paint || {}),
          'text-color': 'rgba(203, 213, 225, 0.7)',
          'text-halo-color': 'rgba(21, 27, 36, 0.88)',
          'text-halo-width': 1.1,
        };
      }
      layers.push(layer);
      continue;
    }

    // Background -> Strava dark slate
    if (layer.type === 'background') {
      layer.paint = { 'background-color': '#252C36' };
      layers.push(layer);
      continue;
    }

    // Skip raster natural earth hillshade that might wash out dark colors
    if (layer.type === 'raster') {
      continue;
    }

    // Parks, woods, forests, grass -> Strava emerald greens
    if (
      sl === 'park' ||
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
        const isDeep = id.includes('wood') || id.includes('forest') || id.includes('wetland');
        const nextPaint: Record<string, unknown> = { ...(layer.paint || {}) };
        delete nextPaint['fill-pattern'];
        nextPaint['fill-color'] = isDeep ? '#16493A' : '#1E5E4B';
        nextPaint['fill-opacity'] = 0.92;
        layer.paint = nextPaint;
      } else if (layer.type === 'line') {
        layer.paint = { ...(layer.paint || {}), 'line-color': '#29755E', 'line-opacity': 0.5 };
      }
      layers.push(layer);
      continue;
    }

    // Other landcover (sand, ice) -> subtle dark slate
    if (sl === 'landcover' && layer.type === 'fill') {
      const nextPaint: Record<string, unknown> = { ...(layer.paint || {}) };
      delete nextPaint['fill-pattern'];
      nextPaint['fill-color'] = '#29323E';
      nextPaint['fill-opacity'] = 0.6;
      layer.paint = nextPaint;
      layers.push(layer);
      continue;
    }

    // Landuse -> subtle dark slate or emerald for recreation
    if (sl === 'landuse' && layer.type === 'fill') {
      const nextPaint: Record<string, unknown> = { ...(layer.paint || {}) };
      delete nextPaint['fill-pattern'];
      if (id.includes('park') || id.includes('recreation') || id.includes('stadium') || id.includes('grass')) {
        nextPaint['fill-color'] = '#1E5E4B';
        nextPaint['fill-opacity'] = 0.85;
      } else if (id.includes('school') || id.includes('hospital') || id.includes('university')) {
        nextPaint['fill-color'] = '#2A3342';
        nextPaint['fill-opacity'] = 0.7;
      } else {
        nextPaint['fill-color'] = '#272F3A';
        nextPaint['fill-opacity'] = 0.5;
      }
      layer.paint = nextPaint;
      layers.push(layer);
      continue;
    }

    // Water & Rivers -> deep steel blue
    if (sl === 'water' || sl === 'waterway' || id.includes('water') || id.includes('river')) {
      if (layer.type === 'fill') {
        const nextPaint: Record<string, unknown> = { ...(layer.paint || {}) };
        delete nextPaint['fill-pattern'];
        nextPaint['fill-color'] = '#1A476B';
        nextPaint['fill-opacity'] = 1;
        layer.paint = nextPaint;
      } else if (layer.type === 'line') {
        layer.paint = { ...(layer.paint || {}), 'line-color': '#1F5680' };
      }
      layers.push(layer);
      continue;
    }

    // Buildings -> ultra-subtle clean dark urban blocks (Strava minimal look)
    if (sl === 'building' || id.includes('building')) {
      if (layer.type === 'fill') {
        layer.paint = {
          'fill-color': '#2B3340',
          'fill-opacity': 0.58,
        };
      }
      layers.push(layer);
      continue;
    }

    // Roads, highways, footpaths, rail
    if (
      sl === 'transportation' ||
      id.includes('road') ||
      id.includes('highway') ||
      id.includes('tunnel') ||
      id.includes('bridge') ||
      id.includes('rail') ||
      id.includes('path')
    ) {
      if (layer.type === 'line') {
        const nextPaint: Record<string, unknown> = { ...(layer.paint || {}) };
        if (id.includes('casing') || id.includes('outline')) {
          nextPaint['line-color'] = '#171D26';
        } else if (
          id.includes('path') ||
          id.includes('footway') ||
          id.includes('pedestrian') ||
          id.includes('track') ||
          id.includes('steps')
        ) {
          nextPaint['line-color'] = 'rgba(203, 213, 225, 0.38)';
        } else if (id.includes('rail') || id.includes('transit') || id.includes('subway')) {
          nextPaint['line-color'] = '#526075';
        } else if (id.includes('motorway') || id.includes('trunk')) {
          nextPaint['line-color'] = '#607087';
        } else if (id.includes('primary') || id.includes('secondary')) {
          nextPaint['line-color'] = '#4E5B70';
        } else {
          nextPaint['line-color'] = '#3C4656';
        }
        layer.paint = nextPaint;
      } else if (layer.type === 'fill') {
        const nextPaint: Record<string, unknown> = { ...(layer.paint || {}) };
        delete nextPaint['fill-pattern'];
        nextPaint['fill-color'] = '#353F4E';
        layer.paint = nextPaint;
      }
      layers.push(layer);
      continue;
    }

    // Boundaries -> very subtle
    if (sl === 'boundary' || id.includes('boundary')) {
      if (layer.type === 'line') {
        layer.paint = { ...(layer.paint || {}), 'line-color': '#3D495C', 'line-opacity': 0.4 };
      }
      layers.push(layer);
      continue;
    }

    layers.push(layer);
  }

  // Keep only vector sources referenced by remaining layers (skip unused ne2_shaded raster)
  const usedSources = new Set(layers.map((l) => l.source).filter(Boolean));
  const cleanSources: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(base.sources)) {
    if (usedSources.has(k)) cleanSources[k] = v;
  }

  return {
    version: 8,
    name: 'LifeButler Strava Dark',
    sources: cleanSources,
    sprite: base.sprite,
    glyphs: base.glyphs,
    layers,
  } as unknown as StyleSpecification;
}

export function createLiveStravaMap(options: {
  container: HTMLElement;
  style: StyleSpecification;
  center: [number, number];
  zoom?: number;
  interactive: boolean;
}): MapLibreMap {
  ensureMapLibreWorker();
  return new MapLibreMap({
    container: options.container,
    style: options.style,
    center: options.center,
    zoom: options.zoom ?? 14.5,
    interactive: options.interactive,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    fadeDuration: 0,
    localIdeographFontFamily:
      "'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif",
    canvasContextAttributes: {
      antialias: true,
      preserveDrawingBuffer: true,
    },
  });
}
