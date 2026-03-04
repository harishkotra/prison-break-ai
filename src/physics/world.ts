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

  // Exit Door
  const exit = Matter.Bodies.rectangle(750, 540, 60, 80, { 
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
      if (agentBody.plugin?.trail) {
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
    context.restore();

    particleSystem.render(context);
  });

  return { engine, render, exit };
};

export const createHazards = (world: Matter.World) => {
  const hazards: Matter.Body[] = [];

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

  Matter.World.add(world, [bladePivot, blade, bladeConstraint, hammerPivot, hammerHead, hammerHandle, platform]);

  return {
    update: (time: number) => {
      // Rotate blade
      Matter.Body.setAngle(blade, blade.angle + 0.05);
      
      // Move platform
      const px = 600 + Math.sin(time * 0.002) * 100;
      Matter.Body.setPosition(platform, { x: px, y: 400 });
    },
    hazards: [blade, hammerHead, platform]
  };
};
