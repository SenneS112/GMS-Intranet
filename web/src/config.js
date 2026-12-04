'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const cfgPath = path.join(root, 'config.json');
const examplePath = path.join(root, 'config.example.json');

if (!fs.existsSync(cfgPath)) {
  fs.copyFileSync(examplePath, cfgPath);
  console.log('[config] config.json aangemaakt op basis van config.example.json — pas de API-sleutel aan!');
}

const config = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
if (process.env.PORT) config.port = Number(process.env.PORT);
if (process.env.FIVEM_API_KEY) config.fivemApiKey = process.env.FIVEM_API_KEY;

// ---------------------------------------------------------------------------
// Diensten met rangen (laag -> hoog), specialisaties, basisfuncties en prio-schaal.
// roepnummer: patroon voor het voorstel bij uitgifte (# = cijfer).
// ---------------------------------------------------------------------------
config.diensten = {
  politie: {
    naam: 'Politie', kort: 'POL', kleur: '#1f4fd1', schaal: 'P', roepnummer: '17-1##',
    rangen: ['Aspirant', 'Surveillant', 'Agent', 'Hoofdagent', 'Brigadier', 'Inspecteur', 'Hoofdinspecteur',
      'Commissaris', 'Hoofdcommissaris', 'Eerste hoofdcommissaris'],
    basisFuncties: ['Incidentafhandeling'],
    specialisaties: ['Verkeerspolitie', 'Motorrijder', 'Hondengeleider', 'Wijkagent', 'Recherche',
      'Forensische opsporing', 'Mobiele Eenheid (ME)', 'Arrestatieteam (AT)', 'Waterpolitie',
      'Luchtvaartpolitie', 'Officier van dienst (OvD-P)', 'Bijzondere bijstand / onderhandelaar']
  },
  brandweer: {
    naam: 'Brandweer', kort: 'BRW', kleur: '#d42020', schaal: 'P', roepnummer: '17-45##',
    rangen: ['Aspirant', 'Brandwacht', 'Hoofdbrandwacht', 'Brandmeester', 'Hoofdbrandmeester',
      'Commandeur', 'Hoofdcommandeur', 'Regionaal commandant'],
    basisFuncties: ['Tankautospuit (TS)'],
    specialisaties: ['Chauffeur / pompbediende', 'Bevelvoerder', 'Hoogwerker / autoladder', 'Redvoertuig (RV)',
      'Hulpverleningsvoertuig (HV)', 'Duikteam', 'Waterongevallen (WO)', 'Gaspakdrager (OGS)',
      'Adviseur gevaarlijke stoffen (AGS)', 'Officier van dienst (OvD-B)', 'Brandonderzoek']
  },
  ambulance: {
    naam: 'Ambulance', kort: 'AMB', kleur: '#f2c200', schaal: 'A', roepnummer: '17-7##',
    rangen: ['Leerling ambulancezorg', 'Ambulancechauffeur', 'Ambulanceverpleegkundige',
      'Senior ambulanceverpleegkundige', 'Physician assistant', 'Teamleider', 'Manager ambulancezorg'],
    basisFuncties: ['Ambulance (A-rit)', 'Zorgambulance (B-rit)'],
    specialisaties: ['Rapid Responder', 'Motorambulance', 'MMT (traumaheli)', 'MMT-arts',
      'Officier van dienst geneeskundig (OvD-G)', 'Calamiteitenhospitaal', 'Neonatale ambulance']
  },
  handhaving: {
    naam: 'Handhaving', kort: 'HH', kleur: '#0f8a7a', schaal: 'P', roepnummer: 'HH-##',
    rangen: ['Aspirant BOA', 'BOA', 'Senior BOA', 'Coördinator handhaving', 'Teamleider handhaving', 'Hoofd handhaving'],
    basisFuncties: ['Surveillance BOA'],
    specialisaties: ['Openbare orde (APV)', 'Parkeerhandhaving', 'Milieu en afval', 'Fietsteam',
      'Horeca en evenementen', 'Jeugd en overlast', 'Hondenbrigade']
  },
  rws: {
    naam: 'Rijkswaterstaat / Wegbeheer', kort: 'RWS', kleur: '#f08a00', schaal: 'P', roepnummer: 'WI-##',
    rangen: ['Aspirant weginspecteur', 'Weginspecteur', 'Senior weginspecteur', 'Coördinator incidentmanagement',
      'Officier van dienst RWS', 'Hoofd wegbeheer'],
    basisFuncties: ['Weginspecteur'],
    specialisaties: ['Incidentmanagement', 'Berging en afsleep', 'Wegverkeersleider (VC)',
      'Gladheidsbestrijding', 'Afzetting / pijlwagen', 'Vaarweginspecteur', 'Brug- en sluiswachter']
  },
  kmar: {
    naam: 'KMar / Defensie', kort: 'KMAR', kleur: '#16245c', schaal: 'P', roepnummer: 'KM-##',
    rangen: ['Marechaussee 4e klasse', 'Marechaussee 3e klasse', 'Marechaussee 2e klasse', 'Marechaussee 1e klasse',
      'Wachtmeester', 'Opperwachtmeester', 'Adjudant', 'Kornet', 'Tweede luitenant', 'Eerste luitenant',
      'Kapitein', 'Majoor', 'Luitenant-kolonel', 'Kolonel'],
    basisFuncties: ['Patrouille KMar'],
    specialisaties: ['Grensbewaking (luchthaven)', 'Mobiel Toezicht Veiligheid (MTV)',
      'Brigade Speciale Beveiligingsopdrachten (BSB)', 'Militaire politie', 'Hondengeleider KMar',
      'Explosievenopruiming (EODD)', 'Luchtmobiel', 'Bijzondere Bijstandseenheid (BBE)']
  },
  meldkamer: {
    naam: 'Meldkamer', kort: 'MK', kleur: '#6a3fbf', schaal: null, roepnummer: null,
    rangen: ['Centralist in opleiding', 'Centralist', 'Senior centralist', 'Calamiteitencoördinator (CaCo)',
      'Teamleider meldkamer', 'Hoofd meldkamer'],
    basisFuncties: [],
    specialisaties: ['Intake 112', 'Uitgifte politie', 'Uitgifte brandweer', 'Uitgifte ambulance (MKA)',
      'Uitgifte handhaving / RWS / KMar']
  }
};

