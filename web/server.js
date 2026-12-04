'use strict';
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { Server } = require('socket.io');

const config = require('./src/config');
const A = require('./src/auth');
const G = require('./src/gms');
const api = require('./src/api');
const gmsApi = require('./src/gms-api');

if (config.fivemApiKey.startsWith('VERANDER')) {
  console.warn('[LET OP] Stel een eigen fivemApiKey in config.json in voordat je live gaat!');
}

const app = express();
if (config.trustProxy) app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use(express.json({ limit: '256kb' }));

// FiveM-koppeling (eigen authenticatie via API-sleutel)
app.use('/api/fivem', gmsApi.fivem);

app.use(A.loadUser);
// Alleen JSON-verzoeken accepteren voor muterende API-calls (bescherming tegen CSRF via formulieren)
app.use('/api', (req, res, next) => {
  // DELETE kan niet via een formulier verstuurd worden en heeft geen body nodig
  if (req.method !== 'GET' && req.method !== 'DELETE' && !req.is('application/json')) return res.status(415).json({ error: 'Alleen JSON.' });
  next();
});
app.use('/api', api);
app.use('/api', gmsApi.router);
app.use('/api', (req, res) => res.status(404).json({ error: 'Onbekende API-route.' }));

// Pagina's
const pub = path.join(__dirname, 'public');
const page = file => (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(pub, file)); };
app.get('/', page('index.html'));
app.get('/intranet', page('intranet.html'));
app.get('/gms', page('gms.html'));
app.get('/kaart', page('kaart.html'));
app.get('/citygis', page('citygis.html'));
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules', 'leaflet', 'dist'), { maxAge: '7d' }));
// Altijd de nieuwste versie: de browser controleert bij elke pagina of bestanden gewijzigd zijn (ETag)
app.use(express.static(pub, { index: false, maxAge: 0, setHeaders: res => res.setHeader('Cache-Control', 'no-cache') }));

const server = http.createServer(app);
const io = new Server(server, { serveClient: true });
G.setIo(io);

io.use((socket, next) => {
  const cookies = A.parseCookies(socket.handshake.headers.cookie);
  socket.data.user = A.userFromToken(cookies[A.COOKIE]);
  if (!socket.data.user) return next(new Error('niet ingelogd'));
  next();
});

io.on('connection', socket => {
  const user = socket.data.user;
  socket.join('user:' + user.id);
  socket.on('join', room => {
    if (room === 'gms') {
      if (!A.can(user, 'gms')) return socket.emit('fout', 'Geen toegang tot het GMS.');
      socket.join(['gms', 'map-full']);
      G.dispatchers.set(socket.id, { userId: user.id, name: user.display_name, rang: user.rang, since: Date.now() });
      G.emitDispatchers();
      socket.emit('incidents', G.incidentsOverview());
      socket.emit('units', { units: G.unitsList(), fivemOnline: G.fivemOnline() });
      socket.emit('aanvragen', G.aanvragen());
      socket.emit('eenheidberichten', G.eenheidBerichten);
    }
    if (room === 'citygis') {
      if (!A.can(user, 'citygis')) return socket.emit('fout', 'CityGIS is alleen voor medewerkers van een hulpdienst.');
      socket.join('map-units');
      socket.emit('map:players', G.mapPlayers(false));
      socket.emit('map:incidents', G.mapIncidents());
    }
    if (room === 'map') {
      const full = A.can(user, 'gms') || config.map.showCiviliansToEveryone;
      socket.join(full ? 'map-full' : 'map-units');
      socket.emit('map:players', G.mapPlayers(full));
      socket.emit('map:incidents', G.mapIncidents());
    }
  });
  socket.on('disconnect', () => {
    if (G.dispatchers.delete(socket.id)) G.emitDispatchers();
  });
});

// Laat het GMS weten wanneer de FiveM-server wegvalt
setInterval(() => { if (!G.fivemOnline() && G.players.size) { G.players.clear(); G.emitUnits(); } }, 10000).unref();

server.listen(config.port, () => {
  console.log(`[${config.serverName}] Portal draait op ${config.publicUrl || 'http://localhost:' + config.port}`);
});
