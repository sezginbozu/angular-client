import { afterNextRender, Component, ElementRef, inject, input, OnDestroy, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AutoCompleteModule } from 'primeng/autocomplete';
import { ButtonModule } from 'primeng/button';
import type { PlaceArea } from '@soci-all-ize/chat';

import { AREA_MAP_RENDERER, AREA_PLACE_SEARCH } from './area-map';
import type { AreaMapView, MapPoint, PlaceSearchResult } from './area-map';

@Component({
  selector: 'app-area-picker',
  imports: [FormsModule, AutoCompleteModule, ButtonModule],
  template: `
    <div class="search">
      <p-autocomplete ariaLabel="Search places" placeholder="Search for a city or area" optionLabel="label"
        [ngModel]="query" (ngModelChange)="updateQuery($event)" [suggestions]="results()"
        [minQueryLength]="3" [delay]="450" [showEmptyMessage]="false" [disabled]="!ready()"
        [completeOnFocus]="false" appendTo="self"
        (completeMethod)="search($event.query)" (onSelect)="preview($event.value)">
        <ng-template #item let-result>
          <span class="result-item">
            <span class="result-number" aria-hidden="true">{{ results().indexOf(result) + 1 }}</span>{{ result.label }}
          </span>
        </ng-template>
      </p-autocomplete>
    </div>
    @if (searchError()) { <p class="muted" role="status">{{ searchError() }}</p> }
    <div class="map-frame">
      <div #mapHost class="map" aria-label="Map for choosing an area"></div>
      @if (mapStatus()) { <p class="map-status" role="status">{{ mapStatus() }}</p> }
    </div>
      <div class="area-controls">
        <label>Area name
          <input #labelInput maxlength="100" [value]="label()" placeholder="For example, Kadıköy"
            [disabled]="!ready()" (input)="label.set(labelInput.value)">
        </label>
        <label>Area radius
          <select #size [value]="radius()" [disabled]="!ready()" (change)="changeRadius(+size.value)">
            <option value="10">10 km</option>
            <option value="25">25 km</option>
            <option value="50">50 km</option>
          </select>
        </label>
        <p-button type="button" label="Use this area"
          [disabled]="searching() || !!results().length || !canPick() || !label().trim()" (onClick)="confirm()" />
      </div>
      <p class="muted">{{ canPick() ? 'Pan or tap the map to move the circle. Only the approximate area is saved.'
        : 'Zoom in or choose a search result to place the circle.' }}</p>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; flex: 1; gap: .65rem; min-width: 0; }
    .map-frame { position: relative; z-index: 0; isolation: isolate; flex: 1 1 12rem; min-height: 8rem; }
    .map { position: absolute; z-index: 0; inset: 0; overflow: hidden; border-radius: .8rem; background: var(--wash); }
    .map-status { position: absolute; z-index: 1; inset: .6rem .6rem auto 3.3rem; width: fit-content; padding: .4rem .6rem; border-radius: .5rem; background: var(--surface); color: var(--ink); pointer-events: none; }
    .search, .area-controls, p { flex-shrink: 0; }
    .search { position: relative; z-index: 10; }
    .search p-autocomplete { display: flex; width: 100%; }
    input, select { min-height: var(--tap-target); padding: .55rem; border: 1px solid var(--line); border-radius: .6rem; background: white; color: var(--ink); }
    .result-item { display: flex; align-items: center; gap: .45rem; white-space: normal; overflow-wrap: anywhere; }
    .result-number { display: grid; place-items: center; flex: 0 0 1.5rem; height: 1.5rem; border-radius: 50%; color: white; background: var(--accent-dark); font-weight: 650; }
    .area-controls { display: flex; flex-wrap: wrap; align-items: end; gap: .6rem; }
    .area-controls label { display: grid; gap: .25rem; min-width: 0; font-size: .85rem; }
    .area-controls label:first-child { flex: 1 1 11rem; }
    .area-controls input { width: 100%; }
    p { font-size: .85rem; }
  `],
})
export class AreaPickerComponent implements OnDestroy {
  readonly name = input('');
  readonly initialArea = input<PlaceArea>();
  readonly picked = output<{ name: string; area: PlaceArea }>();
  protected readonly ready = signal(false);
  protected readonly canPick = signal(false);
  protected readonly searching = signal(false);
  protected readonly searchError = signal('');
  protected readonly mapStatus = signal('Loading map…');
  protected readonly results = signal<PlaceSearchResult[]>([]);
  protected readonly label = signal('');
  protected readonly radius = signal(25);
  protected query: string | PlaceSearchResult = '';
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('mapHost');
  private readonly renderer = inject(AREA_MAP_RENDERER);
  private readonly places = inject(AREA_PLACE_SEARCH);
  private map?: AreaMapView;
  private searchRequest?: AbortController;
  private destroyed = false;

