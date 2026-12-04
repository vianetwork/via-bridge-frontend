import { create } from 'zustand';
import axios from 'axios';
import { API_BASE_URL } from '@/services/config';
import {
  claimKey,
  claimStatusFromFacts,
  type ClaimStatus,
  type ReadinessFact,
} from '@/services/ethereum/claim-status';

interface WithdrawalCheck {
  chainId: number;
  payloadHash: string;
  l1Vault: string;
  nonce: string;
}

interface ReadinessResult {
  payload_hash?: string;
  is_ready?: boolean;
  is_claimed?: boolean;
  error?: string;
}

interface WithdrawalReadinessState {
  // All maps and sets are keyed by claimKey(destination chain, vault, payload hash).
  readinessMap: Map<string, ReadinessFact>;
  lastCheckMap: Map<string, number>;
  claimedKeys: Set<string>;
  claimingKeys: Set<string>;
  // Interval ID for periodic checking
  checkIntervalId: NodeJS.Timeout | null;
  // Whether checking is in progress
  isChecking: boolean;

  // Actions
  setReadiness: (key: string, fact: ReadinessFact) => void;
  // False when attempt for key is already in flight. Check and add run in one synchronous step.
  acquireClaim: (key: string) => boolean;
  releaseClaim: (key: string) => void;
  markAsClaimed: (key: string) => void;
  checkWithdrawals: (withdrawals: WithdrawalCheck[], minCooldownMs?: number) => Promise<void>;
  startPeriodicCheck: (withdrawals: WithdrawalCheck[], intervalMs?: number) => void;
  stopPeriodicCheck: () => void;
}

// Missing row or row error outranks every flag in that row, is_claimed included.
function classifyResult(result: ReadinessResult | undefined): ReadinessFact | 'CLAIMED' {
  if (!result || result.error) return { kind: 'UNKNOWN' };
  if (result.is_claimed === true) return 'CLAIMED';
  if (result.is_ready === true) return { kind: 'READY' };
  if (result.is_ready === false) return { kind: 'NOT_READY' };
  return { kind: 'UNKNOWN' };
}

type ClaimFactsState = Pick<WithdrawalReadinessState, 'readinessMap' | 'claimedKeys' | 'claimingKeys'>;

export function claimStatusOf(state: ClaimFactsState, key: string): ClaimStatus {
  return claimStatusFromFacts({
    claimed: state.claimedKeys.has(key),
    claiming: state.claimingKeys.has(key),
    readiness: state.readinessMap.get(key),
  });
}

export const useWithdrawalReadinessStore = create<WithdrawalReadinessState>((set, get) => ({
  readinessMap: new Map(),
  lastCheckMap: new Map(),
  claimedKeys: new Set(),
  claimingKeys: new Set(),
  checkIntervalId: null,
  isChecking: false,

  setReadiness: (key, fact) => {
    set(state => ({ readinessMap: new Map(state.readinessMap).set(key, fact) }));
  },

  acquireClaim: (key) => {
    if (get().claimingKeys.has(key)) return false;
    set(state => ({ claimingKeys: new Set(state.claimingKeys).add(key) }));
    return true;
  },

  releaseClaim: (key) => {
    set(state => {
      const claimingKeys = new Set(state.claimingKeys);
      claimingKeys.delete(key);
      return { claimingKeys };
    });
  },

  markAsClaimed: (key) => {
    set(state => ({ claimedKeys: new Set(state.claimedKeys).add(key) }));
  },

  checkWithdrawals: async (withdrawals, minCooldownMs = 20000) => {
    if (get().isChecking) {
      return; // Already checking, skip this call
    }

    const timestamp = Date.now();
    const { lastCheckMap, claimedKeys, readinessMap } = get();

    // Check withdrawals not claimed and past cooldown.
    // Ready withdrawal rechecked every 4 minutes, others after minCooldownMs.
    const withdrawalsToCheck = withdrawals.flatMap(withdrawal => {
      let key: string;
      try {
        key = claimKey(withdrawal.chainId, withdrawal.l1Vault, withdrawal.payloadHash);
      } catch {
        return [];
      }
      if (claimedKeys.has(key)) return [];
      const lastChecked = lastCheckMap.get(key);
      const cooldown = readinessMap.get(key)?.kind === 'READY' ? 240000 : minCooldownMs;
      if (lastChecked !== undefined && timestamp - lastChecked < cooldown) return [];
      return [{ ...withdrawal, key, payloadHash: withdrawal.payloadHash.toLowerCase() }];
    });

    if (withdrawalsToCheck.length === 0) return;

    set({ isChecking: true });
    const facts = new Map<string, ReadinessFact>();
    const claimed: string[] = [];

    try {
      // Call backend API endpoint
      const response = await axios.post(
        `${API_BASE_URL}/eth/withdrawals/readiness`,
        {
          withdrawals: withdrawalsToCheck.map(withdrawal => ({
            payload_hash: withdrawal.payloadHash,
            l1_vault: withdrawal.l1Vault,
            nonce: withdrawal.nonce
          }))
        },
        {
          params: {
            network: 'sepolia'
          },
          headers: {
            'Content-Type': 'application/json'
          }
        }
      );

      if (!response.data?.success || !Array.isArray(response.data.data)) {
        throw new Error('invalid readiness response');
      }

      // Correlate by payload hash: response order is not part of contract.
      const results = new Map<string, ReadinessResult>();
      for (const result of response.data.data as ReadinessResult[]) {
        if (typeof result?.payload_hash === 'string') results.set(result.payload_hash.toLowerCase(), result);
      }

      for (const withdrawal of withdrawalsToCheck) {
        const fact = classifyResult(results.get(withdrawal.payloadHash));
        if (fact === 'CLAIMED') claimed.push(withdrawal.key);
        else facts.set(withdrawal.key, fact);
      }
    } catch (error) {
      // Error checking withdrawal readiness
      console.error('Error checking withdrawal readiness via API:', error);
      for (const withdrawal of withdrawalsToCheck) facts.set(withdrawal.key, { kind: 'UNKNOWN' });
    } finally {
      // Claim confirmed while this request was in flight stays claimed: claimStatusOf ranks it first.
      set(state => {
        const readinessMap = new Map(state.readinessMap);
        facts.forEach((fact, key) => readinessMap.set(key, fact));
        const lastCheckMap = new Map(state.lastCheckMap);
        withdrawalsToCheck.forEach(withdrawal => lastCheckMap.set(withdrawal.key, timestamp));
        const claimedKeys = new Set(state.claimedKeys);
        claimed.forEach(key => claimedKeys.add(key));
        return { readinessMap, lastCheckMap, claimedKeys, isChecking: false };
      });
    }
  },

  startPeriodicCheck: (withdrawals, intervalMs = 30000) => {
    // Stop any existing interval
    get().stopPeriodicCheck();

    if (withdrawals.length === 0) {
      return;
    }

    // Do an initial check
    get().checkWithdrawals(withdrawals);

    // Set up periodic checking
    const intervalId = setInterval(() => {
      get().checkWithdrawals(withdrawals);
    }, intervalMs);

    set({ checkIntervalId: intervalId });
  },

  stopPeriodicCheck: () => {
    const { checkIntervalId } = get();
    if (checkIntervalId) {
      clearInterval(checkIntervalId);
      set({ checkIntervalId: null });
    }
  },
}));
