// Synthetic read-only run. Never send test traffic to a public origin.
import { performance } from "node:perf_hooks";

const target = new URL(process.env.TEST_ORIGIN || "http://localhost:3000");
if (
  !["localhost", "127.0.0.1"].includes(target.hostname) ||
  target.protocol !== "http:" ||
  target.username ||
  target.password
) {
  throw new Error("Use a local HTTP origin");
}
const paths = ["/api/v1/readyz", "/api/v1/research/sources", "/"];
const concurrency = 12;
const rounds = 4;
await Promise.all(
  paths.map(async (path) => {
    const response = await fetch(new URL(path, target), {
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(path + " unavailable");
    if (path === "/api/v1/research/sources") {
      const records = await response.json();
      if (!Array.isArray(records) || !records.length) throw new Error("Empty seed");
    } else await response.arrayBuffer();
  }),
);
const durations = [];
await Promise.all(
  Array.from({ length: concurrency }, async (_, client) => {
    for (let round = 0; round < rounds; round++) {
      const path = paths[(client + round) % paths.length];
      const start = performance.now();
      const res = await fetch(new URL(path, target), {
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(path + " " + res.status);
      await res.arrayBuffer();
      durations.push(performance.now() - start);
    }
  }),
);
durations.sort((a, b) => a - b);
console.log({
  concurrency,
  requests: durations.length,
  p95Ms: Math.round(durations[Math.ceil(durations.length * 0.95) - 1]),
});
