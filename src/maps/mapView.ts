import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { MapPack } from './pack';
import { fromLatLng, toLatLng } from './pack';

export interface Pin { id: string; e: number; n: number; label: string; detail?: string; order?: number; dim?: boolean }

/**
 * One persistent map. The app re-renders its HTML often, so the map lives in its own
 * element that is moved into whichever placeholder ([data-map-slot]) the current screen has.
 */
export class MapHost {
  readonly el: HTMLDivElement;
  private map: L.Map | null = null;
  private tiles: L.TileLayer | null = null;
  private pins = L.layerGroup();
  private pack: MapPack | null = null;
  private onPick: ((e: number, n: number) => void) | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'map';
    this.el.setAttribute('data-testid', 'map');
  }

  /** Puts the map into the slot on screen (if any) and refreshes its size. */
  attach(root: ParentNode): void {
    const slot = root.querySelector<HTMLElement>('[data-map-slot]');
    if (!slot) { this.el.remove(); return; }
    if (!slot.isConnected) return;
    if (this.el.parentElement !== slot) slot.appendChild(this.el);
    this.map?.invalidateSize();
  }

  setPack(pack: MapPack | null): void {
    if (pack === this.pack) return;
    this.pack = pack;
    if (!pack) { this.map?.remove(); this.map = null; return; }
    if (!this.map) {
      this.map = L.map(this.el, { crs: L.CRS.Simple, minZoom: -pack.levels, maxZoom: 2, zoomSnap: 0.25, attributionControl: true, zoomControl: true });
      this.map.attributionControl.setPrefix(false);
      this.map.on('click', (ev: L.LeafletMouseEvent) => {
        if (!this.onPick || !this.pack) return;
        const p = fromLatLng(this.pack, ev.latlng.lat, ev.latlng.lng);
        this.onPick(p.e, p.n);
      });
      this.pins.addTo(this.map);
    }
    this.tiles?.remove();
    const PackLayer = L.TileLayer.extend({
      getTileUrl: (c: L.Coords) => pack.url(`${c.z + pack.levels - 1}/${c.x}/${c.y}`) ?? '',
    });
    this.tiles = new (PackLayer as unknown as new (u: string, o: L.TileLayerOptions) => L.TileLayer)('', {
      tileSize: pack.tileSize, minZoom: -12, maxZoom: 2, minNativeZoom: -(pack.levels - 1), maxNativeZoom: 0,
      noWrap: true, attribution: pack.attribution, bounds: this.bounds(),
    }).addTo(this.map);
    this.map.setMinZoom(-pack.levels);
    this.map.invalidateSize();
    this.map.setMaxBounds(this.bounds().pad(0.15));
    this.map.fitBounds(this.bounds());
  }

  private bounds(): L.LatLngBounds {
    const p = this.pack!;
    return L.latLngBounds(toLatLng(p, p.bbox[0], p.bbox[1]), toLatLng(p, p.bbox[2], p.bbox[3]));
  }

  setPins(pins: Pin[], fit = false): void {
    if (!this.map || !this.pack) return;
    this.pins.clearLayers();
    const all: L.LatLng[] = [], today: L.LatLng[] = [];
    for (const p of pins) {
      const ll = L.latLng(...toLatLng(this.pack, p.e, p.n));
      all.push(ll); if (p.order) today.push(ll);
      const html = `<span class="pin${p.dim ? ' dim' : ''}">${p.order ?? ''}</span><span class="pinlab">${esc(p.label)}</span>`;
      L.marker(ll, { icon: L.divIcon({ className: 'pinwrap', html, iconSize: [0, 0] }), title: p.label, keyboard: true })
        .bindPopup(`<strong>${esc(p.label)}</strong>${p.detail ? `<br>${esc(p.detail)}` : ''}`)
        .addTo(this.pins);
    }
    this.map.invalidateSize();
    // Fit the day's drives if there are any, otherwise every placed drive.
    const pts = today.length ? today : all;
    if (fit && pts.length) this.map.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: -1 });
  }

  /** In edit mode a tap on the map reports grid metres. */
  setPicker(fn: ((e: number, n: number) => void) | null): void {
    this.onPick = fn;
    this.el.classList.toggle('picking', !!fn);
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
