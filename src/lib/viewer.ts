// Inverse "viewer" contracts — read-only aggregators that fold many protocol
// reads into a single eth_call (a whole market list, a position breakdown, all
// token prices…). Ported from the legacy ethers service to viem/wagmi.
//
// Two flavours of the same surface:
//   inverseViewer()    → numbers, already scaled out of wei (UI-ready)
//   inverseViewerRaw() → untouched bigint / Address values from the contract
//
// Caveat on the list/breakdown reads: they aggregate in a single call, so one
// unreadable market reverts the whole thing. Some phasing-out markets have a
// dead oracle feed and revert on getMarketData (deUSD-DOLA and yv-deUSD-DOLA at
// the time of writing) — filter those out of `markets` before calling, or fall
// back to per-market reads.
import { readContract } from "@wagmi/core";
import {
  formatUnits,
  type Abi,
  type Address,
  type ContractFunctionArgs,
  type ContractFunctionName,
  type ReadContractParameters,
  type ReadContractReturnType,
} from "viem";
import { wagmiConfig, httpPublicClient } from "@/lib/wagmi";
import { FIRM_VIEWER_ABI, TOKEN_VIEWER_ABI } from "@/config/viewer-abis";
import { ADDRESSES } from "@/config/addresses";

/**
 * Contract configs, spreadable into `readContract` / `readContracts` / wagmi's
 * `useReadContract` for any viewer function this module doesn't wrap.
 */
export const firmViewerContract = {
  address: ADDRESSES.firmViewer as Address,
  abi: FIRM_VIEWER_ABI,
} as const;

export const tokenViewerContract = {
  address: ADDRESSES.tokenViewer as Address,
  abi: TOKEN_VIEWER_ABI,
} as const;

/** wei → number, the viem replacement for the legacy `getBnToNumber`. */
export const toNum = (value: bigint, decimals: number | bigint = 18): number =>
  Number(formatUnits(value, Number(decimals)));

/** bps (10000 = 100%) → a 0..1 fraction. */
const formatBps = (value: bigint) => toNum(value, 4);

/**
 * Viewer calls are deliberately gas-heavy — one of them can walk every market
 * and every account. Wallet-connector RPCs sometimes cap eth_call gas and
 * revert, and viem's fallback treats a revert as deterministic so it won't try
 * the next transport. Retry once over the configured HTTP RPC, same as the DBR
 * approximation in firm-tx.
 */
async function readViewer<
  const abi extends Abi,
  name extends ContractFunctionName<abi, "pure" | "view">,
  const args extends ContractFunctionArgs<abi, "pure" | "view", name>,
>(params: ReadContractParameters<abi, name, args>): Promise<ReadContractReturnType<abi, name, args>> {
  try {
    return (await readContract(wagmiConfig, params as never)) as never;
  } catch {
    return (await httpPublicClient.readContract(params)) as never;
  }
}

type FormattedBigType = number;

type BigOrNot<T extends boolean> = T extends true ? FormattedBigType : bigint;

type FormattedOrUndefined<T extends boolean> = T extends true ? FormattedBigType : undefined;
type BigOrUndefined<T extends boolean> = T extends true ? undefined : bigint;

export type MarketData<T extends boolean> = {
    market: Address;
    collateral: Address;
    oracle: Address;
    borrowController: Address;
    oracleFeed: Address;
    decimals: BigOrNot<T>;
    collateralSymbol: string;
    collateralName: string;
    totalDebt: BigOrNot<T>;
    price: BigOrNot<T>;
    leftToBorrow: BigOrNot<T>;
    dailyLimit: BigOrNot<T>;
    dailyBorrows: BigOrNot<T>;
    dolaLiquidity: BigOrNot<T>;
    minDebt: BigOrNot<T>;
    // Raw shape carries the on-chain bps values, the formatted shape the 0..1 fractions.
    collateralFactorBps?: BigOrUndefined<T>;
    liquidationFactorBps?: BigOrUndefined<T>;
    liquidationFeeBps?: BigOrUndefined<T>;
    liquidationIncentiveBps?: BigOrUndefined<T>;
    replenishmentIncentiveBps?: BigOrUndefined<T>;
    collateralFactor?: FormattedOrUndefined<T>;
    liquidationFactor?: FormattedOrUndefined<T>;
    liquidationFee?: FormattedOrUndefined<T>;
    liquidationIncentive?: FormattedOrUndefined<T>;
    replenishmentIncentive?: FormattedOrUndefined<T>;
    ceiling: BigOrNot<T>;
    borrowPaused: boolean;
};

