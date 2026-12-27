import { createHash, timingSafeEqual } from "crypto";

// Token check for the agent API (Misty). The token lives only in the
// AGENT_API_TOKEN environment variable on the server. Compared by hash so
// the check takes the same time whatever is sent.
export function agentTokenOk(request) {
  const expected = process.env.AGENT_API_TOKEN || "";
  if (expected.length < 32) return false; // not set up: refuse everything
  const header = request.headers.get("authorization") || "";
  const sent = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!sent) return false;
  const a = createHash("sha256").update(sent).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
