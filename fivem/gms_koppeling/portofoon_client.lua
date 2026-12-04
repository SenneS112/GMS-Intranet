-- gms_koppeling / portofoon_client.lua
-- Bedient de portofoon-interface (NUI) en koppelt die aan pma-voice en het GMS.

if not Config.Portofoon or not Config.Portofoon.Aan then return end

local P = {
  cfg = nil, aan = false, open = false, groep = nil, volume = Config.Portofoon.StandaardVolume or 6,
  namen = {}, nood = false
}

local function pma() return GetResourceState('pma-voice') == 'started' end

local function statusNaam(code)
  return (code and Config.Statussen[code]) or ''
end

local function stuurStaat(door)
  local e = GMSC.eenheid()
  SendNUIMessage({ type = 'staat', door = door, staat = {
    aan = P.aan, open = P.open, ingelogd = GMSC.inDienst(),
    groepen = P.cfg and P.cfg.gespreksgroepen or {}, groep = P.groep,
    statusNummers = P.cfg and P.cfg.statusNummers or {},
    status = GMSC.status(), statusNaam = statusNaam(GMSC.status()),
    callsign = e and e.callsign or '—', volume = P.volume, nood = P.nood, schaal = Config.Portofoon.Schaal
  } })
end

local function zetVolume(v)
  P.volume = math.max(1, math.min(10, tonumber(v) or 6))
  if pma() then pcall(function() exports['pma-voice']:setRadioVolume(P.volume * 10) end) end
end

local function zetAan(aan)
  P.aan = aan and GMSC.inDienst() or false
  if pma() then pcall(function() exports['pma-voice']:setVoiceProperty('radioEnabled', P.aan) end) end
  if not P.aan then P.nood = false end
  stuurStaat()
end

local function openen(open)
  -- Ook als je niet bent ingelogd opent de portofoon; het display legt dan uit wat er ontbreekt
  if open then TriggerEvent('gms:ui:sluitMeldingen') end
  P.open = open
  SetNuiFocus(open, open)
  SendNUIMessage({ type = 'open', open = open })
  if open then stuurStaat() end
end

RegisterCommand('portofoon', function() openen(not P.open) end, false)
RegisterKeyMapping('portofoon', 'GMS: Portofoon openen/sluiten', 'keyboard', Config.Portofoon.Toets or 'F10')

-- ---------- NUI-callbacks ----------
RegisterNUICallback('portofoon', function(data, cb)
  local a, w = data.actie, data.waarde
  if a == 'sluit' then openen(false)
  elseif a == 'status' then TriggerServerEvent('gms:zetStatus', w)
  elseif a == 'groep' then TriggerServerEvent('gms:portofoon:groep', w)
  elseif a == 'spraak' then TriggerServerEvent('gms:portofoon:spraak', w)
  elseif a == 'volume' then zetVolume(w)
  elseif a == 'aanuit' then
    zetAan(w == true)
    TriggerServerEvent('gms:portofoon:aanuit', P.aan)
  elseif a == 'nood' then
    P.nood = true
    local straat, zone = GMSC.straatEnZone()
    TriggerServerEvent('gms:noodknop', straat, zone)
    TriggerServerEvent('gms:portofoon:nood')
    stuurStaat()
    SetTimeout(60000, function() P.nood = false; SendNUIMessage({ type = 'nooduit' }) end)
  end
  cb('ok')
end)

-- ---------- events van de server ----------
RegisterNetEvent('gms:portofoon:config', function(cfg)
  P.cfg = cfg
  stuurStaat()
end)

RegisterNetEvent('gms:portofoon:actief', function(groepId, door)
  P.groep = groepId
  if groepId and not P.aan then zetAan(true) end
  if not groepId and not GMSC.inDienst() then zetAan(false) end
  stuurStaat(door)
  if door then
    BeginTextCommandThefeedPost('STRING')
    AddTextComponentSubstringPlayerName(('Portofoon gekoppeld aan ~y~%s~s~ door de %s'):format(groepId or '—', door))
    EndTextCommandThefeedPostTicker(false, true)
  end
end)

RegisterNetEvent('gms:portofoon:namen', function(namen) P.namen = namen or {} end)

RegisterNetEvent('gms:portofoon:info', function(tekst, soort)
  SendNUIMessage({ type = 'info', tekst = tekst, geluid = soort == 'fout' and 'fout' or nil })
end)

RegisterNetEvent('gms:portofoon:noodalarm', function(callsign, groepId)
  SendNUIMessage({ type = 'noodalarm', callsign = callsign })
  BeginTextCommandThefeedPost('STRING')
  AddTextComponentSubstringPlayerName(('~r~NOODOPROEP~s~ %s op %s'):format(callsign or '?', groepId or '?'))
  EndTextCommandThefeedPostTicker(true, true)
end)

-- Statuswijziging en nieuwe melding ook op het display
AddEventHandler('gms:status', function(st, naam)
  SendNUIMessage({ type = 'status', status = st, naam = naam })
end)
AddEventHandler('gms:melding', function(m, update)
  if m then SendNUIMessage({ type = 'melding', tekst = ('%s %s — %s'):format(m.prioLabel or '', m.classificatie or '', m.adres or '') }) end
end)

-- In/uit dienst (vanuit client.lua)
AddEventHandler('gms:portofoon:dienst', function(aan)
  if aan then
    if not P.cfg then TriggerServerEvent('gms:portofoon:config') end
    zetVolume(P.volume)
    SetTimeout(500, function() zetAan(true) end)
  else
    P.groep = nil
    zetAan(false)
    if P.open then openen(false) end
  end
end)

-- ---------- pma-voice: zenden en ontvangen ----------
AddEventHandler('pma-voice:radioActive', function(zendt)
  if P.aan then SendNUIMessage({ type = 'tx', aan = zendt == true }) end
end)
RegisterNetEvent('pma-voice:setTalkingOnRadio')
AddEventHandler('pma-voice:setTalkingOnRadio', function(plySource, praat)
  if not P.aan then return end
  local naam = P.namen[tostring(plySource)] or GetPlayerName(GetPlayerFromServerId(plySource)) or ('ID ' .. tostring(plySource))
  SendNUIMessage({ type = 'rx', aan = praat == true, naam = naam })
end)

-- Statusregel bijwerken als de status via een andere weg verandert
CreateThread(function()
  local laatste = nil
  while true do
    Wait(1000)
    local st = GMSC.status()
    if st ~= laatste then laatste = st; if GMSC.inDienst() then stuurStaat() end end
  end
end)

AddEventHandler('gms:ui:sluitPortofoon', function() if P.open then openen(false) end end)

AddEventHandler('onResourceStop', function(naam)
  if naam == GetCurrentResourceName() and P.open then SetNuiFocus(false, false) end
end)
