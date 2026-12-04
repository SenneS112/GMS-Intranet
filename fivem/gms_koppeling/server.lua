-- gms_koppeling / server.lua
-- Stuurt posities en statussen naar de website en voert opdrachten van het GMS uit.

local API_URL = GetConvar('gms_api_url', 'http://127.0.0.1:3000'):gsub('/+$', '')
local API_KEY = GetConvar('gms_api_key', '')

local eenheden = {}   -- [src] = { callsign, dienst, dienstNaam, naam, status, unitType }
local info = {}       -- [src] = laatste info van de client (straat, voertuig, sirene, ...)
local cooldown = {}   -- [src] = tijdstip laatste 112-melding
local verbonden = false
local laatsteFout = nil

-- ---------- hulpfuncties ----------
local function licentie(src)
  local lic = GetPlayerIdentifierByType and GetPlayerIdentifierByType(src, 'license') or nil
  if lic then return lic end
  for _, id in ipairs(GetPlayerIdentifiers(src)) do
    if id:sub(1, 8) == 'license:' then return id end
  end
  return 'speler:' .. tostring(src)
end

local function melding(src, tekst, soort)
  TriggerClientEvent('gms:notify', src, tekst, soort or 'info')
end

local function api(pad, data, cb)
  PerformHttpRequest(API_URL .. '/api/fivem' .. pad, function(code, body)
    local ok, res = false, nil
    if body and #body > 0 then ok, res = pcall(json.decode, body) end
    if cb then cb(code, ok and res or nil) end
  end, 'POST', json.encode(data or {}), { ['Content-Type'] = 'application/json', ['X-API-Key'] = API_KEY })
end

local function vindSpeler(lic)
  for _, s in ipairs(GetPlayers()) do
    local src = tonumber(s)
    if licentie(src) == lic then return src end
  end
  return nil
end

local function bepaalType(src)
  local e = eenheden[src]
  if not e then return nil end
  if e.functie and e.functie ~= '' then return e.functie end
  local v = info[src] and info[src].vehicle
  if v and Config.VoertuigTypes[v] then return Config.VoertuigTypes[v] end
  return Config.StandaardType[e.dienst] or e.dienstNaam
end

local function zetStatus(src, status, stil)
  local e = eenheden[src]
  if not e or not Config.Statussen[status] then return false end
  e.status = status
  TriggerClientEvent('gms:status', src, status, Config.Statussen[status])
  if not stil then
    api('/status', { id = licentie(src), status = status, callsign = e.callsign })
  end
  return true
end

-- ---------- synchronisatie met de website ----------
local function verwerkEvent(ev)
  local src = ev.target and vindSpeler(ev.target)
  if not src then return end
  if ev.type == 'assign' then
    TriggerClientEvent('gms:melding', src, ev.incident, ev.update == true)
  elseif ev.type == 'release' then
    TriggerClientEvent('gms:ontkoppel', src, ev.nr)
  elseif ev.type == 'status' then
    zetStatus(src, ev.status, true)
  elseif ev.type == 'notepad' then
    TriggerClientEvent('gms:kladblok', src, ev.nr, ev.text, ev.author)
  elseif ev.type == 'radio' then
    TriggerEvent('gms:portofoon:koppel', src, ev.groep, ev.kanaal, ev.door)
  elseif ev.type == 'logout' then
    if eenheden[src] then
      TriggerEvent('gms:portofoon:uitgelogd', src)
      eenheden[src] = nil
      TriggerClientEvent('gms:dienst', src, false)
    end
    melding(src, ev.text or 'Je bent uitgelogd door de meldkamer.', 'info')
  elseif ev.type == 'message' then
    TriggerClientEvent('gms:bericht', src, ev.text, ev.author, ev.urgent == true)
  end
end

