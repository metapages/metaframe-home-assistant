import ReconnectingWebSocket from 'reconnecting-websocket';
import WS from 'ws';

const options = {
    WebSocket: WS, // custom WebSocket constructor
    connectionTimeout: 1000,
    // maxRetries: 10,
};

const WSS_HA = process.env.WSS_HA;
const WSS_RELAY = process.env.WSS_RELAY;
const HA_TOKEN = process.env.HA_TOKEN;
if (!HA_TOKEN) {
    console.error("HA_TOKEN is not set");
    process.exit(1);
}

console.log(`WEBSOCKET RELAY: ${WSS_HA} <=> ${WSS_RELAY}`);

const ws_ha = new ReconnectingWebSocket(WSS_HA, [], options);
const ws_relay = new ReconnectingWebSocket(WSS_RELAY, [], options);

let requestId = 1;
// HA closes the connection on any non-auth message before auth_ok, so queue requests until then
let haAuthenticated = false;
const pendingRequests = [];

ws_ha.addEventListener('open', () => {
    console.log(`🟢 OPEN ${WSS_HA}`)
});
ws_relay.addEventListener('open', () => {
    console.log(`🟢 OPEN ${WSS_RELAY}`)
});

ws_ha.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    switch (message.type) {
        case "auth_required":
            console.log(`👉 message ${WSS_HA} ${data}`);
            // Authenticate here, keep it local, we'll expose the raw API to an obfuscated URL
            // HA closes the connection if auth is sent before auth_required
            ws_ha.send(JSON.stringify({ "type": "auth", "access_token": HA_TOKEN }));
            break;
        case "auth_ok":
            console.log(`👉 message ${WSS_HA} ${data}`);
            haAuthenticated = true;
            ws_ha.send(JSON.stringify({ "id": ++requestId, "type": "get_services" }));
            pendingRequests.splice(0).forEach(sendToHa);
            break;
        default:
            ws_relay.send(data);
            break;
    }
});
ws_relay.addEventListener('message', ({ data }) => {
    console.log(`👉 message ${WSS_RELAY} ${data}`)
    const message = JSON.parse(data);
    if (message.request) {
        if (haAuthenticated) {
            sendToHa(message.request);
        } else {
            pendingRequests.push(message.request);
            if (pendingRequests.length > 100) pendingRequests.shift();
        }
    }
});

const sendToHa = (request) => {
    if (typeof request === "string") request = JSON.parse(request);
    request.id = ++requestId;
    ws_ha.send(JSON.stringify(request));
};

ws_ha.addEventListener('error', (e) => {
    console.log(`❗ error ${WSS_HA} ${JSON.stringify(e.message)}`)
});
ws_relay.addEventListener('error', (e) => {
    console.log(`❗ error ${WSS_RELAY} ${JSON.stringify(e.message)}`)
});

ws_ha.addEventListener('close', () => {
    console.log(`🟥 close ${WSS_HA}`)
    haAuthenticated = false;
});
ws_relay.addEventListener('close', () => {
    console.log(`🟥 close ${WSS_RELAY}`)
});