export type AccountDebtData<T extends boolean> = {
    totalDebt: BigOrNot<T>;
    dbrBalance: BigOrNot<T>;
    dolaBalance: BigOrNot<T>;
    /** Raw: unix seconds. Formatted: milliseconds, ready for `new Date()`. */
    depletionTimestamp: BigOrNot<T>;
    monthlyBurn: BigOrNot<T>;
};

export type AccountGovernanceBreakdown<T extends boolean> = {
    invDelegate: Address;
    xInvDelegate: Address;
    firmDelegate: Address;
    invVotes: BigOrNot<T>;
    xInvVotes: BigOrNot<T>;
    totalVotes: BigOrNot<T>;
};

export type AccountInvBalancesBreakdown<T extends boolean> = {
    inv: BigOrNot<T>;
    xinv: BigOrNot<T>;
    firm: BigOrNot<T>;
    sInvV1: BigOrNot<T>;
    sInvV2: BigOrNot<T>;
    sInv: BigOrNot<T>;
    totalStaked: BigOrNot<T>;
    totalInv: BigOrNot<T>;
};

export type AccountInvBreakdown<T extends boolean> = {
    balances: AccountInvBalancesBreakdown<T>;
    governance: AccountGovernanceBreakdown<T>;
};

export type PositionData<T extends boolean> = {
    escrow: Address;
    market: Address;
    account: Address;
    balance: BigOrNot<T>;
    debt: BigOrNot<T>;
    collateralValue: BigOrNot<T>;
    creditLimit: BigOrNot<T>;
    creditLeft: BigOrNot<T>;
    withdrawalLimit: BigOrNot<T>;
    borrowLimit: BigOrNot<T>;
    liquidationPrice: BigOrNot<T>;
    monthlyBurn: BigOrNot<T>;
};

export type AccountAndMarketBreakdown<T extends boolean> = {
    market: MarketData<T>;
    accountDebtData: AccountDebtData<T>;
    position: PositionData<T>;
};

export type AccountListAndMarketListBreakdown<T extends boolean> = {
    markets: readonly MarketData<T>[];
    marketListPositions: readonly (readonly PositionData<T>[])[];
    accountsDebtData: readonly AccountDebtData<T>[];
    tvl: BigOrNot<T>;
    debt: BigOrNot<T>;
}

export type AccountListAndMarketBreakdown<T extends boolean> = {
    market: MarketData<T>;
    positions: readonly PositionData<T>[];
    accountsDebtData: readonly AccountDebtData<T>[];
    tvl: BigOrNot<T>;
    debt: BigOrNot<T>;
}

export type AccountAndMarketListBreakdown<T extends boolean> = {
    markets: readonly MarketData<T>[];
    positions: readonly PositionData<T>[];
    accountDebtData: AccountDebtData<T>;
    tvl: BigOrNot<T>;
    debt: BigOrNot<T>;
}

export type PriceData<T extends boolean> = {
    dolaPrice: BigOrNot<T>;
    dbrPrice: BigOrNot<T>;
    dbrPriceInDola: BigOrNot<T>;
    dbrPriceInInv: BigOrNot<T>;
    invPrice: BigOrNot<T>;
}

export type DbrDistributorData<T extends boolean> = {
    rewardRate: BigOrNot<T>;
    invStaked: BigOrNot<T>;
    yearlyRewardRate: BigOrNot<T>;
    dbrApr: BigOrNot<T>;
    dbrInvExRate: BigOrNot<T>;
}