local function sync()
  local spelers = {}
  for _, s in ipairs(GetPlayers()) do
    local src = tonumber(s)
    local ped = GetPlayerPed(src)
    local i = info[src] or {}
    local x, y, z, h = i.x, i.y, i.z, i.heading
    if ped and ped ~= 0 then
      local c = GetEntityCoords(ped)
      if c and (c.x ~= 0.0 or c.y ~= 0.0) then x, y, z = c.x, c.y, c.z; h = GetEntityHeading(ped) end
    end
    local e = eenheden[src]
    spelers[#spelers + 1] = {
      id = licentie(src), src = src, name = GetPlayerName(src),
      x = x, y = y, z = z, heading = h, speed = i.speed,
      street = i.street, zone = i.zone, vehicle = i.vehicle, siren = i.siren == true,
      onDuty = e ~= nil, callsign = e and e.callsign or nil, dienst = e and e.dienst or nil,
      unitType = e and bepaalType(src) or nil, status = e and e.status or nil, radio = e and e.radio or nil,
    }
  end
  api('/sync', { players = spelers }, function(code, res)
    if code == 200 and res then
      laatsteFout = nil
      if not verbonden then print('^2[gms_koppeling] Verbonden met ' .. API_URL .. '^0') end
      verbonden = true
      for _, ev in ipairs(res.events or {}) do verwerkEvent(ev) end
    else
      -- Alleen melden als de fout verandert, niet elke sync opnieuw
      if laatsteFout ~= code then
        laatsteFout = code
        print(('^1[gms_koppeling] Geen verbinding met de website (%s). %s^0'):format(tostring(code),
          code == 401 and 'API-sleutel klopt niet: gms_api_key in server.cfg moet gelijk zijn aan fivemApiKey in web/config.json.'
            or 'Draait de website op ' .. API_URL .. '?'))
      end
      verbonden = false
    end
  end)
end

CreateThread(function()
  if API_KEY == '' then
    print('^1[gms_koppeling] gms_api_key is niet ingesteld in server.cfg! De koppeling werkt niet.^0')
  end
  while true do
    sync()
    Wait(Config.SyncInterval)
  end
end)

-- ---------- events van de client ----------
RegisterNetEvent('gms:info', function(d)
  local src = source
  if type(d) ~= 'table' then return end
  info[src] = {
    street = tostring(d.street or ''):sub(1, 120), zone = tostring(d.zone or ''):sub(1, 80),
    vehicle = d.vehicle and tostring(d.vehicle):sub(1, 40) or nil, siren = d.siren == true,
    speed = tonumber(d.speed), x = tonumber(d.x), y = tonumber(d.y), z = tonumber(d.z), heading = tonumber(d.heading),
  }
end)

RegisterNetEvent('gms:autoStatus', function(status)
  local src = source
  if status == 'TP' and eenheden[src] and eenheden[src].status == 'AR' then
    zetStatus(src, 'TP')
  end
end)

RegisterNetEvent('gms:112', function(tekst, straat, zone, dienst)
  local src = source
  tekst = tostring(tekst or ''):sub(1, 500)
  if #tekst < 3 then return melding(src, 'Gebruik: /112 <wat is er aan de hand?>', 'fout') end
  local nu = os.time()
  if cooldown[src] and nu - cooldown[src] < Config.Cooldown112 then
    return melding(src, ('Wacht nog %d seconden voor een nieuwe melding.'):format(Config.Cooldown112 - (nu - cooldown[src])), 'fout')
  end
  cooldown[src] = nu
  local c = GetEntityCoords(GetPlayerPed(src))
  api('/112', { text = tekst, name = GetPlayerName(src), street = straat, zone = zone, dienst = dienst,
    x = c.x, y = c.y, z = c.z }, function(code, res)
    if code == 200 and res and res.ok then
      melding(src, ('Uw melding is ontvangen door de meldkamer (%s). Blijf in de buurt.'):format(res.nr), 'ok')
    else
      melding(src, 'De meldkamer is op dit moment niet bereikbaar.', 'fout')
    end
  end)
end)

RegisterNetEvent('gms:noodknop', function(straat, zone)
  local src = source
  local e = eenheden[src]
  if not e then return melding(src, 'Je bent niet in dienst.', 'fout') end
  local c = GetEntityCoords(GetPlayerPed(src))
  api('/noodknop', { id = licentie(src), callsign = e.callsign, name = GetPlayerName(src), dienst = e.dienst,
    street = straat, zone = zone, x = c.x, y = c.y, z = c.z }, function(code)
    if code == 200 then melding(src, 'NOODKNOP verzonden naar de meldkamer.', 'fout')
    else melding(src, 'Noodknop kon niet worden verzonden!', 'fout') end
  end)
end)

-- ---------- commando's ----------
RegisterCommand('koppel', function(src, args)
  if src == 0 then return end
  local code = args[1]
  if not code then return melding(src, 'Gebruik: /koppel <code van de website>', 'fout') end
  api('/koppel', { code = code, license = licentie(src) }, function(status, res)
    if res and res.ok then melding(src, ('Je FiveM-account is gekoppeld aan %s.'):format(res.name), 'ok')
    else melding(src, res and res.error or 'Koppelen mislukt: website niet bereikbaar.', 'fout') end
  end)
end, false)

