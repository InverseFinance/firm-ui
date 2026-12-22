// Per-market user activity, read from on-chain logs (ported from the legacy
// useFirmMarketEvents): market events + DBR force-replenishments + ALE leverage
// events (all ALE versions), grouped by transaction into combined actions.
// Uses the HTTP RPC directly — wallet RPCs often restrict eth_getLogs ranges.
import { parseAbi, formatUnits, type Address, type Hash } from "viem";
import { httpPublicClient } from "@/lib/wagmi";
import { ADDRESSES, ALE_V5, ALE_V6 } from "@/config/addresses";
import type { FirmMarket } from "@/types/firm";

const ALE_VERSIONS = [
  "0x5233f4C2515ae21B540c438862Abb5603506dEBC", // ALE_V2
  "0x4dF2EaA1658a220FDB415B9966a9ae7c3d16e240", // ALE_V3
  "0x39D167Fe676EFC3be49bE874a37349A5D89f9058", // ALE_V4
  ALE_V5,
  ...(ALE_V6 ? [ALE_V6.address] : []),
] as const satisfies readonly Address[];

const MARKET_EVENTS = parseAbi([
  "event Deposit(address indexed account, uint256 amount)",
  "event Borrow(address indexed account, uint256 amount)",
  "event Withdraw(address indexed account, address indexed to, uint256 amount)",
  "event Repay(address indexed account, address indexed repayer, uint256 amount)",
  "event Liquidate(address indexed account, address indexed liquidator, uint256 repaidDebt, uint256 liquidatorReward)",
]);

const DBR_EVENTS = parseAbi([
  "event ForceReplenish(address indexed account, address indexed replenisher, address indexed market, uint256 deficit, uint256 replenishmentCost, uint256 replenisherReward)",
]);

const ALE_EVENTS = parseAbi([
  "event LeverageUp(address indexed market, address indexed account, uint256 dolaFlashMinted, uint256 collateralDeposited, uint256 dolaBorrowed, uint256 dolaForDBR)",
  "event LeverageDown(address indexed market, address indexed account, uint256 dolaFlashMinted, uint256 collateralSold, uint256 dolaUserRepaid, uint256 dbrSoldForDola)",
]);

type RawEvent = {
  name: string;
  txHash: Hash;
  blockNumber: bigint;
  logIndex: number;
  args: Record<string, unknown>;
};

export type ActivityPart = { amount: number; symbol: string };

export type ActivityRow = {
  txHash: Hash;
  blockNumber: number;
  timestamp: number;
  name: string;
  tone: "deposit" | "withdraw" | "borrow" | "repay" | "danger";
  parts: ActivityPart[];
};

const MAX_ROWS = 30;