export type InvDbrAprsData<T extends boolean> = {
    invApr: BigOrNot<T>;
    dbrApr: BigOrNot<T>;
}

export type InverseViewer<T extends boolean> = {
    firmContract: typeof firmViewerContract,
    tokensContract: typeof tokenViewerContract,
    firm: {
        getAccountDebtData: (account: Address) => Promise<AccountDebtData<T>>,
        getAccountPosition: (market: Address, account: Address) => Promise<PositionData<T>>,
        getMarketData: (market: Address) => Promise<MarketData<T>>,
        getMarketListData: (markets: readonly Address[]) => Promise<readonly MarketData<T>[]>,
        getAccountDbrClaimableRewards: (account: Address) => Promise<BigOrNot<T>>,
        getAccountFirmDelegate: (account: Address) => Promise<Address>,
        getAccountFirmStakedInv: (account: Address) => Promise<BigOrNot<T>>,
        getAccountListDebtData: (accounts: readonly Address[]) => Promise<readonly AccountDebtData<T>[]>,
        getAccountPositionsForMarketList: (markets: readonly Address[], account: Address) => Promise<readonly PositionData<T>[]>,
        getDepletionTimestamp: (account: Address) => Promise<BigOrNot<T>>,
        getMarketAndAccountBreakdown: (market: Address, account: Address) => Promise<AccountAndMarketBreakdown<T>>,
        getMarketBreakdownForAccountList: (market: Address, accounts: readonly Address[]) => Promise<AccountListAndMarketBreakdown<T>>,
        getMarketListAndAccountListBreakdown: (markets: readonly Address[], accounts: readonly Address[]) => Promise<AccountListAndMarketListBreakdown<T>>,
        getMarketListForAccountBreakdown: (markets: readonly Address[], account: Address) => Promise<AccountAndMarketListBreakdown<T>>,
        getInvApr: () => Promise<BigOrNot<T>>,
        getDbrApr: () => Promise<BigOrNot<T>>,
        getInvDbrAprs: () => Promise<InvDbrAprsData<T>>,
    },
    tokens: {
        getAccountAssetsInSInvV1: (account: Address) => Promise<BigOrNot<T>>,
        getAccountAssetsInSInvV2: (account: Address) => Promise<BigOrNot<T>>,
        getAccountFirmDelegate: (account: Address) => Promise<Address>,
        getAccountFirmStakedInv: (account: Address) => Promise<BigOrNot<T>>,
        getAccountFrontierStakedInv: (account: Address) => Promise<BigOrNot<T>>,
        getAccountInvBreakdown: (account: Address) => Promise<AccountInvBreakdown<T>>,
        getAccountGovBreakdown: (account: Address) => Promise<AccountGovernanceBreakdown<T>>,
        getAccountInvBalancesBreakdown: (account: Address) => Promise<AccountInvBalancesBreakdown<T>>,
        getAccountInvVotes: (account: Address) => Promise<BigOrNot<T>>,
        getAccountTotalAssetsInSInvs: (account: Address) => Promise<BigOrNot<T>>,
        getAccountTotalInv: (account: Address) => Promise<BigOrNot<T>>,
        getAccountTotalStakedInv: (account: Address) => Promise<BigOrNot<T>>,
        getAccountTotalVotes: (account: Address) => Promise<BigOrNot<T>>,
        getAccountVotesAtProposalStart: (account: Address, proposalId: number) => Promise<BigOrNot<T>>,
        getAccountXinvVotes: (account: Address) => Promise<BigOrNot<T>>,
        getTotalInvStaked: () => Promise<BigOrNot<T>>,
        getTotalSInvAssets: () => Promise<BigOrNot<T>>,
        getTotalSInvSupply: () => Promise<BigOrNot<T>>,
        xinvExchangeRate: () => Promise<BigOrNot<T>>,
        getDbrPrice: () => Promise<BigOrNot<T>>,
        getDbrPriceInDola: () => Promise<BigOrNot<T>>,
        getDbrPriceInInv: () => Promise<BigOrNot<T>>,
        getDolaPrice: () => Promise<BigOrNot<T>>,
        getInvPrice: () => Promise<BigOrNot<T>>,
        getInverseTokensPrices: () => Promise<PriceData<T>>,
        getDbrDistributorInfo: () => Promise<DbrDistributorData<T>>,
        getInvApr: () => Promise<BigOrNot<T>>,
        getDbrApr: () => Promise<BigOrNot<T>>,
        getInvDbrAprs: () => Promise<InvDbrAprsData<T>>,
    },
}

