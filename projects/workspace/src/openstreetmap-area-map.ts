import type { AreaMapRenderer, AreaPlaceSearch } from './area-map';

export function createLeafletRenderer({
  tileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
} = {}): AreaMapRenderer {
  return {
    prepare: () => import('leaflet'),
    async mount(host, { initialCenter, onViewportChange, onStatus }) {
      const module = await import('leaflet');
      const leaflet = 'default' in module ? module.default as typeof module : module;
      const map = leaflet.map(host, { minZoom: 2, worldCopyJump: true })
        .setView(initialCenter ?? [20, 0], initialCenter ? 10 : 2);
      const tiles = leaflet.tileLayer(tileUrl, {
        maxZoom: 18, attribution, updateWhenIdle: true, updateWhenZooming: false,
      });
      tiles.on('tileerror', () => onStatus('Some map tiles are unavailable. You can still search for an area.'));
      tiles.on('tileload', () => onStatus(''));
      tiles.addTo(map);
      const circle = leaflet.circle(map.getCenter(), {
        radius: 0, color: '#4f46bd', weight: 2, fillOpacity: .16, interactive: false,
      }).addTo(map);
      const pins = leaflet.layerGroup().addTo(map);

      map.on('moveend', onViewportChange);
      map.on('click', event => map.panTo(event.latlng));
      const resize = new ResizeObserver(() => map.invalidateSize({ pan: false, debounceMoveend: true }));
      resize.observe(host);
      return {
        viewport: () => ({ center: map.getCenter().wrap(), canSelect: map.getZoom() >= 6 }),
        focusArea: center => map.setView(center, 10),
        showPlaces: (results, onSelect) => {
          pins.clearLayers();
          if (!results.length) return;
          results.forEach((result, index) => {
            const icon = leaflet.divIcon({
              className: 'area-search-pin',
              html: String(index + 1),
              iconSize: [30, 30],
              iconAnchor: [15, 15],
            });
            leaflet.marker(result.center, {
              icon, title: result.label, alt: result.label, bubblingMouseEvents: false,
            }).on('click', () => onSelect(result)).addTo(pins);
          });
          map.fitBounds(leaflet.latLngBounds(results.map(result => result.center)), {
            maxZoom: 10,
            paddingTopLeft: [35, Math.min(176, host.clientHeight * .45)],
            paddingBottomRight: [30, 25],
          });
        },
        drawArea: (center, radiusKm) => circle.setLatLng(center).setRadius(radiusKm * 1000),
        destroy: () => {
          resize.disconnect();
          map.remove();
        },
      };
    },
  };
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: { name: string; city?: string; state?: string; country?: string };
}

export function createPhotonSearch(endpoint = 'https://photon.komoot.io/api/'): AreaPlaceSearch {
  return {
    async search(text, signal) {
      const url = new URL(endpoint, document.baseURI);
      url.searchParams.set('q', text);
      url.searchParams.set('limit', '5');
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error('Place search failed');
      const data: { features: PhotonFeature[] } = await response.json();
      return data.features.flatMap(({ geometry, properties }) => {
        const [lng, lat] = geometry.coordinates;
        const { name, city, state, country } = properties;
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
        return [{
          center: { lat, lng },
          name: city || name,
          label: [...new Set([name, city, state, country].filter(Boolean))].join(', '),
        }];
      });
    },
  };
}
