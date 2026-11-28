/* Synthetic Maps transport for local browser tests. No Google requests or
 * persistent writes occur. Tests drive the same map events as the SDK. */
(() => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname))
    throw Error('Local Maps verification only.');
  const qa = (window.__mapsQA = {
    imports: [],
    maps: [],
    markers: [],
    failNext: '',
    delayNext: '',
    holdNextTiles: false,
    holdNext3d: false,
    pending: [],
    searches: [],
    country: 'CA',
    geocodes: [],
    geocodeReplies: [],
    pendingCountries: [],
    latest() {
      return this.maps.at(-1);
    },
    click(point) {
      this.latest().emitPoint(point);
    },
    pan(point) {
      this.latest().inputHost.dispatchEvent(
        new Event('pointerdown', { bubbles: true }),
      );
      this.latest().setCenter(point);
    },
    fail() {
      this.latest().dispatchEvent?.(new Event('gmp-error'));
    },
    release() {
      this.pending.splice(0).forEach((resolve) => resolve());
    },
    releaseCountries() {
      this.pendingCountries.splice(0).forEach((resolve) => resolve());
    },
  });
  const clone = (point) => ({ lat: point.lat, lng: point.lng });
  const recordCamera = (map, kind) =>
    map.cameraHistory.push({
      kind,
      at: performance.now(),
      center: clone(map.center),
      zoom: map.zoom,
      range: map.range,
      tilt: map.tilt,
      heading: map.heading,
    });
  const ground = { lat: 53.54, lng: -113.49 };
  const paint = (host, mode) => {
    host.style.cssText =
      'display:block;width:100%;height:100%;background:var(--muted);';
    const label = document.createElement('span');
    label.textContent = 'Simulated ' + mode + ' map';
    label.style.cssText =
      'display:block;padding:20px;color:var(--muted-foreground);font:14px Inter,sans-serif;';
    host.append(label);
  };
  class Map2D {
    constructor(host, options) {
      this.mode = '2d';
      this.host = host;
      this.inputHost = host;
      this.options = options;
      this.center = clone(options.center);
      this.zoom = options.zoom;
      this.tilt = options.tilt;
      this.heading = options.heading;
      this.cameraHistory = [];
      recordCamera(this, 'initial');
      this.mapTypeId = options.mapTypeId;
      this.listeners = new Map();
      this.holdTiles = qa.holdNextTiles;
      qa.holdNextTiles = false;
      qa.maps.push(this);
      paint(host, '2D');
    }
    getCenter() {
      return { lat: () => this.center.lat, lng: () => this.center.lng };
    }
    getZoom() {
      return this.zoom;
    }
    setCenter(point) {
      this.center = clone(point);
      recordCamera(this, 'setCenter');
    }
    moveCamera(options) {
      this.center = clone(options.center);
      this.zoom = options.zoom;
      this.tilt = options.tilt;
      this.heading = options.heading;
      recordCamera(this, 'moveCamera');
    }
    setMapTypeId(type) {
      this.mapTypeId = type;
      this.options.mapTypeId = type;
      this.host.querySelector('span').textContent =
        type === 'satellite'
          ? 'Simulated 2D satellite map'
          : 'Simulated 2D map';
    }
    setTilt(tilt) {
      this.options.tilt = tilt;
      this.tilt = tilt;
    }
    panTo(point) {
      this.setCenter(point);
    }
    setOptions(options) {
      Object.assign(this.options, options);
    }
    addListener(name, callback) {
      const listeners = this.listeners.get(name) ?? new Set();
      listeners.add(callback);
      this.listeners.set(name, listeners);
      if (name === 'tilesloaded' && !this.holdTiles)
        setTimeout(() => this.emit('tilesloaded'), 0);
      return { remove: () => listeners.delete(callback) };
    }
    emit(name, event = {}) {
      this.listeners.get(name)?.forEach((callback) => callback(event));
    }
    emitPoint(point) {
      this.emit('click', {
        latLng: { lat: () => point.lat, lng: () => point.lng },
      });
    }
  }
  class Marker2D {
    constructor(options) {
      Object.assign(this, options);
      qa.markers.push(this);
    }
  }
  class Map3D extends HTMLElement {
    constructor(options) {
      super();
      this.mode = '3d';
      this.inputHost = this;
      this.options = options;
      this.center = clone(options.center);
      this.range = options.range;
      this.tilt = options.tilt;
      this.heading = options.heading;
      this.cameraHistory = [];
      this.cameraMotions = [];
      this.cameraStops = 0;
      this.cameraAnimation = null;
      recordCamera(this, 'initial');
      this.holdSteady = qa.holdNext3d;
      qa.holdNext3d = false;
      qa.maps.push(this);
      queueMicrotask(() => {
        paint(this, '3D');
        if (!this.holdSteady) setTimeout(() => this.emitSteady(), 0);
      });
    }
    setCenter(point) {
      this.center = clone(point);
      recordCamera(this, 'setCenter');
    }
    emitSteady() {
      const event = new Event('gmp-steadychange');
      event.isSteady = true;
      this.dispatchEvent(event);
    }
    flyCameraTo(options) {
      if (this.cameraAnimation !== null)
        cancelAnimationFrame(this.cameraAnimation);
      this.cameraAnimation = null;
      this.camera = options;
      this.cameraMotions.push({
        ...structuredClone(options),
        startedAt: performance.now(),
      });
      const end = options.endCamera;
      const finish = () => {
        this.center = clone(end.center);
        this.range = end.range;
        this.tilt = end.tilt;
        this.heading = end.heading;
        this.cameraAnimation = null;
        recordCamera(this, 'flyEnd');
        if (!this.holdSteady) setTimeout(() => this.emitSteady(), 0);
      };
      if (!options.durationMillis) {
        finish();
        return;
      }
      const start = {
        center: clone(this.center),
        range: this.range,
        tilt: this.tilt,
        heading: this.heading,
      };
      const longitudeDelta =
        ((end.center.lng - start.center.lng + 540) % 360) - 180;
      const startedAt = performance.now();
      const advance = (now) => {
        const progress = Math.max(
          0,
          Math.min(1, (now - startedAt) / options.durationMillis),
        );
        if (progress === 1) {
          finish();
          return;
        }
        const eased = progress * progress * (3 - 2 * progress);
        this.center = {
          lat: start.center.lat + (end.center.lat - start.center.lat) * eased,
          lng: ((start.center.lng + longitudeDelta * eased + 540) % 360) - 180,
        };
        this.range = start.range + (end.range - start.range) * eased;
        this.tilt = start.tilt + (end.tilt - start.tilt) * eased;
        this.heading = start.heading + (end.heading - start.heading) * eased;
        recordCamera(this, 'flyFrame');
        this.cameraAnimation = requestAnimationFrame(advance);
      };
      this.cameraAnimation = requestAnimationFrame(advance);
    }
    stopCameraAnimation() {
      this.cameraStops++;
      if (this.cameraAnimation !== null)
        cancelAnimationFrame(this.cameraAnimation);
      this.cameraAnimation = null;
      recordCamera(this, 'stopCameraAnimation');
    }
    emitPoint(point) {
      const event = new Event('gmp-click', { cancelable: true });
      event.position = point;
      this.dispatchEvent(event);
      this.lastClickPrevented = event.defaultPrevented;
    }
  }
  class Marker3D extends HTMLElement {
    constructor(options) {
      super();
      Object.assign(this, options);
      qa.markers.push(this);
    }
  }
  customElements.define('gmp-map-3d', Map3D);
  customElements.define('gmp-marker-3d', Marker3D);
  window.google = {
    maps: {
      event: {
        clearInstanceListeners(map) {
          map.listeners?.clear();
        },
      },
      async importLibrary(name) {
        qa.imports.push(name);
        if (qa.delayNext === name) {
          qa.delayNext = '';
          await new Promise((resolve) => qa.pending.push(resolve));
        }
        if (qa.failNext === name) {
          qa.failNext = '';
          throw Error('Simulated Maps library failure.');
        }
        if (name === 'maps')
          return { Map: Map2D, RenderingType: { RASTER: 'RASTER' } };
        if (name === 'marker') return { AdvancedMarkerElement: Marker2D };
        if (name === 'maps3d')
          return { Map3DElement: Map3D, Marker3DElement: Marker3D };
        if (name === 'geocoding')
          return {
            Geocoder: class {
              async geocode(request) {
                qa.geocodes.push(structuredClone(request));
                const reply = qa.geocodeReplies.shift() ?? { country: qa.country };
                if (reply.hold)
                  await new Promise((resolve) => qa.pendingCountries.push(resolve));
                if (reply.error) throw Error('Simulated geocoding failure.');
                return { results: reply.results ?? (reply.country ? [{ address_components: [
                  { types: ['country', 'political'], short_name: reply.country },
                ] }] : []) };
              }
            },
          };
        if (name === 'places')
          return {
            AutocompleteSessionToken: class {
              constructor() {
                qa.sessions = (qa.sessions ?? 0) + 1;
              }
            },
            AutocompleteSuggestion: {
              async fetchAutocompleteSuggestions(request) {
                (qa.suggestionRequests ??= []).push({ input: request.input, session: request.sessionToken });
                const all = [
                  { placeId: 'fixture-garden-address', name: 'Garden Hall', detail: 'Edmonton, AB, Canada', label: 'Garden Hall, Edmonton', location: ground },
                  { placeId: 'fixture-garden-park', name: 'Garden Park', detail: 'Edmonton, AB, Canada', label: 'Garden Park, Edmonton', location: { lat: 53.55, lng: -113.5 } },
                ];
                return {
                  suggestions: all
                    .filter((place) => place.name.toLowerCase().startsWith(request.input.trim().toLowerCase().slice(0, 3)))
                    .map((place) => ({
                      placePrediction: {
                        placeId: place.placeId,
                        text: { text: place.name + ', ' + place.detail },
                        mainText: { text: place.name },
                        secondaryText: { text: place.detail },
                        toPlace() {
                          return {
                            async fetchFields(options) {
                              (qa.placeDetails ??= []).push(options.fields);
                              Object.assign(this, { displayName: place.name, formattedAddress: place.label, location: place.location });
                            },
                          };
                        },
                      },
                    })),
                };
              },
            },
            Place: {
              async searchByText(options) {
                qa.searches.push(options);
                return {
                  places: [
                    {
                      id: 'fixture-garden-address',
                      displayName: 'Garden Hall',
                      formattedAddress: 'Garden Hall, Edmonton',
                      location: ground,
                    },
                  ],
                };
              },
            },
          };
        throw Error('Unmocked Maps library: ' + name);
      },
    },
  };
})();