export const formatMarketData = (market: MarketData<false>): MarketData<true> => {
    const decimals = toNum(market.decimals, 0);
    return {
        market: market.market,
        collateral: market.collateral,
        oracle: market.oracle,
        oracleFeed: market.oracleFeed,
        borrowController: market.borrowController,
        collateralSymbol: market.collateralSymbol,
        collateralName: market.collateralName,
        decimals,
        totalDebt: toNum(market.totalDebt),
        leftToBorrow: toNum(market.leftToBorrow),
        dailyLimit: toNum(market.dailyLimit),
        dailyBorrows: toNum(market.dailyBorrows),
        dolaLiquidity: toNum(market.dolaLiquidity),
        minDebt: toNum(market.minDebt),
        collateralFactor: formatBps(market.collateralFactorBps!),
        liquidationFactor: formatBps(market.liquidationFactorBps!),
        liquidationFee: formatBps(market.liquidationFeeBps!),
        liquidationIncentive: formatBps(market.liquidationIncentiveBps!),
        replenishmentIncentive: formatBps(market.replenishmentIncentiveBps!),
        ceiling: toNum(market.ceiling),
        // The oracle reports collateral prices scaled to 36 - collateral decimals.
        price: toNum(market.price, 36 - decimals),
        borrowPaused: market.borrowPaused,
    }
}

const formatPositionData = (position: PositionData<false>, decimals = 18): PositionData<true> => {
    return {
        market: position.market,
        account: position.account,
        escrow: position.escrow,
        balance: toNum(position.balance, decimals),
        debt: toNum(position.debt),
        collateralValue: toNum(position.collateralValue),
        creditLimit: toNum(position.creditLimit),
        creditLeft: toNum(position.creditLeft),
        withdrawalLimit: toNum(position.withdrawalLimit, decimals),
        borrowLimit: toNum(position.borrowLimit),
        liquidationPrice: toNum(position.liquidationPrice),
        monthlyBurn: toNum(position.monthlyBurn),
    }
}

export const formatAccountDebtData = (account: AccountDebtData<false>): AccountDebtData<true> => {
    return {
        totalDebt: toNum(account.totalDebt),
        dbrBalance: toNum(account.dbrBalance),
        dolaBalance: toNum(account.dolaBalance),
        depletionTimestamp: toNum(account.depletionTimestamp, 0) * 1000,
        monthlyBurn: toNum(account.monthlyBurn),
    }
}

const formatAccountListAndMarketListBreakdown = (breakdown: AccountListAndMarketListBreakdown<false>): AccountListAndMarketListBreakdown<true> => {
    const markets = breakdown.markets.map(formatMarketData);
    return {
        markets,
        marketListPositions: breakdown.marketListPositions.map((marketPositions, index) => marketPositions.map(p => formatPositionData(p, markets[index].decimals))),
        accountsDebtData: breakdown.accountsDebtData.map(formatAccountDebtData),
        tvl: toNum(breakdown.tvl),
        debt: toNum(breakdown.debt),
    }
}

const formatAccountListAndMarketBreakdown = (breakdown: AccountListAndMarketBreakdown<false>): AccountListAndMarketBreakdown<true> => {
    const market = formatMarketData(breakdown.market);
    return {
        market,
        positions: breakdown.positions.map(p => formatPositionData(p, market.decimals)),
        accountsDebtData: breakdown.accountsDebtData.map(formatAccountDebtData),
        tvl: toNum(breakdown.tvl),
        debt: toNum(breakdown.debt),
    }
}

