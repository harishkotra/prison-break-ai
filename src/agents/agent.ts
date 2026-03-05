import Matter from "matter-js";
import { Action, aiClient, AgentState } from "../ai/client";
import { COLORS } from "../physics/world";

export interface AgentData {
  id: string;
  color: string;
  personality: string;
  attempts: number;
  failures: string[];
  memory: string[];
  lastAction: Action;
  lastReason: string;
  isThinking: boolean;
  model?: string;
}

export class Agent {
  public body: Matter.Body;
  public data: AgentData;
  public trail: { x: number; y: number }[] = [];
  public plan: { x: number; y: number }[] = [];
  private planIndex: number = 0;
  private lastProgressPos: { x: number; y: number } = { x: 0, y: 0 };
  private lastProgressTime: number = Date.now();
  private stallThresholdMs: number = 2500;
  private lastDecisionTime: number = 0;
  private decisionInterval: number = 1500; // ms
  private startPos: { x: number; y: number };
  private model: string;
  public running: boolean = false;

  constructor(id: string, color: string, personality: string, x: number, y: number, model: string = "qwen3:4b") {
    this.startPos = { x, y };
    this.model = model;
    this.body = Matter.Bodies.circle(x, y, 15, {
      friction: 0.1,
      frictionAir: 0.02,
      restitution: 0.3,
      label: "agent",
      render: {
        fillStyle: color,
        strokeStyle: "#fff",
        lineWidth: 2
      }
    });

    this.data = {
      id,
      color,
      personality,
      attempts: 1,
      failures: [],
      memory: [],
      lastAction: "WAIT",
      lastReason: "Initializing...",
      isThinking: false
      ,model: this.model
    };
  }

  public start() {
    this.running = true;
    this.data.lastReason = "Started";
  }

  reset(reason?: string) {
    if (reason) {
      this.data.failures.push(reason);
      this.data.memory.push(`Failed at (${Math.round(this.body.position.x)}, ${Math.round(this.body.position.y)}): ${reason}`);
    }
    this.data.attempts++;
    this.trail = [];
    // Ensure body is dynamic again when resetting
    try { Matter.Body.setStatic(this.body, false); } catch (e) {}
    try { (this.body as any).collisionFilter = (this.body as any).collisionFilter || {}; (this.body as any).collisionFilter.mask = 0xFFFFFFFF; } catch (e) {}
    Matter.Body.setPosition(this.body, this.startPos);
    Matter.Body.setVelocity(this.body, { x: 0, y: 0 });
    this.data.lastAction = "WAIT";
    this.data.lastReason = "Restarting after failure...";
    // clear any previous plan on reset
    this.plan = [];
    this.planIndex = 0;
  }

  // Move the agent to a new start position without incrementing attempts
  public respawn(startPos?: { x: number; y: number }) {
    if (startPos) this.startPos = startPos;
    this.trail = [];
    // Make sure the body is dynamic and can move after respawn
    try { Matter.Body.setStatic(this.body, false); } catch (e) {}
    try { (this.body as any).collisionFilter = (this.body as any).collisionFilter || {}; (this.body as any).collisionFilter.mask = 0xFFFFFFFF; } catch (e) {}
    Matter.Body.setPosition(this.body, this.startPos);
    Matter.Body.setVelocity(this.body, { x: 0, y: 0 });
    this.data.lastAction = "WAIT";
    this.data.lastReason = "Respawned";
    // clear plan when respawning
    this.plan = [];
    this.planIndex = 0;
  }

  // Update the model used for this agent at runtime
  public setModel(newModel: string) {
    this.model = newModel;
    this.data.model = newModel;
  }

  async update(time: number, exitPos: { x: number; y: number }, hazards: Matter.Body[]) {
    // Update trail
    if (time % 5 === 0) {
      this.trail.push({ ...this.body.position });
      if (this.trail.length > 20) this.trail.shift();
    }

    // If a path plan exists, follow it (only when started); otherwise when started use the legacy decision maker.
    if (this.plan && this.plan.length > 0) {
      if (this.running) this.followPlan();
      else this.data.lastReason = `Plan ready (${this.plan.length} steps)`;
    } else {
      if (this.running) {
        if (time - this.lastDecisionTime > this.decisionInterval && !this.data.isThinking) {
          this.lastDecisionTime = time;
          await this.makeDecision(exitPos, hazards);
        }
        // Apply continuous force based on last action if needed
        this.applyAction();
      } else {
        this.data.lastReason = "Waiting to start";
      }
    }

    // Clamp velocity to avoid tunneling through thin walls at high speeds
    this.clampVelocity();
  }

