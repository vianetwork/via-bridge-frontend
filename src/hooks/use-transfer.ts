"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TransferStep } from "@/services/bridge/types";
import { NoHashError } from "@/services/bridge/sent-transfer";
import { errorMessage, isCancelled } from "@/utils/errors";
import { refreshAfterTransfer } from "@/utils/queries";

export interface TransferRun {
  signal: AbortSignal;
  report: (step: TransferStep, note?: string) => void;
}

/**
 * One transfer at time: its step, its result, and one error when it fails.
 * Cancel exists only until first wallet prompt: open prompt cannot be taken back.
 * `submitted` keeps what was sent: screen shows those values, not form's current ones.
 */
export function useTransfer<Variables, Result>(
  run: (variables: Variables, transfer: TransferRun) => Promise<Result>,
) {
  const [{ step, note }, setProgress] = useState<{ step: TransferStep; note?: string }>({
    step: "Preparing",
  });
  const controller = useRef<AbortController | undefined>(undefined);
  const queryClient = useQueryClient();
  // Second click before first render of pending state must not start second transfer.
  const running = useRef(false);
  // Set in same turn as first wallet prompt: Cancel pressed before next render must not hide sent transfer.
  const prompted = useRef(false);
  const mutation = useMutation({
    mutationFn: (variables: Variables) => {
      const { signal } = (controller.current = new AbortController());
      prompted.current = false;
      const report: TransferRun["report"] = (next, note) => {
        if (next !== "Preparing") prompted.current = true;
        setProgress({ step: next, note });
      };
      // After Cancel, error of read that was running is not shown: outcome is Cancel.
      return run(variables, { signal, report }).catch((error: unknown) => {
        signal.throwIfAborted();
        throw error;
      });
    },
    retry: false,
    onSettled: () => {
      running.current = false;
      void refreshAfterTransfer(queryClient);
    },
    // Paused transfer would resume, and prompt wallet, whenever browser comes back online.
    networkMode: "always",
  });

  const failure = mutation.error && !isCancelled(mutation.error) ? mutation.error : null;
  // Wallet may have sent it: no new submit until person resets form.
  const blocked = mutation.error instanceof NoHashError;
  return {
    submit: (variables: Variables) => {
      if (running.current || blocked) return;
      setProgress({ step: "Preparing" });
      running.current = true;
      mutation.mutate(variables);
    },
    isPending: mutation.isPending,
    blocked,
    step,
    note,
    canCancel: mutation.isPending && step === "Preparing",
    cancel: () => {
      if (!prompted.current) controller.current?.abort();
    },
    submitted: mutation.isIdle ? undefined : mutation.variables,
    result: mutation.data,
    error: failure,
    errorMessage: failure ? errorMessage(failure) : null,
    /** Clears outcome. Refused while transfer runs: its review and result must stay. */
    reset: () => {
      if (!running.current) mutation.reset();
    },
  };
}
