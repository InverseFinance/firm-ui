"use client";

import { useMemo } from "react";
import { useAccount, useReadContracts } from "wagmi";
import { formatUnits, zeroAddress, type Address } from "viem";
import { F2_MARKET_ABI, F2_ESCROW_ABI } from "@/config/abis";
import { useMarkets } from "@/hooks/use-markets";
import { calcNewHealth, swapReferencePrice } from "@/lib/firm-math";
import type { FirmMarket } from "@/types/firm";

export type PortfolioPosition = {
  market: FirmMarket;
  escrow: Address;
  deposits: number;
  /** at the oracle price, which borrowing power, leverage and liquidation go by */
  depositsUsd: number;
  /**
   * At market price, for what the portfolio is worth: a Pendle PT at Pendle's price
   * (its oracle prices it lower until maturity, see `swapReferencePrice`), anything
   * else, or a PT with no Pendle price, at the oracle price, which follows the market.
   */
  depositsValueUsd: number;
  debt: number;
  perc: number;
  liquidationPrice: number | null;
};

export function usePortfolio() {
  const { address, isConnected } = useAccount();
  const { markets, isLoading: marketsLoading } = useMarkets();

  // Round 1: escrow + debt for every market in one multicall.
  const base = useReadContracts({
    query: { enabled: isConnected && markets.length > 0, refetchInterval: 45_000 },
    contracts: isConnected
      ? markets.flatMap((m) => [
          { address: m.address as Address, abi: F2_MARKET_ABI, functionName: "escrows", args: [address!] } as const,
          { address: m.address as Address, abi: F2_MARKET_ABI, functionName: "debts", args: [address!] } as const,
        ])
      : [],
  });

  const escrows = useMemo(() => {
    return markets.map((m, i) => {
      const escrow = base.data?.[i * 2]?.result as Address | undefined;
      const debtRaw = (base.data?.[i * 2 + 1]?.result as bigint | undefined) ?? 0n;
      return { market: m, escrow, debt: Number(formatUnits(debtRaw, 18)) };
    });
  }, [markets, base.data]);

  // Round 2: collateral balance for markets that have a deployed escrow.
  const withEscrow = escrows.filter((e) => e.escrow && e.escrow !== zeroAddress);
  const balances = useReadContracts({
    query: { enabled: withEscrow.length > 0, refetchInterval: 45_000 },
    contracts: withEscrow.map(
      (e) => ({ address: e.escrow as Address, abi: F2_ESCROW_ABI, functionName: "balance" }) as const,
    ),
  });

  const positions = useMemo<PortfolioPosition[]>(() => {
    const out: PortfolioPosition[] = [];
    withEscrow.forEach((e, idx) => {
      const balRaw = (balances.data?.[idx]?.result as bigint | undefined) ?? 0n;
      const deposits = Number(formatUnits(balRaw, e.market.decimals ?? 18));
      if (deposits <= 0 && e.debt <= 0) return;
      const health = calcNewHealth(e.market, deposits, e.debt);
      out.push({
        market: e.market,
        escrow: e.escrow as Address,
        deposits,
        depositsUsd: deposits * e.market.price,
        depositsValueUsd: deposits * (swapReferencePrice(e.market) ?? e.market.price),
        debt: e.debt,
        perc: health.newPerc,
        liquidationPrice: health.newLiquidationPrice,
      });
    });
    return out.sort((a, b) => b.depositsUsd - a.depositsUsd);
  }, [withEscrow, balances.data]);

  const totals = useMemo(
    () => ({
      /** deposits at the oracle price (`depositsUsd`) */
      deposited: positions.reduce((s, p) => s + p.depositsUsd, 0),
      /** deposits at market price (`depositsValueUsd`) */
      depositsValue: positions.reduce((s, p) => s + p.depositsValueUsd, 0),
      borrowed: positions.reduce((s, p) => s + p.debt, 0),
    }),
    [positions],
  );

  return {
    positions,
    totals,
    isConnected,
    isLoading: marketsLoading || base.isLoading || (withEscrow.length > 0 && balances.isLoading),
  };
}