export async function fetchMarketActivity(
  market: FirmMarket,
  account: Address,
): Promise<ActivityRow[]> {
  const fromBlock = BigInt(market.startingBlock || 16196836);
  const marketAddress = market.address as Address;

  const queries: Promise<RawEvent[]>[] = [];

  for (const ev of MARKET_EVENTS) {
    queries.push(
      httpPublicClient
        .getLogs({ address: marketAddress, event: ev, args: { account }, fromBlock, toBlock: "latest" })
        .then((logs) =>
          logs.map((l) => ({
            name: ev.name,
            txHash: l.transactionHash,
            blockNumber: l.blockNumber,
            logIndex: l.logIndex,
            args: l.args as Record<string, unknown>,
          })),
        )
        .catch(() => []),
    );
  }

  queries.push(
    httpPublicClient
      .getLogs({
        address: ADDRESSES.DBR,
        event: DBR_EVENTS[0],
        args: { account, market: marketAddress },
        fromBlock,
        toBlock: "latest",
      })
      .then((logs) =>
        logs.map((l) => ({
          name: "ForceReplenish",
          txHash: l.transactionHash,
          blockNumber: l.blockNumber,
          logIndex: l.logIndex,
          args: l.args as Record<string, unknown>,
        })),
      )
      .catch(() => []),
  );

  for (const ale of ALE_VERSIONS) {
    for (const ev of ALE_EVENTS) {
      queries.push(
        httpPublicClient
          .getLogs({ address: ale, event: ev, args: { market: marketAddress, account }, fromBlock, toBlock: "latest" })
          .then((logs) =>
            logs.map((l) => ({
              name: ev.name,
              txHash: l.transactionHash,
              blockNumber: l.blockNumber,
              logIndex: l.logIndex,
              args: l.args as Record<string, unknown>,
            })),
          )
          .catch(() => []),
      );
    }
  }

  const all = (await Promise.all(queries)).flat();
  if (all.length === 0) return [];

  // group by tx → one combined row per transaction
  const byTx = new Map<Hash, RawEvent[]>();
  for (const e of all) {
    const group = byTx.get(e.txHash) ?? [];
    group.push(e);
    byTx.set(e.txHash, group);
  }

  const colDec = market.decimals ?? 18;
  const colSym = market.name;
  const n = (v: unknown, dec = 18) => Number(formatUnits((v as bigint) ?? 0n, dec));

  const rows: Omit<ActivityRow, "timestamp">[] = [];
  for (const [txHash, group] of byTx) {
    const find = (name: string) => group.find((g) => g.name === name);
    const blockNumber = Number(group[0].blockNumber);
    const levUp = find("LeverageUp");
    const levDown = find("LeverageDown");
    const deposit = find("Deposit");
    const borrow = find("Borrow");
    const withdraw = find("Withdraw");
    const repay = find("Repay");
    const liquidate = find("Liquidate");
    const replenish = find("ForceReplenish");

    if (levUp) {
      const parts: ActivityPart[] = [];
      if (deposit) parts.push({ amount: n(deposit.args.amount, colDec) - n(levUp.args.collateralDeposited, colDec), symbol: `${colSym} deposited` });
      parts.push({ amount: n(levUp.args.dolaFlashMinted), symbol: "DOLA flash-minted" });
      parts.push({ amount: n(levUp.args.collateralDeposited, colDec), symbol: `${colSym} leveraged` });
      rows.push({
        txHash,
        blockNumber,
        name: deposit && n(deposit.args.amount, colDec) > n(levUp.args.collateralDeposited, colDec) ? "Deposit & Leverage Up" : "Leverage Up",
        tone: "deposit",
        parts: parts.filter((p) => p.amount > 1e-9),
      });
    } else if (levDown) {
      rows.push({
        txHash,
        blockNumber,
        name: repay ? "Repay & Leverage Down" : "Leverage Down",
        tone: "withdraw",
        parts: [
          { amount: n(levDown.args.collateralSold, colDec), symbol: `${colSym} sold` },
          { amount: n(levDown.args.dolaFlashMinted), symbol: "DOLA repaid" },
        ].filter((p) => p.amount > 1e-9),
      });
    } else if (liquidate) {
      rows.push({
        txHash,
        blockNumber,
        name: "Liquidation",
        tone: "danger",
        parts: [
          { amount: n(liquidate.args.repaidDebt), symbol: "DOLA repaid" },
          { amount: n(liquidate.args.liquidatorReward, colDec), symbol: `${colSym} seized` },
        ],
      });
    } else if (replenish) {
      rows.push({
        txHash,
        blockNumber,
        name: "Forced Replenishment",
        tone: "danger",
        parts: [
          { amount: n(replenish.args.deficit), symbol: "DBR replenished" },
          { amount: n(replenish.args.replenishmentCost), symbol: "DOLA debt added" },
        ],
      });
    } else if (deposit && borrow) {
      rows.push({
        txHash,
        blockNumber,
        name: "Deposit & Borrow",
        tone: "deposit",
        parts: [
          { amount: n(deposit.args.amount, colDec), symbol: colSym },
          { amount: n(borrow.args.amount), symbol: "DOLA borrowed" },
        ],
      });
    } else if (repay && withdraw) {
      rows.push({
        txHash,
        blockNumber,
        name: "Repay & Withdraw",
        tone: "repay",
        parts: [
          { amount: n(repay.args.amount), symbol: "DOLA repaid" },
          { amount: n(withdraw.args.amount, colDec), symbol: colSym },
        ],
      });
    } else if (deposit) {
      rows.push({ txHash, blockNumber, name: "Deposit", tone: "deposit", parts: [{ amount: n(deposit.args.amount, colDec), symbol: colSym }] });
    } else if (withdraw) {
      rows.push({ txHash, blockNumber, name: "Withdraw", tone: "withdraw", parts: [{ amount: n(withdraw.args.amount, colDec), symbol: colSym }] });
    } else if (borrow) {
      rows.push({ txHash, blockNumber, name: "Borrow", tone: "borrow", parts: [{ amount: n(borrow.args.amount), symbol: "DOLA" }] });
    } else if (repay) {
      rows.push({ txHash, blockNumber, name: "Repay", tone: "repay", parts: [{ amount: n(repay.args.amount), symbol: "DOLA" }] });
    }
  }

  rows.sort((a, b) => b.blockNumber - a.blockNumber);
  const recent = rows.slice(0, MAX_ROWS);

  // resolve timestamps for the unique blocks of the visible rows
  const uniqueBlocks = [...new Set(recent.map((r) => r.blockNumber))];
  const blocks = await Promise.all(
    uniqueBlocks.map((b) =>
      httpPublicClient
        .getBlock({ blockNumber: BigInt(b) })
        .then((blk) => [b, Number(blk.timestamp) * 1000] as const)
        .catch(() => [b, 0] as const),
    ),
  );
  const tsByBlock = new Map(blocks);

  return recent.map((r) => ({ ...r, timestamp: tsByBlock.get(r.blockNumber) ?? 0 }));
}