// Prioriteitsschalen. "prio" = sorteervolgorde/kleur (1 hoog), "signalen" = met optische en geluidssignalen.
config.prioSchalen = {
  P: [
    { code: 'P1M', label: 'P1 met', uitleg: 'Spoed, met optische en geluidssignalen', prio: 1, signalen: true },
    { code: 'P1Z', label: 'P1 zonder', uitleg: 'Spoed, zonder signalen', prio: 1, signalen: false },
    { code: 'P2', label: 'P2', uitleg: 'Spoedig, binnen 30 minuten', prio: 2, signalen: false },
    { code: 'P3', label: 'P3', uitleg: 'Geen spoed', prio: 3, signalen: false }
  ],
  A: [
    { code: 'A0', label: 'A0', uitleg: 'Reanimatie / direct levensbedreigend', prio: 1, signalen: true },
    { code: 'A1', label: 'A1', uitleg: 'Spoed, levensbedreigend (binnen 15 min)', prio: 1, signalen: true },
    { code: 'A2', label: 'A2', uitleg: 'Spoedig, niet levensbedreigend (binnen 30 min)', prio: 2, signalen: false },
    { code: 'B', label: 'B', uitleg: 'Besteld / planbaar vervoer', prio: 3, signalen: false }
  ]
};

config.grip = [
  { niveau: 0, label: 'Geen GRIP', uitleg: 'Routinematige inzet' },
  { niveau: 1, label: 'GRIP 1', uitleg: 'Bronbestrijding, CoPI ter plaatse' },
  { niveau: 2, label: 'GRIP 2', uitleg: 'Effectgebied, ROT actief' },
  { niveau: 3, label: 'GRIP 3', uitleg: 'Bevolking één gemeente bedreigd, GBT actief' },
  { niveau: 4, label: 'GRIP 4', uitleg: 'Meerdere gemeenten, RBT actief' },
  { niveau: 5, label: 'GRIP 5', uitleg: 'Meerdere regio’s, interregionale coördinatie' },
  { niveau: 6, label: 'GRIP Rijk', uitleg: 'Landelijke crisisstructuur' }
];

