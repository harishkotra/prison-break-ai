export type Action = "MOVE_LEFT" | "MOVE_RIGHT" | "WAIT" | "JUMP" | "DASH" | "RETREAT";

export interface AgentState {
  id: string;
  position: { x: number; y: number };
  velocity: { x: number; y: number };
  distanceToExit: number;
  nearbyHazards: Array<{ type: string; distance: number; position: { x: number; y: number } }>;
  failures: string[];
  personality: string;
  memory: string[];
}

export interface AIResponse {
  action: Action;
  reason: string;
}

export class AIClient {
  private ollamaUrl: string = "http://localhost:11434/api/generate";

  constructor() {}

  async getDecision(state: AgentState): Promise<AIResponse> {
    const prompt = this.buildPrompt(state);
    return this.queryOllama(prompt);
  }

  private buildPrompt(state: AgentState): string {
    return `You control an agent trapped inside a physics prison.
Goal: Reach the exit while avoiding hazards.

Agent State:
- ID: ${state.id}
- Personality: ${state.personality}
- Position: (${Math.round(state.position.x)}, ${Math.round(state.position.y)})
- Distance to exit: ${Math.round(state.distanceToExit)}
- Nearby hazards: ${state.nearbyHazards.map(h => `${h.type} at ${Math.round(h.distance)}px`).join(", ") || "None"}

Previous failures:
${state.failures.length > 0 ? state.failures.join("\n") : "None yet."}

Recent Memory:
${state.memory.slice(-3).join("\n") || "No recent memories."}

Constraint:
Choose EXACTLY one action from: MOVE_LEFT, MOVE_RIGHT, WAIT, JUMP, DASH, RETREAT.
Explain reasoning briefly.

Return ONLY a JSON object:
{
 "action": "...",
 "reason": "..."
}`;
  }

  private async queryOllama(prompt: string): Promise<AIResponse> {
    try {
      const response = await fetch(this.ollamaUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "qwen2.5",
          prompt: prompt,
          stream: false,
          format: "json"
        })
      });

      if (!response.ok) throw new Error("Ollama not reachable");
      
      const data = await response.json();
      const parsed = JSON.parse(data.response);
      return {
        action: (parsed.action || "WAIT") as Action,
        reason: parsed.reason || "No reasoning provided."
      };
    } catch (error) {
      console.error("Ollama Error:", error);
      return { action: "WAIT", reason: "Ollama not reachable. Ensure it is running locally." };
    }
  }
}

export const aiClient = new AIClient();
