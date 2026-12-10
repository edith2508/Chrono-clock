import express from 'express';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {WebSocketServer, WebSocket} from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

interface PeerClient {
  ws: WebSocket;
  clientId: string;
  roomId: string;
  role: 'camera' | 'controller';
}

interface RoomState {
  camera: PeerClient | null;
  controllers: Map<string, PeerClient>;
}

const rooms = new Map<string, RoomState>();

function getOrCreateRoom(roomId: string): RoomState {
  let room = rooms.get(roomId);
  if (!room) {
    room = {camera: null, controllers: new Map()};
    rooms.set(roomId, room);
  }
  return room;
}

function safeSend(ws: WebSocket | null | undefined, payload: unknown): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function isDisallowedWebhookHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '[::1]'
  ) {
    return true;
  }
  const ipv4 = lower.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4) {
    const [, aStr, bStr] = ipv4;
    const a = Number(aStr);
    const b = Number(bStr);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

async function startServer() {
  const app = express();
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json());

  const turnUrlEnv = (process.env.TURN_URLS || process.env.TURN_URL || '').trim();
  const turnConfigured = Boolean(turnUrlEnv);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      rooms: rooms.size,
      activeSockets: wss.clients.size,
      turnConfigured,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get('/api/ice-config', (_req, res) => {
    const iceServers: Array<{urls: string | string[]; username?: string; credential?: string}> = [
      {urls: 'stun:stun.l.google.com:19302'},
      {urls: 'stun:stun1.l.google.com:19302'},
      {urls: 'stun:stun2.l.google.com:19302'},
    ];
    if (turnUrlEnv) {
      const urls = turnUrlEnv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (urls.length > 0) {
        iceServers.push({
          urls: urls.length === 1 ? urls[0] : urls,
          username: process.env.TURN_USERNAME?.trim() || undefined,
          credential: process.env.TURN_CREDENTIAL?.trim() || undefined,
        });
      }
    }
    res.json({ok: true, iceServers, turnConfigured});
  });

  app.post('/api/webhook', async (req, res) => {
    const {webhookUrl, event, title, message, roomId, batteryLevel, score, timestamp} =
      req.body || {};
    if (typeof webhookUrl !== 'string' || !webhookUrl.trim()) {
      res.status(400).json({ok: false, error: 'Missing webhookUrl'});
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(webhookUrl.trim());
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        res.status(400).json({ok: false, error: 'Only http/https webhooks are allowed'});
        return;
      }
      if (isDisallowedWebhookHost(parsed.hostname)) {
        res.status(400).json({ok: false, error: 'Private or loopback webhook hosts are blocked'});
        return;
      }
    } catch {
      res.status(400).json({ok: false, error: 'Invalid webhook URL'});
      return;
    }

    const formatted = `[${title || 'Security Alert'}] ${message || event || 'Event triggered'}`;
    const body = {
      content: formatted,
      text: formatted,
      title: title || 'Security Alert',
      message: message || '',
      event: event || 'alert',
      roomId: roomId || undefined,
      batteryLevel: batteryLevel ?? undefined,
      score: score ?? undefined,
      timestamp: timestamp || Date.now(),
    };

    try {
      const upstream = await fetch(parsed.toString(), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000),
      });
      res.json({ok: upstream.ok, status: upstream.status});
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Webhook request failed',
      });
    }
  });

  const server = http.createServer(app);

  // Zero-knowledge WebSocket signaling relay (blindly forwards opaque E2EE envelopes & peer presence)
  const wss = new WebSocketServer({server, path: '/ws', perMessageDeflate: false});

  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((client) => {
      const ext = client as WebSocket & {isAlive?: boolean};
      if (ext.isAlive === false) {
        ext.terminate();
        return;
      }
      ext.isAlive = false;
      try {
        ext.ping();
      } catch {}
    });
  }, 20000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  let clientCounter = 0;

  wss.on('connection', (ws: WebSocket) => {
    const extWs = ws as WebSocket & {isAlive?: boolean};
    extWs.isAlive = true;
    ws.on('pong', () => {
      extWs.isAlive = true;
    });

    const assignedId = `c_${++clientCounter}_${Math.random().toString(36).slice(2, 7)}`;
    let clientInfo: PeerClient | null = null;

    ws.on('message', (raw) => {
      extWs.isAlive = true;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        safeSend(ws, {type: 'pong', ts: Date.now()});
        return;
      }

      if (msg.type === 'join' && typeof msg.roomId === 'string') {
        const roomId = msg.roomId.trim();
        const role = msg.role === 'camera' ? 'camera' : 'controller';
        if (!roomId) return;

        // Clean up previous room membership if re-joining
        if (clientInfo) {
          const prevRoom = rooms.get(clientInfo.roomId);
          if (prevRoom) {
            if (clientInfo.role === 'camera' && prevRoom.camera?.ws === ws) {
              prevRoom.camera = null;
            } else {
              prevRoom.controllers.delete(clientInfo.clientId);
            }
          }
        }

        clientInfo = {ws, clientId: assignedId, roomId, role};
        const room = getOrCreateRoom(roomId);

        safeSend(ws, {type: 'joined', clientId: assignedId, roomId, role});

        if (role === 'camera') {
          if (room.camera && room.camera.ws !== ws) {
            safeSend(room.camera.ws, {type: 'replaced'});
          }
          room.camera = clientInfo;
          for (const ctrl of room.controllers.values()) {
            safeSend(ctrl.ws, {type: 'peer-joined', role: 'camera', clientId: assignedId});
            safeSend(ws, {type: 'peer-joined', role: 'controller', clientId: ctrl.clientId});
          }
        } else {
          room.controllers.set(assignedId, clientInfo);
          if (room.camera) {
            safeSend(room.camera.ws, {
              type: 'peer-joined',
              role: 'controller',
              clientId: assignedId,
            });
            safeSend(ws, {
              type: 'peer-joined',
              role: 'camera',
              clientId: room.camera.clientId,
            });
          }
        }
        return;
      }

      if (!clientInfo) return;
      const room = rooms.get(clientInfo.roomId);
      if (!room) return;

      const enriched = {...msg, fromClientId: clientInfo.clientId};
      const targetClientId =
        typeof msg.targetClientId === 'string' ? msg.targetClientId : undefined;

      if (clientInfo.role === 'camera') {
        if (targetClientId) {
          const target = room.controllers.get(targetClientId);
          safeSend(target?.ws, enriched);
        } else {
          for (const ctrl of room.controllers.values()) {
            safeSend(ctrl.ws, enriched);
          }
        }
      } else {
        safeSend(room.camera?.ws, enriched);
      }
    });

    ws.on('close', () => {
      if (!clientInfo) return;
      const room = rooms.get(clientInfo.roomId);
      if (!room) return;

      if (clientInfo.role === 'camera') {
        if (room.camera?.ws === ws) {
          room.camera = null;
          for (const ctrl of room.controllers.values()) {
            safeSend(ctrl.ws, {
              type: 'peer-left',
              role: 'camera',
              clientId: clientInfo.clientId,
            });
          }
        }
      } else {
        room.controllers.delete(clientInfo.clientId);
        if (room.camera) {
          safeSend(room.camera.ws, {
            type: 'peer-left',
            role: 'controller',
            clientId: clientInfo.clientId,
          });
        }
      }

      if (!room.camera && room.controllers.size === 0) {
        rooms.delete(clientInfo.roomId);
      }
    });
  });

  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest') ||
            filePath.endsWith('manifest.json')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
