-- gms_koppeling / client.lua
-- Straatnamen en voertuiginfo doorgeven, meldingen tonen, GPS-route zetten en automatisch "ter plaatse".

local inDienst = false
local eenheid = nil          -- { callsign, dienst, dienstNaam, status }
local status = nil
local melding = nil          -- huidige gekoppelde melding
local blip = nil

-- ---------- hulpfuncties ----------
local function straatEnZone()
  local c = GetEntityCoords(PlayerPedId())
  local s1, s2 = GetStreetNameAtCoord(c.x, c.y, c.z)
  local straat = GetStreetNameFromHashKey(s1)
  if s2 and s2 ~= 0 then
    local kruis = GetStreetNameFromHashKey(s2)
    if kruis and kruis ~= '' then straat = straat .. ' / ' .. kruis end
  end
  local zone = GetLabelText(GetNameOfZone(c.x, c.y, c.z))
  if zone == 'NULL' then zone = '' end
  return straat, zone, c
end

local function notify(tekst, titel, sub, icoon)
  BeginTextCommandThefeedPost('STRING')
  AddTextComponentSubstringPlayerName(tekst)
  if titel then
    EndTextCommandThefeedPostMessagetext(icoon or 'CHAR_CALL911', icoon or 'CHAR_CALL911', false, 1, titel, sub or '')
  end
  EndTextCommandThefeedPostTicker(false, true)
end

local function chat(tekst, kleur)
  TriggerEvent('chat:addMessage', { color = kleur or { 255, 255, 255 }, multiline = true, args = { 'Meldkamer', tekst } })
end

local function verwijderRoute()
  if blip and DoesBlipExist(blip) then RemoveBlip(blip) end
  blip = nil
end

local function zetRoute(m)
  verwijderRoute()
  if not m or not m.x then return end
  blip = AddBlipForCoord(m.x + 0.0, m.y + 0.0, (m.z or 0.0) + 0.0)
  SetBlipSprite(blip, 161)
  SetBlipScale(blip, 1.1)
  SetBlipColour(blip, Config.PrioKleur[m.prio] or 1)
  SetBlipRoute(blip, true)
  SetBlipRouteColour(blip, Config.PrioKleur[m.prio] or 1)
  BeginTextCommandSetBlipName('STRING')
  AddTextComponentSubstringPlayerName(('%s %s'):format(m.prioLabel or ('P' .. (m.prio or 2)), m.classificatie or 'Melding'))
  EndTextCommandSetBlipName(blip)
  SetNewWaypoint(m.x + 0.0, m.y + 0.0)
end

local function pagerGeluid(prio)
  local n = prio == 1 and 3 or 1
  CreateThread(function()
    for _ = 1, n do
      PlaySoundFrontend(-1, 'TIMER_STOP', 'HUD_MINI_GAME_SOUNDSET', true)
      Wait(350)
    end
  end)
end

-- ---------- info naar de server ----------
CreateThread(function()
  local laatst = 0
  while true do
    Wait(1500)
    local ped = PlayerPedId()
    local straat, zone, c = straatEnZone()
    local voertuig, sirene, snelheid = nil, false, GetEntitySpeed(ped) * 3.6
    local veh = GetVehiclePedIsIn(ped, false)
    if veh ~= 0 then
      voertuig = GetDisplayNameFromVehicleModel(GetEntityModel(veh)):upper()
      sirene = IsVehicleSirenOn(veh)
    end
    local nu = GetGameTimer()
    -- Burgers minder vaak bijwerken, eenheden vaker
    if inDienst or nu - laatst > 6000 then
      laatst = nu
      TriggerServerEvent('gms:info', { street = straat, zone = zone, vehicle = voertuig, siren = sirene,
        speed = math.floor(snelheid), x = c.x, y = c.y, z = c.z, heading = GetEntityHeading(ped) })
    end
  end
end)