// Eenheid-statussen (zelfde codes als in fivem/gms_koppeling/config.lua)
config.statussen = {
  BS: { naam: 'Beschikbaar', beschikbaar: true, kleur: '#20b15a' },
  AR: { naam: 'Aanrijdend', beschikbaar: false, kleur: '#f28c00' },
  TP: { naam: 'Ter plaatse', beschikbaar: false, kleur: '#d42020' },
  VV: { naam: 'Vervoer', beschikbaar: false, kleur: '#7c4dcc' },
  AH: { naam: 'Aankomst bestemming', beschikbaar: false, kleur: '#2f6fe0' },
  OP: { naam: 'Op post / kazerne', beschikbaar: true, kleur: '#6b7b8c' },
  NB: { naam: 'Niet beschikbaar', beschikbaar: false, kleur: '#3b434d' }
};

// Classificaties: P-code voor politie/brandweer/handhaving/RWS/KMar, A-code voor ambulance, inzetvoorstel per dienst
config.classificaties = [
  { code: 'BR-WON', naam: 'Brand woning',               p: 'P1M', a: 'A2', inzet: { brandweer: 2, politie: 1, ambulance: 1 } },
  { code: 'BR-VOE', naam: 'Brand voertuig',             p: 'P1M', a: '',   inzet: { brandweer: 1, politie: 1 } },
  { code: 'BR-BUI', naam: 'Buitenbrand',                p: 'P2',  a: '',   inzet: { brandweer: 1 } },
  { code: 'BR-OMS', naam: 'Brand industrie / opslag',   p: 'P1M', a: 'A2', inzet: { brandweer: 3, politie: 1, ambulance: 1 } },
  { code: 'BR-AUT', naam: 'Automatische brandmelding',  p: 'P1Z', a: '',   inzet: { brandweer: 1 } },
  { code: 'VK-LET', naam: 'Verkeersongeval letsel',     p: 'P1M', a: 'A1', inzet: { politie: 1, ambulance: 1, brandweer: 1, rws: 1 } },
  { code: 'VK-MAT', naam: 'Verkeersongeval materieel',  p: 'P2',  a: '',   inzet: { politie: 1, rws: 1 } },
  { code: 'VK-BEK', naam: 'Verkeersongeval beknelling', p: 'P1M', a: 'A1', inzet: { politie: 2, ambulance: 1, brandweer: 2, rws: 1 } },
  { code: 'GW-REA', naam: 'Reanimatie',                 p: 'P1M', a: 'A0', inzet: { ambulance: 2, brandweer: 1, politie: 1 } },
  { code: 'GW-ONW', naam: 'Onwel persoon',              p: 'P2',  a: 'A1', inzet: { ambulance: 1 } },
  { code: 'GW-LET', naam: 'Letsel / val',               p: 'P3',  a: 'A2', inzet: { ambulance: 1 } },
  { code: 'GW-BVV', naam: 'Besteld vervoer',            p: 'P3',  a: 'B',  inzet: { ambulance: 1 } },
  { code: 'GE-OVV', naam: 'Overval',                    p: 'P1M', a: 'A2', inzet: { politie: 3 } },
  { code: 'GE-SCH', naam: 'Schietpartij',               p: 'P1M', a: 'A1', inzet: { politie: 4, ambulance: 1 } },
  { code: 'GE-STE', naam: 'Steekpartij',                p: 'P1M', a: 'A1', inzet: { politie: 2, ambulance: 1 } },
  { code: 'GE-MIS', naam: 'Mishandeling',               p: 'P1M', a: 'A2', inzet: { politie: 2 } },
  { code: 'GE-INB', naam: 'Inbraak (heterdaad)',        p: 'P1Z', a: '',   inzet: { politie: 2 } },
  { code: 'GE-ACH', naam: 'Achtervolging',              p: 'P1M', a: '',   inzet: { politie: 3 } },
  { code: 'GE-VER', naam: 'Verdachte situatie',         p: 'P2',  a: '',   inzet: { politie: 1 } },
  { code: 'GE-DIE', naam: 'Diefstal / aangifte',        p: 'P3',  a: '',   inzet: { politie: 1 } },
  { code: 'OO-OVL', naam: 'Overlast / burenruzie',      p: 'P2',  a: '',   inzet: { politie: 1 } },
  { code: 'OO-NOO', naam: 'Noodknop collega',           p: 'P1M', a: 'A1', inzet: { politie: 3, ambulance: 1 } },
  { code: 'HH-JEU', naam: 'Overlast jongeren',          p: 'P2',  a: '',   inzet: { handhaving: 2 } },
  { code: 'HH-PAR', naam: 'Parkeeroverlast',            p: 'P3',  a: '',   inzet: { handhaving: 1 } },
  { code: 'HH-AFV', naam: 'Afvaldumping / milieu',      p: 'P3',  a: '',   inzet: { handhaving: 1 } },
  { code: 'HH-HOR', naam: 'Horeca- / evenementenoverlast', p: 'P2', a: '', inzet: { handhaving: 2, politie: 1 } },
  { code: 'KM-GRS', naam: 'Grensincident / luchthaven', p: 'P1M', a: '',   inzet: { kmar: 2, politie: 1 } },
  { code: 'KM-BEV', naam: 'Beveiligingsincident object', p: 'P1M', a: '',  inzet: { kmar: 3 } },
  { code: 'KM-EXP', naam: 'Verdacht object / explosief', p: 'P1Z', a: 'A2', inzet: { kmar: 2, politie: 2, brandweer: 1, ambulance: 1 } },
  { code: 'KM-MIL', naam: 'Militair incident',          p: 'P2',  a: '',   inzet: { kmar: 2 } },
  { code: 'RW-OBS', naam: 'Obstakel op rijbaan',        p: 'P1Z', a: '',   inzet: { rws: 1, politie: 1 } },
  { code: 'RW-PEC', naam: 'Pechgeval snelweg',          p: 'P2',  a: '',   inzet: { rws: 1 } },
  { code: 'RW-BER', naam: 'Berging voertuig',           p: 'P2',  a: '',   inzet: { rws: 1 } },
  { code: 'RW-SPO', naam: 'Spookrijder',                p: 'P1M', a: '',   inzet: { politie: 2, rws: 1 } },
  { code: 'WA-PER', naam: 'Persoon te water',           p: 'P1M', a: 'A1', inzet: { brandweer: 2, ambulance: 1, politie: 1 } },
  { code: 'HV-DIE', naam: 'Hulpverlening dier',         p: 'P3',  a: '',   inzet: { brandweer: 1 } },
  { code: 'OV-OVR', naam: 'Overig',                     p: 'P2',  a: '',   inzet: {} }
];

