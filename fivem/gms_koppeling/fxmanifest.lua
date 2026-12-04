fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'gms_koppeling'
description 'Koppeling tussen de FiveM-server en het GMS / intranet / live kaart'
version '1.4.0'

shared_script 'config.lua'
server_scripts { 'server.lua', 'portofoon_server.lua' }
client_scripts { 'client.lua', 'portofoon_client.lua', 'meldingen_client.lua' }

ui_page 'html/portofoon.html'
files { 'html/portofoon.html', 'html/portofoon.css', 'html/portofoon.js' }
