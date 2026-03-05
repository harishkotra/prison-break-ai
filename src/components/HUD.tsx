import React, { useEffect, useState } from "react";
import { AgentData } from "../agents/agent";
import { Brain, Target, AlertTriangle, Activity } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface HUDProps {
  agents: AgentData[];
  options?: {
    obstaclesEnabled: boolean;
    showWalls: boolean;
    showTrails: boolean;
    cellSize: number;
    seed?: number | null;
    showScoreboard?: boolean;
  };
  onOptionsChange?: (update: Partial<any>) => void;
  regenerateMaze?: () => void;
  scoreboard?: { id: string; time: number; attempts: number; model?: string }[];
  models?: string[];
  onAgentModelChange?: (id: string, model: string) => void;
}

// Use the Vite dev proxy so the browser calls the same origin and Vite forwards to Ollama
const OLLAMA_MODELS = "/api/ollama/models";
const OLLAMA_GENERATE = "/api/ollama/generate";

const OllamaStatus: React.FC = () => {
  const [status, setStatus] = useState<"connecting" | "connected" | "offline" | "noModels">(
    "connecting"
  );

  useEffect(() => {
    let alive = true;

    const check = async () => {
      // Short timeout for checks
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      try {
        // Probe /generate first to avoid noisy 404s from /models
        try {
          const gen = await fetch(OLLAMA_GENERATE, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ model: "qwen3:4b", prompt: "Ping: {\"status\":\"ok\"}", stream: false, format: "json" }),
            signal: controller.signal
          });
          if (!alive) return;
          if (gen.ok) {
            setStatus("connected");
            return;
          }
        } catch (err) {
          // Fall through and mark offline below
        }

        // As a secondary check, try /models (may 404 on some Ollama variants)
        try {
          const res = await fetch(OLLAMA_MODELS, { signal: controller.signal });
          if (!alive) return;
          if (res.ok) {
            setStatus("connected");
            return;
          }
          if (res.status === 404) {
            setStatus("noModels");
            return;
          }
        } catch (err) {
          // ignore
        }

        setStatus("offline");
      } catch (e) {
        if (!alive) return;
        setStatus("offline");
      } finally {
        clearTimeout(timeout);
      }
    };

    // Run immediately, then poll more slowly to avoid spamming 404s in console
    check();
    const iv = setInterval(check, 15000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, []);

  return (
    <div className="mt-4 flex flex-col gap-1">
      <div className="flex items-center gap-2 text-sm text-emerald-400 font-medium">
        <Brain size={14} />
        Local AI Mode (Ollama)
      </div>
      <div className="text-[10px] text-gray-500 italic">
        {status === "connecting" && "Connecting to localhost:11434..."}
        {status === "connected" && "Connected to Ollama on localhost:11434"}
        {status === "noModels" && "Ollama reachable but /api/models not found (404). Using /api/generate for queries."}
        {status === "offline" && "Local AI Offline — ensure Ollama is running."}
      </div>
    </div>
  );
};

export const HUD: React.FC<HUDProps> = (props) => {
  return <HUDInner {...props} />;
};

