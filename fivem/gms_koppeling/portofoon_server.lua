-- gms_koppeling / portofoon_server.lua
-- C2000-achtige portofoon op basis van pma-voice: gespreksgroepen, koppelen door de meldkamer, noodknop.

local cfg = nil              -- { gespreksgroepen, statusNummers, standaard } van de website
local perId, perKanaal = {}, {}

local function pma() return GetResourceState('pma-voice') == 'started' end

local function groep(id) return id and perId[id] or nil end

local function magKiezen(src, g)
  local e = GMS.eenheden[src]
  if not e or not g then return false end
  if e.forceKanaal == g.kanaal then return true end
  for _, d in ipairs(g.diensten or {}) do if d == e.dienst then return true end end
  return false
end

-- Toegangscontrole in pma-voice: alleen ingelogde eenheden van de juiste dienst (of door de meldkamer gekoppeld)
local function registreerChecks()
  if not pma() or not cfg then return end
  for _, g in ipairs(cfg.gespreksgroepen) do
    exports['pma-voice']:addChannelCheck(g.kanaal, function(src) return magKiezen(src, g) end)
  end
  print(('^2[gms_koppeling] Portofoon: %d gespreksgroepen geregistreerd in pma-voice^0'):format(#cfg.gespreksgroepen))
end

local function laadConfig(cb)
  GMS.api('/portofoon', {}, function(code, res)
    if code ~= 200 or not res or not res.gespreksgroepen then if cb then cb(false) end return end
    cfg = { gespreksgroepen = res.gespreksgroepen, statusNummers = res.statusNummers, standaard = res.standaard }
    perId, perKanaal = {}, {}
    for _, g in ipairs(cfg.gespreksgroepen) do perId[g.id] = g; perKanaal[g.kanaal] = g end
    registreerChecks()
    TriggerClientEvent('gms:portofoon:config', -1, cfg)
    if cb then cb(true) end
  end)
end

CreateThread(function()
  if not Config.Portofoon or not Config.Portofoon.Aan then return end
  Wait(3000)
  if not pma() then print('^3[gms_koppeling] pma-voice draait niet: de portofoon werkt zonder spraak.^0') end
  while not cfg do
    laadConfig()
    Wait(15000)
  end
end)

AddEventHandler('onResourceStart', function(naam)
  if naam == 'pma-voice' then Wait(1000); registreerChecks() end
end)

-- Namen (roepnummers) voor de ontvangstweergave
local function stuurNamen()
  local namen = {}
  for src, e in pairs(GMS.eenheden) do namen[tostring(src)] = e.callsign end
  TriggerClientEvent('gms:portofoon:namen', -1, namen)
end

local function zetGroep(src, g, door)
  local e = GMS.eenheden[src]
  if not e then return end
  if g then
    if door then e.forceKanaal = g.kanaal end
    e.radio = g.id
    if pma() then exports['pma-voice']:setPlayerRadio(src, g.kanaal) end
  else
    e.radio = nil
    if pma() then exports['pma-voice']:setPlayerRadio(src, 0) end
  end
  TriggerClientEvent('gms:portofoon:actief', src, g and g.id or nil, door)
end

-- ---------- events ----------
RegisterNetEvent('gms:portofoon:config', function()
  if cfg then TriggerClientEvent('gms:portofoon:config', source, cfg) end
end)

AddEventHandler('gms:portofoon:ingelogd', function(src)
  local e = GMS.eenheden[src]
  if not e then return end
  local function start()
    local g = cfg and groep(cfg.standaard and cfg.standaard[e.dienst])
    if cfg then TriggerClientEvent('gms:portofoon:config', src, cfg) end
    zetGroep(src, g, nil)
    stuurNamen()
  end
  if cfg then start() else laadConfig(function() start() end) end
end)

AddEventHandler('gms:portofoon:uitgelogd', function(src)
  if pma() then exports['pma-voice']:setPlayerRadio(src, 0) end
  TriggerClientEvent('gms:portofoon:actief', src, nil, nil)
  SetTimeout(200, stuurNamen)
end)

-- Meldkamer koppelt eenheid aan gespreksgroep (vanuit het GMS)
AddEventHandler('gms:portofoon:koppel', function(src, groepId, kanaal, door)
  local g = groep(groepId) or (kanaal and perKanaal[kanaal])
  if not g or not GMS.eenheden[src] then return end
  zetGroep(src, g, door or 'meldkamer')
end)

-- Eenheid kiest zelf een gespreksgroep op de portofoon
RegisterNetEvent('gms:portofoon:groep', function(groepId)
  local src = source
  local g = groep(groepId)
  if not g or not GMS.eenheden[src] then return end
  if not magKiezen(src, g) then
    return TriggerClientEvent('gms:portofoon:info', src, 'Geen toegang tot ' .. g.id, 'fout')
  end
  GMS.eenheden[src].forceKanaal = nil
  zetGroep(src, g, nil)
end)

-- Aan/uit
RegisterNetEvent('gms:portofoon:aanuit', function(aan)
  local src = source
  local e = GMS.eenheden[src]
  if not e then return end
  if aan then
    local g = groep(e.radio) or (cfg and groep(cfg.standaard and cfg.standaard[e.dienst]))
    zetGroep(src, g, nil)
  else
    if pma() then exports['pma-voice']:setPlayerRadio(src, 0) end
  end
end)

-- Spraakaanvraag / prio spraakaanvraag naar de meldkamer
RegisterNetEvent('gms:portofoon:spraak', function(soort)
  local src = source
  local e = GMS.eenheden[src]
  if not e then return end
  soort = (soort == 'prio-spraak') and 'prio-spraak' or 'spraak'
  GMS.api('/bericht', { id = GMS.licentie(src), soort = soort, groep = e.radio })
end)

-- Noodknop op de portofoon: GMS-melding (via gms:noodknop) en alarm bij iedereen in dezelfde gespreksgroep
RegisterNetEvent('gms:portofoon:nood', function()
  local src = source
  local e = GMS.eenheden[src]
  if not e then return end
  for other, o in pairs(GMS.eenheden) do
    if o.radio and o.radio == e.radio then
      TriggerClientEvent('gms:portofoon:noodalarm', other, e.callsign, e.radio)
    end
  end
end)
