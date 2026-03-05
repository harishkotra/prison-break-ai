import React, { useEffect, useRef, useState } from "react";
import Matter from "matter-js";
import { COLORS, createWorld, createHazards } from "./physics/world";
import { createMaze, MazeResult } from "./physics/maze";
import { Agent, AgentData } from "./agents/agent";
import { findPath } from "./physics/pathfinder";
import { HUD } from "./components/HUD";
import { aiClient } from "./ai/client";
import { particleSystem } from "./physics/particles";
import { Trophy, RefreshCcw } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Matter.Engine | null>(null);
  const agentsRef = useRef<Agent[]>([]);
  const expectedAgentsRef = useRef<number>(0);
  const mazeRef = useRef<MazeResult | null>(null);
  const hazardRef = useRef<any>(null);
  const exitRef = useRef<Matter.Body | null>(null);
  const [agentData, setAgentData] = useState<AgentData[]>([]);
  const [winner, setWinner] = useState<AgentData | null>(null);
  const [scoreboard, setScoreboard] = useState<{ id: string; time: number; attempts: number; model?: string }[]>([]);
  const [finalResultsVisible, setFinalResultsVisible] = useState(false);
  const [finalResults, setFinalResults] = useState<{ id: string; time: number; attempts: number; model?: string }[] | null>(null);

  const startTimeRef = useRef<number>(Date.now());

  const [options, setOptions] = useState({
    obstaclesEnabled: false,
    showWalls: true,
    showTrails: true,
    cellSize: 40,
    seed: null as number | null,
    showScoreboard: true
  });

  // Default model list (falls back to these if server listing not available)
  // Prefer the models typically present on the user's Ollama runtime.
  const DEFAULT_AGENT_MODELS = ["qwen2.5vl:7b", "llama3.2:latest", "nomic-embed-text:latest", "qwen3:4b", "gemma3:4b"];
  // Fun emoji palette for agents
  const AGENT_EMOJIS = ["🦊", "🤖", "🐵", "👽", "🐢", "🦄", "🕵️", "🐱", "🦁"];
  const [availableModels, setAvailableModels] = useState<string[]>(DEFAULT_AGENT_MODELS);
  const [modelsLoading, setModelsLoading] = useState(true);

  const computePlanLength = (plan: { x: number; y: number }[] | undefined) => {
    if (!plan || plan.length < 2) return Infinity;
    let sum = 0;
    for (let i = 1; i < plan.length; i++) {
      const dx = plan[i].x - plan[i - 1].x;
      const dy = plan[i].y - plan[i - 1].y;
      sum += Math.sqrt(dx * dx + dy * dy);
    }
    return sum;
  };

  const computeAndHighlightPlans = () => {
    if (!agentsRef.current || agentsRef.current.length === 0) return;
    let bestIdx = -1;
    let bestLen = Infinity;
    agentsRef.current.forEach((a, i) => {
      const len = computePlanLength(a.plan);
      if (len < bestLen) {
        bestLen = len;
        bestIdx = i;
      }
    });
    agentsRef.current.forEach((a, i) => {
      if (!a.body.plugin) a.body.plugin = {} as any;
      (a.body.plugin as any).highlight = i === bestIdx;
      (a.body.plugin as any).planColor = a.body.render.fillStyle as string;
    });
    // Refresh UI
    setAgentData(agentsRef.current.map(a => ({ ...a.data })));
  };

  // Compute local plans for all agents, then start them after a short delay.
  const planningRef = useRef(false);
  const computePlansAndStart = async (delayBeforePlan = 400) => {
    if (planningRef.current) return;
    planningRef.current = true;
    try {
      // small delay so agents are visible before planning
      await new Promise(res => setTimeout(res, delayBeforePlan));
      const maze = mazeRef.current;
      if (!maze) return;
      // compute local paths
      agentsRef.current.forEach(a => {
        try {
          const plan = findPath(maze, a.body.position, maze.exitPos);
          if (plan && plan.length > 0) a.setPlan(plan);
        } catch (e) {}
      });
      computeAndHighlightPlans();
      setAgentData(agentsRef.current.map(a => ({ ...a.data })));
      // small pause before starting movement so users can see plans
      await new Promise(res => setTimeout(res, 250));
      agentsRef.current.forEach(a => a.start());
      setAgentData(agentsRef.current.map(a => ({ ...a.data })));
      // kick off background AI planning (may replace local plans if shorter)
      try {
        const mazeRep = { rows: maze.rows, cols: maze.cols, cells: maze.grid };
        agentsRef.current.forEach(a => {
          (async () => {
            try {
              const startCell = { r: Math.max(0, Math.min(maze.rows - 1, Math.floor((a.body.position.y - maze.margin) / maze.cellSize))), c: Math.max(0, Math.min(maze.cols - 1, Math.floor((a.body.position.x - maze.margin) / maze.cellSize))) };
              const goalCell = { r: Math.max(0, Math.min(maze.rows - 1, Math.floor((maze.exitPos.y - maze.margin) / maze.cellSize))), c: Math.max(0, Math.min(maze.cols - 1, Math.floor((maze.exitPos.x - maze.margin) / maze.cellSize))) };
              const aiPath = await aiClient.getPlanFromAI(mazeRep, startCell, goalCell, a.data.model);
              if (aiPath && aiPath.length > 0) {
                const worldPlan = aiPath.map((pt: any) => ({ x: maze.margin + pt.c * maze.cellSize + maze.cellSize / 2, y: maze.margin + pt.r * maze.cellSize + maze.cellSize / 2 }));
                const localLen = (a.plan || []).length > 0 ? (a.plan.reduce((sum, _p, i) => { if (i === 0) return 0; const dx = a.plan[i].x - a.plan[i-1].x; const dy = a.plan[i].y - a.plan[i-1].y; return sum + Math.sqrt(dx*dx + dy*dy); }, 0)) : Infinity;
                const aiLen = worldPlan.reduce((sum, _p, i) => { if (i === 0) return 0; const dx = worldPlan[i].x - worldPlan[i-1].x; const dy = worldPlan[i].y - worldPlan[i-1].y; return sum + Math.sqrt(dx*dx + dy*dy); }, 0);
                if (aiLen < localLen) {
                  a.setPlan(worldPlan);
                  a.data.memory.push("Switched to AI plan");
                  setAgentData(agentsRef.current.map(x => ({ ...x.data })));
                  computeAndHighlightPlans();
                }
              }
            } catch (e) {}
          })();
        });
      } catch (e) {}
    } finally {
      planningRef.current = false;
    }
  };

  const worldPosToCell = (pos: { x: number; y: number }) => {
    const maze = mazeRef.current!;
    const c = Math.max(0, Math.min(maze.cols - 1, Math.floor((pos.x - maze.margin) / maze.cellSize)));
    const r = Math.max(0, Math.min(maze.rows - 1, Math.floor((pos.y - maze.margin) / maze.cellSize)));
    return { r, c };
  };

  // regenerateMaze exposed so HUD can trigger live regeneration
  const regenerateMaze = () => {
    if (!engineRef.current) return;
    const engine = engineRef.current;

    // remove previous maze walls
    if (mazeRef.current && mazeRef.current.walls.length > 0) {
      try { Matter.World.remove(engine.world, mazeRef.current.walls); } catch (e) {}
    }

    // remove previous hazards bodies & constraints
    if (hazardRef.current) {
      try {
        if (hazardRef.current.addedBodies && hazardRef.current.addedBodies.length) {
          Matter.World.remove(engine.world, hazardRef.current.addedBodies);
        }
        if (hazardRef.current.addedConstraints && hazardRef.current.addedConstraints.length) {
          hazardRef.current.addedConstraints.forEach((c: any) => { try { Matter.World.remove(engine.world, c); } catch (e) {} });
        }
      } catch (e) {}
      hazardRef.current = null;
    }

    // create new maze and hazards
    const maze = createMaze(engine.world, engine, exitRef.current!, { cellSize: options.cellSize, seed: options.seed });
    mazeRef.current = maze;

    const hazards = createHazards(engine.world, options.obstaclesEnabled ? maze.pendulumPositions : [], options.obstaclesEnabled);
    hazardRef.current = hazards;

    // respect showWalls toggle
    if (!options.showWalls && mazeRef.current && mazeRef.current.walls.length) {
      try { Matter.World.remove(engine.world, mazeRef.current.walls); } catch (e) {}
    }

    // reposition agents without counting as attempts
    agentsRef.current.forEach((agent, i) => {
      const p = maze.startPoints[i % maze.startPoints.length];
      agent.respawn(p);
      if (agent.body.plugin) agent.body.plugin.showTrail = options.showTrails;
      // plans will be computed and agents started after regeneration
    });
    // highlight best plan among agents
    // compute plans and start agents after maze regeneration
    computePlansAndStart();
  };

  useEffect(() => {
    if (!canvasRef.current) return;

    const { engine, render, exit } = createWorld(canvasRef.current);
    engineRef.current = engine;
    exitRef.current = exit;

    // Create a maze inside the world and move the exit to maze's exit cell
    const maze = createMaze(engine.world, engine, exit, { cellSize: options.cellSize, seed: options.seed });
    mazeRef.current = maze;

    const hazardSystem = createHazards(engine.world, maze.pendulumPositions, options.obstaclesEnabled);
    hazardRef.current = hazardSystem;

    // If agents already exist (created earlier), attach plugins and add them to the world
    if (agentsRef.current && agentsRef.current.length > 0) {
      agentsRef.current.forEach(a => {
        if (a.body) {
          a.body.plugin = { id: a.data.id, trail: a.trail, showTrail: options.showTrails } as any;
          if (a.body.render) {
            (a.body.render as any).visible = true;
            (a.body.render as any).fillStyle = a.data.color || (a.body.render as any).fillStyle;
          }
        }
      });
      Matter.World.add(engine.world, agentsRef.current.map(a => a.body));
      try {
        console.log("[App] Added agents to world", agentsRef.current.map(a => ({ id: a.data.id, pos: a.body.position, visible: a.body.render?.visible, fill: a.body.render?.fillStyle })));
        console.log("[App] World body count", engineRef.current.world.bodies.length);
      } catch (e) {}
      setAgentData(agentsRef.current.map(a => ({ ...a.data })));
      // Compute local plans and start agents after a short pause so they appear first
      computePlansAndStart();
    }

    // Main Loop
    let animationFrame: number;
    const run = (time: number) => {
      Matter.Engine.update(engine, 1000 / 60);
      hazardRef.current?.update(time);
      particleSystem.update();

      // Update each agent
      agentsRef.current.forEach(agent => {
        try {
          agent.update(time, exitRef.current!.position, hazardRef.current?.hazards || []);
        } catch (e) {}
      });

      // Detect finishes (require agent center to be fully inside exit bounds)
      const exitBody = exitRef.current;
      if (exitBody) {
        agentsRef.current.forEach((agent, ai) => {
          try {
            const pos = agent.body.position;
            if (pos.x > exitBody.bounds.min.x && pos.x < exitBody.bounds.max.x && pos.y > exitBody.bounds.min.y && pos.y < exitBody.bounds.max.y) {
              // Add to scoreboard if not already present
              setScoreboard(prev => {
                if (prev.find(p => p.id === agent.data.id)) return prev;
                const entry = { id: agent.data.id, time: Date.now() - startTimeRef.current, attempts: agent.data.attempts, model: agent.data.model };
                const next = [...prev, entry];
                // If all agents finished, pause and show final results
                try {
                  const targetAgents = expectedAgentsRef.current > 0 ? expectedAgentsRef.current : agentsRef.current.length;
                  if (engine && targetAgents > 0 && next.length === targetAgents) {
                    engine.enabled = false;
                    const sorted = [...next].sort((a, b) => a.time - b.time);
                    setFinalResults(sorted);
                    setFinalResultsVisible(true);
                  }
                } catch (e) {}
                return next;
              });
              // Move the agent outside the maze so it doesn't block others
              try {
                agent.running = false;
                Matter.Body.setVelocity(agent.body, { x: 0, y: 0 });
                // Position them to the right of the exit with spacing per-agent
                const spacing = 46;
                const finishX = exitBody.bounds.max.x + 24 + ai * spacing;
                const finishY = exitBody.position.y;
                Matter.Body.setPosition(agent.body, { x: finishX, y: finishY });
                // Disable collisions so finished agents don't interfere
                try { (agent.body as any).collisionFilter = (agent.body as any).collisionFilter || {}; (agent.body as any).collisionFilter.mask = 0; } catch (e) {}
                if (agent.body.plugin) agent.body.plugin.showTrail = false;
                agent.data.lastReason = 'Finished';
              } catch (e) {}
            }
          } catch (e) {}
        });
      }

      // Auto-recompute plans for stalled agents
      agentsRef.current.forEach(agent => {
        try {
          if (agent.isStalled(Date.now()) && mazeRef.current) {
            const maze = mazeRef.current;
            const localPlan = findPath(maze, agent.body.position, maze.exitPos);
            if (localPlan && localPlan.length > 0) {
              agent.setPlan(localPlan);
              agent.data.memory.push("Replanned locally due to stall");
              computeAndHighlightPlans();
              setAgentData(agentsRef.current.map(a => ({ ...a.data })));
            } else {
              // fall back to AI planner in background
              (async () => {
                try {
                  const mazeRep = { rows: maze.rows, cols: maze.cols, cells: maze.grid };
                  const startCell = worldPosToCell(agent.body.position);
                  const goalCell = worldPosToCell(maze.exitPos);
                  const aiPath = await aiClient.getPlanFromAI(mazeRep, startCell, goalCell, agent.data.model);
                  if (aiPath && aiPath.length > 0) {
                    const worldPlan = aiPath.map((pt: any) => ({ x: maze.margin + pt.c * maze.cellSize + maze.cellSize / 2, y: maze.margin + pt.r * maze.cellSize + maze.cellSize / 2 }));
                    agent.setPlan(worldPlan);
                    agent.data.memory.push("Replanned via AI due to stall");
                    computeAndHighlightPlans();
                    setAgentData(agentsRef.current.map(a => ({ ...a.data })));
                  }
                } catch (e) {}
              })();
            }
          }
        } catch (e) {}
      });

      // Update UI state
      setAgentData(agentsRef.current.map(a => ({ ...a.data })));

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

  // Try to fetch available models from the local Ollama server, fall back to defaults
  useEffect(() => {
    let alive = true;
    const fetchModels = async () => {
      if (alive) setModelsLoading(true);
      // Create agents immediately (with default models) so the UI doesn't block on model probes
      if ((!agentsRef.current || agentsRef.current.length === 0) && engineRef.current && mazeRef.current) {
        const agentCount = 3;
        const assigned = DEFAULT_AGENT_MODELS.slice(0, agentCount);
        const agents = [
          new Agent("Alpha", COLORS.agent1, "Aggressive", mazeRef.current.startPoints[0].x, mazeRef.current.startPoints[0].y, assigned[0]),
          new Agent("Beta", COLORS.agent2, "Cautious", mazeRef.current.startPoints[1].x, mazeRef.current.startPoints[1].y, assigned[1]),
          new Agent("Gamma", COLORS.agent3, "Strategist", mazeRef.current.startPoints[2].x, mazeRef.current.startPoints[2].y, assigned[2]),
        ];
        agentsRef.current = agents;
        expectedAgentsRef.current = agents.length;
        // Link trail and id to body plugin for renderer access and set trail visibility
        agents.forEach(a => {
          if (a.body) {
            a.body.plugin = { id: a.data.id, trail: a.trail, showTrail: options.showTrails } as any;
            // Ensure render flags are visible
            if (a.body.render) {
              (a.body.render as any).visible = true;
              (a.body.render as any).fillStyle = a.data.color || (a.body.render as any).fillStyle;
            }
          }
        });
        Matter.World.add(engineRef.current.world, agents.map(a => a.body));
        // Debug log: confirm bodies in world
          try {
            // @ts-ignore
            console.log("[App] Added agents to world", agents.map(a => ({ id: a.data.id, pos: a.body.position, visible: a.body.render?.visible, fill: a.body.render?.fillStyle })));
            // @ts-ignore
            console.log("[App] World body count", engineRef.current.world.bodies.length);
          } catch (e) {}
        setAgentData(agents.map(a => ({ ...a.data })));
        // Compute local plans and then start agents (so they appear first, then decide, then move)
        computePlansAndStart();
        if (alive) setModelsLoading(false);
      }
      try {
        // Probe the proxied generate endpoint first to ensure the dev proxy is active.
        const pingBody = JSON.stringify({ model: "qwen3:4b", prompt: "Ping: {\"status\": \"ok\"}", stream: false, format: "json" });
        const ping = await fetch('/api/ollama/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: pingBody });
        if (!alive) return;
        if (!ping.ok) {
          // Log response body for debugging (helps identify why backend returned 400)
          try {
            const txt = await ping.text();
            console.warn('[App] Proxy ping non-OK', ping.status, txt);
          } catch (e) {
            console.warn('[App] Proxy ping non-OK', ping.status);
          }
          // Don't throw here — continue and let the later probes attempt to detect models.
        }
        // If probe succeeded, attempt to fetch /models (some Ollama variants may still 404)
        let parsed: string[] = [];
        try {
          const res = await fetch('/api/ollama/models');
          if (alive && res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) {
              data.forEach((d: any) => {
                if (typeof d === 'string') parsed.push(d);
                else if (d.name) parsed.push(d.name);
                else if (d.id) parsed.push(d.id);
                else if (d.model) parsed.push(d.model);
              });
            } else if (data.models && Array.isArray(data.models)) {
              data.models.forEach((m: any) => parsed.push(m.name || m.id || m.model || String(m)));
            }
          }
        } catch (e) {
          // /models may not exist; we'll fallback to probing known candidate names below
        }

        // Fallback: probe a small list of likely models directly via /generate (in parallel to speed up)
        if (parsed.length === 0) {
          const FALLBACK_MODEL_CANDIDATES = [
            "qwen2.5vl:7b",
            "llama3.2:latest",
            "nomic-embed-text:latest",
            "qwen3:4b",
            "gemma3:4b"
          ];
          try {
            const probePromises = FALLBACK_MODEL_CANDIDATES.map(candidate =>
              fetch('/api/ollama/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: candidate, prompt: 'Ping: {"status":"ok"}', stream: false, format: 'json' }) })
                .then(res => res.ok ? candidate : null)
                .catch(() => null)
            );
            const results = await Promise.all(probePromises);
            results.forEach(r => { if (r) parsed.push(r); });
          } catch (e) {}
        }
        if (parsed.length > 0) setAvailableModels(parsed);

        if (parsed.length > 0) {
          // If agents haven't been created yet, create them using only detected models
          if (!agentsRef.current || agentsRef.current.length === 0) {
            if (engineRef.current && mazeRef.current) {
              const mlist = parsed;
              const agentCount = 3;
              // If we have at least as many models as agents, give each agent a unique model.
              // Otherwise fall back to round-robin assignment.
              const assigned = mlist.length >= agentCount ? mlist.slice(0, agentCount) : Array.from({ length: agentCount }, (_, i) => mlist[i % mlist.length]);
              const agents = [
                new Agent("Alpha", COLORS.agent1, "Aggressive", mazeRef.current.startPoints[0].x, mazeRef.current.startPoints[0].y, assigned[0]),
                new Agent("Beta", COLORS.agent2, "Cautious", mazeRef.current.startPoints[1].x, mazeRef.current.startPoints[1].y, assigned[1]),
                new Agent("Gamma", COLORS.agent3, "Strategist", mazeRef.current.startPoints[2].x, mazeRef.current.startPoints[2].y, assigned[2]),
              ];
              agentsRef.current = agents;
              expectedAgentsRef.current = agents.length;
              // Link trail and id to body plugin for renderer access and set trail visibility
              agents.forEach(a => {
                a.body.plugin = { id: a.data.id, trail: a.trail, showTrail: options.showTrails } as any;
                if (a.body.render) {
                  (a.body.render as any).visible = true;
                  (a.body.render as any).fillStyle = a.data.color || (a.body.render as any).fillStyle;
                }
              });
              Matter.World.add(engineRef.current.world, agents.map(a => a.body));
              try {
                console.log("[App] Added agents to world", agents.map(a => ({ id: a.data.id, pos: a.body.position, visible: a.body.render?.visible, fill: a.body.render?.fillStyle })));
                console.log("[App] World body count", engineRef.current.world.bodies.length);
              } catch (e) {}
              setAgentData(agents.map(a => ({ ...a.data })));
              // Compute local plans and start agents after a short pause so they appear first
              computePlansAndStart();
            }
          } else {
            // Assign detected models to existing agents. Guarantee unique assignment when
            // enough models exist; otherwise fall back to round-robin.
            const agentCount = agentsRef.current.length;
            const assigned = parsed.length >= agentCount ? parsed.slice(0, agentCount) : Array.from({ length: agentCount }, (_, i) => parsed[i % parsed.length]);
            agentsRef.current.forEach((agent, i) => {
              const m = assigned[i];
              agent.setModel(m);
            });
            // Update UI to reflect new models
            setAgentData(agentsRef.current.map(a => ({ ...a.data })));
          }
        }
      } catch (e) {
        // ignore and keep defaults
      } finally {
        if (alive) setModelsLoading(false);
      }
    };
    fetchModels();
    return () => { alive = false; };
  }, []);

  // Regenerate maze/hazards when options change
  useEffect(() => {
    if (!engineRef.current) return;
    // regenerate maze/hazards when options change
    regenerateMaze();
  }, [options.obstaclesEnabled, options.showWalls, options.cellSize, options.seed]);

  // Toggle trails visibility without regenerating maze
  useEffect(() => {
    agentsRef.current.forEach(agent => {
      if (agent.body.plugin) agent.body.plugin.showTrail = options.showTrails;
    });
  }, [options.showTrails]);

  // DOM overlay markers: update agent markers over the canvas each frame for debugging/visibility
  useEffect(() => {
    let raf = 0;
    const update = () => {
      const overlayEl = overlayRef.current;
      const canvasEl = canvasRef.current ? (canvasRef.current.querySelector('canvas') as HTMLCanvasElement | null) : null;
      if (!overlayEl || !canvasEl) {
        raf = requestAnimationFrame(update);
        return;
      }
      const rect = canvasEl.getBoundingClientRect();
      // world dimensions are fixed in createWorld (800x600)
      const scaleX = rect.width / 800;
      const scaleY = rect.height / 600;

      // Keep markers for current agents
      const seen = new Set<string>();
      agentsRef.current.forEach((a, i) => {
        const b = a.body;
        if (!b) return;
        const id = (b.plugin && b.plugin.id) ? String(b.plugin.id) : `agent-${i}`;
        seen.add(id);
        let el = overlayEl.querySelector(`[data-agent-id="${id}"]`) as HTMLElement | null;
        if (!el) {
          el = document.createElement('div');
          el.setAttribute('data-agent-id', id);
          el.style.position = 'absolute';
          el.style.width = '44px';
          el.style.height = '44px';
          el.style.borderRadius = '50%';
          el.style.boxShadow = '0 4px 12px rgba(0,0,0,0.6)';
          el.style.transform = 'translate(-50%,-50%)';
          el.style.pointerEvents = 'none';
          el.style.zIndex = '20';
          el.style.display = 'flex';
          el.style.alignItems = 'center';
          el.style.justifyContent = 'center';
          el.style.fontSize = '22px';
          el.style.lineHeight = '44px';
          el.style.color = '#000000';
          el.style.userSelect = 'none';
          overlayEl.appendChild(el);
        }
        const x = b.position.x * scaleX;
        const y = b.position.y * scaleY;
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
        // Emoji marker: colored circular background with emoji in center
        const emoji = AGENT_EMOJIS[i % AGENT_EMOJIS.length];
        el.textContent = emoji;
        el.style.background = (a.data && a.data.color) ? a.data.color : (b.render?.fillStyle || '#fff');
        el.style.border = '2px solid rgba(0,0,0,0.5)';
      });

      // Remove stale markers
      Array.from(overlayEl.children).forEach((c) => {
        const id = (c as HTMLElement).getAttribute('data-agent-id');
        if (id && !seen.has(id)) overlayEl.removeChild(c);
      });

      raf = requestAnimationFrame(update);
    };
    raf = requestAnimationFrame(update);
    return () => cancelAnimationFrame(raf);
  }, []);

  const resetAll = () => {
    agentsRef.current.forEach(a => a.reset("Manual reset"));
    setWinner(null);
    if (engineRef.current) engineRef.current.enabled = true;
  };

  const onOptionsChange = (update: Partial<typeof options>) => {
    setOptions(prev => ({ ...prev, ...update }));
  };

  const onAgentModelChange = (id: string, model: string) => {
    const agent = agentsRef.current.find(a => a.data.id === id);
    if (agent) {
      agent.setModel(model);
      // Update UI state immediately
      setAgentData(prev => prev.map(p => p.id === id ? { ...p, model } : p));
    }
  };


  return (
    <div ref={containerRef} className="relative w-full h-screen bg-[#050505] overflow-hidden font-sans selection:bg-emerald-500/30">
      {/* Background Grid */}
      <div className="absolute inset-0 opacity-10 pointer-events-none" 
           style={{ backgroundImage: 'radial-gradient(#1f2937 1px, transparent 1px)', backgroundSize: '20px 20px' }} />

      {/* Physics Canvas */}
      <div className="flex items-center justify-center h-full">
        <div ref={canvasRef} className="rounded-2xl overflow-hidden border border-white/5 shadow-2xl shadow-emerald-500/5 relative">
          <div ref={overlayRef as any} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
        </div>
      </div>

      {/* UI Overlay */}
      <HUD 
        agents={agentData}
        options={options}
        onOptionsChange={onOptionsChange}
        regenerateMaze={regenerateMaze}
        scoreboard={scoreboard}
        models={availableModels}
        onAgentModelChange={onAgentModelChange}
      />

      {modelsLoading && agentData.length === 0 && (
        <div className="absolute inset-0 z-50 flex items-center justify-center">
          <div className="bg-black/85 backdrop-blur-sm rounded-xl p-5 flex items-center gap-4 shadow-lg">
            <div className="w-6 h-6 border-4 border-t-emerald-400 border-white/20 rounded-full animate-spin" />
            <div className="text-white font-semibold">Loading agents…</div>
          </div>
        </div>
      )}

      {/* Final Results Modal (shown when all agents finish) */}
      <AnimatePresence>
        {finalResultsVisible && finalResults && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm z-50"
          >
            <div className="bg-zinc-900 border-2 border-emerald-500 p-6 rounded-3xl text-center shadow-[0_0_50px_rgba(16,185,129,0.2)] w-96">
              <h2 className="text-2xl font-bold text-white mb-2">All Agents Finished</h2>
              <p className="text-sm text-gray-400 mb-4">Final standings and times</p>
              <div className="max-h-64 overflow-auto text-left mb-4">
                {finalResults.map((r, i) => (
                  <div key={r.id} className="flex justify-between items-center text-white/90 bg-white/3 rounded p-2 mb-2">
                    <div>
                      <div className="font-bold">{i + 1}. {r.id} <span className="text-xs text-gray-400">{r.model ? `(${r.model})` : "(model unknown)"}</span></div>
                      <div className="text-xs text-gray-400">Attempts: {r.attempts}</div>
                    </div>
                    <div className="text-sm text-emerald-400">{(r.time / 1000).toFixed(2)}s</div>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 justify-center">
                <button onClick={() => {
                  // Generate new maze and restart
                  setScoreboard([]);
                  setFinalResults(null);
                  setFinalResultsVisible(false);
                  startTimeRef.current = Date.now();
                  regenerateMaze();
                  computeAndHighlightPlans();
                  if (engineRef.current) engineRef.current.enabled = true;
                }} className="bg-emerald-500 text-black px-4 py-2 rounded">Generate New Maze & Restart</button>

                <button onClick={() => {
                  // Restart same maze
                  setScoreboard([]);
                  setFinalResults(null);
                  setFinalResultsVisible(false);
                  startTimeRef.current = Date.now();
                  if (mazeRef.current) {
                    agentsRef.current.forEach((a, i) => {
                      const p = mazeRef.current!.startPoints[i % mazeRef.current!.startPoints.length];
                      a.respawn(p);
                      if (a.body.plugin) a.body.plugin.showTrail = options.showTrails;
                    });
                    // Recompute plans and start agents (show agents first, then decide, then move)
                    computePlansAndStart();
                  }
                  if (engineRef.current) engineRef.current.enabled = true;
                }} className="bg-white/5 text-white px-4 py-2 rounded">Restart Same Maze</button>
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
