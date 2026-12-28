# Smash dnevnik

Vnos in pregled iger Super Smash Bros. Ultimate, prilagojeno za iPhone. Ena aplikacija Node.js brez zunanjih knjižnic, podatki so v SQLite datoteki `data/smash.db`.

Ob vsaki spremembi veje `main` GitHub Actions požene teste in zgradi `ghcr.io/fgregor88/smashdnevnik:latest` (linux/amd64).

## Na Synology NAS (Container Manager)

1. V File Station ustvari mapo `docker/smash-dnevnik`, v njej pa podmapo `data`. V prvo daj `docker-compose.yml` iz tega repozitorija.
2. Po želji dodaj v `data`:
   - `uvoz.json`: varnostna kopija, ki se prebere ob prvem zagonu, dokler je baza prazna,
   - `slike/`: slike likov (glej spodaj).
3. Container Manager, Project, Create: izberi mapo `docker/smash-dnevnik` in obstoječi `docker-compose.yml`.
4. Odpri `http://IP-NASA:8420`.

Posodobitev: Container Manager, Project, `smash-dnevnik`, Action, Build. Zaradi `pull_policy: always` se prenese najnovejši image. Mapa `data` ostane.

Aplikacija nima prijave. Vrat 8420 ne odpiraj v internet; od zunaj uporabi VPN ali Tailscale.

## Na iPhonu

V Safariju odpri naslov, nato Skupna raba in »Dodaj na začetni zaslon«.

| | HTTP v domačem omrežju | HTTPS |
| --- | --- | --- |
| Ikona in celozaslonski način | da | da |
| Vnos, ko povezava med uporabo izgine | da, pošlje se pozneje | da |
| Zagon aplikacije brez povezave | ne | da |

HTTPS dobiš s Tailscale ali z obratnim posrednikom v DSM (Control Panel, Login Portal, Advanced, Reverse Proxy) in veljavnim certifikatom.

## Slike likov

Slike so last družbe Nintendo in drugih lastnikov pravic, zato jih ni ne v repozitoriju ne v image-u. Aplikacija jih bere iz `data/slike/art/<id>.webp` in `data/slike/icons/stock.webp`; pripravi jih `tools/fighter-art.py`. Brez njih pokaže številke in imena likov. Po dodajanju slik znova zaženi container.

## Samodejna kopija na GitHub

Pregled, Dostop za Clauda, Poveži z GitHubom. Pol minute po spremembi aplikacija zapiše vse igre v `smash.json` v izbranem repozitoriju. Repozitorij mora biti zaseben, v javnega ne piše. Zapisi imajo avtorja `Smash Dnevnik`, zato se ne štejejo med tvoje prispevke na GitHubu.

Potrebuje fine-grained žeton samo za ta repozitorij, s pravico Contents: Read and write. Shrani se v `data/github.json` in ga aplikacija nikoli ne pokaže.

## Trener

Claude v isti repozitorij zapiše `trener.json` s planom treninga in analizami. Aplikacija ga prebere na pet minut in ob odprtju zavihka Trener, zadnja dobra različica pa ostane v `data/trener.json`. Naloge s ciljem se odkljukajo same iz vpisanih iger, druge odkljukaš ročno. Kljukice in opombe gredo z igrami v `smash.json`, zato jih Claude vidi pri naslednji analizi.

Datoteko pred objavo preveri `node trener.js pot/do/trener.json`.

## Varnostna kopija

Pregled, Podatki, Varnostna kopija (JSON). Isto datoteko lahko tam tudi uvoziš.

## Razvoj

`npm start` in `npm test` (Node 22.13 ali novejši). Ikono aplikacije nariše `tools/icons.mjs`.