export const formatAccountAndMarketListBreakdown = (breakdown: AccountAndMarketListBreakdown<false>): AccountAndMarketListBreakdown<true> => {
    const markets = breakdown.markets.map(formatMarketData);
    return {
        markets,
        // positions are returned in the same order as the markets they belong to
        positions: breakdown.positions.map((p, index) => formatPositionData(p, markets[index].decimals)),
        accountDebtData: formatAccountDebtData(breakdown.accountDebtData),
        tvl: toNum(breakdown.tvl),
        debt: toNum(breakdown.debt),
    }
}

export const formatAccountAndMarketBreakdown = (breakdown: AccountAndMarketBreakdown<false>): AccountAndMarketBreakdown<true> => {
    const market = formatMarketData(breakdown.market);
    return {
        market,
        accountDebtData: formatAccountDebtData(breakdown.accountDebtData),
        position: formatPositionData(breakdown.position, market.decimals),
    }
}

const formatInvBalances = (balances: AccountInvBalancesBreakdown<false>): AccountInvBalancesBreakdown<true> => {
    return {
        inv: toNum(balances.inv),
        xinv: toNum(balances.xinv),
        firm: toNum(balances.firm),
        sInvV1: toNum(balances.sInvV1),
        sInvV2: toNum(balances.sInvV2),
        sInv: toNum(balances.sInv),
        totalStaked: toNum(balances.totalStaked),
        totalInv: toNum(balances.totalInv),
    }
}

const formatAccountGovernance = (governance: AccountGovernanceBreakdown<false>): AccountGovernanceBreakdown<true> => {
    return {
        invDelegate: governance.invDelegate,
        xInvDelegate: governance.xInvDelegate,
        firmDelegate: governance.firmDelegate,
        invVotes: toNum(governance.invVotes),
        xInvVotes: toNum(governance.xInvVotes),
        totalVotes: toNum(governance.totalVotes),
    }
}

export const formatAccountInvBreakdown = (invBreakdown: AccountInvBreakdown<false>): AccountInvBreakdown<true> => {
    return {
        balances: formatInvBalances(invBreakdown.balances),
        governance: formatAccountGovernance(invBreakdown.governance),
    }
}

export const formatPricesData = (prices: PriceData<false>): PriceData<true> => {
    return {
        dolaPrice: toNum(prices.dolaPrice),
        dbrPrice: toNum(prices.dbrPrice),
        dbrPriceInDola: toNum(prices.dbrPriceInDola),
        dbrPriceInInv: toNum(prices.dbrPriceInInv),
        invPrice: toNum(prices.invPrice),
    }
}

export const formatDistributorData = (distributorData: DbrDistributorData<false>): DbrDistributorData<true> => {
    return {
        rewardRate: toNum(distributorData.rewardRate),
        yearlyRewardRate: toNum(distributorData.yearlyRewardRate),
        dbrApr: toNum(distributorData.dbrApr),
        dbrInvExRate: toNum(distributorData.dbrInvExRate),
        invStaked: toNum(distributorData.invStaked),
    }
}

export const formatInvDbrAprsData = (invDbrAprs: InvDbrAprsData<false>): InvDbrAprsData<true> => {
    return {
        invApr: toNum(invDbrAprs.invApr),
        dbrApr: toNum(invDbrAprs.dbrApr),
    }
}

/** Viewer whose reads come back as UI-ready numbers. */
export const inverseViewer = () => inverseViewerService(true);
/** Viewer whose reads come back as raw bigint / Address values. */
export const inverseViewerRaw = () => inverseViewerService(false);