-- Automatisch ter plaatse zodra je binnen de straal van de melding komt
CreateThread(function()
  while true do
    Wait(1000)
    if inDienst and melding and melding.x and status == 'AR' then
      local c = GetEntityCoords(PlayerPedId())
      if #(vector2(c.x, c.y) - vector2(melding.x + 0.0, melding.y + 0.0)) < Config.TerPlaatseAfstand then
        TriggerServerEvent('gms:autoStatus', 'TP')
        if blip then SetBlipRoute(blip, false) end
        status = 'TP'
      end
    end
  end
end)

-- Automatisch opnieuw inloggen na een herstart of reconnect (alleen als de meldkamer een roepnummer heeft uitgegeven)
CreateThread(function()
  while not NetworkIsPlayerActive(PlayerId()) do Wait(1000) end
  Wait(8000)
  if not inDienst then TriggerServerEvent('gms:herstel') end
end)

-- ---------- events van de server ----------
RegisterNetEvent('gms:notify', function(tekst, soort)
  local kleur = soort == 'fout' and { 255, 90, 90 } or soort == 'ok' and { 120, 230, 140 } or { 140, 190, 255 }
  chat(tekst, kleur)
end)

RegisterNetEvent('gms:dienst', function(aan, e)
  TriggerEvent('gms:portofoon:dienst', aan, e)
  inDienst = aan
  eenheid = aan and e or nil
  status = aan and (e and e.status or 'BS') or nil
  if not aan then melding = nil; verwijderRoute() end
end)

RegisterNetEvent('gms:status', function(st, naam)
  local oud = status
  status = st
  if oud ~= st then notify(('Status: ~b~%s~s~ (%s)'):format(st, naam)) end
  if st == 'TP' and blip then SetBlipRoute(blip, false) end
end)

