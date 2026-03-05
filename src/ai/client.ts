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
  // Use the Vite dev proxy to avoid CORS issues in the browser
  private ollamaUrl: string = "/api/ollama/generate";
  // Fallback direct URL (useful if the Vite proxy isn't active)
  private directOllamaUrl: string = "http://localhost:11434/api/generate";
  private static lastErrorLog: number = 0;
  private forceDirect: boolean = false;
  // Cached reachability check to avoid repeated failing calls
  private lastPingTime: number = 0;
  private cachedReachable: boolean | null = null;
  private pingTTL: number = 5000; // ms

  public setForceDirect(value: boolean) {
    this.forceDirect = !!value;
  }
  public getForceDirect() {
    return this.forceDirect;
  }

  constructor() {}

  // Check if Ollama is reachable (cached for a short TTL)
  public async isAvailable(): Promise<boolean> {
    const now = Date.now();
    if (this.cachedReachable !== null && now - this.lastPingTime < this.pingTTL) return this.cachedReachable;

    // Quick probe payload
    const payload = JSON.stringify({ model: "qwen3:4b", prompt: "Ping: {\"status\": \"ok\"}", stream: false, format: "json" });

    // Try proxied endpoint first (fast in dev), then direct fallback
    try {
      const controller1 = new AbortController();
      const t1 = setTimeout(() => controller1.abort(), 1500);
      try {
        const res = await fetch(this.ollamaUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, signal: controller1.signal });
        clearTimeout(t1);
        this.cachedReachable = !!res && res.ok;
        this.lastPingTime = now;
        if (this.cachedReachable) return true;
      } catch (e) {
        clearTimeout(t1);
      }

      // Try direct URL if proxy didn't respond
      try {
        const controller2 = new AbortController();
        const t2 = setTimeout(() => controller2.abort(), 1500);
        const res2 = await fetch(this.directOllamaUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, signal: controller2.signal });
        clearTimeout(t2);
        this.cachedReachable = !!res2 && res2.ok;
        this.lastPingTime = now;
        return this.cachedReachable;
      } catch (e) {
        this.cachedReachable = false;
        this.lastPingTime = now;
        return false;
      }
    } catch (err) {
      this.cachedReachable = false;
      this.lastPingTime = now;
      return false;
    }
  }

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

  async getDecisionForModel(state: AgentState, model?: string): Promise<AIResponse> {
    const prompt = this.buildPrompt(state);
    return this.queryOllama(prompt, model);
  }

  // One-time AI planner: send a lightweight maze representation and request a JSON path
  public async getPlanFromAI(mazeRep: any, startCell: { r: number; c: number }, goalCell: { r: number; c: number }, model?: string): Promise<{ r: number; c: number }[]> {
    try {
      // Avoid attempting a plan if Ollama does not appear reachable (quick cached check)
      try {
        const avail = await this.isAvailable();
        if (!avail) return [];
      } catch (e) {
        // If the availability check itself errors, continue and let the normal flow handle it
      }
      const modelName = model || "qwen3:4b";
      const prompt = `You are a path planner. Maze (JSON): ${JSON.stringify(mazeRep)}\nStart: ${JSON.stringify(startCell)}\nGoal: ${JSON.stringify(goalCell)}\nReturn ONLY a JSON array of {"r":<row>,"c":<col>} objects representing a valid path from start to goal (inclusive). Example: [{"r":0,"c":0},{"r":0,"c":1}]. If no path exists return []`;

      const payload = JSON.stringify({ model: modelName, prompt: prompt, stream: false, format: "json" });

      let response: Response | null = null;

      if (this.forceDirect) {
        try {
          response = await fetch(this.directOllamaUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload
          });
        } catch (err) {
          throw new Error("Direct fetch to Ollama failed: " + String(err));
        }
      } else {
        try {
          response = await fetch(this.ollamaUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload
          });
        } catch (err) {
          response = null;
        }

        if (!response || (response && !response.ok && response.status === 404)) {
          try {
            response = await fetch(this.directOllamaUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: payload
            });
          } catch (err) {
            throw new Error("Proxy failed and direct fetch to Ollama failed: " + String(err));
          }
        }
      }

      if (!response || !response.ok) throw new Error("Ollama not reachable");

      const data = await response.json();

      let parsed: any = null;
      try {
        if (typeof data === "string") {
          parsed = JSON.parse(data);
        } else if (data.response && typeof data.response === "string") {
          parsed = JSON.parse(data.response);
        } else if (data.thinking && typeof data.thinking === "string") {
          parsed = JSON.parse(data.thinking);
        } else if (data.output && Array.isArray(data.output)) {
          const joined = data.output
            .map((o: any) => (typeof o === "string" ? o : o.content || o.text || ""))
            .join("\n");
          parsed = JSON.parse(joined);
        } else if (data.choices && data.choices[0]?.message?.content) {
          parsed = JSON.parse(data.choices[0].message.content);
        } else {
          parsed = data;
        }
      } catch (e) {
        try {
          const asText = typeof data === "string" ? data : JSON.stringify(data);
          const m = asText.match(/\{[\s\S]*\}/);
          if (m) parsed = JSON.parse(m[0]);
        } catch (e2) {
          parsed = null;
        }
      }

      // Expect an array of {r,c}
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.path)) return parsed.path;
      if (parsed && Array.isArray(parsed.result)) return parsed.result;
      return [];
    } catch (error) {
      const now = Date.now();
      if (now - AIClient.lastErrorLog > 5000) {
        console.error("Ollama Plan Error:", error);
        AIClient.lastErrorLog = now;
      } else {
        console.debug("Ollama Plan Error suppressed");
      }
      return [];
    }
  }

  private async queryOllama(prompt: string, model?: string): Promise<AIResponse> {
    try {
      const modelName = model || "qwen3:4b";
      const payload = JSON.stringify({ model: modelName, prompt: prompt, stream: false, format: "json" });

      let response: Response | null = null;

      if (this.forceDirect) {
        // Debug mode: always use direct Ollama URL (may be blocked by CORS in browser)
        try {
          response = await fetch(this.directOllamaUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload
          });
        } catch (err) {
          throw new Error("Direct fetch to Ollama failed: " + String(err));
        }
      } else {
        // First try the proxied endpoint (recommended).
        try {
          response = await fetch(this.ollamaUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload
          });
        } catch (err) {
          // Network error when contacting the dev server/proxy
          // Fall through to attempt a direct call below.
          response = null;
        }

        // If proxy returned 404 or fetch failed, try direct Ollama (may be blocked by CORS).
        if (!response || (response && !response.ok && response.status === 404)) {
          try {
            response = await fetch(this.directOllamaUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: payload
            });
          } catch (err) {
            throw new Error("Proxy failed and direct fetch to Ollama failed: " + String(err));
          }
        }
      }

      if (!response || !response.ok) throw new Error("Ollama not reachable");

      const data = await response.json();

      // Try multiple strategies to extract a JSON object from the Ollama response.
      let parsed: any = null;
      try {
        if (typeof data === "string") {
          parsed = JSON.parse(data);
        } else if (data.response && typeof data.response === "string") {
          parsed = JSON.parse(data.response);
        } else if (data.thinking && typeof data.thinking === "string") {
          // Ollama sometimes writes the raw output into `thinking` (observed with certain runtimes)
          parsed = JSON.parse(data.thinking);
        } else if (data.output && Array.isArray(data.output)) {
          const joined = data.output
            .map((o: any) => (typeof o === "string" ? o : o.content || o.text || ""))
            .join("\n");
          parsed = JSON.parse(joined);
        } else if (data.choices && data.choices[0]?.message?.content) {
          parsed = JSON.parse(data.choices[0].message.content);
        } else {
          parsed = data;
        }
      } catch (e) {
        // Last-resort: try to find and parse the first JSON-looking substring.
        try {
          const asText = typeof data === "string" ? data : JSON.stringify(data);
          const m = asText.match(/\{[\s\S]*\}/);
          if (m) parsed = JSON.parse(m[0]);
        } catch (e2) {
          parsed = null;
        }
      }

      return {
        action: (parsed?.action || "WAIT") as Action,
        reason: parsed?.reason || "No reasoning provided."
      };
    } catch (error) {
      const now = Date.now();
      if (now - AIClient.lastErrorLog > 5000) {
        console.error("Ollama Error:", error);
        AIClient.lastErrorLog = now;
      } else {
        // Suppress frequent identical errors to avoid console spam
        console.debug("Ollama Error suppressed");
      }
      return { action: "WAIT", reason: "Ollama not reachable. Ensure it is running locally." };
    }
  }
}

export const aiClient = new AIClient();
