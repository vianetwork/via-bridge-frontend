"use client";

import Image from "next/image";
import { ChevronDown } from "lucide-react";
import { AssetSelectionDialog } from "@/components/ethereum-bridge/dialogs/asset-selection-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SUPPORTED_ASSETS } from "@/services/ethereum/config";

interface AssetAndVaultSectionProps {
  selectedAssetSymbol: string;
  onSelectAsset: (symbol: string) => void;
  isYieldEnabled: boolean;
  onToggleYield: (enabled: boolean) => void;
  vault: { apy: string; tvl: string; rate: string | null };
}

/** Selected asset's vault: its figures, a button that changes the asset, and the yield toggle. */
export function AssetAndVaultSection({
  selectedAssetSymbol,
  onSelectAsset,
  isYieldEnabled,
  onToggleYield,
  vault,
}: AssetAndVaultSectionProps) {
  const asset =
    SUPPORTED_ASSETS.find((each) => each.symbol === selectedAssetSymbol) ?? SUPPORTED_ASSETS[0];
  const yieldToggleId = `yield-mode-${asset.symbol}`;
  return (
    <div className="px-8 mb-4">
      <Card className="py-3 border-primary bg-primary/5">
        <CardHeader className="pb-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="relative h-6 w-6 rounded-full overflow-hidden shrink-0">
                <Image src={asset.icon} alt="" fill className="object-cover" />
              </div>
              <CardTitle className="text-sm font-medium truncate">{asset.name}</CardTitle>
            </div>
            <AssetSelectionDialog
              selectedSymbol={selectedAssetSymbol}
              onSelect={onSelectAsset}
              trigger={
                <button
                  type="button"
                  className="text-xs font-medium text-muted-foreground flex items-center gap-1 rounded px-1 hover:text-foreground focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  Change <ChevronDown className="h-3 w-3" aria-hidden />
                </button>
              }
            />
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4">
            <div className="text-2xl font-bold">{asset.symbol}</div>
            <div className="text-right space-y-1">
              <div>
                <div className="text-xs text-muted-foreground">APY</div>
                <div className="text-sm font-semibold">{vault.apy}</div>
              </div>
              {vault.rate && (
                <div>
                  <div className="text-xs text-muted-foreground">Rate</div>
                  <div className="text-sm font-semibold text-foreground">{vault.rate}</div>
                </div>
              )}
            </div>
          </div>
          <div className="mt-2 text-xs text-muted-foreground">
            TVL: <span className="font-medium text-foreground">{vault.tvl}</span>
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
