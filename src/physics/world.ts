import Matter from "matter-js";
import { particleSystem } from "./particles";

export const COLORS = {
  wall: "#1a1a1a",
  exit: "#10b981",
  hazard: "#ef4444",
  agent1: "#3b82f6",
  agent2: "#8b5cf6",
  agent3: "#f59e0b",
  agent4: "#ec4899",
  background: "#0a0a0a",
  grid: "#1f2937"
};

export const createWorld = (element: HTMLElement) => {
  const engine = Matter.Engine.create({
    gravity: { x: 0, y: 1 }
  });

  // Increase iterations for better collision resolution (helps prevent tunneling)
  engine.positionIterations = 10;
  engine.velocityIterations = 6;

  const render = Matter.Render.create({
    element,
    engine,
    options: {
      width: 800,
      height: 600,
      wireframes: false,
      background: COLORS.background,
      pixelRatio: window.devicePixelRatio
    }
  });

  // Walls
  const ground = Matter.Bodies.rectangle(400, 590, 810, 20, { isStatic: true, render: { fillStyle: COLORS.wall } });
  const ceiling = Matter.Bodies.rectangle(400, 10, 810, 20, { isStatic: true, render: { fillStyle: COLORS.wall } });
  const leftWall = Matter.Bodies.rectangle(10, 300, 20, 600, { isStatic: true, render: { fillStyle: COLORS.wall } });
  const rightWall = Matter.Bodies.rectangle(790, 300, 20, 600, { isStatic: true, render: { fillStyle: COLORS.wall } });

  // Exit Door (made smaller so agents must enter it, not merely touch it)
  const exit = Matter.Bodies.rectangle(750, 540, 32, 32, { 
    isStatic: true, 
    isSensor: true,
    label: "exit",
    render: { fillStyle: COLORS.exit, opacity: 0.8 } 
  });

  Matter.World.add(engine.world, [ground, ceiling, leftWall, rightWall, exit]);

  // Custom rendering for trails
  Matter.Events.on(render, "afterRender", () => {
    const context = render.context;
    // @ts-ignore - access agents from outside if needed, but we'll pass them or find them
    const bodies = Matter.Composite.allBodies(engine.world);
    const agents = bodies.filter(b => b.label === "agent");

    context.save();
    agents.forEach(agentBody => {
      // @ts-ignore - trail is added to the agent instance which we'll need to link
      // For simplicity in this demo, we'll store trail on the body directly in App.tsx
      if (agentBody.plugin?.trail && agentBody.plugin.showTrail !== false) {
        context.beginPath();
        context.strokeStyle = agentBody.render.fillStyle as string;
        context.lineWidth = 2;
        context.globalAlpha = 0.3;
        agentBody.plugin.trail.forEach((p: any, i: number) => {
          if (i === 0) context.moveTo(p.x, p.y);
          else context.lineTo(p.x, p.y);
        });
        context.stroke();
      }
    });
    // Draw planned paths for agents (if provided in body.plugin.plan)
    agents.forEach(agentBody => {
      const p = agentBody.plugin?.plan as { x: number; y: number }[] | undefined;
      const highlight = !!agentBody.plugin?.highlight;
      const color = agentBody.plugin?.planColor || (agentBody.render.fillStyle as string) || "#fff";
      if (p && p.length > 0) {
        context.beginPath();
        context.strokeStyle = highlight ? "#10b981" : (color || "#888");
        context.lineWidth = highlight ? 3 : 2;
        context.globalAlpha = highlight ? 0.9 : 0.6;
        context.moveTo(p[0].x, p[0].y);
        for (let i = 1; i < p.length; i++) {
          context.lineTo(p[i].x, p[i].y);
        }
        context.stroke();

        // draw waypoints
        for (let i = 0; i < p.length; i++) {
          context.beginPath();
          context.fillStyle = highlight ? "#10b981" : (color || "#666");
          const s = highlight ? 4 : 3;
          context.arc(p[i].x, p[i].y, s, 0, Math.PI * 2);
          context.fill();
        }
      }
    });
    // Draw bright debug markers and labels for agents so they're visible even if render settings are odd
    agents.forEach(agentBody => {
      try {
        // Marker
        context.beginPath();
        context.fillStyle = "#ffffff";
        context.globalAlpha = 1;
        context.arc(agentBody.position.x, agentBody.position.y, 12, 0, Math.PI * 2);
        context.fill();
        context.lineWidth = 2;
        context.strokeStyle = "#000000";
        context.stroke();

        // Label (if provided via body.plugin.id)
        const id = agentBody.plugin?.id;
        if (id) {
          context.font = "12px sans-serif";
          context.textAlign = "center";
          context.textBaseline = "bottom";
          context.fillStyle = "#10b981";
          context.fillText(String(id), agentBody.position.x, agentBody.position.y - 14);
        }
      } catch (e) {}
    });
    context.restore();

    particleSystem.render(context);
  });

  return { engine, render, exit };
};