RegisterNetEvent('gms:melding', function(m, update)
  local nieuw = not melding or melding.nr ~= m.nr
  melding = m
  if update and not nieuw then
    if blip then
      SetBlipCoords(blip, m.x + 0.0, m.y + 0.0, (m.z or 0.0) + 0.0)
      SetBlipColour(blip, Config.PrioKleur[m.prio] or 1)
    end
    notify(('Melding %s bijgewerkt: %s %s — %s%s'):format(m.nr, m.prioLabel or '', m.classificatie, m.adres, (m.grip ~= '' and m.grip) and (' — ~r~' .. m.grip .. '~s~') or ''))
    return
  end
  if not nieuw then return end -- alleen de lijst met eenheden is veranderd
  zetRoute(m)
  pagerGeluid(m.prio)
  local sig = m.signalen and ' (met signalen)' or ''
  local tekst = ('~r~%s~s~%s %s~n~%s'):format(m.prioLabel or '', sig, m.classificatie, m.adres)
  if m.grip and m.grip ~= '' then tekst = tekst .. '~n~~y~' .. m.grip end
  notify(tekst, ('MELDING %s'):format(m.nr), table.concat(m.eenheden or {}, ', '))
  chat(('%s%s %s — %s%s'):format(m.prioLabel or '', sig, m.classificatie, m.adres,
    (m.kladblok and #m.kladblok > 0) and ('\nKladblok: ' .. table.concat(m.kladblok, ' | ')) or ''), { 255, 170, 60 })
end)

RegisterNetEvent('gms:ontkoppel', function(nr)
  if melding and melding.nr == nr then
    melding = nil
    verwijderRoute()
    DeleteWaypoint()
  end
  notify(('Ontkoppeld van melding %s.'):format(nr or ''))
end)

RegisterNetEvent('gms:kladblok', function(nr, tekst, auteur)
  notify(tekst, ('Kladblok %s'):format(nr), auteur or 'Meldkamer')
  chat(('[%s] %s'):format(nr, tekst), { 255, 220, 120 })
end)

RegisterNetEvent('gms:bericht', function(tekst, auteur, urgent)
  if urgent then pagerGeluid(1) end
  notify(tekst, 'Bericht meldkamer', auteur or '')
  chat(tekst, urgent and { 255, 80, 80 } or { 200, 200, 255 })
end)

-- ---------- commando's & toetsen ----------
RegisterCommand('112', function(_, args)
  local tekst = table.concat(args, ' ')
  local straat, zone = straatEnZone()
  TriggerServerEvent('gms:112', tekst, straat, zone)
end, false)

RegisterCommand('gmsnoodknop', function()
  if not inDienst then return chat('Je bent niet in dienst.', { 255, 90, 90 }) end
  local straat, zone = straatEnZone()
  TriggerServerEvent('gms:noodknop', straat, zone)
end, false)
RegisterCommand('noodknop', function() ExecuteCommand('gmsnoodknop') end, false)
RegisterKeyMapping('gmsnoodknop', 'GMS: Noodknop', 'keyboard', '')

for code, naam in pairs(Config.Statussen) do
  RegisterCommand('gmsstatus' .. code:lower(), function() TriggerServerEvent('gms:zetStatus', code) end, false)
  RegisterKeyMapping('gmsstatus' .. code:lower(), ('GMS: status %s (%s)'):format(code, naam), 'keyboard', '')
end

RegisterCommand('melding', function()
  if not melding then return chat('Je bent niet gekoppeld aan een melding.') end
  chat(('%s — %s %s — %s\nEenheden: %s'):format(melding.nr, melding.prioLabel or '', melding.classificatie, melding.adres,
    table.concat(melding.eenheden or {}, ', ')), { 255, 170, 60 })
  zetRoute(melding)
end, false)

CreateThread(function()
  TriggerEvent('chat:addSuggestion', '/112', 'Bel de meldkamer', { { name = 'melding', help = 'Wat is er aan de hand?' } })
  TriggerEvent('chat:addSuggestion', '/koppel', 'Koppel je account met de website', { { name = 'code', help = 'Code van Mijn profiel' } })
  TriggerEvent('chat:addSuggestion', '/inloggen', 'Log in met het roepnummer dat de meldkamer via CityGIS heeft uitgegeven', { { name = 'roepnummer', help = 'Bijv. 17-112' } })
  TriggerEvent('chat:addSuggestion', '/uitloggen', 'Log in-game uit (dienst beëindigen doe je in CityGIS)')
  TriggerEvent('chat:addSuggestion', '/status', 'Wijzig je status', { { name = 'code', help = 'BS, AR, TP, VV, AH, OP, NB' } })
  TriggerEvent('chat:addSuggestion', '/noodknop', 'Druk de noodknop in')
  TriggerEvent('chat:addSuggestion', '/melding', 'Toon je huidige melding en zet de route opnieuw')
end)

-- ---------- HUD ----------
CreateThread(function()
  while true do
    if Config.Hud and inDienst and eenheid then
      local regel = ('~b~%s~s~ | ~y~%s~s~'):format(eenheid.callsign or '?', status or '?')
      if melding then regel = regel .. (' | ~r~%s~s~ %s %s'):format(melding.prioLabel or '', melding.nr, melding.classificatie) end
      SetTextFont(4)
      SetTextScale(0.38, 0.38)
      SetTextColour(255, 255, 255, 230)
      SetTextOutline()
      SetTextRightJustify(true)
      SetTextWrap(0.0, 0.985)
      BeginTextCommandDisplayText('STRING')
      AddTextComponentSubstringPlayerName(regel)
      EndTextCommandDisplayText(0.985, 0.955)
      Wait(0)
    else
      Wait(500)
    end
  end
end)

-- Gedeelde functies voor portofoon_client.lua
GMSC = {
  inDienst = function() return inDienst end,
  eenheid = function() return eenheid end,
  status = function() return status end,
  straatEnZone = straatEnZone,
}
