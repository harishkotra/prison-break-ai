import React, { useEffect, useRef, useState } from "react";
import Matter from "matter-js";
import { COLORS, createWorld, createHazards } from "./physics/world";
import { Agent, AgentData } from "./agents/agent";
import { HUD } from "./components/HUD";
import { aiClient } from "./ai/client";
import { particleSystem } from "./physics/particles";
import { Trophy, RefreshCcw } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Matter.Engine | null>(null);
  const agentsRef = useRef<Agent[]>([]);
  const [agentData, setAgentData] = useState<AgentData[]>([]);
  const [winner, setWinner] = useState<AgentData | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;

    const { engine, render, exit } = createWorld(canvasRef.current);
    engineRef.current = engine;

    const hazardSystem = createHazards(engine.world);

    // Initialize Agents
    const agents = [
      new Agent("Alpha", COLORS.agent1, "Aggressive", 50, 500),
      new Agent("Beta", COLORS.agent2, "Cautious", 100, 500),
      new Agent("Gamma", COLORS.agent3, "Strategist", 150, 500),
    ];
    agentsRef.current = agents;
    
    // Link trail to body plugin for renderer access
    agents.forEach(a => {
      a.body.plugin = { trail: a.trail };
    });

    Matter.World.add(engine.world, agents.map(a => a.body));

    // Collision Detection
    Matter.Events.on(engine, "collisionStart", (event) => {
      event.pairs.forEach((pair) => {
        const labels = [pair.bodyA.label, pair.bodyB.label];
        const bodies = [pair.bodyA, pair.bodyB];

        if (labels.includes("agent")) {
          const agentBody = bodies[labels.indexOf("agent")];
          const otherBody = bodies[labels.indexOf(labels.find(l => l !== "agent") || "")];
          const agent = agents.find(a => a.body === agentBody);

          if (agent) {
            if (otherBody.label === "hazard") {
              particleSystem.emit(agentBody.position.x, agentBody.position.y, COLORS.hazard, 20);
              agent.reset("Hit a hazard!");
            } else if (otherBody.label === "exit") {
              particleSystem.emit(exit.position.x, exit.position.y, COLORS.exit, 50);
              setWinner(agent.data);
              // Pause simulation briefly
              engine.enabled = false;
              setTimeout(() => {
                engine.enabled = true;
                setWinner(null);
                agents.forEach(a => a.reset());
              }, 3000);
            }
          }
        }
      });
    });

    // Main Loop
    let animationFrame: number;
    const run = (time: number) => {
      Matter.Engine.update(engine, 1000 / 60);
      hazardSystem.update(time);
      particleSystem.update();
      
      agents.forEach(agent => {
        agent.update(time, exit.position, hazardSystem.hazards);
      });

      // Update UI state
      setAgentData(agents.map(a => ({ ...a.data })));

      animationFrame = requestAnimationFrame(run);
    };

    animationFrame = requestAnimationFrame(run);
    Matter.Render.run(render);

    return () => {
      cancelAnimationFrame(animationFrame);
      Matter.Render.stop(render);
      Matter.Engine.clear(engine);
      if (render.canvas) render.canvas.remove();
    };
  }, []);

  const resetAll = () => {
    agentsRef.current.forEach(a => a.reset("Manual reset"));
    setWinner(null);
    if (engineRef.current) engineRef.current.enabled = true;
  };

  return (
    <div ref={containerRef} className="relative w-full h-screen bg-[#050505] overflow-hidden font-sans selection:bg-emerald-500/30">
      {/* Background Grid */}
      <div className="absolute inset-0 opacity-10 pointer-events-none" 
           style={{ backgroundImage: 'radial-gradient(#1f2937 1px, transparent 1px)', backgroundSize: '20px 20px' }} />

      {/* Physics Canvas */}
      <div className="flex items-center justify-center h-full">
        <div ref={canvasRef} className="rounded-2xl overflow-hidden border border-white/5 shadow-2xl shadow-emerald-500/5" />
      </div>

      {/* UI Overlay */}
      <HUD 
        agents={agentData} 
      />

      {/* Winner Modal */}
      <AnimatePresence>
        {winner && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm z-50 pointer-events-none"
          >
            <div className="bg-zinc-900 border-2 border-emerald-500 p-8 rounded-3xl text-center shadow-[0_0_50px_rgba(16,185,129,0.2)]">
              <div className="w-20 h-20 bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <Trophy className="text-emerald-500" size={40} />
              </div>
              <h2 className="text-3xl font-black text-white mb-2">PRISON ESCAPED!</h2>
              <p className="text-emerald-400 font-bold text-xl mb-4">
                Agent {winner.id} has reached freedom
              </p>
              <div className="text-gray-400 text-sm">
                Escaped after {winner.attempts} attempts
              </div>
              <div className="mt-6 flex items-center justify-center gap-2 text-xs text-gray-500">
                <RefreshCcw className="animate-spin" size={12} />
                Resetting simulation...
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Controls */}
      <div className="absolute bottom-4 left-4 flex gap-2">
        <button 
          onClick={resetAll}
          className="bg-white/5 hover:bg-white/10 border border-white/10 text-white px-4 py-2 rounded-lg text-sm transition-colors flex items-center gap-2 cursor-pointer"
        >
          <RefreshCcw size={16} />
          Reset Simulation
        </button>
      </div>

      {/* Legend */}
      <div className="absolute bottom-4 right-4 text-[10px] text-gray-500 flex gap-4 uppercase tracking-widest">
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 bg-emerald-500 rounded-full" /> Exit
        </div>
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 bg-red-500 rounded-full" /> Hazard
        </div>
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 bg-zinc-700 rounded-full" /> Platform
        </div>
      </div>
    </div>
  );
}
