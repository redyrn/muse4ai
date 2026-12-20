import { describe, expect, it } from "vitest";
import { parseOperatorGrantFlags } from "../src/main/api/oauth/http";
import { OAuthService, OAuthError } from "../src/main/api/oauth/service";
import type { OAuthStore, OperatorPairingRow } from "../src/main/api/oauth/store";
import { SWARM_MODES, validateSwarmQuota } from "../src/shared/swarm";

function makeMemoryPairingStore(initial: OperatorPairingRow[] = []): OAuthStore {
  const pairings = [...initial];
  return {
    db: {} as never,
    activeClientCount: () => 0,
    staleClient: () => null,
    deleteClient: () => false,
    insertClient: () => { throw new Error("not used"); },
    getClient: () => null,
    listClients: () => [],
    touchClient: () => undefined,
    revokeClient: () => false,
    insertCode: () => undefined,
    consumeCode: () => null,
    insertToken: () => undefined,
    tokenByRefresh: () => null,
    tokenById: () => null,
    activeTokensForClient: () => [],
    markReplaced: () => undefined,
    touchToken: () => undefined,
    revokeToken: () => false,
    revokeFamily: () => 0,
    revokeClientTokens: () => 0,
    insertConsent: () => { throw new Error("not used"); },
    getConsent: () => null,
    pendingConsents: () => [],
    bumpConsentTries: () => 0,
    decideConsent: () => false,
    insertPairing: (p: Parameters<OAuthStore["insertPairing"]>[0]) => {
      const row: OperatorPairingRow = {
        id: p.id,
        userCodeSha256: p.userCodeSha256,
        deviceCodeSha256: null,
        deviceName: null,
        platform: null,
        appVersion: null,
        status: "pending_claim",
        attempts: 0,
        createdAt: p.now,
        expiresAt: p.expiresAt,
        claimedAt: null,
        decidedAt: null,
        deviceId: null,
      };
      pairings.push(row);
      return row;
    },
    pairingByUserCode: () => null,
    pairingByDeviceCode: () => null,
    getPairing: (id: string) => pairings.find((x) => x.id === id) ?? null,
    activePairing: () => pairings.find((x) => x.status === "pending_claim") ?? null,
    listPairings: () => pairings,
    bumpPairingAttempts: () => 0,
    claimPairing: () => false,
    approvePairingAtomic: () => false,
    decidePairing: () => false,
    insertDevice: () => { throw new Error("not used"); },
    deviceByClient: () => null,
    getDevice: () => null,
    listDevices: () => [],
    touchDevice: () => undefined,
    revokeDevice: () => false,
    prune: () => 0,
  } as unknown as OAuthStore;
}

describe("L3-L6 production regression tests", () => {
  it("L3: OAuthService.createOperatorPairing rejects when active pairing quota is exhausted", () => {
    const svc = new OAuthService({
      store: makeMemoryPairingStore(),
      keys: {} as never,
      now: () => 1_700_000_000_000,
      log: () => undefined,
    });
    for (let i = 0; i < 8; i++) svc.createOperatorPairing();
    let caught: unknown;
    try {
      svc.createOperatorPairing();
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(OAuthError);
    expect((caught as OAuthError).status).toBe(429);
    expect((caught as OAuthError).code).toBe("too_many_pairings");
  });

  it("L4: parseOperatorGrantFlags preserves explicit booleans without inversion", () => {
    expect(parseOperatorGrantFlags({})).toEqual({ staff: false, operator: false });
    expect(parseOperatorGrantFlags({ grant_operator: "1" })).toEqual({ staff: false, operator: true });
    expect(parseOperatorGrantFlags({ grant_staff: "1", grant_operator: "0" })).toEqual({ staff: true, operator: false });
  });

  it("L5: SWARM mode definitions keep besar gated behind explicit confirmation", () => {
    expect(SWARM_MODES.besar.needsConfirm).toBe(true);
    expect(validateSwarmQuota([8, 8, 8, 8, 8], "besar").ok).toBe(true);
  });

  it("L6: validateSwarmQuota rejects negative allocations", () => {
    expect(validateSwarmQuota([-1, 3, 3, 3, 3], "aman").ok).toBe(false);
  });
});
