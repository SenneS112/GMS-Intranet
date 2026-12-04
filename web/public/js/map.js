// Gedeelde GTA V-kaart (Leaflet, CRS.Simple: lat = game Y, lng = game X)
const GameMap = {
  create(el, settings, opts = {}) {
    const b = settings.bounds;
    const map = L.map(el, {
      crs: L.CRS.Simple, minZoom: -5, maxZoom: 2, zoomSnap: 0.25, zoomDelta: 0.5,
      attributionControl: false, preferCanvas: false, zoomControl: true
    });
    const world = [[-4500, -6000], [8800, 7000]];
    map.setMaxBounds(L.latLngBounds(world).pad(0.3));
    map.getContainer().style.background = '#1f4a78';

    // Satellietkaart: 4x4 tegels van 2048 px (scherp tot ver ingezoomd), met een overzichtsafbeelding eronder
    const t = settings.tegels;
    const tegelLaag = L.layerGroup().addTo(map);
    let hasImage = true;
    function tegelBounds(r, c) {
      const b = settings.bounds, w = (b.maxX - b.minX) / t.n, h = (b.maxY - b.minY) / t.n;
      return [[b.maxY - (r + 1) * h, b.minX + c * w], [b.maxY - r * h, b.minX + (c + 1) * w]];
    }
    function bouwTegels() {
      tegelLaag.clearLayers();
      const b = settings.bounds;
      const ov = L.imageOverlay(t.overzicht, [[b.minY, b.minX], [b.maxY, b.maxX]], { interactive: false }).addTo(tegelLaag);
      ov.on('error', () => { hasImage = false; el.classList.add('map-geen-afbeelding'); opts.onNoImage?.(); });
      for (let r = 0; r < t.n; r++) for (let c = 0; c < t.n; c++)
        L.imageOverlay(t.pad.replace('{r}', r).replace('{c}', c), tegelBounds(r, c), { interactive: false, className: 'kaart-tegel' }).addTo(tegelLaag);
    }
    bouwTegels();
    map.fitBounds([[-3800, -3800], [7800, 4500]]);
    if (opts.center) map.setView([opts.center.y, opts.center.x], opts.zoom ?? -2);

    // Postcodes: labels verschijnen vanaf een bepaald zoomniveau, alleen binnen beeld
    const postcodeLaag = L.layerGroup().addTo(map);
    let postcodes = [];
    if (settings.postcodes) fetch(settings.postcodes).then(r => r.json()).then(d => { postcodes = d; tekenPostcodes(); }).catch(() => {});
    function tekenPostcodes() {
      postcodeLaag.clearLayers();
      if (opts.postcodes === false || map.getZoom() < -0.75) return;
      const zicht = map.getBounds().pad(0.1);
      for (const [code, x, y] of postcodes) {
        if (!zicht.contains([y, x])) continue;
        postcodeLaag.addLayer(L.marker([y, x], { interactive: false, keyboard: false,
          icon: L.divIcon({ className: 'pc-wrap', html: `<span class="pc">${code}</span>`, iconSize: [0, 0] }) }));
      }
    }
    map.on('zoomend moveend', tekenPostcodes);
    function zoekPostcode(code) {
      const hit = postcodes.find(p => p[0] === String(code).trim());
      return hit ? { code: hit[0], x: hit[1], y: hit[2] } : null;
    }
    function postcodeBij(x, y) {
      let best = null, bd = Infinity;
      for (const p of postcodes) { const d = (p[1] - x) ** 2 + (p[2] - y) ** 2; if (d < bd) { bd = d; best = p[0]; } }
      return bd < 360000 ? best : '';
    }

    // Zoekveld voor postcodes
    if (opts.zoekveld !== false) {
      const Zoek = L.Control.extend({ onAdd() {
        const div = L.DomUtil.create('div', 'leaflet-bar');
        div.style.background = '#fff';
        div.innerHTML = '<input type="search" placeholder="Postcode…" aria-label="Zoek postcode" style="width:110px;border:0;padding:6px 8px;font:700 12px Consolas,monospace">';
        L.DomEvent.disableClickPropagation(div);
        const inp = div.querySelector('input');
        inp.addEventListener('keydown', e => {
          if (e.key !== 'Enter') return;
          const hit = zoekPostcode(inp.value);
          if (!hit) { inp.style.background = '#ffd9d9'; return; }
          inp.style.background = '';
          map.setView([hit.y, hit.x], 0.5);
          const m = L.circleMarker([hit.y, hit.x], { radius: 18, color: '#ffcf4d', weight: 4, fill: false }).addTo(map);
          setTimeout(() => map.removeLayer(m), 4000);
        });
        return div;
      } });
      new Zoek({ position: 'topleft' }).addTo(map);
    }

    const playerLayer = L.layerGroup().addTo(map);
    const incidentLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);
    const markers = new Map();
    const incMarkers = new Map();
    let lastPlayers = [], lastIncidents = [];

    function unitIcon(p) {
      const kleur = p.onDuty ? App.dienstKleur(p.dienst) : '#9aa4b1';
      const label = App.esc(p.name || '?');
      const statusCls = p.onDuty ? `st-${p.status}` : 'st-civ';
      const rot = p.heading != null ? `transform:rotate(${-p.heading}deg)` : 'display:none';
      return L.divIcon({
        className: 'gm-unit-wrap',
        html: `<div class="gm-unit ${p.onDuty ? 'dienst' : 'burger'} ${statusCls} ${p.siren ? 'zwaailicht' : ''} ${opts.isEigen?.(p) ? 'eigen' : ''}" style="--k:${kleur}">
          <span class="gm-arrow" style="${rot}"></span><span class="gm-dot"></span>
          ${p.onDuty || opts.civLabels ? `<span class="gm-label">${label}${p.onDuty && p.status ? ` <b>${App.esc(p.status)}</b>` : ''}</span>` : ''}</div>`,
        iconSize: [16, 16], iconAnchor: [8, 8]
      });
    }
    function incIcon(i, selected) {
      return L.divIcon({
        className: 'gm-inc-wrap',
        html: `<div class="gm-inc p${i.prio} ${selected ? 'sel' : ''} ${i.grip ? 'grip' : ''}"><span>${i.prioCode ? App.esc(i.prioCode) : 'P' + i.prio}</span></div><div class="gm-inc-label">${App.esc(i.naam || i.classificatieNaam || '')}</div>`,
        iconSize: [26, 26], iconAnchor: [13, 26]
      });
    }

    const api = {
      map, hasImage: () => hasImage, selectedIncident: null, zoekPostcode, postcodeBij,
      setPlayers(list) {
        lastPlayers = list;
        const seen = new Set();
        for (const p of list) {
          if (p.x == null) continue;
          seen.add(p.id);
          let m = markers.get(p.id);
          const key = `${p.name}|${p.onDuty}|${p.status}|${p.siren}|${p.dienst}|${Math.round((p.heading || 0) / 10)}|${opts.isEigen?.(p) ? 1 : 0}`;
          if (!m) {
            m = L.marker([p.y, p.x], { icon: unitIcon(p), zIndexOffset: p.onDuty ? 500 : 0 }).addTo(playerLayer);
            m._key = key;
            m.on('click', () => opts.onPlayerClick?.(m._p));
            markers.set(p.id, m);
          } else {
            m.setLatLng([p.y, p.x]);
            if (m._key !== key) { m.setIcon(unitIcon(p)); m._key = key; }
          }
          m._p = p;
          const tip = p.onDuty
            ? `<b>${App.esc(p.name)}</b> — ${App.esc(App.dienstNaam(p.dienst))}${p.unitType ? ` (${App.esc(p.unitType)})` : ''}<br>Status: ${App.esc(App.meta.statussen[p.status]?.naam || p.status)}${p.vehicle ? `<br>Voertuig: ${App.esc(p.vehicle)}` : ''}`
            : `<b>${App.esc(p.name)}</b><br>Burger`;
          m.bindTooltip(tip, { direction: 'top', offset: [0, -8] });
        }
        for (const [id, m] of markers) if (!seen.has(id)) { playerLayer.removeLayer(m); markers.delete(id); }
        api.drawRoutes();
      },
      setIncidents(list) {
        lastIncidents = list;
        const seen = new Set();
        for (const i of list) {
          if (i.x == null) continue;
          seen.add(i.id);
          let m = incMarkers.get(i.id);
          const sel = api.selectedIncident === i.id;
          if (!m) {
            m = L.marker([i.y, i.x], { icon: incIcon(i, sel), zIndexOffset: 1000 }).addTo(incidentLayer);
            m.on('click', () => opts.onIncidentClick?.(m._i));
            incMarkers.set(i.id, m);
          } else { m.setLatLng([i.y, i.x]); m.setIcon(incIcon(i, sel)); }
          m._i = i;
          m.bindTooltip(`<b>${App.esc(i.nr)}</b> — ${App.esc(i.prioTekst || 'P' + i.prio)}${i.grip ? ` · <b style="color:#c8102e">${App.esc(i.gripLabel)}</b>` : ''}<br>${App.esc(i.naam || i.classificatieNaam)}<br>${App.esc(i.adres)}`, { direction: 'top', offset: [0, -26] });
        }
        for (const [id, m] of incMarkers) if (!seen.has(id)) { incidentLayer.removeLayer(m); incMarkers.delete(id); }
        api.drawRoutes();
      },
      // Lijn van elke gekoppelde eenheid naar de melding, met afstand en geschatte aanrijtijd
      drawRoutes() {
        routeLayer.clearLayers();
        const byId = new Map(lastPlayers.map(p => [p.id, p]));
        for (const i of lastIncidents) {
          if (i.x == null) continue;
          if (opts.routeFilter && !opts.routeFilter(i)) continue;
          for (const uid of i.units || []) {
            const u = byId.get(typeof uid === 'string' ? uid : uid.unit_id);
            if (!u || u.x == null) continue;
            const d = Math.hypot(u.x - i.x, u.y - i.y);
            if (d < 25) continue;
            const kleur = App.dienstKleur(u.dienst);
            routeLayer.addLayer(L.polyline([[u.y, u.x], [i.y, i.x]], { color: kleur, weight: 3, opacity: 0.85, dashArray: '8 8', className: 'gm-route', interactive: false }));
            const mid = [(u.y + i.y) / 2, (u.x + i.x) / 2];
            const eta = Math.max(1, Math.round(d * 1.35 / 22 / 60));
            routeLayer.addLayer(L.marker(mid, { interactive: false, icon: L.divIcon({ className: 'gm-eta-wrap',
              html: `<div class="gm-eta" style="--k:${kleur}">${App.esc(u.name)} · ${(d / 1000).toFixed(1)} km · ±${eta} min</div>`, iconSize: [0, 0] }) }));
          }
        }
      },
      selectIncident(id) { api.selectedIncident = id; api.setIncidents(lastIncidents); },
      focus(x, y, zoom = 0) { if (x != null) map.setView([y, x], Math.max(map.getZoom(), zoom)); },
      setBounds(bounds) { settings.bounds = bounds; bouwTegels(); },
      players: () => lastPlayers
    };
    return api;
  }
};
