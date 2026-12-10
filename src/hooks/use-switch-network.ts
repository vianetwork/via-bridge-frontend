"use client";

import { toast } from "sonner";
import { useSwitchChain } from "wagmi";
import { errorMessage, isCancelled } from "@/utils/errors";

/** wagmi's chain switch, with failed switch reported once. Rejection in wallet is not failure. */
export function useSwitchNetwork() {
  return useSwitchChain({
    mutation: {
      onError: (error) => {
        if (!isCancelled(error))
          toast.error("Could not switch network", { description: errorMessage(error) });
      },
    },
  });
}
