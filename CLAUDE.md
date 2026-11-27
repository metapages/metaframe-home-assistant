# metaframe-home-assistant

Home Assistant (HA) and a websocket relay. The relay exposes the HA websocket API through the metapage router, so superslides/metaframes can control lights.

## Deployment

- Runs on a Raspberry Pi 5, Debian 13 trixie: `ssh pi1` (Tailscale SSH) or `ssh dion@192.168.4.137` (LAN, normal sshd, key auth). Hostname `raspberrypi`.
- Deployed directory on the Pi: `~/metaframe-home-assistant` (a git clone of `github.com/metapages/metaframe-home-assistant`, tracks `main`).
- Start/stop on the Pi: `just run` / `just down` (docker compose).
- After `git pull` on the Pi, run `docker compose restart websocket-relay`. `index.js` is a single-file bind mount, and git replaces the file, so the container keeps the old file.
- Containers (both `network_mode: host`, `restart: unless-stopped`):
  - `homeassistant`: image `ghcr.io/home-assistant/home-assistant:stable`, config in `./config` (only on the Pi, not in git).
  - `metaframe-home-assistant-websocket-relay-1`: built from `websocket-relay/`. Runs `just dev` → watchexec → `node index.js`.

## Access

- HA web UI, LAN: http://192.168.4.137:8123
- HA web UI, Tailscale: http://100.124.169.62:8123
- Relay public endpoint: `wss://router.metapage.io/home-assistant-835435`

## How the relay works

- `websocket-relay/index.js` connects to `ws://localhost:8123/api/websocket` (HA) and to the router URL (`WSS_RELAY` in `websocket-relay/justfile`).
- It authenticates to HA locally with a long-lived access token.
- A client sends `{"request": {...HA websocket command...}}` to the router URL. The relay sets `id` and forwards the request to HA. HA results go back to the router.
- Anyone with the router URL can send any HA command. This is intended (the URL is the secret).
- Test from a Mac (Node 22+ has a global `WebSocket`):

```js
const ws = new WebSocket("wss://router.metapage.io/home-assistant-835435");
ws.onopen = () => ws.send(JSON.stringify({ request: { type: "get_states" } }));
ws.onmessage = (e) => console.log(String(e.data).slice(0, 300));
```

- Other useful requests: `{"type":"zha/devices"}` (Zigbee devices, `available`, `last_seen`, `lqi`).

## Hardware and integrations

- Zigbee coordinator: ConBee II USB (`/dev/serial/by-id/usb-dresden_elektronik_ingenieurtechnik_GmbH_ConBee_II_DE2449814-if00` → `/dev/ttyACM0`), integration ZHA.
- Lights: `light.sengled_light1`, `light.sengled_light2` (Sengled E11-N1EA, Zigbee).
- Switches: `switch.smartplug01`, `switch.smartplug02` (TP-Link Kasa, integration `tplink`).
- Other integrations: plex, bluetooth, thread, sun, radio_browser, google_translate, shopping_list.

## Diagnosis 2026-11-26

Problem reported: "lights not working, maybe websocket broken".

Findings:

- Both containers run. HA web UI returns HTTP 200.
- Relay works end to end: `get_states` sent to the router URL returns the full state list.
- The websocket does NOT need an upgrade.
- Cause: both Sengled bulbs are `unavailable` in ZHA:
  - sengled-light1: last seen 2026-11-26 06:21 UTC.
  - sengled-light2: last seen 2026-11-24 06:23 UTC (17 min after the Pi rebooted).
  - ConBee coordinator LQI is 17 (low).
- TP-Link smart plugs are on and work.

Next steps (not done yet):

1. Make sure the bulbs have power (wall switch on). Wait 1–2 min for them to rejoin.
2. If the signal is weak: put the ConBee on a USB extension cable, away from the Pi.
3. If still unavailable: factory reset each bulb (power off/on ~10 times), then re-pair in HA: Settings → Devices → Zigbee (ZHA) → Add device.

Other issues found:

- The Pi has no RTC. After boot, log timestamps can show an old date (for example 2025-10-27) until NTP syncs. Do not trust relay log dates near a reboot.

## Update 2026-11-26 (later)

- Bulbs are `available` again (last seen ~21:47 UTC).
- Token fixed: relay reads `HA_TOKEN` from env. docker compose passes it from `~/metaframe-home-assistant/.env` on the Pi (mode 600, not in git).
- New token: long-lived, client name `websocket-relay-2026-11-26`, 10 years. The old leaked token (`ec0da9f2…`) is deleted in HA.
- Changes merged to `main`. The Pi tracks `main`.

## Update 2026-11-27

- HA upgraded 2025.9.1 → 2026.11.3 (`docker compose pull home-assistant && docker compose up -d home-assistant`). Config backup before upgrade: `~/ha-config-backup-2026-11-27.tgz` on the Pi.
- Plex integration removed.
- HA 2026.11 closes the websocket if any non-auth message arrives before `auth_ok`. A router client sends `get_states` often, so the relay now queues requests until `auth_ok` (max 100).

## Update 2026-11-27 (upgrades)

- Relay: Node 26 (`node:26-alpine3.24`), no `ws` dependency (uses Node's global `WebSocket`). Dependabot alerts fixed.
- Pi: `apt full-upgrade` in Debian 12 bookworm (oldstable), then reboot. Kernel 6.12.115, Docker 29.10.1, compose plugin 5.8.1.
- Run long apt commands on the Pi with `nohup` in the background. An SSH timeout can kill apt.

## Update 2026-11-27 (Debian 13 trixie)

- Pi upgraded Debian 12 bookworm → 13 trixie. Kernel 6.18.60, OpenSSH 10.0, Docker 29.10.1, Tailscale 1.104.7.
- Backups before the upgrade, on the Mac in `~/backups/raspberrypi/2026-11-27/` (mode 700, contains secrets):
  - `rootfs.tar.zst`: full `/` and `/boot/firmware`, without `/var/lib/docker`.
  - `ha-stack-stopped.tar.zst`: `~/metaframe-home-assistant` (config, `.env`), taken with containers stopped.
  - `packages.txt`, `apt-boot-config.tar`: package selections, apt sources, `config.txt`, `cmdline.txt`.
- Upgrade scripts ran as `systemd-run` units (`trixie-upgrade`, `trixie-resume`), log in `/var/log/trixie-upgrade.log` on the Pi.
- File conflict during upgrade: Debian `lxpanel` vs Raspberry Pi `lxplug-batt`. Fixed with `dpkg --force-overwrite`.
- Apt sources now trixie. Tailscale source changed to `pkgs.tailscale.com/stable/debian trixie`. makedeb repo disabled (`prebuilt-mpr.list.disabled`); `just` now comes from Debian.
- Firefox was removed by the upgrade (desktop only, not needed). `lxde` metapackage is held back (desktop only).
- The Mac's `~/.ssh/id_ed25519.pub` is in the Pi's `~/.ssh/authorized_keys` for LAN SSH.
