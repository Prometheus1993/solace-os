# Solace op een privé-VPS

## 1. Server en privétoegang

1. Controleer bij het afrekenen de Belgische btw, maandprijs zonder jaarcontract en verlengprijs. Start met 2 vCPU, 4 GB RAM en 40 GB opslag. Kies Ubuntu 24.04 LTS en voeg je publieke SSH-sleutel toe. [OVHcloud VPS-1](https://www.ovhcloud.com/nl/vps/vps-belgium/) · [Hetzner-alternatief](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)
2. Open SSH via de providergegevens. Volg de installatiehandleidingen voor Docker Engine met Compose en voor Tailscale. Gebruik Docker 28 of nieuwer voor de localhost-binding. Installeer Tailscale ook op je Mac en gsm en meld de drie apparaten aan bij hetzelfde privé-tailnet. Beperk toegang tot je eigen apparaten of account als je het tailnet deelt. [Docker op Ubuntu](https://docs.docker.com/engine/install/ubuntu/) · [Docker localhost-binding](https://docs.docker.com/engine/network/port-publishing/) · [Tailscale installeren](https://tailscale.com/kb/1017/install) · [Tailscale-toegangsbeleid](https://tailscale.com/kb/1018/acls)
3. Zet de goedgekeurde versie van de Solace-repo in `/opt/solace`. Gebruik voor de volgende VPS-commando’s een beheerdersshell (`sudo -i`). Activeer MagicDNS en HTTPS als Tailscale erom vraagt. Gebruik Serve en laat Funnel uit. Laat in de firewall van je provider alleen je benodigde beheerstoegang toe. Publiceer poort 5174, 8787, 80 en 443 niet op het publieke IP. [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)

```sh
tailscale up --hostname=solace
tailscale serve --bg 5174
tailscale serve status
tailscale funnel status
```

Zet het exacte HTTPS-adres uit `tailscale serve status` in `/opt/solace/.env`. De voorbeeldnaam hieronder moet je vervangen. Docker publiceert alleen `127.0.0.1:5174` op de VPS. De webapp en API delen die poort. De app accepteert in deze modus alleen de lokale host en het ingestelde Tailscale-adres.

```dotenv
SOLACE_PRIVATE_ORIGIN=https://solace.example.ts.net
SOLACE_DEMO=1
TZ=Europe/Brussels
```

```sh
cd /opt/solace
docker version --format '{{.Server.Version}}'
docker compose up -d --wait --build
docker compose ps
curl -fsS http://127.0.0.1:5174/api/strength >/dev/null
apt update
apt install unattended-upgrades restic sqlite3
cat >/etc/apt/apt.conf.d/52solace-auto-upgrades <<'APT'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT
systemctl enable --now apt-daily.timer apt-daily-upgrade.timer
systemctl list-timers 'apt-daily*'
```

Ubuntu installeert beveiligingsupdates via `unattended-upgrades`. Herbouw de container bij onderhoud om ook updates van de basisimage mee te nemen. [Ubuntu automatische updates](https://documentation.ubuntu.com/server/how-to/software/automatic-updates/)

## 2. Test met voorbeelddata

1. Open op je gsm `https://<jouw-Tailscale-naam>/pda.html` en kies **Gym** met Tailscale aan, wifi uit en de Mac uit. Bewaar dit adres als bladwijzer.
2. Voer een oefening en enkele sets in. Wacht bij het eerste bezoek tot de pagina geladen is. Sluit de pagina, open ze opnieuw zonder verbinding en controleer je concept. Verbind opnieuw en tik op **Save session**. Bij een verbindingsfout kun je dezelfde sessie opnieuw versturen.
3. Open dezelfde privéwebsite op de Mac en controleer dat die training één keer in **History** staat. Schakel Tailscale tijdelijk uit op de gsm en controleer in een nieuw privétabblad dat de URL onbereikbaar is. Een eerder geladen krachtpagina kan offline je lokale concept tonen. Voor historiek en opslaan moet je verbonden zijn.

## 3. Versleutelde back-up en hersteltest

Maak een privébucket bij Backblaze B2 en een toepassingssleutel met lees- en schrijfrechten voor die bucket. Restic gebruikt de S3-compatibele endpoint van de bucket. Kies bij de lifecycle-instellingen **Keep only the last version** om bestanden op te ruimen die Restic verbergt wanneer het oude back-ups verwijdert. Laat Object Lock uit zodat de retentie werkt. Maak `/etc/solace-backup.env` en `/etc/solace-restic-password` met eigenaar root en rechten `0600`. Bewaar het wachtwoord en de gegevens om opnieuw toegang tot de bucket te krijgen ook buiten de VPS, bijvoorbeeld in je wachtwoordmanager. Zet geen tokens of wachtwoorden in de repo. [Backblaze-handleiding](https://www.backblaze.com/docs/cloud-storage-integrate-restic-with-backblaze-b2) · [Restic met Backblaze B2](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html#backblaze-b2)

```sh
install -m 0600 /dev/null /etc/solace-backup.env     # eenmalig
install -m 0600 /dev/null /etc/solace-restic-password # eenmalig
sudoedit /etc/solace-restic-password
sudoedit /etc/solace-backup.env
```

Voorbeeldinhoud van `/etc/solace-backup.env`:

```dotenv
RESTIC_REPOSITORY=s3:https://s3.eu-central-003.backblazeb2.com/your-private-bucket/solace
AWS_ACCESS_KEY_ID=your-key-id
AWS_SECRET_ACCESS_KEY=your-application-key
RESTIC_PASSWORD_FILE=/etc/solace-restic-password
SOLACE_BACKUP_DB=demo
```

Initialiseer de opslag, stuur de demo-back-up naar B2 en herstel ze in een tijdelijk, afzonderlijk Compose-project op poort 5175. Voer dit vanuit `/opt/solace` uit.

```sh
set -a
. /etc/solace-backup.env
set +a
restic init                           # eenmalig
bash deploy/backup.sh
umask 077
restore_dir=$(mktemp -d)
restic restore latest --tag solace-demo --target "$restore_dir" --verify
COMPOSE_PROJECT_NAME=solace-restore-test docker compose build
COMPOSE_PROJECT_NAME=solace-restore-test bash deploy/sqlite-transfer.sh import demo < "$restore_dir/demo.sqlite"
SOLACE_PORT=5175 SOLACE_DEMO=1 docker compose -p solace-restore-test up -d --wait
curl -fsS http://127.0.0.1:5175/api/strength
docker compose -p solace-restore-test down
```

Vergelijk de sessies met die van de demo op poort 5174. Het herstelproject bewaart zijn aparte volume. Kies een nieuwe projectnaam voor elke volgende herstelproef. Sluit de beheerdersshell na de test om de ingeladen B2-variabelen uit je sessie te halen.

## 4. Verhuis echte gegevens en activeer Garmin

1. Stop de lokale Solace en open de repo op de Mac. Neem een consistente SQLite-snapshot met de SQLite-back-upfunctie. Bewaar het origineel op de Mac. Gebruik tijdens de overdracht op beide apparaten de demo of wacht met nieuwe invoer.

   ```sh
   umask 077
   snapshot_dir=$(mktemp -d)
   /usr/bin/sqlite3 -readonly data/solace.sqlite ".backup '$snapshot_dir/solace.sqlite'"
   /usr/bin/sqlite3 "$snapshot_dir/solace.sqlite" 'PRAGMA journal_mode=DELETE;'
   /usr/bin/sqlite3 -readonly "$snapshot_dir/solace.sqlite" 'PRAGMA integrity_check;'
   scp "$snapshot_dir/solace.sqlite" USER@VPS_HOST:
   ```

2. Op de VPS, neem de demo-container offline en importeer de snapshot. Vervang het pad door het daadwerkelijke pad van de geüploade snapshot. De import controleert de database en weigert een bestaand doelbestand.

   ```sh
   cd /opt/solace
   docker compose stop
   bash deploy/sqlite-transfer.sh import personal < /home/USER/solace.sqlite
   sudoedit .env
   docker compose up -d --wait
   ```

   Zet `SOLACE_DEMO=0` in `.env` vóór het opstarten. Vergelijk je gegevens op Mac en gsm via dezelfde privé-URL. Gebruik vanaf dan de VPS als hoofdversie. Ruim de tijdelijke SQLite-kopie op de VPS op zodra de eerste persoonlijke back-up geslaagd is.

3. Meld je interactief aan bij Garmin op de VPS. Voer in de beheerdersshell de volgende opdrachten uit. De persoonlijke tokenmap zit buiten de repo. De bestaande Garmin-integratie blijft handmatig.

   ```sh
   install -d -m 0700 /root/.garminconnect
   docker compose run --rm --no-deps -v /root/.garminconnect:/root/.garminconnect \
     solace uvx --python 3.12 --with 'mcp<2' --with 'garminconnect==0.3.2' \
     --from git+https://github.com/Taxuspt/garmin_mcp@0.1.0 garmin-mcp-auth --force-reauth
   ```

   Maak `/opt/solace/compose.override.yaml` met deze inhoud:

   ```yaml
   services:
     solace:
       volumes:
         - /root/.garminconnect:/root/.garminconnect
   ```

   Voer `docker compose up -d --wait` uit. Open de desk-showcase op de Mac en gebruik **SYNC GARMIN**. Bij een verlopen login herhaal je de interactieve opdracht. [Garmin-sync in Solace](../README.md#garmin-sync)

4. Zet `SOLACE_BACKUP_DB=personal` in `/etc/solace-backup.env`. Activeer de timer en controleer de eerste echte back-up. Restic bewaart per reeks de laatste zeven dagen waarvoor een back-up bestaat. De timer draait dagelijks om 04:15 servertijd met maximaal 15 minuten spreiding.

   ```sh
   cd /opt/solace
   install -m 0644 deploy/solace-backup.service deploy/solace-backup.timer /etc/systemd/system/
   systemctl daemon-reload
   systemctl enable --now solace-backup.timer
   systemctl start solace-backup.service
   journalctl -u solace-backup.service -n 40 --no-pager
   ```

## 5. Status, updates en herstel

| Waar | Wat je controleert |
|---|---|
| VPS-dashboard | Factuur, CPU, vrije schijfruimte en herstart |
| Tailscale-beheerpagina | Verbonden apparaten. Verwijder een verloren gsm uit het tailnet |
| VPS-terminal | Containerstatus, logs, beveiligingsupdates en laatste back-up |

```sh
cd /opt/solace
docker compose ps
docker compose logs --tail=80 solace
tailscale status
tailscale serve status
df -h /opt/solace
systemctl list-timers solace-backup.timer
journalctl -u solace-backup.service -n 40 --no-pager
```

Bij uitval controleer je eerst of de VPS draait, dan of Tailscale Serve actief is, dan of `curl -fsS http://127.0.0.1:5174/api/strength` lukt. Herstart de app met `docker compose up -d --wait` en bekijk de logs als de lokale controle faalt. Voor een app-update controleer je eerst de back-up, zet je de gewenste code klaar en draai je `docker compose build --pull && docker compose up -d --wait`.

Voor een echt herstel gebruik je dezelfde herstelstappen als bij de demo, met `--tag solace-personal`, het bestand `solace.sqlite` en `import personal` in een **nieuw** project. Test het herstel op poort 5175 met `SOLACE_DEMO=0`. Houd de bestaande installatie gestopt tijdens de uiteindelijke wissel en bewaar haar volumes.

```sh
cd /opt/solace
systemctl stop solace-backup.timer solace-backup.service
docker compose stop
COMPOSE_PROJECT_NAME=solace-recovered SOLACE_DEMO=0 SOLACE_PORT=5174 docker compose up -d --wait
curl -fsS http://127.0.0.1:5174/api/strength >/dev/null
```

Gebruik bij de wissel de **zelfde projectnaam die je bij de herstelimport koos**. Zet na een geslaagde wissel `COMPOSE_PROJECT_NAME=solace-recovered` in `/opt/solace/.env` en start de back-uptimer weer. Op een vervangende VPS sluit je Tailscale opnieuw aan en configureer je Serve opnieuw met het nieuwe HTTPS-adres. Reken op 10–15 minuten per maand om de factuur, vrije schijfruimte en laatste geslaagde back-up te controleren.
