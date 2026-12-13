import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { BRIDGES, UNCONFIGURED } from "@/services/bridge/routes";

export function BridgePage({
  bridge,
  children,
}: {
  bridge: keyof typeof BRIDGES;
  children: ReactNode;
}) {
  const name = bridge === "bitcoin" ? "Bitcoin" : "Ethereum";
  return (
    <section className="container max-w-6xl mx-auto px-3 py-4 sm:px-4 sm:py-6">
      <h1 className="text-center text-2xl sm:text-3xl font-bold mb-2">{name} Bridge</h1>
      {BRIDGES[bridge] ? (
        children
      ) : (
        <div className="my-8 text-center">
          <p>{UNCONFIGURED}</p>
          <Button className="mt-4" disabled>
            Transfer
          </Button>
        </div>
      )}
    </section>
  );
}
