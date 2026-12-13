"use client";

import Image from "next/image";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { SupportedAsset } from "@/services/ethereum/config";

interface AssetAndVaultSectionProps {
  asset: SupportedAsset;
  isYieldEnabled: boolean;
  onToggleYield: (enabled: boolean) => void;
  vault: { apy: string; tvl: string; rate: string | null };
}

export function AssetAndVaultSection({
  asset,
  isYieldEnabled,
  onToggleYield,
  vault,
}: AssetAndVaultSectionProps) {
  const yieldToggleId = `yield-mode-${asset.symbol}`;
  return (
    <div className="px-4 sm:px-8 mb-4">
      <Card className="py-3 gap-3 border-primary/40 bg-primary/5">
        <CardHeader className="max-sm:px-3">
          <div className="flex items-center gap-2">
            <Image src={asset.icon} alt="" width={24} height={24} />
            <CardTitle className="text-sm font-semibold">{asset.symbol}</CardTitle>
            <span className="text-xs text-muted-foreground">{asset.name}</span>
            <span className="ml-auto text-xs">TVL {vault.tvl}</span>
          </div>
        </CardHeader>
        <CardContent className="max-sm:px-3">
          <div className="flex flex-wrap justify-between gap-2 text-xs sm:text-sm text-muted-foreground">
            {vault.rate && (
              <span>
                Rate <strong className="text-foreground">{vault.rate}</strong>
              </span>
            )}
            <span>
              APY <strong className="text-foreground">{vault.apy}</strong>
            </span>
          </div>
          <div className="mt-3 pt-2 border-t border-border/40 flex items-center gap-2">
            <Checkbox
              id={yieldToggleId}
              checked={!isYieldEnabled}
              onCheckedChange={(checked) => onToggleYield(checked !== true)}
              className="mt-0.5"
            />
            <Label
              htmlFor={yieldToggleId}
              className="text-xs font-medium leading-none cursor-pointer"
            >
              Normal bridging without yield
            </Label>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
