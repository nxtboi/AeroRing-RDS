import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { MultiplayerModal } from './components/MultiplayerModal';
import { PauseModal } from './components/PauseModal';
import { ResultsModal } from './components/ResultsModal';
import { TitleScreen } from './components/TitleScreen';
import { WorkshopModal } from './components/WorkshopModal';
import type { WorkshopTab } from './components/WorkshopModal';
import { DroneSoccerEngine } from './game/engine';
import { MultiplayerClient } from './game/multiplayer';
import { loadProfile, saveProfile } from './game/storage';
import type {
  ControlConfig,
  DroneLoadout,
  GameScreenState,
  MatchSettings,
  MatchStats,
  MultiplayerRoomSnapshot,
  PIDRatesConfig,
  PracticeDrill,
  TeamId,
  TelemetrySnapshot,
  TransmitterLiveState,
} from './game/types';

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  screen: 'title',
  blueScore: 0,
  amberScore: 0,
  blueSets: 0,
  amberSets: 0,
  setNumber: 1,
  bestOfThree: true,
  timeRemainingSec: 180,
  speedKmh: 0,
  altitudeM: 2.9,
  throttlePct: 35,
  batteryPct: 100,
  boostPct: 100,
  windSpeedMs: 2.5,
  windGustMs: 2.5,
  windDirDeg: 65,
  headingDeg: 0,
  pitchDeg: 0,
  rollDeg: 0,
  flightMode: 'angle',
  cameraMode: 'chase',
  matchMode: 'striker',
  droneClass: '40',
  strikerNeedsReset: false,
  goalDistM: 0,
  armed: true,
  transmitterConnected: false,
  transmitterName: '',
  stickLeft: { x: 0, y: 0 },
  stickRight: { x: 0, y: 0 },
  goalBanner: null,
  countdownSec: 0,
  muted: false,
  multiplayerConnected: false,
  multiplayerRoom: null,
  multiplayerCount: 0,
  isPractice: false,
  practiceDrill: 'solo',
  practiceGoals: 0,
  practiceElapsedSec: 0,
  practiceLastSplitSec: null,
  practiceBestSplitSec: null,
};

