import React, { useState } from 'react';
import { Copy, Check, Users, Play, X, LogOut } from 'lucide-react';
import type { MultiplayerRoomSnapshot, TeamId } from '../game/types';

interface MultiplayerModalProps {
  connected: boolean;
  room: MultiplayerRoomSnapshot | null;
  playerId: string | null;
  error: string;
  onCreateRoom: (name: string) => void;
  onJoinRoom: (code: string, name: string) => void;
  onLeaveRoom: () => void;
  onSetTeam: (team: TeamId) => void;
  onStartMatch: () => void;
  onClose: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  connected,
  room,
  playerId,
  error,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSetTeam,
  onStartMatch,
  onClose,
}) => {
  const [pilotName, setPilotName] = useState('Striker01');
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const isHost = Boolean(room && playerId && room.hostId === playerId);

  const copyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(6, 9, 15, 0.72)' }}
      role="dialog"
      aria-label="Multiplayer Room Lobby"
    >
      <div
        className="w-full max-w-md rounded-lg border border-white/15 overflow-hidden shadow-2xl"
        style={{ backgroundColor: 'rgba(13, 18, 28, 0.98)' }}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-amber-400" />
            <h2 className="font-display text-lg font-bold text-white">Multiplayer Arena</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close multiplayer lobby"
            className="w-8 h-8 rounded border border-white/15 flex items-center justify-center text-slate-300 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="px-3 py-2 rounded border border-rose-500/40 bg-rose-500/15 text-xs text-rose-200">
              {error}
            </div>
          )}

          {!room ? (
            <>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Pilot Callsign</span>
                <input
                  type="text"
                  maxLength={18}
                  value={pilotName}
                  onChange={(e) => setPilotName(e.target.value)}
                  className="w-full px-3 py-2 rounded border border-white/15 bg-black/40 text-sm text-white"
                  placeholder="Enter pilot name"
                />
              </label>

              <button
                type="button"
                onClick={() => onCreateRoom(pilotName.trim() || 'Pilot')}
                className="w-full py-2.5 rounded bg-sky-500 hover:bg-sky-400 text-[#04101a] font-display font-bold text-sm tracking-wide cursor-pointer"
              >
                Create Arena Room
              </button>

              <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="flex-1 px-3 py-2 rounded border border-white/15 bg-black/40 font-mono-num text-sm tracking-widest uppercase text-white"
                  placeholder="ROOM CODE"
                />
                <button
                  type="button"
                  disabled={joinCode.trim().length < 4}
                  onClick={() => onJoinRoom(joinCode.trim(), pilotName.trim() || 'Pilot')}
                  className="px-4 py-2 rounded border border-white/20 bg-white/10 hover:bg-white/15 disabled:opacity-40 text-sm font-semibold text-white cursor-pointer"
                >
                  Join
                </button>
              </div>
              <div className="text-[11px] text-slate-400">
                Real-time WebSocket rooms support up to 10 pilots (5v5 FIDA Class 40 / 3v3 Class 20) with synced wind and live scoring.
                {connected ? ' Server connected.' : ''}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between p-3 rounded border border-white/10 bg-black/30">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase tracking-wider">Room Code</div>
                  <div className="font-mono-num text-2xl font-bold tracking-[0.2em] text-white">
                    {room.code}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={copyCode}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-slate-200 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="text-xs text-slate-300 flex items-center justify-between">
                <span>
                  FIDA Class {room.droneClass ?? '40'}
                  {room.bestOfThree !== false ? ' · Bo3' : ''} · {room.wind.speedMs.toFixed(1)} m/s Wind
                </span>
                <span className="font-mono-num">{room.players.length}/10 Pilots</span>
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto aero-scroll">
                {room.players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between px-3 py-2 rounded border border-white/10 bg-white/[0.03]"
                  >
                    <div className="flex items-center gap-2 text-xs text-white font-medium">
                      <span>{p.name}</span>
                      {p.isHost && <span className="text-[10px] text-amber-400 font-semibold">HOST</span>}
                      {p.id === playerId && <span className="text-[10px] text-slate-400">(you)</span>}
                    </div>
                    <span
                      className={`text-[11px] font-semibold uppercase ${
                        p.team === 'blue' ? 'text-sky-400' : 'text-amber-400'
                      }`}
                    >
                      {p.team}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onSetTeam('blue')}
                  className="py-2 rounded border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-semibold text-sky-300 cursor-pointer"
                >
                  Join Blue Team
                </button>
                <button
                  type="button"
                  onClick={() => onSetTeam('amber')}
                  className="py-2 rounded border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 text-xs font-semibold text-amber-300 cursor-pointer"
                >
                  Join Amber Team
                </button>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded border border-white/15 text-xs font-semibold text-slate-300 hover:bg-white/10 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Leave</span>
                </button>
                {isHost ? (
                  <button
                    type="button"
                    onClick={onStartMatch}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded bg-sky-500 hover:bg-sky-400 text-[#04101a] font-display font-bold text-sm cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Launch Match</span>
                  </button>
                ) : (
                  <div className="flex-1 text-center text-xs text-slate-400">
                    Waiting for host to launch match
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
