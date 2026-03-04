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
}

export class Agent {
  public body: Matter.Body;
  public data: AgentData;
  public trail: { x: number; y: number }[] = [];
  private lastDecisionTime: number = 0;
  private decisionInterval: number = 1500; // ms
  private startPos: { x: number; y: number };

  constructor(id: string, color: string, personality: string, x: number, y: number) {
    this.startPos = { x, y };
    this.body = Matter.Bodies.circle(x, y, 15, {
      friction: 0.1,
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
    };
  }

  reset(reason?: string) {
    if (reason) {
      this.data.failures.push(reason);
      this.data.memory.push(`Failed at (${Math.round(this.body.position.x)}, ${Math.round(this.body.position.y)}): ${reason}`);
    }
    this.data.attempts++;
    this.trail = [];
    Matter.Body.setPosition(this.body, this.startPos);
    Matter.Body.setVelocity(this.body, { x: 0, y: 0 });
    this.data.lastAction = "WAIT";
    this.data.lastReason = "Restarting after failure...";
  }

  async update(time: number, exitPos: { x: number; y: number }, hazards: Matter.Body[]) {
    // Update trail
    if (time % 5 === 0) {
      this.trail.push({ ...this.body.position });
      if (this.trail.length > 20) this.trail.shift();
    }

    if (time - this.lastDecisionTime > this.decisionInterval && !this.data.isThinking) {
      this.lastDecisionTime = time;
      await this.makeDecision(exitPos, hazards);
    }

    // Apply continuous force based on last action if needed
    this.applyAction();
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

    const response = await aiClient.getDecision(state);
    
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
}
