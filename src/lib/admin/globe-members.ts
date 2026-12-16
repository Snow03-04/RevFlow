import "server-only";
import { createHash, createHmac } from "node:crypto";
import { serverEnv } from "@/lib/env";

// SHA-256 of the four immutable Auth IDs, in precedence order for shared
// stores. Display names, email changes and user-editable metadata grant nothing.
const members = [
  "359b0bad9e91ee3f1277fb97d6de520b5af431494e9d99ed42d08bf5eb8deec8", // Tomás
  "09afcc774bb12a44b78f03019e9289bf8d5e0cca5121c98f2845fb976e7949d9", // Pedrosa
  "33f8290ec01c6984f880c9d1e7951efd029983bc0bb81d5e309a833750d33f0a", // Guilherme Santos
  "048a5cccea9eb815e0bad6fa9d1fef430be2ef0260052fc39ba487e9aa897341", // Simão
];
export const memberCount = members.length;
export function globeMemberIndex(id: string) {
  return members.indexOf(createHash("sha256").update(id).digest("hex"));
}

// Invalidation only. No account topic, store ID or order data is sent here.
export function adminGlobeTopic(day: string) {
  return "priv-" + createHmac("sha256", serverEnv.cronSecret).update("revflow:globe-priv:" + day).digest("hex").slice(0, 40);
}
