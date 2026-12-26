// Phase 4: Meldungen der Autobahn GmbH und Wetterwarnungen des DWD
(() => {
  const DIENSTE = { closure: ['⛔', 'Sperrung'], warning: ['🚗', 'Verkehrsmeldung'], roadworks: ['🚧', 'Baustelle'] };
  const speicher = new Map(), angesagt = new Set();
  let stand = null, funde = [], wetter = [], marken = [], lauf = 0, zuletzt = 0, wetterZeit = 0;

  const kasten = document.createElement('div');
  kasten.style.cssText = 'margin:0 0 8px;font-size:14px;max-height:22vh;overflow:auto';
  $('routen').after(kasten);

  async function json(url) {
    const alt = speicher.get(url);
    if (alt && Date.now() - alt.zeit < 300000) return alt.daten; // 5 Minuten merken
    const antwort = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!antwort.ok) throw new Error(antwort.status);
    const daten = await antwort.json();
    speicher.set(url, { zeit: Date.now(), daten });
    return daten;
  }

  // Raster über der Route, damit auch lange Strecken schnell geprüft werden
  function raster(r) {
    const felder = new Map();
    for (let i = 1; i < r.linie.length; i++) {
      const a = r.linie[i - 1], b = r.linie[i];
      for (let x = Math.floor(Math.min(a[0], b[0]) * 100) - 1; x <= Math.floor(Math.max(a[0], b[0]) * 100) + 1; x++)
        for (let y = Math.floor(Math.min(a[1], b[1]) * 100) - 1; y <= Math.floor(Math.max(a[1], b[1]) * 100) + 1; y++) {
          const k = x + ',' + y;
          if (!felder.has(k)) felder.set(k, []);
          felder.get(k).push(i);
        }
    }
    return felder;
  }

  // Meter entlang der Route, oder null, wenn der Punkt mehr als 30 m daneben liegt
  function lage(r, felder, o) {
    const kx = 111320 * Math.cos(o[1] * Math.PI / 180), ky = 110540;
    let beste = 30, wo = null;
    for (const i of felder.get(Math.floor(o[0] * 100) + ',' + Math.floor(o[1] * 100)) || []) {
      const a = r.linie[i - 1], b = r.linie[i];
      const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky, px = (o[0] - a[0]) * kx, py = (o[1] - a[1]) * ky;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d < beste) { beste = d; wo = r.weg[i - 1] + t * (r.weg[i] - r.weg[i - 1]); }
    }
    return wo;
  }

  async function autobahn(r) {
    if (art !== 'auto') return { liste: [], fehler: false };
    const namen = r.schritte.flatMap(s => [...(s.street_names || []), ...(s.begin_street_names || [])]);
    const strassen = [...new Set(namen.map(n => /^A ?(\d{1,3})$/.exec(n)).filter(Boolean).map(t => 'A' + t[1]))];
    const felder = raster(r), liste = new Map();
    let fehler = false;
    await Promise.all(strassen.flatMap(s => Object.keys(DIENSTE).map(async dienst => {
      try {
        const daten = await json('https://verkehr.autobahn.de/o/autobahn/' + s + '/services/' + dienst);
        for (const m of daten[dienst] || []) {
          if (String(m.future) === 'true') continue;
          let punkte = m.geometry?.coordinates;
          if (!punkte?.length && m.coordinate) punkte = [[+m.coordinate.long, +m.coordinate.lat]];
          if (!punkte?.length) continue;
          const treffer = punkte.map(p => ({ p, wo: lage(r, felder, p) })).filter(t => t.wo !== null);
          if (!treffer.length || (punkte.length > 1 && treffer.length < 2)) continue;
          const erster = treffer[0], letzter = treffer[treffer.length - 1];
          if (letzter.wo < erster.wo) continue; // Gegenrichtung
          liste.set(m.identifier, { id: m.identifier, dienst, wo: erster.wo, ort: erster.p, text: s + ': ' + m.title });
        }
      } catch (f) { fehler = true; }
    })));
    return { liste: [...liste.values()].sort((a, b) => a.wo - b.wo), fehler };
  }

  async function warnungen(punkte) {
    const liste = new Map();
    let fehler = false;
    await Promise.all(punkte.map(async p => {
      try {
        const daten = await json('https://api.brightsky.dev/alerts?lat=' + p[1].toFixed(2) + '&lon=' + p[0].toFixed(2));
        for (const w of daten.alerts || []) {
          if (w.expires && Date.parse(w.expires) < Date.now()) continue;
          if (w.onset && Date.parse(w.onset) > Date.now() + 6 * 3600000) continue;
          liste.set(w.event_de || w.headline_de, w.headline_de);
        }
      } catch (f) { fehler = true; }
    }));
    return { liste: [...liste.values()], fehler };
  }

  function zeile(text, farbe) {
    const p = document.createElement('p');
    p.textContent = text;
    p.style.cssText = 'margin:0 0 4px' + (farbe ? ';color:' + farbe : '');
    return p;
  }

  async function aktualisieren(r) {
    const nr = ++lauf;
    zuletzt = Date.now();
    // Etwa alle 50 km ein Wetterpunkt, höchstens 8
    const gesamt = r.weg[r.weg.length - 1], n = Math.min(7, Math.max(1, Math.ceil(gesamt / 50000)));
    const punkte = Array.from({ length: n + 1 }, (_, i) => r.linie[r.weg.findIndex(w => w >= gesamt * i / n)]);
    const [a, w] = await Promise.all([autobahn(r), warnungen(punkte)]);
    if (nr !== lauf) return;
    funde = a.liste; wetter = w.liste;

    const zeilen = wetter.map(t => zeile('🌩️ ' + t));
    zeilen.push(...funde.map(f => zeile(DIENSTE[f.dienst][0] + ' ' + f.text, f.dienst === 'closure' ? '#b00020' : '')));
    if (a.fehler) zeilen.unshift(zeile('Autobahn-Daten sind unvollständig oder nicht erreichbar.', '#b00020'));
    if (w.fehler) zeilen.unshift(zeile('Wetterwarnungen sind unvollständig oder nicht erreichbar.', '#b00020'));
    if (!zeilen.length) zeilen.push(zeile('Keine amtlichen Meldungen gefunden.'));
    zeilen.push(zeile('Quellen: Die Autobahn GmbH des Bundes; DWD über Bright Sky', '#5b6b78'));
    kasten.replaceChildren(...zeilen);

    marken.forEach(m => m.remove());
    marken = funde.map(f => {
      const el = document.createElement('button');
      el.className = 'schild';
      el.textContent = DIENSTE[f.dienst][0];
      el.setAttribute('aria-label', f.text);
      el.onclick = e => { e.stopPropagation(); kurz(f.text); };
      return new maplibregl.Marker({ element: el }).setLngLat(f.ort).addTo(karte);
    });
  }

  // An die vorhandene App anhängen: neue Route gewählt oder Route geschlossen
  const altZeichnen = zeichnen;
  zeichnen = () => {
    altZeichnen();
    const r = routen[wahl] || null;
    if (r === stand) return;
    stand = r; lauf++; funde = []; wetter = []; angesagt.clear();
    marken.forEach(m => m.remove());
    kasten.replaceChildren();
    if (r) { kasten.replaceChildren(zeile('Amtliche Meldungen werden geladen …')); aktualisieren(r); }
  };

  // Während der Fahrt: 1 km vorher warnen, alle 5 Minuten neu laden
  const altWarnen = warnen;
  warnen = ort => {
    altWarnen(ort);
    const r = routen[0];
    if (!r) return;
    if (Date.now() - zuletzt > 300000) aktualisieren(r);
    const ich = aufRoute(ort);
    if (ich === null) return;
    const f = funde.find(f => !angesagt.has(f.id) && f.wo > ich && f.wo - ich < 1000);
    if (f) {
      angesagt.add(f.id);
      kurz(f.text);
      sprechen('Achtung, ' + DIENSTE[f.dienst][1] + ' voraus.');
    }
  };

  // Wetter am aktuellen Standort ansagen
  setInterval(async () => {
    if (!faehrt || !meinOrt || Date.now() - wetterZeit < 300000) return;
    wetterZeit = Date.now();
    for (const t of (await warnungen([meinOrt])).liste)
      if (!angesagt.has(t)) { angesagt.add(t); kurz(t); sprechen(t); }
  }, 15000);
})();
