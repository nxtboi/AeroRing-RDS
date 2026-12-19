import type {
  DroneLoadout,
  FidaClass,
  MatchMode,
  MultiplayerRoomSnapshot,
  PlayerNetState,
  TeamId,
  WindConfig,
} from './types';

export interface MultiplayerCallbacks {
  onWelcome?: (playerId: string) => void;
  onRoomJoined?: (room: MultiplayerRoomSnapshot) => void;
  onRoomUpdated?: (room: MultiplayerRoomSnapshot) => void;
  onRoomStarted?: (room: MultiplayerRoomSnapshot) => void;
  onRoomLeft?: () => void;
  onRoomError?: (message: string) => void;
  onClock?: (timeRemainingSec: number, blueScore: number, amberScore: number) => void;
  onRemotePlayer?: (payload: {
    id: string;
    team: TeamId;
    name: string;
    loadout: DroneLoadout;
    state: PlayerNetState;
  }) => void;
  onBallState?: (ball: { p: [number, number, number]; v: [number, number, number] }) => void;
  onGoal?: (payload: { team: TeamId; scorer: string; blueScore: number; amberScore: number }) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: MultiplayerCallbacks = {};
  public playerId: string | null = null;
  public room: MultiplayerRoomSnapshot | null = null;
  public connected = false;
  private intentionalClose = false;

  setCallbacks(cb: MultiplayerCallbacks): void {
    this.callbacks = cb;
  }

  connect(): Promise<void> {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return Promise.resolve();
    }
    this.intentionalClose = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    return new Promise((resolve) => {
      try {
        const ws = new WebSocket(url);
        this.ws = ws;

        ws.onopen = () => {
          this.connected = true;
          this.callbacks.onConnectionChange?.(true);
          resolve();
        };

        ws.onmessage = (event) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          } catch {
            return;
          }
          this.handleMessage(msg);
        };

        ws.onclose = () => {
          this.connected = false;
          this.ws = null;
          this.callbacks.onConnectionChange?.(false);
          if (!this.intentionalClose && this.room) {
            window.setTimeout(() => {
              this.connect().catch(() => {});
            }, 2200);
          }
          resolve();
        };

        ws.onerror = () => {
          this.connected = false;
          this.callbacks.onConnectionChange?.(false);
          resolve();
        };
      } catch {
        resolve();
      }
    });
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = String(msg.type || '');
    switch (type) {
      case 'welcome':
        this.playerId = String(msg.playerId || '');
        this.callbacks.onWelcome?.(this.playerId);
        break;
      case 'room:joined':
        this.playerId = String(msg.playerId || this.playerId || '');
        this.room = msg.room as MultiplayerRoomSnapshot;
        this.callbacks.onRoomJoined?.(this.room);
        break;
      case 'room:updated':
        this.room = msg.room as MultiplayerRoomSnapshot;
        this.callbacks.onRoomUpdated?.(this.room);
        break;
      case 'room:started':
        this.room = msg.room as MultiplayerRoomSnapshot;
        this.callbacks.onRoomStarted?.(this.room);
        break;
      case 'room:left':
        this.room = null;
        this.callbacks.onRoomLeft?.();
        break;
      case 'room:error':
        this.callbacks.onRoomError?.(String(msg.message || 'Multiplayer error'));
        break;
      case 'room:clock':
        if (this.room) {
          this.room.timeRemainingSec = Number(msg.timeRemainingSec ?? this.room.timeRemainingSec);
          this.room.blueScore = Number(msg.blueScore ?? this.room.blueScore);
          this.room.amberScore = Number(msg.amberScore ?? this.room.amberScore);
        }
        this.callbacks.onClock?.(
          Number(msg.timeRemainingSec ?? 0),
          Number(msg.blueScore ?? 0),
          Number(msg.amberScore ?? 0),
        );
        break;
      case 'player:state':
        this.callbacks.onRemotePlayer?.({
          id: String(msg.id),
          team: (msg.team === 'amber' ? 'amber' : 'blue') as TeamId,
          name: String(msg.name || 'Pilot'),
          loadout: msg.loadout as DroneLoadout,
          state: { ...(msg.state as Omit<PlayerNetState, 'id'>), id: String(msg.id) },
        });
        break;
      case 'ball:state':
        this.callbacks.onBallState?.(
          msg.ball as { p: [number, number, number]; v: [number, number, number] },
        );
        break;
      case 'match:goal':
        this.callbacks.onGoal?.({
          team: (msg.team === 'amber' ? 'amber' : 'blue') as TeamId,
          scorer: String(msg.scorer || 'Pilot'),
          blueScore: Number(msg.blueScore ?? 0),
          amberScore: Number(msg.amberScore ?? 0),
        });
        break;
    }
  }

  private send(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  async createRoom(params: {
    name: string;
    loadout: DroneLoadout;
    wind: WindConfig;
    mode: MatchMode;
    droneClass: FidaClass;
    bestOfThree: boolean;
    durationSec: number;
  }): Promise<void> {
    await this.connect();
    this.send({ type: 'room:create', ...params });
  }

  async joinRoom(code: string, name: string, loadout: DroneLoadout): Promise<void> {
    await this.connect();
    this.send({ type: 'room:join', code: code.toUpperCase(), name, loadout });
  }

  leaveRoom(): void {
    this.send({ type: 'room:leave' });
    this.room = null;
  }

  setTeam(team: TeamId): void {
    this.send({ type: 'room:team', team });
  }

  updateWind(wind: WindConfig): void {
    this.send({ type: 'room:wind', wind });
  }

  startMatch(): void {
    this.send({ type: 'room:start' });
  }

  sendPlayerState(state: Omit<PlayerNetState, 'id'>): void {
    this.send({ type: 'player:state', state });
  }

  sendBallState(p: [number, number, number], v: [number, number, number]): void {
    this.send({ type: 'ball:state', ball: { p, v } });
  }

  sendGoal(team: TeamId, scorer: string): void {
    this.send({ type: 'match:goal', team, scorer });
  }

  isHost(): boolean {
    return Boolean(this.room && this.playerId && this.room.hostId === this.playerId);
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.ws?.close();
    this.ws = null;
    this.connected = false;
  }
}
