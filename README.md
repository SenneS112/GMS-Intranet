# FiveM Hulpdiensten-portal

**Website met intranet, GMS-meldkamersysteem, CityGIS en live kaart, plus een FiveM-resource met een C2000-portofoon en een meldingenscherm in-game.**

Gemaakt voor Nederlandse roleplay-servers: politie, brandweer, ambulance, handhaving, Rijkswaterstaat, KMar en de meldkamer werken samen zoals in het echt. De meldkamer maakt meldingen aan in het GMS en koppelt eenheden. Die krijgen de melding in-game met een route, en zien de details in het CityGIS op de website.

![GMS-meldkamer](docs/img/gms.jpg)

| CityGIS voor eenheden | Live kaart |
|---|---|
| ![CityGIS](docs/img/citygis.jpg) | ![Live kaart](docs/img/live-kaart.jpg) |

| Portofoon in-game (F10) | Meldingenscherm in-game (F9) |
|---|---|
| ![Portofoon](docs/img/portofoon.jpg) | ![Meldingen](docs/img/meldingen-ingame.jpg) |

---

## Inhoud

- [Functies](#functies)
- [Wat heb je nodig](#wat-heb-je-nodig)
- [Installatie in 5 minuten](#installatie-in-5-minuten)
- [De FiveM-resource installeren](#de-fivem-resource-installeren)
- [Zo werkt het voor spelers](#zo-werkt-het-voor-spelers)
- [Commando's en toetsen in-game](#commandos-en-toetsen-in-game)
- [Rollen en rechten](#rollen-en-rechten)
- [Aanpassen](#aanpassen)
- [Testen zonder FiveM-server](#testen-zonder-fivem-server)
- [Live zetten (online)](#live-zetten-online)
- [Mappenstructuur](#mappenstructuur)
- [Problemen oplossen](#problemen-oplossen)
- [Bronnen en credits](#bronnen-en-credits)

---

## Functies

### Website en intranet
- **Publieke startpagina** met inloggen en een account aanmaken. Het eerste account wordt automatisch beheerder.
- **Zeven diensten**: Politie, Brandweer, Ambulance, Handhaving (BOA), Rijkswaterstaat, KMar en Meldkamer. Elke dienst heeft realistische **rangen** en **specialisaties**.
- **Vacatures en sollicitaties** per dienst. Een interne vacature kan automatisch een specialisatie opleveren.
- **Trainingen** met aanmelden, beoordelen en certificaten.
- **34 handboeken** met schema's en afkortingenlijsten, per dienst. Bijvoorbeeld etherdiscipline, wegafzettingen (Terminus en Fend-off), geweldsladder, wetgeving, brandbestrijding, ABCDE, GRIP en incidentmanagement.
- **Personeel**: rangen, specialisaties en certificaten beheren, wachtwoorden opnieuw instellen en accounts verwijderen, afhankelijk van je rechten.
- **Meldingen op het dashboard** voor open sollicitaties, nieuwe trainingen en nieuwe vacatures.

### GMS (alleen voor de meldkamer)
- Meldingen aanmaken (ook vanaf de kaart), met classificatie, prioriteit en een inzetvoorstel.
- Prioriteiten **P1 met / P1 zonder / P2 / P3**, en voor de ambulance **A0 / A1 / A2 / B**.
- **GRIP 1 t/m 5 en GRIP Rijk**.
- Eenheden koppelen; ze krijgen direct de melding en een route in-game.
- Kladblok, archief, 112-meldingen uit de game, spraakaanvragen en de noodknop.
- **Roepnummers uitgeven** aan het begin van elke dienst.
- **Gespreksgroepen** van de portofoon toewijzen, per eenheid of per melding.

### CityGIS (voor de hulpdiensten)
- Satellietkaart met je eigen positie, de route naar je melding, afstand en aanrijtijd.
- De gekoppelde melding met prio, GRIP, adres, postcode, eenheden en een live kladblok.
- Statusknoppen, (prio-)spraakaanvraag en noodknop.

### Live kaart
- Satellietkaart van 8192×8192 px met **1687 postcodes** en een zoekveld.
- Alle eenheden en meldingen live.

### FiveM-resource `gms_koppeling`
- Inloggen met het roepnummer dat de meldkamer uitgeeft.
- Alarm bij een koppeling, met route op de kaart en automatisch *ter plaatse* binnen 40 meter.
- **C2000-portofoon** (op pma-voice): gespreksgroepen, status doorgeven, spraakaanvraag en noodknop.
- **Meldingenscherm** met een kort overzicht van de open meldingen, plus een pop-up bij een nieuwe melding.
- 112 bellen als burger, en na een herstart van de server automatisch opnieuw inloggen.

---

## Wat heb je nodig

| Onderdeel | Versie |
|---|---|
| [Node.js](https://nodejs.org) | **22.13 of nieuwer** (LTS aanbevolen). De database is ingebouwd, je hoeft geen MySQL te installeren. |
| FiveM-server | Met **OneSync** aan |
| [pma-voice](https://github.com/AvarianKnight/pma-voice) | Voor de portofoon. Zonder pma-voice werkt alles behalve het spreken via de portofoon. |

---

## Installatie in 5 minuten

### 1. Downloaden

```bash
git clone https://github.com/JOUW-NAAM/fivem-gms-portal.git
```

Of download de zip via de groene knop **Code → Download ZIP** en pak hem uit.

### 2. Website starten

**Windows:** dubbelklik op **`start-website.bat`**.
- Heb je geen (recente) Node.js? Dan biedt het script aan een portable versie te downloaden in de map `.node`. Er wordt niets op je systeem geïnstalleerd.
- De eerste keer installeert het script de benodigde onderdelen. Daarna opent je browser `http://localhost:3000`.
- Met **`herstart-website.bat`** herstart je de website na een wijziging.

**Linux / macOS:**

```bash
./start.sh
```

**Handmatig:**

```bash
cd web
npm install
npm start
```

### 3. Instellen

Bij de eerste start wordt **`web/config.json`** aangemaakt. Open dit bestand en pas aan:

| Instelling | Wat |
|---|---|
| `serverName` | Naam van je server, zichtbaar op de website |
| `fivemApiKey` | **Verplicht aanpassen.** Een lange, willekeurige geheime sleutel. Deze heb je straks ook in `server.cfg` nodig. |
| `port` | Poort van de website (standaard 3000) |
| `connect.fivem` / `connect.discord` | Links op de startpagina |

Herstart de website na het aanpassen.

> `config.json` en de database (`web/data/`) staan in `.gitignore` en komen dus nooit op GitHub.

### 4. Eerste account

Ga naar `http://localhost:3000` en maak een account aan. **Het eerste account wordt automatisch beheerder.** Geef jezelf via *Personeel* een dienst, bijvoorbeeld *Meldkamer*.

---

## De FiveM-resource installeren

1. Kopieer de map **`fivem/gms_koppeling`** naar de `resources`-map van je server.
2. Zet in **`server.cfg`**, **boven** de `ensure`-regels:

   ```cfg
   set gms_api_url "http://127.0.0.1:3000"
   set gms_api_key "DEZELFDE-SLEUTEL-ALS-fivemApiKey"

   ensure pma-voice
   ensure gms_koppeling
   ```

   - Draait de website op een andere computer? Vul dan het IP-adres van die computer in.
   - De sleutel staat bewust **niet** in `config.lua`, omdat dat bestand ook naar spelers wordt gestuurd.
3. Start de server. In de console verschijnt `[gms_koppeling] Verbonden met ...`.

Na een update van de resource: typ in de serverconsole `refresh` en daarna `restart gms_koppeling`.

---

## Zo werkt het voor spelers

1. **Account aanmaken** op de website en solliciteren op een vacature.
2. Een leidinggevende zet de sollicitatie op **aangenomen**. De speler komt dan in die dienst met de laagste rang.
3. **FiveM-account koppelen** (eenmalig): *Mijn profiel* → **Code aanmaken**, en in-game `/koppel CODE` typen.
4. **Elke dienst:**
   1. Open het **CityGIS** en meld je in met je functie.
   2. De meldkamer geeft je een roepnummer uit in het GMS.
   3. Typ in-game `/inloggen 17-110` (met jouw roepnummer).
   4. Je portofoon schakelt in op de gespreksgroep van je dienst. Klaar.
5. Aan het einde van de dienst: **Dienst beëindigen** in het CityGIS.

---

## Commando's en toetsen in-game

| Commando / toets | Wat |
|---|---|
| `/koppel <code>` | FiveM-account koppelen aan je website-account |
| `/inloggen <roepnummer>` | In dienst gaan met het uitgegeven roepnummer |
| `/uitloggen` | In-game uitloggen |
| **F10** of `/portofoon` | Portofoon openen/sluiten |
| **F9** of `/meldingen` | Meldingenscherm openen/sluiten |
| `/status <code>` | Status doorgeven: BS, AR, TP, NB, VV, OP, AH |
| `/melding` | Huidige melding en route opnieuw tonen |
| `/noodknop` | Noodknop: direct een P1-melding met je locatie |
| `/112 <tekst>` | Als burger de meldkamer bellen |

Spreken via de portofoon gaat met de radiotoets van pma-voice (standaard **linker Alt**). Alle toetsen zijn aan te passen in FiveM via **Instellingen → Toetsen → FiveM**.

### Statustoetsen op de portofoon

| Toets | Status | | Toets | Status |
|---|---|---|---|---|
| 1 | BS – beschikbaar | | 6 | Spraakaanvraag |
| 2 | AR – aanrijdend | | 7 | Prio-spraakaanvraag |
| 3 | TP – ter plaatse | | 8 | OP – op post / kazerne |
| 4 | NB – niet beschikbaar | | 9 | AH – aankomst bestemming |
| 5 | VV – vervoer / afhandeling | | 0 (2×) | **Noodknop** |

De oranje knop bovenop de portofoon (1 seconde ingedrukt houden) is ook de noodknop.

---

## Rollen en rechten

| Rol | Rechten |
|---|---|
| Sollicitant | Vacatures bekijken, solliciteren, profiel |
| Medewerker | + intranet. Bij een hulpdienst het CityGIS, bij de meldkamer het GMS. |
| Instructeur | + trainingen beheren, personeel en certificaten van de eigen dienst inzien |
| Leidinggevende | + vacatures, sollicitaties, handboeken, nieuws, specialisaties en personeel **van de eigen dienst** beheren (alleen lagere rangen), wachtwoorden van lagere rangen opnieuw instellen |
| Beheerder | Alles, ook accounts verwijderen, vacatures definitief verwijderen en de kaart kalibreren |

---

## Aanpassen

| Wat | Waar |
|---|---|
| Diensten, rangen, specialisaties, roepnummers, prio's, GRIP, classificaties, statussen, gespreksgroepen | `web/src/config.js` |
| Handboeken (Markdown) | `web/src/handboeken/*.md` |
| Afbeeldingen in handboeken | `web/public/img/handboek/` |
| Toetsen, voertuigtypes, afstand voor "ter plaatse", HUD | `fivem/gms_koppeling/config.lua` |
| Regionaam op de portofoon | `fivem/gms_koppeling/html/portofoon.html` |

**Handboeken toevoegen:** maak een `.md`-bestand in `web/src/handboeken/` met bovenaan:

```markdown
---
titel: Mijn nieuwe handboek
categorie: Procedures
dienst: politie
---

## Eerste kopje
Tekst...

![Onderschrift](/img/handboek/mijn-schema.svg)
```

`dienst` is `politie`, `brandweer`, `ambulance`, `handhaving`, `rws`, `kmar`, `meldkamer` of `algemeen`. Nieuwe bestanden worden bij het starten toegevoegd. Handboeken die via het intranet zijn bewerkt, worden nooit overschreven.

Wijzig je statuscodes, doe dat dan in zowel `config.js` als `config.lua`.

**Exports voor andere resources** (bijvoorbeeld een telefoonscript):

```lua
exports.gms_koppeling:Maak112Melding(src, tekst, straat, zone)
exports.gms_koppeling:IsInDienst(src)
exports.gms_koppeling:ZetStatus(src, code)
```

---

## Testen zonder FiveM-server

De simulator doet alsof er een FiveM-server met spelers is: eenheden rijden rond, reageren op koppelingen en er komen 112-meldingen binnen.

```bash
cd web
npm start                    # venster 1
node tools/simulator.js      # venster 2
```

Wil je ook het CityGIS testen? Koppel een account aan een verzonnen licentie en start de simulator met `SIM_LICENSE=license:test node tools/simulator.js`. Zodra de meldkamer een roepnummer uitgeeft, logt deze nagebootste speler vanzelf in.

---

## Live zetten (online)

- Zet de website achter een reverse proxy met HTTPS, zoals Caddy of Nginx. Zet in `config.json` dan `"trustProxy": true` en `"secureCookies": true`.
- Gebruik voor `gms_api_url` bij voorkeur een intern adres (127.0.0.1 of een LAN-adres), zodat de API-sleutel niet over internet gaat.
- Houd de website draaiende met bijvoorbeeld [pm2](https://pm2.keymetrics.io): `pm2 start "npm start" --name portal`.
- **Maak regelmatig een back-up** van `web/data/portal.sqlite`.

---

## Mappenstructuur

```
fivem-gms-portal/
├── start-website.bat         Windows: website starten (installeert alles bij de eerste keer)
├── herstart-website.bat      Windows: website herstarten
├── start.sh                  Linux/macOS: website starten
├── web/                      De website (Node.js)
│   ├── server.js
│   ├── config.example.json   Voorbeeldinstellingen (config.json wordt hieruit gemaakt)
│   ├── src/                  Server: API, GMS, database, instellingen
│   │   └── handboeken/       Handboeken in Markdown
│   ├── public/               Pagina's, stijlen, scripts, kaart en afbeeldingen
│   └── tools/simulator.js    Test zonder FiveM-server
├── fivem/
│   └── gms_koppeling/        De FiveM-resource
└── docs/img/                 Screenshots voor deze README
```

---

## Problemen oplossen

| Probleem | Oplossing |
|---|---|
| Console: *gms_api_key is niet ingesteld* | Zet de `set gms_api_key`-regel in `server.cfg` **boven** `ensure gms_koppeling`. |
| Console: *Geen verbinding met de website (401)* | De sleutel klopt niet: `gms_api_key` in `server.cfg` moet precies gelijk zijn aan `fivemApiKey` in `config.json`. |
| Console: *Geen verbinding met de website* (andere code) | Draait de website? Klopt `gms_api_url`? Blokkeert een firewall poort 3000? |
| `/inloggen` werkt niet | Eerst inmelden in het CityGIS, en de meldkamer moet een roepnummer uitgeven. Het FiveM-account moet gekoppeld zijn via `/koppel`. |
| Portofoon of meldingenscherm opent niet | Controleer in FiveM onder **Instellingen → Toetsen → FiveM** of F10 en F9 niet aan iets anders gekoppeld zijn. Of gebruik `/portofoon` en `/meldingen`. |
| Geen geluid via de portofoon | Draait pma-voice, en staat het **vóór** `gms_koppeling` in `server.cfg`? |
| Website toont oude pagina's na een update | Druk op **Ctrl+F5**. |
| Kaart staat iets verschoven | Open als beheerder de *Live kaart* en gebruik **Kaart kalibreren**. |

---

## Bronnen en credits

- **Kaart:** satelliettegels gebaseerd op [meesvrh/GTAV-Map-Tiles](https://github.com/meesvrh/GTAV-Map-Tiles). Het kaartmateriaal van GTA V is eigendom van Rockstar Games.
- **Postcodes:** uit [DevBlocky/nearest-postal](https://github.com/DevBlocky/nearest-postal).
- **Kaartweergave:** [Leaflet](https://leafletjs.com).
- **Portofoon:** werkt samen met [pma-voice](https://github.com/AvarianKnight/pma-voice).
- **Politiehandboek:** gebaseerd op het *Algemeen handboek Politiekorps Gelderveen* van Senne S., bijgewerkt en uitgebreid.

Dit project is gemaakt voor roleplay en is op geen enkele manier verbonden aan de Nederlandse overheid, politie of andere hulpdiensten. De handboeken zijn bedoeld voor roleplay en zijn geen officiële instructies.
