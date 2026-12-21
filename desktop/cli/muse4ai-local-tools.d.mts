import type { Server } from "node:http";
import type { DatabaseSync } from "node:sqlite";

export const LOCAL_BRIDGE_HOST: "127.0.0.1";
export const LOCAL_BRIDGE_DEFAULT_PORT: number;
export const DEFAULT_UPSTREAM_URL: string;
export const DEFAULT_UPSTREAM_MODEL: string;
export const LOCAL_BRIDGE_LABEL: string;
export function redactText(input: unknown): string;
export function assertLoopbackHost(host: string): "127.0.0.1";
export function isAllowedLoopbackHostHeader(headerVal?: string): boolean;
export function isAllowedLoopbackOriginHeader(originVal?: string): boolean;
export function validateUpstreamUrl(rawUrl: string): string;
export function createLocalGeminiBridgeServer(opts?: {
  host?: string;
  port?: number;
  upstreamUrl?: string;
  model?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRequestsPerMinute?: number;
  authToken?: string;
}): {
  server: Server;
  host: string;
  upstreamUrl: string;
  model: string;
  getAuditLog: () => Array<{ ts: string; method: string; tool: string | null; ok: boolean; status: number; latencyMs: number; error: string | null }>;
  listen: () => Promise<{ host: string; port: number; url: string }>;
  close: () => Promise<void>;
};
export function defaultDbPath(): string;
export function inspectBaseline(db: DatabaseSync): Record<string, unknown>;
export function assertIsTestRow(row: { is_test?: number } | undefined, kind?: string): void;
export function deleteTestRowGuarded(db: DatabaseSync, table: string, id: string): number;
export function runSwarmLiveTest(
  db: DatabaseSync,
  opts?: { runKey?: string; keep?: boolean; employees?: Array<{ id: string; name: string; handle: string }> },
): {
  ok: boolean;
  runKey: string;
  groupId: string;
  runId: string;
  ownerId: string;
  counts: {
    tasksCreatedForRun: number;
    steersQueued: number;
    steersSent: number;
    subagents: number;
    escalationDecision?: { id: string; status: string; evidence: string; is_test: number };
  };
  matrix: Array<Record<string, unknown>>;
  cleaned: Record<string, number> | null;
  baselineBefore: Record<string, unknown>;
  baselineAfter: Record<string, unknown>;
};
export function cleanupTestItems(db: DatabaseSync): Record<string, number>;