// Rollen bepalen rechten op het intranet. Het GMS is alleen voor de meldkamer (zie auth.can).
config.rollen = {
  gebruiker:   { naam: 'Sollicitant',     rechten: [] },
  medewerker:  { naam: 'Medewerker',      rechten: ['intranet'] },
  instructeur: { naam: 'Instructeur',     rechten: ['intranet', 'trainingen.beheer', 'personeel.inzien'] },
  leiding:     { naam: 'Leidinggevende',  rechten: ['intranet', 'trainingen.beheer', 'vacatures.beheer', 'handboeken.beheer', 'nieuws.beheer', 'personeel.inzien', 'gebruikers.dienst'] },
  admin:       { naam: 'Beheerder',       rechten: ['*'] }
};

// Portofoon (C2000-stijl) op basis van pma-voice. "kanaal" = pma-voice radiokanaal.
// diensten: wie zelf mag kiezen voor deze gespreksgroep (de meldkamer kan iedereen overal aan koppelen).
const ALLE = ['politie', 'brandweer', 'ambulance', 'handhaving', 'rws', 'kmar'];
config.portofoon = {
  // Statusnummers op het toetsenbord van de portofoon
  // 1 vrij, 2 aanrijdend, 3 ter plaatse, 4 niet beschikbaar, 5 vervoer/afhandeling, 6 spraakaanvraag,
  // 7 urgente spraakaanvraag, 8 op post / kazerne, 9 aankomst bestemming, 0 noodknop (2x drukken)
  statusNummers: { 1: 'BS', 2: 'AR', 3: 'TP', 4: 'NB', 5: 'VV', 6: 'SPRAAK', 7: 'PRIO', 8: 'OP', 9: 'AH', 0: 'NOOD' },
  gespreksgroepen: [
    { id: 'LN-POL-01', naam: 'POL Noodhulp 1',      kanaal: 101, diensten: ['politie'] },
    { id: 'LN-POL-02', naam: 'POL Noodhulp 2',      kanaal: 102, diensten: ['politie'] },
    { id: 'LN-POL-VKR', naam: 'POL Verkeer',        kanaal: 103, diensten: ['politie'] },
    { id: 'LN-POL-OPS', naam: 'POL Opsporing',      kanaal: 104, diensten: ['politie'] },
    { id: 'LN-BRW-01', naam: 'BRW Uitruk 1',        kanaal: 201, diensten: ['brandweer'] },
    { id: 'LN-BRW-02', naam: 'BRW Uitruk 2',        kanaal: 202, diensten: ['brandweer'] },
    { id: 'LN-BRW-OVD', naam: 'BRW Officieren',     kanaal: 203, diensten: ['brandweer'] },
    { id: 'LN-AMB-01', naam: 'AMB Rit 1',           kanaal: 301, diensten: ['ambulance'] },
    { id: 'LN-AMB-02', naam: 'AMB Rit 2',           kanaal: 302, diensten: ['ambulance'] },
    { id: 'LN-HH-01',  naam: 'HH Handhaving',       kanaal: 401, diensten: ['handhaving'] },
    { id: 'LN-RWS-01', naam: 'RWS Wegbeheer',       kanaal: 501, diensten: ['rws'] },
    { id: 'LN-KMR-01', naam: 'KMAR Brigade',        kanaal: 601, diensten: ['kmar'] },
    { id: 'LN-KMR-02', naam: 'KMAR Beveiliging',    kanaal: 602, diensten: ['kmar'] },
    { id: 'LN-MD-01',  naam: 'MD Overleg 1',        kanaal: 901, diensten: ALLE },
    { id: 'LN-MD-02',  naam: 'MD Overleg 2',        kanaal: 902, diensten: ALLE },
    { id: 'LN-MD-03',  naam: 'MD Overleg 3',        kanaal: 903, diensten: ALLE },
    { id: 'LN-COPI-01', naam: 'COPI / GRIP',        kanaal: 911, diensten: ALLE },
    { id: 'LN-ALG',    naam: 'Algemeen',            kanaal: 999, diensten: ALLE }
  ],
  // Gespreksgroep waarop een eenheid automatisch start na /inloggen
  standaard: { politie: 'LN-POL-01', brandweer: 'LN-BRW-01', ambulance: 'LN-AMB-01', handhaving: 'LN-HH-01', rws: 'LN-RWS-01', kmar: 'LN-KMR-01' }
};

// Hulpfuncties
config.rangIndex = (dienst, rang) => (config.diensten[dienst]?.rangen || []).indexOf(rang);
config.schaalVan = dienst => config.diensten[dienst]?.schaal || 'P';
config.prioInfo = code => [...config.prioSchalen.P, ...config.prioSchalen.A].find(p => p.code === code) || null;

module.exports = config;
