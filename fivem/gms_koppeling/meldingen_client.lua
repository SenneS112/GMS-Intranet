-- gms_koppeling / meldingen_client.lua
-- In-game meldingenscherm: korte samenvatting van open meldingen (prio, locatie, notities).
-- De volledige informatie lezen eenheden af in CityGIS op de website.

local open = false

local function openen(aan)
  if aan then TriggerEvent('gms:ui:sluitPortofoon') end
  open = aan
  SetNuiFocus(aan, aan)
  SendNUIMessage({ type = 'meldingenOpen', open = aan })
  if aan then TriggerServerEvent('gms:meldingen:vraag') end
end

RegisterCommand('meldingen', function() openen(not open) end, false)
RegisterKeyMapping('meldingen', 'GMS: Meldingenscherm openen/sluiten', 'keyboard', (Config.Meldingen and Config.Meldingen.Toets) or 'F9')
AddEventHandler('gms:ui:sluitMeldingen', function() if open then openen(false) end end)

RegisterNetEvent('gms:meldingen:lijst', function(data)
  SendNUIMessage({ type = 'meldingenLijst', data = data })
end)

RegisterNUICallback('meldingen', function(data, cb)
  if data.actie == 'sluit' then openen(false)
  elseif data.actie == 'ververs' then TriggerServerEvent('gms:meldingen:vraag')
  elseif data.actie == 'route' and data.x and data.y then
    SetNewWaypoint(data.x + 0.0, data.y + 0.0)
    BeginTextCommandThefeedPost('STRING')
    AddTextComponentSubstringPlayerName(('Route gezet naar ~y~%s~s~'):format(data.nr or 'melding'))
    EndTextCommandThefeedPostTicker(false, true)
  end
  cb('ok')
end)

-- Korte pop-up rechtsboven bij een nieuwe of bijgewerkte melding
AddEventHandler('gms:melding', function(m, update)
  if m then SendNUIMessage({ type = 'popup', melding = m, update = update == true, duur = (Config.Meldingen and Config.Meldingen.PopupSeconden) or 12 }) end
end)

-- Ververs het scherm automatisch zolang het open is
CreateThread(function()
  while true do
    Wait(15000)
    if open then TriggerServerEvent('gms:meldingen:vraag') end
  end
end)
