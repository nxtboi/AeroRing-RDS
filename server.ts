import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type TeamId = 'blue' | 'amber';
type MatchMode = 'ball' | 'striker';
type FidaClass = '40' | '20';

interface WindConfig {
  speedMs: number;
  directionDeg: number;
  gustEnabled: boolean;
  gustIntensity: number;
}

interface DroneLoadout {
  frameId: string;
  motorId: string;
  propId: string;
  batteryId: string;
  liveryId: string;
}

interface RoomPlayer {
  id: string;
  name: string;
  team: TeamId;
  ready: boolean;
  isHost: boolean;
  loadout: DroneLoadout;
  socket: WebSocket;
  state: {
    p: [number, number, number];
    v: [number, number, number];
    e: [number, number, number];
    t: number;
    b: boolean;
  };
}

interface Room {
  code: string;
  hostId: string;
  started: boolean;
  wind: WindConfig;
  mode: MatchMode;
  droneClass: FidaClass;
  bestOfThree: boolean;
  durationSec: number;
  blueScore: number;
  amberScore: number;
  timeRemainingSec: number;
  players: Map<string, RoomPlayer>;
  ballState: {
    p: [number, number, number];
    v: [number, number, number];
  };
  createdAt: number;
  lastTick: number;
}

const DEFAULT_LOADOUT: DroneLoadout = {
  frameId: 'geo-carbon',
  motorId: '2306-2150',
  propId: 'tri-5143',
  batteryId: '6s-1300',
  liveryId: 'cobalt-pulse',
};

const rooms = new Map<string, Room>();

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? makeRoomCode() : code;
}

function makePlayerId(): string {
  return 'p_' + Math.random().toString(36).slice(2, 10);
}

function sanitizeWind(raw: unknown): WindConfig {
  const w = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    speedMs: Math.min(25, Math.max(0, Number(w.speedMs ?? 2.5) || 0)),
    directionDeg: ((Number(w.directionDeg ?? 65) || 0) % 360 + 360) % 360,
    gustEnabled: Boolean(w.gustEnabled ?? true),
    gustIntensity: Math.min(1, Math.max(0, Number(w.gustIntensity ?? 0.35) || 0)),
  };
}

function sanitizeLoadout(raw: unknown): DroneLoadout {
  const l = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    frameId: typeof l.frameId === 'string' ? l.frameId.slice(0, 32) : DEFAULT_LOADOUT.frameId,
    motorId: typeof l.motorId === 'string' ? l.motorId.slice(0, 32) : DEFAULT_LOADOUT.motorId,
    propId: typeof l.propId === 'string' ? l.propId.slice(0, 32) : DEFAULT_LOADOUT.propId,
    batteryId: typeof l.batteryId === 'string' ? l.batteryId.slice(0, 32) : DEFAULT_LOADOUT.batteryId,
    liveryId: typeof l.liveryId === 'string' ? l.liveryId.slice(0, 32) : DEFAULT_LOADOUT.liveryId,
  };
}

