---
titel: Statussen en de C2000-portofoon
categorie: Basis
dienst: algemeen
vervangt: Statussen en portofoongebruik
---
# Statussen en de C2000-portofoon

Alle hulpdiensten gebruiken een portofoon op het C2000-netwerk. In-game open je deze met **F10**. Met de portofoon geef je je status door, kies je een gespreksgroep en kun je de noodknop gebruiken. De meldkamer ziet alles direct in het GMS.

## Statussen (cijfertoetsen)

| Toets | Code | Status | Wanneer? |
|---|---|---|---|
| 1 | BS | Beschikbaar / vrij | Je bent vrij voor een nieuwe melding |
| 2 | AR | Aanrijdend | Je bent onderweg naar de melding |
| 3 | TP | Ter plaatse | Je bent aangekomen bij de melding |
| 4 | NB | Niet beschikbaar | Pauze, tanken, schrijfwerk |
| 5 | VV | Vervoer / afhandeling | Je vervoert een patiënt of arrestant, of handelt de melding af |
| 6 | SPR | Spraakaanvraag | Je wilt de meldkamer spreken (geen spoed) |
| 7 | PRIO | Prio-spraakaanvraag | Je moet de meldkamer **dringend** spreken |
| 8 | OP | Op post / kazerne | Je bent terug op het bureau, de post of de kazerne |
| 9 | AH | Aankomst bestemming | Aangekomen bij ziekenhuis, cellencomplex of andere bestemming |
| 0 | NOOD | Noodknop | Twee keer drukken binnen 2 seconden |

**Status 3 vergeten is een veelgemaakte fout.** Zonder TP denkt de meldkamer dat je nog rijdt en stuurt die mogelijk een extra eenheid.

## Gespreksgroepen

Een gespreksgroep is een kanaal waarop je met een vaste groep praat. Iedere dienst start op zijn standaardgroep:

| Dienst | Standaardgroep |
|---|---|
| Politie | LN-POL-01 (Noodhulp 1) |
| Brandweer | LN-BRW-01 (Uitruk 1) |
| Ambulance | LN-AMB-01 (Rit 1) |
| Handhaving | LN-HH-01 |
| Rijkswaterstaat | LN-RWS-01 |
| KMar | LN-KMR-01 (Brigade) |

Daarnaast zijn er **multidisciplinaire groepen** (LN-MD-01 t/m 03) voor samenwerking tussen diensten en **LN-COPI-01** voor de coördinatie bij GRIP. De meldkamer kan je bij een grote melding op een andere groep zetten. Op je display zie je dan "Toegewezen door meldkamer".

Zelf wisselen: pijltjes ↑↓ en OK, of draai aan de groepsknop.

## Spreken

- Spreken doe je met de spreeksleutel (standaard **linker Alt**, instelbaar in de pma-voice-toetsen).
- Bij zenden staat **TX** op het display, bij ontvangen **RX** met het roepnummer van de spreker.

## De noodknop

De oranje knop bovenop de portofoon (1 seconde ingedrukt houden) of twee keer toets **0** stuurt een noodoproep:

1. De meldkamer krijgt direct een alarm met jouw locatie.
2. Iedereen in jouw gespreksgroep hoort een noodtoon en ziet jouw roepnummer.
3. De meldkamer maakt automatisch een P1-melding aan.

**Gebruik de noodknop alleen bij direct gevaar voor jezelf of een collega.** Een per ongeluk ingedrukte noodknop meld je direct: "17-104, noodknop per ongeluk, alles in orde."

## Meldingen in-game (F9)

Met **F9** open je het meldingenscherm. Daar zie je kort de open meldingen van jouw dienst: prioriteit, classificatie, locatie met postcode, GRIP, gekoppelde eenheden en de laatste notities. Met **Route** zet je een routepunt op je kaart. Volledige informatie, zoals het hele kladblok, lees je in het **CityGIS** op de website.
