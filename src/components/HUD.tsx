import React from "react";
import { AgentData } from "../agents/agent";
import { Brain, Target, AlertTriangle, Activity } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface HUDProps {
  agents: AgentData[];
}

export const HUD: React.FC<HUDProps> = ({ agents }) => {
  return (
    <div className="absolute top-4 left-4 right-4 pointer-events-none flex flex-col gap-4">
      <div className="flex justify-between items-start">
        <div className="bg-black/80 backdrop-blur-md border border-white/10 p-4 rounded-xl pointer-events-auto">
          <h1 className="text-xl font-bold text-white mb-1 flex items-center gap-2">
            <Activity className="text-emerald-500" />
            PRISON BREAK AI
          </h1>
          <p className="text-xs text-gray-400 uppercase tracking-widest">Multi-Agent Physics Simulation</p>
          
          <div className="mt-4 flex flex-col gap-1">
            <div className="flex items-center gap-2 text-sm text-emerald-400 font-medium">
              <Brain size={14} />
              Local AI Mode (Ollama)
            </div>
            <div className="text-[10px] text-gray-500 italic">
              Connecting to localhost:11434...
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
                  {agent.personality}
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
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  );
};
