Config = {}

-- LET OP: dit bestand wordt ook naar spelers gestuurd. Zet de website-URL en de API-sleutel
-- daarom NIET hier, maar in server.cfg (die blijft op de server):
--   set gms_api_url "http://127.0.0.1:3000"
--   set gms_api_key "zelfde-sleutel-als-fivemApiKey-in-web/config.json"

-- Hoe vaak posities naar de website gaan (ms). 2000 = elke 2 seconden.
Config.SyncInterval = 2000

-- Afstand (meter) waarbinnen een eenheid automatisch op "Ter plaatse" (TP) gaat
Config.TerPlaatseAfstand = 40

-- Wachttijd tussen twee 112-meldingen per speler (seconden)
Config.Cooldown112 = 30

-- Toon een kleine statusregel rechtsonder in beeld voor eenheden in dienst
Config.Hud = true

-- Statussen (zelfde codes als op de website)
Config.Statussen = {
  BS = 'Beschikbaar',
  AR = 'Aanrijdend',
  TP = 'Ter plaatse',
  VV = 'Vervoer',
  AH = 'Aankomst bestemming',
  OP = 'Op post / kazerne',
  NB = 'Niet beschikbaar',
}

-- Soort eenheid op basis van het voertuig (modelnaam zoals GetDisplayNameFromVehicleModel die geeft, in HOOFDLETTERS).
-- Voeg hier je eigen addon-voertuigen toe. Onbekende voertuigen krijgen het standaardtype van de dienst.
Config.VoertuigTypes = {
  POLICE   = 'Incidentafhandeling',
  POLICE2  = 'Incidentafhandeling',
  POLICE3  = 'Incidentafhandeling',
  POLICE4  = 'Onopvallend',
  POLICEB  = 'Motor',
  POLICET  = 'Transport',
  SHERIFF  = 'Incidentafhandeling',
  SHERIFF2 = 'Incidentafhandeling',
  FBI      = 'Recherche',
  FBI2     = 'Recherche',
  RIOT     = 'ME',
  POLMAV   = 'Politiehelikopter',
  AMBULAN  = 'Ambulance',
  FIRETRUK = 'Tankautospuit',
  LGUARD   = 'Waterhulpverlening',
  PREDATOR = 'Politieboot',
  TOWTRUCK = 'Berger',
  TOWTRUCK2= 'Berger',
}

Config.StandaardType = {
  politie   = 'Incidentafhandeling',
  ambulance = 'Ambulance',
  brandweer = 'Tankautospuit',
  kmar      = 'KMar-patrouille',
  rws       = 'Weginspecteur',
}

-- Blipkleur per prioriteit (https://docs.fivem.net/docs/game-references/blips/)
Config.PrioKleur = { [1] = 1, [2] = 17, [3] = 5 }

-- Portofoon (pma-voice). Spreken doe je met de radiotoets van pma-voice (standaard: Left Alt).
Config.Portofoon = {
  Aan = true,              -- portofoon gebruiken
  Toets = 'F10',           -- portofoon openen/sluiten (aan te passen in Instellingen > Toetsen > FiveM)
  Schaal = 0.92,           -- grootte van de portofoon op het scherm
  StandaardVolume = 6,     -- 1 t/m 10
}

-- In-game meldingenscherm (korte samenvatting; de details staan in CityGIS)
Config.Meldingen = {
  Toets = 'F9',            -- meldingenscherm openen/sluiten (of /meldingen)
  PopupSeconden = 12,      -- hoe lang de pop-up bij een nieuwe melding zichtbaar blijft
}
