import { InjectionToken } from '@angular/core';
import { createLeafletRenderer, createPhotonSearch } from './openstreetmap-area-map';

export interface MapPoint {
  lat: number;
  lng: number;
}

export interface MapViewport {
  center: MapPoint;
  canSelect: boolean;
}

export interface AreaMapView {
  viewport(): MapViewport;
  focusArea(center: MapPoint): void;
  showPlaces(results: readonly PlaceSearchResult[], onSelect: (result: PlaceSearchResult) => void): void;
  drawArea(center: MapPoint, radiusKm: number): void;
  destroy(): void;
}

export interface AreaMapRenderer {
  prepare?(): Promise<unknown>;
  mount(host: HTMLElement, options: {
    initialCenter?: MapPoint;
    onViewportChange: () => void;
    onStatus: (status: string) => void;
  }): Promise<AreaMapView>;
}

export interface PlaceSearchResult {
  center: MapPoint;
  name: string;
  label: string;
}

export interface AreaPlaceSearch {
  search(text: string, signal: AbortSignal): Promise<PlaceSearchResult[]>;
}

export const AREA_MAP_RENDERER = new InjectionToken<AreaMapRenderer>('Area map renderer', {
  providedIn: 'root',
  factory: () => createLeafletRenderer(),
});

export const AREA_PLACE_SEARCH = new InjectionToken<AreaPlaceSearch>('Area place search', {
  providedIn: 'root',
  factory: () => createPhotonSearch(),
});
