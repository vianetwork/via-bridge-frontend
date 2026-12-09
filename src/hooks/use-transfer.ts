"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TransferStep } from "@/services/bridge/types";
import { errorMessage, isCancelled } from "@/utils/errors";
import { refreshAfterTransfer } from "@/utils/queries";

export interface TransferRun {
  signal: AbortSignal;
  report: (step: TransferStep) => void;
}

/**
 * One transfer at time: its step, its result, and one error when it fails.
 * Cancel exists only until first wallet prompt: open prompt cannot be taken back.
 * `submitted` keeps what was sent: screen shows those values, not form's current ones.
 */
export function useTransfer<Variables, Result>(run: (variables: Variables, transfer: TransferRun) => Promise<Result>) {
  const [step, setStep] = useState<TransferStep>("Preparing");
  const controller = useRef<AbortController | undefined>(undefined);
  const queryClient = useQueryClient();
  // Second click before first render of pending state must not start second transfer.
  const running = useRef(false);
  const mutation = useMutation({
    mutationFn: (variables: Variables) => {
      const { signal } = (controller.current = new AbortController());
      setStep("Preparing");
      // After Cancel, error of read that was running is not shown: outcome is Cancel.
      return run(variables, { signal, report: setStep }).catch((error: unknown) => {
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
  return {
    submit: (variables: Variables) => {
      if (running.current) return;
      running.current = true;
      mutation.mutate(variables);
    },
    isPending: mutation.isPending,
    step,
    canCancel: mutation.isPending && step === "Preparing",
    cancel: () => controller.current?.abort(),
    submitted: mutation.isIdle ? undefined : mutation.variables,
    result: mutation.data,
    error: failure,
    errorMessage: failure ? errorMessage(failure) : null,
    reset: mutation.reset,
  };
}