const EMPTY_TX: TransmitterLiveState = {
  connected: false,
  id: '',
  axes: [],
  buttons: [],
  mapped: { roll: 0, pitch: 0, yaw: 0, throttle: 0, boost: false, arm: true, reset: false },
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DroneSoccerEngine | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);

  const initialProfile = useRef(loadProfile()).current;
  const [loadout, setLoadout] = useState<DroneLoadout>(initialProfile.loadout);
  const [pid, setPid] = useState<PIDRatesConfig>(initialProfile.pid);
  const [controls, setControls] = useState<ControlConfig>(initialProfile.controls);
  const [match, setMatch] = useState<MatchSettings>(initialProfile.match);
  const matchRef = useRef<MatchSettings>(initialProfile.match);
  const [muted, setMuted] = useState<boolean>(initialProfile.muted);

  const [screen, setScreen] = useState<GameScreenState>('title');
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [txState, setTxState] = useState<TransmitterLiveState>(EMPTY_TX);
  const [finalStats, setFinalStats] = useState<MatchStats | null>(null);

  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [workshopTab, setWorkshopTab] = useState<WorkshopTab>('parts');
  const [mpOpen, setMpOpen] = useState(false);
  const [mpConnected, setMpConnected] = useState(false);
  const [mpRoom, setMpRoom] = useState<MultiplayerRoomSnapshot | null>(null);
  const [mpPlayerId, setMpPlayerId] = useState<string | null>(null);
  const [mpError, setMpError] = useState('');

  // Persist user profile whenever tuning/parts/controls/wind change
  useEffect(() => {
    matchRef.current = match;
    saveProfile({ loadout, pid, controls, match, muted });
  }, [loadout, pid, controls, match, muted]);

  // Mount Three.js engine & WebSocket client ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const mp = new MultiplayerClient();
    mpRef.current = mp;

    const engine = new DroneSoccerEngine(
      container,
      {
        loadout: initialProfile.loadout,
        pid: initialProfile.pid,
        controls: initialProfile.controls,
        match: initialProfile.match,
        muted: initialProfile.muted,
      },
      {
        onTelemetry: (snap) => setTelemetry(snap),
        onGameOver: (stats) => {
          setFinalStats(stats);
          setScreen('gameover');
        },
        onTransmitterUpdate: (tx) => setTxState(tx),
      },
    );
    engine.attachMultiplayer(mp);
    engineRef.current = engine;

    mp.setCallbacks({
      onConnectionChange: (c) => setMpConnected(c),
      onWelcome: (id) => setMpPlayerId(id),
      onRoomJoined: (room) => {
        setMpRoom(room);
        setMpError('');
      },
      onRoomUpdated: (room) => {
        setMpRoom(room);
        if (room.wind) {
          engine.updateMatchSettings({
            ...matchRef.current,
            wind: room.wind,
            mode: 'striker',
            droneClass: room.droneClass ?? matchRef.current.droneClass,
            bestOfThree: room.bestOfThree ?? matchRef.current.bestOfThree,
          });
        }
      },
      onRoomStarted: (room) => {
        setMpRoom(room);
        setMpOpen(false);
        setWorkshopOpen(false);
        const self = room.players.find((p) => p.id === mp.playerId);
        engine.updateMatchSettings({
          ...matchRef.current,
          mode: 'striker',
          droneClass: room.droneClass ?? matchRef.current.droneClass,
          bestOfThree: room.bestOfThree ?? matchRef.current.bestOfThree,
          wind: room.wind,
          durationSec: room.durationSec,
        });
        engine.startNewMatch(true, self?.team ?? 'blue');
        setScreen('playing');
      },
      onRoomLeft: () => setMpRoom(null),
      onRoomError: (msg) => setMpError(msg),
      onRemotePlayer: (payload) => engine.applyRemotePlayer(payload),
      onBallState: (ball) => engine.applyRemoteBall(ball.p, ball.v),
      onGoal: (g) => engine.applyRemoteGoal(g.team, g.scorer, g.blueScore, g.amberScore),
    });

    // Support ?autostart=1 or ?practice=1 for instant play / verification
    const params = new URLSearchParams(window.location.search);
    if (params.get('practice') === '1') {
      const d = params.get('drill');
      const drill: PracticeDrill = d === 'keeper' || d === 'defense' ? d : 'solo';
      engine.startPractice(drill);
      setScreen('playing');
    } else if (params.get('autostart') === '1') {
      engine.startNewMatch(false, 'blue');
      setScreen('playing');
    } else {
      document.body.dataset.state = 'title';
    }

    return () => {
      mp.disconnect();
      engine.dispose();
      engineRef.current = null;
      mpRef.current = null;
    };
  }, [initialProfile]);

  // Global keyboard shortcuts (Enter/Space on title, Esc/P pause, G workshop)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (screen === 'title' && !workshopOpen && !mpOpen && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        engineRef.current?.startNewMatch(false, 'blue');
        setScreen('playing');
        return;
      }

      if (e.code === 'Escape') {
        if (workshopOpen) {
          setWorkshopOpen(false);
          engineRef.current?.setInspectWorkshop(false);
          if (screen === 'paused') {
            engineRef.current?.setScreenState('playing');
            setScreen('playing');
          }
          return;
        }
        if (mpOpen) {
          setMpOpen(false);
          return;
        }
        if (screen === 'playing') {
          engineRef.current?.setScreenState('paused');
          setScreen('paused');
        } else if (screen === 'paused') {
          engineRef.current?.setScreenState('playing');
          setScreen('playing');
        }
      } else if (e.code === 'KeyP' && (screen === 'playing' || screen === 'paused')) {
        const next = screen === 'playing' ? 'paused' : 'playing';
        engineRef.current?.setScreenState(next);
        setScreen(next);
      } else if (e.code === 'KeyG' && (screen === 'playing' || screen === 'title' || (screen === 'paused' && workshopOpen))) {
        const nextOpen = !workshopOpen;
        setWorkshopOpen(nextOpen);
        engineRef.current?.setInspectWorkshop(nextOpen);
        if (nextOpen && screen === 'playing') {
          engineRef.current?.setScreenState('paused');
          setScreen('paused');
        } else if (!nextOpen && screen === 'paused') {
          engineRef.current?.setScreenState('playing');
          setScreen('playing');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, workshopOpen, mpOpen]);

  const handleLoadoutChange = useCallback((next: DroneLoadout) => {
    setLoadout(next);
    engineRef.current?.updateLoadout(next);
  }, []);

  const handlePIDChange = useCallback((next: PIDRatesConfig) => {
    setPid(next);
    engineRef.current?.updatePIDConfig(next);
  }, []);

  const handleControlsChange = useCallback((next: ControlConfig) => {
    setControls(next);
    engineRef.current?.updateControlConfig(next);
  }, []);

  const handleMatchChange = useCallback((next: MatchSettings) => {
    setMatch(next);
    engineRef.current?.updateMatchSettings(next);
    if (mpRef.current?.isHost()) {
      mpRef.current.updateWind(next.wind);
    }
  }, []);

  const handleStart = useCallback(() => {
    setWorkshopOpen(false);
    engineRef.current?.setInspectWorkshop(false);
    engineRef.current?.startNewMatch(false, 'blue');
    setScreen('playing');
  }, []);

  const handleStartPractice = useCallback(() => {
    setWorkshopOpen(false);
    engineRef.current?.setInspectWorkshop(false);
    engineRef.current?.startPractice();
    setScreen('playing');
  }, []);

  const handleSetPracticeDrill = useCallback((drill: PracticeDrill) => {
    engineRef.current?.setPracticeDrill(drill);
  }, []);

  const handleOpenWorkshop = useCallback((tab: WorkshopTab = 'parts') => {
    setWorkshopTab(tab);
    setWorkshopOpen(true);
    engineRef.current?.setInspectWorkshop(true);
    if (screen === 'playing') {
      engineRef.current?.setScreenState('paused');
      setScreen('paused');
    }
  }, [screen]);

  const handleCloseWorkshop = useCallback(() => {
    setWorkshopOpen(false);
    engineRef.current?.setInspectWorkshop(false);
    if (screen === 'paused') {
      engineRef.current?.setScreenState('playing');
      setScreen('playing');
    }
  }, [screen]);

  const handleResume = useCallback(() => {
    setWorkshopOpen(false);
    engineRef.current?.setInspectWorkshop(false);
    engineRef.current?.setScreenState('playing');
    setScreen('playing');
  }, []);

  const handleTitle = useCallback(() => {
    setWorkshopOpen(false);
    setMpOpen(false);
    engineRef.current?.setInspectWorkshop(false);
    engineRef.current?.setScreenState('title');
    setScreen('title');
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = engineRef.current?.toggleMute() ?? !muted;
    setMuted(next);
  }, [muted]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b0f17]">
      {/* Isolated Full-Viewport WebGL Canvas Container */}
      <div
        ref={mountRef}
        data-testid="arena-canvas-container"
        className="fixed inset-0 w-full h-full"
      />

      {/* Title Screen */}
      {screen === 'title' && !workshopOpen && !mpOpen && (
        <TitleScreen
          onStart={handleStart}
          onStartPractice={handleStartPractice}
          onOpenWorkshop={handleOpenWorkshop}
          onOpenMultiplayer={() => {
            setMpError('');
            setMpOpen(true);
          }}
          matchSettings={match}
          transmitterConnected={txState.connected}
        />
      )}

      {/* Active Gameplay HUD */}
      {screen === 'playing' && !workshopOpen && (
        <HudOverlay
          telemetry={telemetry}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onToggleMute={handleToggleMute}
          onPause={() => {
            engineRef.current?.setScreenState('paused');
            setScreen('paused');
          }}
          onReset={() => engineRef.current?.resetKickoff(false)}
          onOpenWorkshop={handleOpenWorkshop}
          onSetPracticeDrill={handleSetPracticeDrill}
        />
      )}

      {/* Pause Modal */}
      {screen === 'paused' && !workshopOpen && (
        <PauseModal
          isPractice={telemetry.isPractice}
          onResume={handleResume}
          onRestart={telemetry.isPractice ? handleStartPractice : handleStart}
          onOpenWorkshop={() => handleOpenWorkshop('pid')}
          onTitle={handleTitle}
        />
      )}

      {/* Full-Time Results Modal */}
      {screen === 'gameover' && finalStats && !workshopOpen && (
        <ResultsModal
          stats={finalStats}
          onNextSet={() => {
            engineRef.current?.startNextSet();
            setScreen('playing');
          }}
          onPlayAgain={handleStart}
          onOpenWorkshop={() => handleOpenWorkshop('parts')}
          onTitle={handleTitle}
        />
      )}

      {/* Drone Workshop / Parts / PID / Wind / RC Transmitter Drawer */}
      {workshopOpen && (
        <WorkshopModal
          initialTab={workshopTab}
          loadout={loadout}
          pid={pid}
          controls={controls}
          match={match}
          transmitter={txState}
          onChangeLoadout={handleLoadoutChange}
          onChangePID={handlePIDChange}
          onChangeControls={handleControlsChange}
          onChangeMatch={handleMatchChange}
          onClose={handleCloseWorkshop}
        />
      )}

      {/* WebSocket Multiplayer Room Lobby */}
      {mpOpen && (
        <MultiplayerModal
          connected={mpConnected}
          room={mpRoom}
          playerId={mpPlayerId}
          error={mpError}
          onCreateRoom={(name) => {
            setMpError('');
            mpRef.current?.createRoom({
              name,
              loadout,
              wind: match.wind,
              mode: 'striker',
              droneClass: match.droneClass,
              bestOfThree: match.bestOfThree,
              durationSec: match.durationSec,
            });
          }}
          onJoinRoom={(code, name) => {
            setMpError('');
            mpRef.current?.joinRoom(code, name, loadout);
          }}
          onLeaveRoom={() => mpRef.current?.leaveRoom()}
          onSetTeam={(team: TeamId) => mpRef.current?.setTeam(team)}
          onStartMatch={() => mpRef.current?.startMatch()}
          onClose={() => setMpOpen(false)}
        />
      )}
    </div>
  );
}
