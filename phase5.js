// Phase 5: ÖPNV (Transitous), 3D-Ansicht, Ladesäulen, Karten-Zwischenspeicher
(() => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const el = (tag, text) => { const e = document.createElement(tag); if (text) e.textContent = text; return e; };
  const uhr = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const leer = { type: 'FeatureCollection', features: [] };

  // ---------- ÖPNV ----------
  const oeKnopf = el('button', 'ÖPNV');
  oeKnopf.dataset.art = 'oepnv';
  $('arten').append(oeKnopf);

  function linien(daten) {
    const q = karte.getSource('oepnv');
    if (q) return q.setData(daten);
    if (!daten.features.length) return;
    karte.addSource('oepnv', { type: 'geojson', data: daten });
    karte.addLayer({ id: 'oepnv', type: 'line', source: 'oepnv',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-width': 6, 'line-color': ['get', 'farbe'] } });
  }

  const altZeichnen = zeichnen;
  zeichnen = () => { altZeichnen(); linien(leer); };

  function punkte(g) {
    const f = 10 ** (g.precision || 6), c = g.points, p = [];
    let i = 0, lat = 0, lon = 0;
    const zahl = () => { let r = 0, s = 0, b; do { b = c.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < c.length) { lat += zahl(); lon += zahl(); p.push([lon / f, lat / f]); }
    return p;
  }

  function abschnitt(l) {
    const nach = l.to.name === 'END' ? 'zum Ziel' : 'bis ' + l.to.name;
    if (l.mode === 'WALK') return '🚶 ' + dauer(l.duration) + ' ' + nach;
    const spaet = l.realTime && l.scheduledStartTime ? Math.round((Date.parse(l.startTime) - Date.parse(l.scheduledStartTime)) / 60000) : 0;
    return (l.cancelled ? '❌ FÄLLT AUS: ' : '🚏 ') + uhr(l.startTime) + (spaet > 0 ? ' (+' + spaet + ')' : '') + ' '
      + (l.routeShortName || l.mode) + (l.headsign ? ' Richtung ' + l.headsign : '')
      + ' ab ' + (l.from.name === 'START' ? 'Start' : l.from.name) + ' ' + nach + ', an ' + uhr(l.endTime);
  }

  function zeigen(fahrten, n) {
    $('routen').replaceChildren(...fahrten.map((f, i) => {
      const namen = f.legs.filter(l => l.mode !== 'WALK').map(l => l.routeShortName || l.mode).join(' → ') || 'Zu Fuß';
      const k = el('button', uhr(f.startTime) + '–' + uhr(f.endTime) + ', ' + dauer(f.duration) + ': ' + namen);
      if (i === n) {
        k.className = 'an';
        for (const l of f.legs) { const z = el('small', abschnitt(l)); z.style.cssText = 'display:block;margin-top:6px'; k.append(z); }
      }
      k.onclick = () => zeigen(fahrten, i);
      return k;
    }));
    const alle = fahrten[n].legs.map(l => ({ type: 'Feature',
      properties: { farbe: l.mode === 'WALK' ? '#8a99a6' : '#7b2cbf' },
      geometry: { type: 'LineString', coordinates: punkte(l.legGeometry) } }));
    linien({ type: 'FeatureCollection', features: alle });
    const rahmen = new maplibregl.LngLatBounds();
    alle.forEach(a => a.geometry.coordinates.forEach(p => rahmen.extend(p)));
    karte.fitBounds(rahmen, { padding: { top: 90, left: 40, right: 40, bottom: innerHeight * 0.48 } });
  }

  async function oepnv() {
    const nr = ++auftrag;
    routen = []; zeichnen();
    $('tafel').hidden = false;
    $('melden').hidden = true;
    $('los').hidden = true;
    $('routen').replaceChildren();
    $('info').textContent = 'Verbindungen werden gesucht …';
    try {
      const start = meinOrt || await position();
      const antwort = await fetch('https://api.transitous.org/api/v5/plan?fromPlace=' + start[1] + ',' + start[0]
        + '&toPlace=' + zielOrt[1] + ',' + zielOrt[0], { signal: AbortSignal.timeout(30000) });
      if (!antwort.ok) throw new Error(antwort.status);
      const daten = await antwort.json();
      if (nr !== auftrag) return;
      const fahrten = (daten.itineraries?.length ? daten.itineraries : daten.direct || []).slice(0, 4);
      if (!fahrten.length) return $('info').textContent = 'Keine Verbindung gefunden.';
      $('info').textContent = 'Abfahrten ab jetzt. Angaben ohne Gewähr.';
      zeigen(fahrten, 0);
    } catch (f) {
      if (nr === auftrag) $('info').textContent = 'ÖPNV-Auskunft nicht möglich. Prüfe Internet und Standortzugriff und tippe noch einmal auf ÖPNV.';
    }
  }

  const altPlanen = planen;
  planen = () => {
    if (art === 'oepnv') return oepnv();
    $('los').hidden = false;
    return altPlanen();
  };

  const quelle = el('small');
  const link = el('a', 'ÖPNV: Transitous und Datenquellen');
  link.href = 'https://transitous.org/sources/';
  link.target = '_blank';
  quelle.style.display = 'block';
  quelle.append(link);
  $('tafel').append(quelle);

  // ---------- 3D und Laden ----------
  const leiste = el('div');
  leiste.className = 'maplibregl-ctrl maplibregl-ctrl-group';
  const b3d = el('button', '3D'), bLaden = el('button', '🔌');
  b3d.setAttribute('aria-label', '3D-Ansicht');
  bLaden.setAttribute('aria-label', 'Ladesäulen in diesem Ausschnitt');
  leiste.append(b3d, bLaden);
  karte.addControl({ onAdd: () => leiste, onRemove: () => leiste.remove() }, 'bottom-right');

  b3d.onclick = () => {
    const flach = karte.getPitch() < 20;
    karte.easeTo({ pitch: flach ? 60 : 0, zoom: flach ? Math.max(karte.getZoom(), 16) : karte.getZoom() });
  };

  let saeulen = [], laedt = false;
  bLaden.onclick = async () => {
    if (laedt) return;
    if (saeulen.length) { saeulen.forEach(m => m.remove()); saeulen = []; return; }
    if (karte.getZoom() < 12) return kurz('Bitte näher heranzoomen.');
    laedt = true; kurz('Ladesäulen werden gesucht …');
    try {
      const b = karte.getBounds();
      const frage = '[out:json][timeout:20];nwr["amenity"="charging_station"]["access"!="private"]('
        + [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].join(',') + ');out center 150;';
      const antwort = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST',
        body: new URLSearchParams({ data: frage }), signal: AbortSignal.timeout(30000) });
      if (!antwort.ok) throw new Error(antwort.status);
      saeulen = (await antwort.json()).elements.map(s => {
        const t = s.tags || {}, o = s.center || s;
        const stecker = [['socket:type2', 'Typ 2'], ['socket:type2_combo', 'CCS'], ['socket:chademo', 'CHAdeMO'], ['socket:schuko', 'Schuko']]
          .filter(([k]) => t[k] && t[k] !== 'no').map(([, name]) => name).join(', ');
        const info = el('div', [t.operator || t.name || 'Ladesäule', stecker, t.capacity ? 'Plätze: ' + t.capacity : '']
          .filter(Boolean).join(' · '));
        return new maplibregl.Marker({ color: '#1b8a3a', scale: 0.8 }).setLngLat([o.lon, o.lat])
          .setPopup(new maplibregl.Popup().setDOMContent(info)).addTo(karte);
      });
      kurz(saeulen.length ? saeulen.length + ' Ladestationen gefunden' : 'Hier sind keine Ladestationen eingetragen.');
    } catch (f) { kurz('Ladesäulen gerade nicht erreichbar.'); }
    laedt = false;
  };
})();