local function inloggen(src, args, automatisch)
  if src == 0 then return end
  api('/dienst', { license = licentie(src), callsign = args and args[1] or nil }, function(status, res)
    if not res or not res.ok then
      if not automatisch then melding(src, res and res.error or 'Website niet bereikbaar.', 'fout') end
      return
    end
    eenheden[src] = { callsign = res.callsign, dienst = res.dienst, dienstNaam = res.dienstNaam, naam = res.naam,
      functie = res.functie, rang = res.rang, status = 'BS' }
    TriggerClientEvent('gms:dienst', src, true, eenheden[src])
    TriggerEvent('gms:portofoon:ingelogd', src)
    melding(src, ('%s als %s — %s (%s). Status BS. Portofoon: %s'):format(automatisch and 'Automatisch opnieuw ingelogd' or 'Ingelogd',
      res.callsign, res.functie or res.dienstNaam, res.rang or '', Config.Portofoon and Config.Portofoon.Toets or 'F10'), 'ok')
  end)
end

-- Na een server-herstart of reconnect: automatisch inloggen als er via CityGIS een roepnummer is uitgegeven
RegisterNetEvent('gms:herstel', function()
  local src = source
  if eenheden[src] then return end
  inloggen(src, nil, true)
end)

-- In-game meldingenscherm: samenvatting van open meldingen voor de dienst van de speler
RegisterNetEvent('gms:meldingen:vraag', function()
  local src = source
  if not eenheden[src] then return TriggerClientEvent('gms:meldingen:lijst', src, { ok = false, error = 'Je bent niet ingelogd. Gebruik /inloggen <roepnummer>.' }) end
  api('/meldingen', { license = licentie(src) }, function(code, res)
    TriggerClientEvent('gms:meldingen:lijst', src, res or { ok = false, error = 'Website niet bereikbaar.' })
  end)
end)

RegisterCommand('inloggen', inloggen, false)
RegisterCommand('indienst', inloggen, false)

local function uitloggen(src)
  if src == 0 or not eenheden[src] then return end
  TriggerEvent('gms:portofoon:uitgelogd', src)
  eenheden[src] = nil
  TriggerClientEvent('gms:dienst', src, false)
  melding(src, 'Je bent in-game uitgelogd. Je dienst loopt door tot je hem in CityGIS beëindigt.', 'info')
end
RegisterCommand('uitloggen', uitloggen, false)
RegisterCommand('uitdienst', uitloggen, false)

local function statusCommando(src, invoer)
  if not eenheden[src] then return melding(src, 'Je bent niet in dienst. Gebruik /indienst.', 'fout') end
  local st = invoer and tostring(invoer):upper()
  if not st or not Config.Statussen[st] then
    local codes = {}
    for k, v in pairs(Config.Statussen) do codes[#codes + 1] = k .. ' (' .. v .. ')' end
    table.sort(codes)
    return melding(src, 'Gebruik: /status <code>  —  ' .. table.concat(codes, ', '), 'info')
  end
  zetStatus(src, st)
end

RegisterCommand('status', function(src, args)
  if src == 0 then return end
  statusCommando(src, args[1])
end, false)

RegisterNetEvent('gms:zetStatus', function(code)
  statusCommando(source, code)
end)

AddEventHandler('playerDropped', function()
  local src = source
  if eenheden[src] then TriggerEvent('gms:portofoon:uitgelogd', src) end
  eenheden[src], info[src], cooldown[src] = nil, nil, nil
end)

-- Exports voor andere resources (bijv. een telefoon- of MDT-script)
exports('Maak112Melding', function(src, tekst, straat, zone)
  TriggerEvent('gms:112:intern', src, tekst, straat, zone)
end)
AddEventHandler('gms:112:intern', function(src, tekst, straat, zone)
  local c = GetEntityCoords(GetPlayerPed(src))
  api('/112', { text = tekst, name = GetPlayerName(src), street = straat, zone = zone, x = c.x, y = c.y, z = c.z })
end)
exports('IsInDienst', function(src) return eenheden[src] ~= nil end)
exports('ZetStatus', function(src, status) return zetStatus(src, status) end)

-- Gedeelde functies voor portofoon_server.lua
GMS = { eenheden = eenheden, api = api, licentie = licentie, melding = melding }
