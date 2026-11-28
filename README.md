# Home Assistant for superslides.io

Control your home with body motion. This repo connects [Home Assistant](https://www.home-assistant.io/) (HA) to [superslides.io](https://superslides.io), so a gesture in a slide can turn on lights, switches and other HA devices.

```
superslides.io slide (body motion)
        │  {"request": {...HA command...}}
        ▼
wss://router.metapage.io/<your-channel>     public websocket router
        ▲
        │  outbound websocket (no open ports needed)
websocket-relay  ── ws://localhost:8123 ──▶  Home Assistant  ──▶  lights, plugs, Zigbee
└──────────────── docker compose on one host (for example a Raspberry Pi) ─────────────┘
```

- `homeassistant`: the official HA container. Its config is in `./config` (not in git).
- `websocket-relay`: a small Node script (`websocket-relay/index.js`). It logs in to HA with a long-lived token, and connects HA to your router channel.
- The relay connects out to the router. You do not need port forwarding or a public IP.

## Security

Anyone who knows your `WSS_RELAY` URL can send any command to your HA. The URL is the secret. Use a long random channel name, and do not publish it.

## Install

Requirements: a Linux host that runs all the time (a Raspberry Pi 4/5 is good), Docker with the compose plugin, `git` and [`just`](https://github.com/casey/just).

1. Get the code:

   ```sh
   git clone https://github.com/metapages/metaframe-home-assistant.git
   cd metaframe-home-assistant
   cp .env.example .env
   ```

2. Start HA only, and do the HA onboarding:

   ```sh
   docker compose up -d home-assistant
   ```

   Open `http://<host-ip>:8123`, create the owner user, and add your devices (for example the ZHA integration for a Zigbee USB stick, or TP-Link Kasa).

3. Make a token: in the HA web UI, go to your profile → Security → Long-lived access tokens → Create token. Put it in `.env` as `HA_TOKEN=...`.

4. Make your channel URL and put it in `.env` as `WSS_RELAY=...`:

   ```sh
   echo "wss://router.metapage.io/home-assistant-$(openssl rand -hex 12)"
   ```

5. Start everything:

   ```sh
   just run
   ```

   Both containers use `restart: unless-stopped`, so they start again after a reboot. Stop with `just down`.

6. Test from any computer with Node 22+ (it has a global `WebSocket`):

   ```js
   const ws = new WebSocket(process.env.WSS_RELAY);
   ws.onopen = () => ws.send(JSON.stringify({ request: { type: "get_states" } }));
   ws.onmessage = (e) => console.log(String(e.data).slice(0, 300));
   ```

   You get a `result` message with the state of all HA entities.

## Message format

Send `{"request": <HA websocket command>}` to `WSS_RELAY`. The relay sets `id` and sends the command to HA. All HA messages (results and events) go back to the channel. See the [HA websocket API](https://developers.home-assistant.io/docs/api/websocket).

Examples:

```json
{"request": {"type": "get_states"}}
{"request": {"type": "call_service", "domain": "light", "service": "toggle", "target": {"entity_id": "light.living_room"}}}
{"request": {"type": "call_service", "domain": "light", "service": "turn_on", "target": {"entity_id": "light.living_room"}, "service_data": {"brightness_pct": 40}}}
{"request": {"type": "call_service", "domain": "switch", "service": "turn_off", "target": {"entity_id": "switch.smartplug01"}}}
```

## Use it from superslides.io

In a slide, open a websocket to your `WSS_RELAY` URL. When a gesture or motion event occurs, send a `call_service` request (see above). Use `get_states` to find your `entity_id` values.

## Configuration

| Variable              | Where  | Required | Description                                       |
| --------------------- | ------ | -------- | ------------------------------------------------- |
| `HA_TOKEN`            | `.env` | yes      | HA long-lived access token. The relay stops if it is not set. |
| `WSS_RELAY`           | `.env` | yes      | Your router channel URL. The relay stops if it is not set.    |
| `PORT_HOME_ASSISTANT` | `.env` | no       | HA port. Default `8123`.                          |

`.env` and `config/` are in `.gitignore`. Do not commit them.

## Operations

- Logs: `docker logs -f metaframe-home-assistant-websocket-relay-1` and `docker logs -f homeassistant`.
- Upgrade HA: `docker compose pull home-assistant && docker compose up -d home-assistant`. Back up `./config` first.
- After `git pull`, run `docker compose restart websocket-relay`. `index.js` is a single-file bind mount, and git replaces the file, so the container keeps the old file until a restart.
- After a change to `websocket-relay/Dockerfile` or `package.json`, run `docker compose up -d --build websocket-relay`.

## Troubleshooting

| Problem                                         | Cause and fix |
| ----------------------------------------------- | ------------- |
| No reply on `WSS_RELAY`                         | Look at the relay log. You must see `auth_ok` and `OPEN wss://...`. |
| Relay log shows `auth_invalid`                  | `HA_TOKEN` is wrong or deleted. Make a new token. |
| Relay log repeats `auth_required` then `close`  | HA closes the connection if a request arrives before login. The relay queues requests until `auth_ok`. Use the current `index.js`. |
| Request works, but a device does nothing        | The device is `unavailable` in HA. Check its power. For Zigbee, check `{"request": {"type": "zha/devices"}}` (`available`, `last_seen`, `lqi`). Put the USB stick on an extension cable, away from the host. |

## For AI agents

- Deploy steps are in [Install](#install). The only manual step is the HA onboarding and token creation in the web UI (steps 2–3).
- Do not print or commit `HA_TOKEN` or the `WSS_RELAY` URL.
- `CLAUDE.md` describes one specific deployment (the maintainer's Raspberry Pi). Do not use its hosts, IPs or channel for a new install.