  private clampVelocity() {
    const maxX = 8; // max horizontal speed
    const maxY = 20; // max vertical speed
    const v = this.body.velocity;
    let vx = v.x;
    let vy = v.y;
    if (vx > maxX) vx = maxX;
    if (vx < -maxX) vx = -maxX;
    if (vy > maxY) vy = maxY;
    if (vy < -maxY) vy = -maxY;
    // Only set if clamping is needed to avoid extra engine churn
    if (vx !== v.x || vy !== v.y) {
      Matter.Body.setVelocity(this.body, { x: vx, y: vy });
    }
  }

  private async makeDecision(exitPos: { x: number; y: number }, hazards: Matter.Body[]) {
    this.data.isThinking = true;

    const nearbyHazards = hazards
      .map(h => ({
        type: h.label || "obstacle",
        position: h.position,
        distance: Matter.Vector.magnitude(Matter.Vector.sub(this.body.position, h.position))
      }))
      .filter(h => h.distance < 200)
      .sort((a, b) => a.distance - b.distance);

    const state: AgentState = {
      id: this.data.id,
      position: this.body.position,
      velocity: this.body.velocity,
      distanceToExit: Matter.Vector.magnitude(Matter.Vector.sub(this.body.position, exitPos)),
      nearbyHazards,
      failures: this.data.failures.slice(-5),
      personality: this.data.personality,
      memory: this.data.memory.slice(-5)
    };

    const response = await aiClient.getDecisionForModel(state, this.model);
    
    this.data.lastAction = response.action;
    this.data.lastReason = response.reason;
    this.data.memory.push(`Action: ${response.action} - ${response.reason}`);
    this.data.isThinking = false;
  }

  private applyAction() {
    const force = 0.002;
    const jumpForce = 0.05;
    const dashForce = 0.01;

    switch (this.data.lastAction) {
      case "MOVE_LEFT":
        Matter.Body.applyForce(this.body, this.body.position, { x: -force, y: 0 });
        break;
      case "MOVE_RIGHT":
        Matter.Body.applyForce(this.body, this.body.position, { x: force, y: 0 });
        break;
      case "JUMP":
        // Only jump if somewhat grounded (simple check)
        if (Math.abs(this.body.velocity.y) < 0.1) {
          Matter.Body.applyForce(this.body, this.body.position, { x: 0, y: -jumpForce });
        }
        break;
      case "DASH":
        const dir = this.body.velocity.x >= 0 ? 1 : -1;
        Matter.Body.applyForce(this.body, this.body.position, { x: dir * dashForce, y: 0 });
        break;
      case "RETREAT":
        Matter.Body.applyForce(this.body, this.body.position, { x: -force * 2, y: 0 });
        break;
      case "WAIT":
      default:
        // Do nothing
        break;
    }
  }

  public setPlan(plan: { x: number; y: number }[]) {
    this.plan = plan || [];
    this.planIndex = 0;
    if (this.plan.length > 0) {
      this.data.lastReason = `Following plan (${this.plan.length} steps)`;
      this.data.lastAction = "WAIT";
    }
    // remember progress anchor for stall detection
    this.lastProgressPos = { ...this.body.position };
    this.lastProgressTime = Date.now();
    // attach to body plugin for rendering
    if (!this.body.plugin) this.body.plugin = {} as any;
    (this.body.plugin as any).plan = this.plan;
    (this.body.plugin as any).planColor = this.body.render.fillStyle || "#fff";
  }

  private followPlan() {
    if (!this.plan || this.planIndex >= this.plan.length) {
      this.plan = [];
      this.planIndex = 0;
      this.data.lastAction = "WAIT";
      return;
    }
    const target = this.plan[this.planIndex];
    const dx = target.x - this.body.position.x;
    const dy = target.y - this.body.position.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const arriveThreshold = 8;
    if (dist < arriveThreshold) {
      this.planIndex++;
      // record progress
      this.lastProgressPos = { ...this.body.position };
      this.lastProgressTime = Date.now();
      return;
    }

    // Move towards target with a vector force
    const mag = 0.0009; // tuned small force for smooth movement
    const nx = dx / dist;
    const ny = dy / dist;
    Matter.Body.applyForce(this.body, this.body.position, { x: nx * mag, y: ny * mag });

    // update lastAction headline for HUD
    if (Math.abs(nx) > 0.2) {
      this.data.lastAction = nx > 0 ? "MOVE_RIGHT" : "MOVE_LEFT";
    } else if (ny < -0.1) {
      this.data.lastAction = "JUMP";
    } else {
      this.data.lastAction = "WAIT";
    }
  }

  public isStalled(now: number) {
    if (!this.plan || this.plan.length === 0) return false;
    // If we've moved since last progress anchor, consider not stalled
    const moved = Matter.Vector.magnitude(Matter.Vector.sub(this.body.position, this.lastProgressPos));
    if (moved > 6) {
      this.lastProgressPos = { ...this.body.position };
      this.lastProgressTime = now;
      return false;
    }
    return now - this.lastProgressTime > this.stallThresholdMs;
  }
}