  constructor() {
    afterNextRender(() => void this.load());
  }

  private async load(): Promise<void> {
    try {
      const saved = this.initialArea();
      this.label.set(this.name());
      this.query = this.name();
      this.radius.set(saved?.radiusKm ?? 25);
      const map = await this.renderer.mount(this.host().nativeElement, {
        initialCenter: saved,
        onViewportChange: () => this.updateArea(),
        onStatus: status => {
          if (!this.destroyed) this.mapStatus.set(status);
        },
      });
      if (this.destroyed) {
        map.destroy();
        return;
      }
      this.map = map;
      this.ready.set(true);
      this.mapStatus.set('');
      this.updateArea();
    } catch {
      if (!this.destroyed) this.mapStatus.set('The map could not load. You can still enter a city manually in Profile.');
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.searchRequest?.abort();
    this.map?.destroy();
  }

  protected updateQuery(value: string | PlaceSearchResult | null): void {
    this.query = value ?? '';
    if (typeof this.query !== 'string') return;
    this.searchRequest?.abort();
    this.searching.set(false);
    this.searchError.set('');
    this.setResults([]);
  }

  protected async search(query: string): Promise<void> {
    const text = query.trim();
    if (!this.map || text.length < 3 || typeof this.query !== 'string' || this.query.trim() !== text) return;
    this.searchRequest?.abort();
    const request = this.searchRequest = new AbortController();
    this.searching.set(true);
    this.searchError.set('');
    this.setResults([]);
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
      const results = await this.places.search(text.slice(0, 100), signal);
      if (request.signal.aborted) return;
      this.setResults(results);
      if (!results.length) this.searchError.set('No places found. Try adding a country or region.');
    } catch {
      if (!request.signal.aborted) this.searchError.set('Place search is unavailable. You can pan the map and name the area yourself.');
    } finally {
      if (!request.signal.aborted) this.searching.set(false);
    }
  }

  protected preview(result: PlaceSearchResult): void {
    this.query = result;
    this.label.set(result.name.slice(0, 100));
    this.setResults([]);
    this.map?.focusArea(result.center);
  }

  private setResults(results: PlaceSearchResult[]): void {
    this.results.set(results);
    this.map?.showPlaces(results, result => this.preview(result));
  }

  protected changeRadius(radius: number): void {
    this.radius.set(radius);
    this.updateArea();
  }

  protected confirm(): void {
    const name = this.label().trim();
    if (!this.map || !name || name.length > 100) return;
    const { center, canSelect } = this.map.viewport();
    if (!canSelect) return;
    this.picked.emit({ name, area: { ...this.roundCenter(center), radiusKm: this.radius() } });
  }

  private roundCenter(center: MapPoint): MapPoint {
    return { lat: Math.round(center.lat * 10) / 10, lng: Math.round(center.lng * 10) / 10 };
  }

  private updateArea(): void {
    if (!this.map) return;
    const { center, canSelect } = this.map.viewport();
    this.canPick.set(canSelect);
    this.map.drawArea(this.roundCenter(center), canSelect ? this.radius() : 0);
  }
}