function roomSnapshot(room: Room) {
  return {
    code: room.code,
    hostId: room.hostId,
    started: room.started,
    wind: room.wind,
    mode: room.mode,
    droneClass: room.droneClass,
    bestOfThree: room.bestOfThree,
    durationSec: room.durationSec,
    blueScore: room.blueScore,
    amberScore: room.amberScore,
    timeRemainingSec: room.timeRemainingSec,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      ready: p.ready,
      isHost: p.id === room.hostId,
      loadout: p.loadout,
    })),
  };
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: Room, payload: unknown, excludeId?: string): void {
  const serialized = JSON.stringify(payload);
  for (const player of room.players.values()) {
    if (excludeId && player.id === excludeId) continue;
    if (player.socket.readyState === WebSocket.OPEN) {
      player.socket.send(serialized);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const publicRooms = Array.from(rooms.values())
      .filter((r) => r.players.size > 0 && r.players.size < 10)
      .slice(0, 12)
      .map((r) => ({
        code: r.code,
        playerCount: r.players.size,
        mode: r.mode,
        droneClass: r.droneClass,
        windSpeedMs: r.wind.speedMs,
        started: r.started,
      }));
    res.json({ rooms: publicRooms });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  // Server-authoritative match timer tick (1 Hz)
  setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (room.players.size === 0 && now - room.createdAt > 120_000) {
        rooms.delete(code);
        continue;
      }
      if (room.started && room.timeRemainingSec > 0) {
        room.timeRemainingSec = Math.max(0, room.timeRemainingSec - 1);
        broadcastRoom(room, {
          type: 'room:clock',
          timeRemainingSec: room.timeRemainingSec,
          blueScore: room.blueScore,
          amberScore: room.amberScore,
        });
      }
      room.lastTick = now;
    }
  }, 1000);

  wss.on('connection', (ws) => {
    let playerId = makePlayerId();
    let activeRoom: Room | null = null;

    sendJson(ws, { type: 'welcome', playerId });

    const leaveCurrentRoom = () => {
      if (!activeRoom) return;
      const room = activeRoom;
      activeRoom = null;
      room.players.delete(playerId);
      if (room.players.size === 0) {
        rooms.delete(room.code);
        return;
      }
      if (room.hostId === playerId) {
        const nextHost = room.players.values().next().value;
        if (nextHost) {
          room.hostId = nextHost.id;
          nextHost.isHost = true;
        }
      }
      broadcastRoom(room, { type: 'room:updated', room: roomSnapshot(room) });
    };

    ws.on('message', (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(data)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'room:create') {
        leaveCurrentRoom();
        const code = makeRoomCode();
        const wind = sanitizeWind(msg.wind);
        const mode: MatchMode = 'striker';
        const droneClass: FidaClass = msg.droneClass === '20' ? '20' : '40';
        const bestOfThree = msg.bestOfThree !== false;
        const durationSec = Math.min(600, Math.max(60, Number(msg.durationSec ?? 180) || 180));
        const name = typeof msg.name === 'string' && msg.name.trim() ? msg.name.trim().slice(0, 18) : 'Pilot';
        const loadout = sanitizeLoadout(msg.loadout);

        const room: Room = {
          code,
          hostId: playerId,
          started: false,
          wind,
          mode,
          droneClass,
          bestOfThree,
          durationSec,
          blueScore: 0,
          amberScore: 0,
          timeRemainingSec: durationSec,
          players: new Map(),
          ballState: { p: [0, 3.1, 0], v: [0, 0, 0] },
          createdAt: Date.now(),
          lastTick: Date.now(),
        };

        room.players.set(playerId, {
          id: playerId,
          name,
          team: 'blue',
          ready: true,
          isHost: true,
          loadout,
          socket: ws,
          state: { p: [0, 2.8, -9], v: [0, 0, 0], e: [0, Math.PI, 0], t: 0.35, b: false },
        });
        rooms.set(code, room);
        activeRoom = room;
        sendJson(ws, { type: 'room:joined', playerId, room: roomSnapshot(room) });
        return;
      }

      if (type === 'room:join') {
        const code = String(msg.code ?? '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: `Room "${code}" not found.` });
          return;
        }
        if (room.players.size >= 10) {
          sendJson(ws, { type: 'room:error', message: `Room "${code}" is full (10/10).` });
          return;
        }
        leaveCurrentRoom();

        const name = typeof msg.name === 'string' && msg.name.trim() ? msg.name.trim().slice(0, 18) : 'Pilot';
        const loadout = sanitizeLoadout(msg.loadout);
        let blueCount = 0;
        let amberCount = 0;
        for (const p of room.players.values()) {
          if (p.team === 'blue') blueCount++;
          else amberCount++;
        }
        const team: TeamId = blueCount <= amberCount ? 'blue' : 'amber';

        room.players.set(playerId, {
          id: playerId,
          name,
          team,
          ready: true,
          isHost: false,
          loadout,
          socket: ws,
          state: { p: [0, 2.8, team === 'blue' ? -9 : 9], v: [0, 0, 0], e: [0, team === 'blue' ? Math.PI : 0, 0], t: 0.35, b: false },
        });
        activeRoom = room;
        sendJson(ws, { type: 'room:joined', playerId, room: roomSnapshot(room) });
        broadcastRoom(room, { type: 'room:updated', room: roomSnapshot(room) }, playerId);
        return;
      }

      if (type === 'room:leave') {
        leaveCurrentRoom();
        sendJson(ws, { type: 'room:left' });
        return;
      }

      if (!activeRoom) return;
      const room = activeRoom;
      const self = room.players.get(playerId);
      if (!self) return;

      if (type === 'room:team') {
        const nextTeam: TeamId = msg.team === 'amber' ? 'amber' : 'blue';
        self.team = nextTeam;
        broadcastRoom(room, { type: 'room:updated', room: roomSnapshot(room) });
        return;
      }

      if (type === 'room:wind' && room.hostId === playerId) {
        room.wind = sanitizeWind(msg.wind);
        broadcastRoom(room, { type: 'room:updated', room: roomSnapshot(room) });
        return;
      }

      if (type === 'room:start' && room.hostId === playerId) {
        room.started = true;
        room.blueScore = 0;
        room.amberScore = 0;
        room.timeRemainingSec = room.durationSec;
        broadcastRoom(room, { type: 'room:started', room: roomSnapshot(room) });
        return;
      }

      if (type === 'player:state') {
        const st = msg.state as Record<string, unknown> | undefined;
        if (!st || !Array.isArray(st.p) || !Array.isArray(st.v) || !Array.isArray(st.e)) return;
        self.state = {
          p: [Number(st.p[0]) || 0, Number(st.p[1]) || 0, Number(st.p[2]) || 0],
          v: [Number(st.v[0]) || 0, Number(st.v[1]) || 0, Number(st.v[2]) || 0],
          e: [Number(st.e[0]) || 0, Number(st.e[1]) || 0, Number(st.e[2]) || 0],
          t: Math.min(1, Math.max(0, Number(st.t) || 0)),
          b: Boolean(st.b),
        };
        broadcastRoom(
          room,
          {
            type: 'player:state',
            id: playerId,
            team: self.team,
            name: self.name,
            loadout: self.loadout,
            state: self.state,
          },
          playerId,
        );
        return;
      }

      if (type === 'ball:state' && room.hostId === playerId) {
        const ball = msg.ball as Record<string, unknown> | undefined;
        if (!ball || !Array.isArray(ball.p) || !Array.isArray(ball.v)) return;
        room.ballState = {
          p: [Number(ball.p[0]) || 0, Number(ball.p[1]) || 0, Number(ball.p[2]) || 0],
          v: [Number(ball.v[0]) || 0, Number(ball.v[1]) || 0, Number(ball.v[2]) || 0],
        };
        broadcastRoom(room, { type: 'ball:state', ball: room.ballState }, playerId);
        return;
      }

      if (type === 'match:goal' && room.hostId === playerId) {
        const team: TeamId = msg.team === 'amber' ? 'amber' : 'blue';
        if (team === 'blue') room.blueScore += 1;
        else room.amberScore += 1;
        broadcastRoom(room, {
          type: 'match:goal',
          team,
          scorer: String(msg.scorer ?? 'Pilot').slice(0, 20),
          blueScore: room.blueScore,
          amberScore: room.amberScore,
        });
      }
    });

    ws.on('close', leaveCurrentRoom);
    ws.on('error', leaveCurrentRoom);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`AeroRing 4K server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