export const inverseViewerService = <T extends boolean>(format?: T): InverseViewer<T> => {
    // Runtime switch between the raw and the formatted shape.
    const conv = <R, F>(raw: R, fmt: (r: R) => F) => (format ? fmt(raw) : raw);

    const firm = <
        name extends ContractFunctionName<typeof FIRM_VIEWER_ABI, "pure" | "view">,
        const args extends ContractFunctionArgs<typeof FIRM_VIEWER_ABI, "pure" | "view", name>,
    >(functionName: name, args: args) =>
        readViewer<typeof FIRM_VIEWER_ABI, name, args>({ ...firmViewerContract, functionName, args });

    const tokens = <
        name extends ContractFunctionName<typeof TOKEN_VIEWER_ABI, "pure" | "view">,
        const args extends ContractFunctionArgs<typeof TOKEN_VIEWER_ABI, "pure" | "view", name>,
    >(functionName: name, args: args) =>
        readViewer<typeof TOKEN_VIEWER_ABI, name, args>({ ...tokenViewerContract, functionName, args });

    // One cast for the whole object: TS can't relate the `format ? … : …` union
    // back to the `<T>`-conditional field types, but every read below is
    // type-checked against the ABI, so only the raw/formatted choice is erased.
    return {
        firmContract: firmViewerContract,
        tokensContract: tokenViewerContract,
        firm: {
            // The four aggregate reads below revert as a whole if any listed market does.
            getMarketAndAccountBreakdown: (market: Address, account: Address) => firm("getMarketAndAccountBreakdown", [market, account]).then(d => conv(d, formatAccountAndMarketBreakdown)),
            getMarketBreakdownForAccountList: (market: Address, accounts: readonly Address[]) => firm("getMarketBreakdownForAccountList", [market, accounts]).then(d => conv(d, formatAccountListAndMarketBreakdown)),
            getMarketListAndAccountListBreakdown: (markets: readonly Address[], accounts: readonly Address[]) => firm("getMarketListAndAccountListBreakdown", [markets, accounts]).then(d => conv(d, formatAccountListAndMarketListBreakdown)),
            getMarketListForAccountBreakdown: (markets: readonly Address[], account: Address) => firm("getMarketListForAccountBreakdown", [markets, account]).then(d => conv(d, formatAccountAndMarketListBreakdown)),
            getAccountDebtData: (account: Address) => firm("getAccountDebtData", [account]).then(d => conv(d, formatAccountDebtData)),
            getAccountPosition: (market: Address, account: Address) => firm("getAccountPosition", [market, account]).then(d => conv(d, p => formatPositionData(p))),
            getMarketData: (market: Address) => firm("getMarketData", [market]).then(d => conv(d, formatMarketData)),
            getMarketListData: (markets: readonly Address[]) => firm("getMarketListData", [markets]).then(d => conv(d, l => l.map(formatMarketData))),
            getAccountListDebtData: (accounts: readonly Address[]) => firm("getAccountListDebtData", [accounts]).then(d => conv(d, l => l.map(formatAccountDebtData))),
            getAccountPositionsForMarketList: (markets: readonly Address[], account: Address) => firm("getAccountPositionsForMarketList", [markets, account]).then(d => conv(d, l => l.map(p => formatPositionData(p)))),
            getDepletionTimestamp: (account: Address) => firm("getDepletionTimestamp", [account]).then(d => conv(d, v => toNum(v, 0) * 1000)),
            // Only the tokens viewer exposes these three.
            getAccountDbrClaimableRewards: (account: Address) => tokens("getAccountDbrClaimableRewards", [account]).then(d => conv(d, v => toNum(v))),
            getAccountFirmDelegate: (account: Address) => tokens("getAccountFirmDelegate", [account]),
            getAccountFirmStakedInv: (account: Address) => tokens("getAccountFirmStakedInv", [account]).then(d => conv(d, v => toNum(v))),
            getInvApr: () => tokens("getInvApr", []).then(d => conv(d, v => toNum(v))),
            getDbrApr: () => tokens("getDbrApr", []).then(d => conv(d, v => toNum(v))),
            getInvDbrAprs: () => tokens("getInvDbrAprs", []).then(d => conv(d, formatInvDbrAprsData)),
        },
        tokens: {
            getAccountInvBreakdown: (account: Address) => tokens("getAccountInvBreakdown", [account]).then(d => conv(d, formatAccountInvBreakdown)),
            getAccountAssetsInSInvV1: (account: Address) => tokens("getAccountAssetsInSInvV1", [account]).then(d => conv(d, v => toNum(v))),
            getAccountAssetsInSInvV2: (account: Address) => tokens("getAccountAssetsInSInvV2", [account]).then(d => conv(d, v => toNum(v))),
            getAccountFirmDelegate: (account: Address) => tokens("getAccountFirmDelegate", [account]),
            getAccountFirmStakedInv: (account: Address) => tokens("getAccountFirmStakedInv", [account]).then(d => conv(d, v => toNum(v))),
            getAccountFrontierStakedInv: (account: Address) => tokens("getAccountFrontierStakedInv", [account]).then(d => conv(d, v => toNum(v))),
            getAccountGovBreakdown: (account: Address) => tokens("getAccountGovBreakdown", [account]).then(d => conv(d, formatAccountGovernance)),
            getAccountInvBalancesBreakdown: (account: Address) => tokens("getAccountInvBalancesBreakdown", [account]).then(d => conv(d, formatInvBalances)),
            getAccountInvVotes: (account: Address) => tokens("getAccountInvVotes", [account]).then(d => conv(d, v => toNum(v))),
            getAccountTotalAssetsInSInvs: (account: Address) => tokens("getAccountTotalAssetsInSInvs", [account]).then(d => conv(d, v => toNum(v))),
            getAccountTotalInv: (account: Address) => tokens("getAccountTotalInv", [account]).then(d => conv(d, v => toNum(v))),
            getAccountTotalStakedInv: (account: Address) => tokens("getAccountTotalStakedInv", [account]).then(d => conv(d, v => toNum(v))),
            getAccountTotalVotes: (account: Address) => tokens("getAccountTotalVotes", [account]).then(d => conv(d, v => toNum(v))),
            getAccountVotesAtProposalStart: (account: Address, proposalId: number) => tokens("getAccountVotesAtProposalStart", [account, BigInt(proposalId)]).then(d => conv(d, v => toNum(v))),
            getAccountXinvVotes: (account: Address) => tokens("getAccountXinvVotes", [account]).then(d => conv(d, v => toNum(v))),
            getTotalInvStaked: () => tokens("getTotalInvStaked", []).then(d => conv(d, v => toNum(v))),
            getTotalSInvAssets: () => tokens("getTotalSInvAssets", []).then(d => conv(d, v => toNum(v))),
            getTotalSInvSupply: () => tokens("getTotalSInvSupply", []).then(d => conv(d, v => toNum(v))),
            xinvExchangeRate: () => tokens("xinvExchangeRate", []).then(d => conv(d, v => toNum(v))),
            getDbrPrice: () => tokens("getDbrPrice", []).then(d => conv(d, v => toNum(v))),
            getDbrPriceInDola: () => tokens("getDbrPriceInDola", []).then(d => conv(d, v => toNum(v))),
            getDbrPriceInInv: () => tokens("getDbrPriceInInv", []).then(d => conv(d, v => toNum(v))),
            getDolaPrice: () => tokens("getDolaPrice", []).then(d => conv(d, v => toNum(v))),
            getInvPrice: () => tokens("getInvPrice", []).then(d => conv(d, v => toNum(v))),
            getInverseTokensPrices: () => tokens("getInverseTokensPrices", []).then(d => conv(d, formatPricesData)),
            getDbrDistributorInfo: () => tokens("getDbrDistributorInfo", []).then(d => conv(d, formatDistributorData)),
            getInvApr: () => tokens("getInvApr", []).then(d => conv(d, v => toNum(v))),
            getDbrApr: () => tokens("getDbrApr", []).then(d => conv(d, v => toNum(v))),
            getInvDbrAprs: () => tokens("getInvDbrAprs", []).then(d => conv(d, formatInvDbrAprsData)),
        },
    } as unknown as InverseViewer<T>;
}