export const createHazards = (world: Matter.World, extraPendulums?: { x: number; y: number }[], enabled: boolean = true) => {
  const hazards: Matter.Body[] = [];
  const addedBodies: Matter.Body[] = [];
  const addedConstraints: Matter.Constraint[] = [];

  if (!enabled) {
    return {
      update: (_time: number) => {},
      hazards: [],
      addedBodies: [],
      addedConstraints: []
    };
  }

  // 1. Rotating Blade
  const bladePivot = Matter.Bodies.circle(200, 450, 5, { isStatic: true, render: { fillStyle: "#333" } });
  const blade = Matter.Bodies.rectangle(200, 450, 150, 10, { 
    label: "hazard",
    render: { fillStyle: COLORS.hazard } 
  });
  const bladeConstraint = Matter.Constraint.create({
    bodyA: bladePivot,
    bodyB: blade,
    pointB: { x: 0, y: 0 },
    stiffness: 1,
    length: 0
  });
  
  // 2. Swinging Hammer
  const hammerPivot = Matter.Bodies.circle(400, 100, 5, { isStatic: true, render: { fillStyle: "#333" } });
  const hammerHead = Matter.Bodies.circle(400, 300, 30, { 
    label: "hazard",
    render: { fillStyle: COLORS.hazard } 
  });
  const hammerHandle = Matter.Constraint.create({
    bodyA: hammerPivot,
    bodyB: hammerHead,
    stiffness: 0.1,
    length: 200
  });

  // 3. Moving Platform
  const platform = Matter.Bodies.rectangle(600, 400, 120, 20, { 
    isStatic: true, 
    label: "platform",
    render: { fillStyle: "#444" } 
  });

  const bodiesToAdd: Matter.Body[] = [bladePivot, blade, hammerPivot, hammerHead, platform];
  const constraintsToAdd: Matter.Constraint[] = [bladeConstraint, hammerHandle];

  // Extra pendulums from maze generator
  const pendulums: { pivot?: Matter.Body; bob?: Matter.Body; constraint?: Matter.Constraint }[] = [];
  if (extraPendulums && extraPendulums.length > 0) {
    extraPendulums.forEach((p, i) => {
      const pivot = Matter.Bodies.circle(p.x, p.y - 120, 5, { isStatic: true, render: { fillStyle: "#222" } });
      const bob = Matter.Bodies.circle(p.x, p.y, 20, { label: "hazard", render: { fillStyle: COLORS.hazard } });
      const c = Matter.Constraint.create({ bodyA: pivot, bodyB: bob, length: 120, stiffness: 0.1 });
      pendulums.push({ pivot, bob, constraint: c });
      bodiesToAdd.push(pivot, bob);
      constraintsToAdd.push(c);
      hazards.push(bob);
    });
  }
  // Add to tracking lists so caller can remove if needed
  bodiesToAdd.forEach(b => addedBodies.push(b));
  constraintsToAdd.forEach(c => addedConstraints.push(c));

  Matter.World.add(world, bodiesToAdd.concat(constraintsToAdd as any));

  // Add the main hazards to hazards list
  hazards.push(blade, hammerHead, platform);

  return {
    update: (time: number) => {
      // Rotate blade
      Matter.Body.setAngle(blade, blade.angle + 0.05);
      
      // Move platform
      const px = 600 + Math.sin(time * 0.002) * 100;
      Matter.Body.setPosition(platform, { x: px, y: 400 });
    },
    hazards,
    addedBodies,
    addedConstraints
  };
};