const HUDInner: React.FC<HUDProps> = ({ agents, options = { obstaclesEnabled: true, showWalls: true, showTrails: true, cellSize: 40, seed: null, showScoreboard: true }, onOptionsChange, regenerateMaze, scoreboard, models = [], onAgentModelChange }) => {
  const [seedInput, setSeedInput] = useState<string>(options.seed != null ? String(options.seed) : "");
  const [localCellSize, setLocalCellSize] = useState<number>(options.cellSize || 40);
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setLocalCellSize(options.cellSize || 40);
    setSeedInput(options.seed != null ? String(options.seed) : "");
  }, [options.cellSize, options.seed]);

  const applySeedAndRegenerate = () => {
    const s = seedInput === "" ? null : Number(seedInput);
    onOptionsChange && onOptionsChange({ seed: s });
    regenerateMaze && regenerateMaze();
  };

  const applyCellSize = (val: number) => {
    onOptionsChange && onOptionsChange({ cellSize: val });
    // regenerate live
    regenerateMaze && regenerateMaze();
  };
  return (
    <div className="absolute top-4 left-4 right-4 pointer-events-none flex flex-col gap-4">
      <div className="flex justify-between items-start">
        <div className="bg-black/80 backdrop-blur-md border border-white/10 p-4 rounded-xl pointer-events-auto max-w-sm">
          <h1 className="text-xl font-bold text-white mb-1 flex items-center gap-2">
            <Activity className="text-emerald-500" />
            PRISON BREAK AI
          </h1>
          <p className="text-xs text-gray-400 uppercase tracking-widest">Multi-Agent Physics Simulation</p>
          
          <OllamaStatus />

          <div className="mt-4 text-sm text-gray-300">
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2">
                <input className="pointer-events-auto" type="checkbox" checked={options.obstaclesEnabled} onChange={() => onOptionsChange && onOptionsChange({ obstaclesEnabled: !options.obstaclesEnabled })} />
                Enable Obstacles
              </label>

              <label className="flex items-center gap-2">
                <input className="pointer-events-auto" type="checkbox" checked={options.showWalls} onChange={() => onOptionsChange && onOptionsChange({ showWalls: !options.showWalls })} />
                Show Maze Walls
              </label>

              <label className="flex items-center gap-2">
                <input className="pointer-events-auto" type="checkbox" checked={options.showTrails} onChange={() => onOptionsChange && onOptionsChange({ showTrails: !options.showTrails })} />
                Show Agent Trails
              </label>

              <label className="flex items-center gap-2">
                <input className="pointer-events-auto" type="checkbox" checked={!!options.showScoreboard} onChange={() => onOptionsChange && onOptionsChange({ showScoreboard: !options.showScoreboard })} />
                Show Scoreboard
              </label>

              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">Cell Size</span>
                <input className="pointer-events-auto" type="range" min={24} max={80} value={localCellSize} onChange={(e) => { setLocalCellSize(Number(e.target.value)); }} onMouseUp={() => applyCellSize(localCellSize)} />
                <span className="text-xs text-gray-300">{localCellSize}</span>
              </div>

              <div className="flex items-center gap-2">
                <input className="pointer-events-auto w-24 bg-black/60 border border-white/10 px-2 py-1 rounded" placeholder="seed" value={seedInput} onChange={(e) => setSeedInput(e.target.value)} />
                <button onClick={applySeedAndRegenerate} className="pointer-events-auto bg-emerald-500 text-black px-2 py-1 rounded text-xs">Apply & Regenerate</button>
              </div>

              <div>
                <button onClick={() => regenerateMaze && regenerateMaze()} className="pointer-events-auto mt-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white px-3 py-1 rounded text-sm">Regenerate Maze</button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 items-end">
          {agents.map((agent) => (
            <motion.div 
              key={agent.id}
              layout
              className="bg-black/80 backdrop-blur-md border border-white/10 p-3 rounded-lg w-64 pointer-events-auto"
            >
              <div className="flex justify-between items-center mb-2">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: agent.color }} />
                  <span className="font-bold text-sm text-white">{agent.id}</span>
                </div>
                      <div className="text-[10px] text-gray-500 bg-white/5 px-1.5 py-0.5 rounded">
                        <div>{agent.personality}</div>
                        <div className="text-[9px] text-gray-400">Model:</div>
                        <select
                          className="pointer-events-auto bg-black/60 border border-white/5 text-sm text-gray-200 mt-1 p-1 rounded w-full"
                          value={agent.model || ""}
                          onChange={(e) => onAgentModelChange && onAgentModelChange(agent.id, e.target.value)}
                        >
                          {(Array.isArray(models) && models.length > 0 ? models : [agent.model || "qwen3:4b"]).map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px] mb-2">
                <div className="flex items-center gap-1 text-gray-400">
                  <Target size={12} />
                  Attempts: <span className="text-white">{agent.attempts}</span>
                </div>
                <div className="flex items-center gap-1 text-gray-400">
                  <AlertTriangle size={12} />
                  Fails: <span className="text-white">{agent.failures.length}</span>
                </div>
              </div>

              <div className="bg-white/5 p-2 rounded text-[10px] min-h-[40px]">
                {agent.isThinking ? (
                  <div className="flex items-center gap-2 text-emerald-400 animate-pulse">
                    <Brain size={12} />
                    Thinking...
                  </div>
                ) : (
                  <div>
                    <div className="font-bold text-emerald-400 mb-1 uppercase tracking-tighter">
                      {agent.lastAction}
                    </div>
                    <div className="text-gray-300 line-clamp-2 italic">
                      "{agent.lastReason}"
                    </div>
                  </div>
                )}
              </div>
              <div className="mt-2 text-[11px]">
                <button
                  onClick={() => setExpandedLogs(prev => ({ ...prev, [agent.id]: !prev[agent.id] }))}
                  className="pointer-events-auto text-xs text-emerald-400 hover:underline"
                >
                  {expandedLogs[agent.id] ? 'Hide Response Log' : 'Show Response Log'}
                </button>
                <div className="mt-2 max-h-36 overflow-auto text-[11px] text-gray-300">
                  {expandedLogs[agent.id] && (
                    <div className="space-y-1">
                      {(agent.memory || []).slice(-8).reverse().map((m, i) => (
                        <div key={i} className="p-1 bg-white/3 rounded text-[11px]">{m}</div>
                      ))}
                      {(agent.memory || []).length === 0 && (
                        <div className="text-gray-500 italic">No responses yet.</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          ))}

          {options.showScoreboard && scoreboard && (
            <div className="bg-black/80 backdrop-blur-md border border-white/10 p-3 rounded-lg w-64 pointer-events-auto mt-2 text-[12px]">
              <div className="font-bold text-white mb-2">Scoreboard</div>
              {scoreboard.length === 0 && <div className="text-gray-400 text-sm">No finishes yet</div>}
              {scoreboard.map((s, i) => (
                <div key={s.id} className="flex justify-between text-sm text-gray-300 mb-1">
                  <div>
                    {i + 1}. {s.id} <span className="text-xs text-gray-400">{s.model ? `(${s.model})` : "(model unknown)"}</span>
                    <div className="text-[10px] text-gray-500">Attempts: {s.attempts}</div>
                  </div>
                  <div>{(s.time / 1000).toFixed(2)}s</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
