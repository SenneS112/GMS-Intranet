// Live kaart met alle spelers, eenheden en meldingen
(async () => {
  const E = App.esc;
  const $ = s => document.querySelector(s);
  try { await App.loadMeta(); } catch { location.href = '/'; return; }
  if (!App.meta.user) { location.href = '/'; return; }
  $('#naam').textContent = App.meta.serverName;
  document.title = `Live kaart — ${App.meta.serverName}`;
  if (App.can('gms')) $('#knoppen').insertAdjacentHTML('afterbegin', '<a class="btn btn-oranje btn-klein" href="/gms">GMS</a>');
  if (App.can('*')) $('#knoppen').insertAdjacentHTML('beforeend', '<button class="btn btn-licht btn-klein" id="kalibreer">Kaart kalibreren</button>');

  const settings = await App.api('/kaart/instellingen');
  let players = [], incidents = [];
  const gm = GameMap.create($('#kaart'), settings, {
    civLabels: true,
    onNoImage: () => $('#overlay').innerHTML = `<div class="geen-img"><b>Kaartafbeeldingen niet gevonden.</b> Controleer of de map <code>web/public/img/kaart</code> bestaat. Posities worden nu zonder ondergrond getoond.</div>`
  });
  const filterEl = $('#filter'), zoekEl = $('#zoek');
  filterEl.onchange = zoekEl.oninput = render;

  function render() {
    const q = zoekEl.value.toLowerCase();
    const zicht = players.filter(p => (filterEl.value === 'alle' || p.onDuty) && (!q || (p.name || '').toLowerCase().includes(q)));
    gm.setPlayers(zicht);
    gm.setIncidents(incidents);
    $('#t-spelers').textContent = players.length;
    $('#t-eenheden').textContent = players.filter(p => p.onDuty).length;
    $('#t-meldingen').textContent = incidents.length;
    const sorted = [...zicht].sort((a, b) => b.onDuty - a.onDuty || (a.dienst || '').localeCompare(b.dienst || '') || (a.name || '').localeCompare(b.name || '', 'nl', { numeric: true }));
    $('#lijst').innerHTML =
      incidents.map(i => `<div class="item inc" data-x="${i.x}" data-y="${i.y}"><b style="color:#fff">P${i.prio}</b> ${E(i.naam)}<span class="st" style="color:#ff9b9b">${E(i.nr)}</span></div>`).join('') +
      sorted.map(p => `<div class="item" data-x="${p.x}" data-y="${p.y}"><span class="stip" style="--k:${p.onDuty ? App.dienstKleur(p.dienst) : '#9aa4b1'}"></span>
        <span>${E(p.name)}${p.onDuty && p.unitType ? `<br><span class="hint" style="color:#8fa3c4">${E(p.unitType)}</span>` : ''}</span>${p.onDuty ? `<span class="st">${E(p.status)}${p.siren ? ' 🚨' : ''}</span>` : ''}</div>`).join('') ||
      '<div class="hint" style="padding:10px;color:#8fa3c4">Niemand online of FiveM niet verbonden.</div>';
    $('#lijst').querySelectorAll('.item').forEach(el => el.onclick = () => gm.focus(Number(el.dataset.x), Number(el.dataset.y), 0));
  }

  const socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', () => socket.emit('join', 'map'));
  socket.on('map:players', list => { players = list; if (!kal.actief) render(); else gm.setPlayers(players); });
  socket.on('map:incidents', list => { incidents = list; gm.setIncidents(incidents); });

  // ---------- kalibratie (beheerder) ----------
  // Kies een speler, klik op de kaart waar die speler werkelijk staat. Twee punten ver uit elkaar = klaar.
  const kal = { actief: false, punten: [], speler: null };
  function kalPaneel() {
    const lijst = players.filter(p => p.x != null);
    $('#overlay').innerHTML = `<div class="kal"><b>Kaart kalibreren</b> — punt ${kal.punten.length + 1} van 2
      <p class="hint" style="margin:6px 0">1. Kies een speler die in-game op een herkenbare plek staat (bijv. een kruispunt). 2. Klik op de kaart op die plek. Herhaal op een plek ver weg (andere hoek van de map).</p>
      <select id="kal-speler"><option value="">— kies speler —</option>${lijst.map(p => `<option value="${E(p.id)}">${E(p.name)} (${Math.round(p.x)}, ${Math.round(p.y)})</option>`).join('')}</select>
      <div style="display:flex;gap:6px;margin-top:8px"><button class="btn btn-licht btn-klein" id="kal-stop">Annuleren</button><button class="btn btn-licht btn-klein" id="kal-reset">Standaardwaarden herstellen</button></div></div>`;
    $('#kal-speler').onchange = e => { kal.speler = players.find(p => p.id === e.target.value) || null; };
    $('#kal-stop').onclick = () => { kal.actief = false; $('#overlay').innerHTML = ''; render(); };
    $('#kal-reset').onclick = async () => {
      const r = await App.api('/kaart/kalibratie/reset', { body: {} });
      gm.setBounds(r.bounds); App.toast('Standaardkalibratie hersteld.', 'ok');
    };
  }
  $('#kalibreer')?.addEventListener('click', () => { kal.actief = true; kal.punten = []; kalPaneel(); });
  gm.map.on('click', async e => {
    if (!kal.actief) return;
    if (!kal.speler) return App.toast('Kies eerst een speler.', 'let');
    const b = settings.bounds;
    // fractie van de afbeelding waar geklikt is
    const fx = (e.latlng.lng - b.minX) / (b.maxX - b.minX);
    const fy = (e.latlng.lat - b.minY) / (b.maxY - b.minY);
    kal.punten.push({ fx, fy, gx: kal.speler.x, gy: kal.speler.y });
    kal.speler = null;
    if (kal.punten.length < 2) return kalPaneel();
    const [p1, p2] = kal.punten;
    if (Math.abs(p2.fx - p1.fx) < 0.05 || Math.abs(p2.fy - p1.fy) < 0.05) {
      App.toast('Punten liggen te dicht bij elkaar (horizontaal én verticaal). Probeer opnieuw.', 'fout');
      kal.punten = []; return kalPaneel();
    }
    const w = (p2.gx - p1.gx) / (p2.fx - p1.fx), h = (p2.gy - p1.gy) / (p2.fy - p1.fy);
    const nb = { minX: p1.gx - p1.fx * w, minY: p1.gy - p1.fy * h };
    nb.maxX = nb.minX + w; nb.maxY = nb.minY + h;
    try {
      const r = await App.api('/kaart/kalibratie', { body: { bounds: nb } });
      gm.setBounds(r.bounds); App.toast('Kaart gekalibreerd en opgeslagen.', 'ok');
    } catch (err) { App.toast(err.message, 'fout'); }
    kal.actief = false; $('#overlay').innerHTML = ''; render();
  });
})();
