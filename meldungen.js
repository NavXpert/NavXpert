// ---------- Nutzermeldungen (Supabase) ----------
// Hier deine zwei Werte eintragen, zwischen die Anführungszeichen:
const SB_URL = 'https://zvwpksxerngmuomkpnql.supabase.co/';  // z. B. https://abcdefgh.supabase.co
const SB_KEY = 'sb_publishable_EQigx6OCw2K124KtfzVFkQ_uxAocsVS';  // der "Publishable key" (NIEMALS den "Secret key")

const ARTEN = {voll:'👥 Sehr voll', verspaetung:'🕒 Verspätung', ausfall:'✕ Fällt aus', stoerung:'⚠️ Störung', aufzug:'🛗 Aufzug/Rolltreppe defekt'};
const offen = new Set();
const linienZiel = l => ('L:' + (l.agencyId || l.agencyName || '') + ':' + linienname(l)).slice(0, 200);
const haltZiel = o => ('H:' + (o.parentId || o.stopId || o.name)).slice(0, 200);

async function sbPost(pfad, daten, token) {
  const kopf = {apikey: SB_KEY, 'Content-Type': 'application/json'};
  if (token) kopf.Authorization = 'Bearer ' + token;
  const a = await fetch(SB_URL + pfad, {method: 'POST', headers: kopf, body: JSON.stringify(daten), signal: AbortSignal.timeout(15000)});
  const d = await a.json().catch(() => null);
  if (!a.ok) throw Object.assign(new Error(d?.message || d?.msg || a.status), {status: a.status});
  return d;
}

// Anonymes Konto: entsteht erst beim ersten Melden oder Abstimmen
let anmeldung;
function token() {
  return anmeldung ||= (async () => {
    let s = null;
    try { s = JSON.parse(localStorage.getItem('navx-sitzung')); } catch (f) {}
    if (s && s.expires_at * 1000 > Date.now() + 60000) return s.access_token;
    if (s) {
      try { s = await sbPost('/auth/v1/token?grant_type=refresh_token', {refresh_token: s.refresh_token}); }
      catch (f) { if (f.status !== 400) throw f; s = null; }
    }
    if (!s) s = await sbPost('/auth/v1/signup', {});
    try { localStorage.setItem('navx-sitzung', JSON.stringify(s)); } catch (f) {}
    return s.access_token;
  })().finally(() => anmeldung = null);
}
const rpc = async (name, daten, anonym) => sbPost('/rest/v1/rpc/' + name, daten,
  anonym && !localStorage.getItem('navx-sitzung') ? null : await token());

function meldBlock(ziel, titel) {
  if (!SB_URL || !SB_KEY) return '';
  const d = el('details', '', 'meldung'), kopf = el('summary', '📣 ' + titel), inhalt = el('div');
  const wahl = el('select'), senden = el('button', 'Melden'), reihe = el('div', '', 'reihe'), status = el('small');
  status.setAttribute('role', 'status');
  wahl.setAttribute('aria-label', 'Was möchtest du melden?');
  for (const [wert, text] of Object.entries(ARTEN)) { const o = el('option', text); o.value = wert; wahl.append(o); }
  reihe.append(wahl, senden);
  d.append(kopf, inhalt, reihe, status, el('small', 'Anonym. Gespeichert werden Art, Linie oder Halt, Zeit und eine zufällige Kennung.'));
  d.open = offen.has(ziel);
  d.ontoggle = () => d.open ? offen.add(ziel) : offen.delete(ziel);

  async function laden() {
    try {
      const m = await rpc('meld_liste', {p_ziel: ziel}, true);
      kopf.textContent = '📣 ' + titel + (m.length ? ': ' + [...new Set(m.map(x => ARTEN[x.art]))].join(', ') : ': melden');
      kopf.className = m.length ? 'mittel' : '';
      inhalt.replaceChildren(...m.map(x => {
        const z = el('div', '', 'zeile'), t = el('div', ARTEN[x.art]);
        const min = Math.max(0, Math.round((Date.now() - Date.parse(x.erstellt)) / 60000));
        t.append(el('small', 'vor ' + min + ' Min., ' + x.ja + '× bestätigt, ' + x.nein + '× verneint' + (x.eigene ? ' (deine Meldung)' : '')));
        t.style.flex = 1; z.append(t);
        if (!x.eigene) for (const [text, ja] of [['Stimmt', true], ['Stimmt nicht', false]]) {
          const b = el('button', text);
          b.onclick = () => tun('meld_stimme', {p_id: x.id, p_ja: ja}, 'Danke, gezählt.');
          z.append(b);
        }
        return z;
      }));
    } catch (f) { status.textContent = 'Meldungen gerade nicht erreichbar.'; }
  }
  async function tun(name, daten, ok) {
    senden.disabled = true;
    try { await rpc(name, daten); status.textContent = ok; await laden(); }
    catch (f) { status.textContent = String(f.message).includes('Limit') ? 'Zu viele Meldungen. Bitte später noch einmal.' : 'Das hat nicht geklappt.'; }
    senden.disabled = false;
  }
  senden.onclick = () => tun('meld_neu', {p_ziel: ziel, p_art: wahl.value}, 'Danke für deine Meldung.');
  laden();
  return d;
}
