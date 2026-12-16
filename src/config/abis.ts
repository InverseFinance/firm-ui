import { parseAbi } from "viem";

// Minimal ERC20 surface used across the app.
export const ERC20_ABI = parseAbi([
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
]);

// FiRM market (DBR Market) — the per-collateral lending market contract.
export const F2_MARKET_ABI = parseAbi([
  "function nonces(address) view returns (uint256)",
  "function collateral() view returns (address)",
  "function collateralFactorBps() view returns (uint256)",
  "function oracle() view returns (address)",
  "function borrowPaused() view returns (bool)",
  "function totalDebt() view returns (uint256)",
  "function escrows(address) view returns (address)",
  "function debts(address) view returns (uint256)",
  "function predictEscrow(address user) view returns (address)",
  "function getCreditLimit(address user) view returns (uint256)",
  "function getWithdrawalLimit(address user) view returns (uint256)",
  "function getCollateralValue(address user) view returns (uint256)",
  "function deposit(address user, uint256 amount)",
  "function borrow(uint256 amount)",
  "function withdraw(uint256 amount)",
  "function withdrawMax()",
  "function repay(address user, uint256 amount)",
  "function repayAndWithdraw(uint256 repayAmount, uint256 withdrawAmount)",
  "function depositAndBorrow(uint256 amountDeposit, uint256 amountBorrow)",
]);

// DBR token (DOLA Borrowing Rights) — non-standard ERC20 whose balance decays with open debt.
export const DBR_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function debts(address) view returns (uint256)",
  "function dueTokensAccrued(address) view returns (uint256)",
  "function lastUpdated(address) view returns (uint256)",
  "function deficitOf(address) view returns (uint256)",
  "function signedBalanceOf(address) view returns (int256)",
  "function replenishmentPriceBps() view returns (uint256)",
]);

// Personal collateral escrow — one per (market, user).
export const F2_ESCROW_ABI = parseAbi([
  "function balance() view returns (uint256)",
  "function beneficiary() view returns (address)",
  "function delegatingTo() view returns (address)",
  "function delegate(address)",
  "function claim()",
  "function claimTo(address)",
  "function claimTo(address to, address[] extraRewards)",
  "function claimable() view returns (uint256)",
  "function claimDBR()",
  // cvxCRV escrow only: weight of the stablecoin (crvUSD) reward group, in bps
  "function setRewardWeight(uint256)",
]);

// FiRM helper (curve-v2 variant, deployed at the ALE address) — combined txs with
// DBR auto-buy/auto-sell. Param 4 & 5 of the buy functions are, for the curve-v2
// helper: max DOLA to spend on DBR (with slippage) and min DBR out.
export const F2_HELPER_ABI = parseAbi([
  "function approximateDolaAndDbrNeeded(uint256 dolaBorrowAmount, uint256 period, uint256 iterations) view returns (uint256, uint256)",
  "function depositBuyDbrAndBorrowOnBehalf(address market, uint256 collateralAmount, uint256 dolaAmount, uint256 dolaParam, uint256 dbrParam, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function buyDbrAndBorrowOnBehalf(address market, uint256 dolaAmount, uint256 dolaParam, uint256 dbrParam, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function sellDbrAndRepayOnBehalf(address market, uint256 dolaAmount, uint256 minDolaFromDbr, uint256 dbrAmountToSell)",
  "function sellDbrRepayAndWithdrawOnBehalf(address market, uint256 dolaAmount, uint256 minDolaFromDbr, uint256 dbrAmountToSell, uint256 collateralAmount, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  // native-ETH convenience (WETH market): the helper wraps/unwraps
  "function depositNativeEthOnBehalf(address market) payable",
  "function withdrawNativeEthOnBehalf(address market, uint256 collateralAmount, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function depositNativeEthAndBorrowOnBehalf(address market, uint256 dolaAmount, uint256 deadline, uint8 v, bytes32 r, bytes32 s) payable",
  "function depositNativeEthBuyDbrAndBorrowOnBehalf(address market, uint256 dolaAmount, uint256 dolaParam, uint256 dbrParam, uint256 deadline, uint8 v, bytes32 r, bytes32 s) payable",
  "function repayAndWithdrawNativeEthOnBehalf(address market, uint256 dolaAmount, uint256 collateralAmount, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function sellDbrRepayAndWithdrawNativeEthOnBehalf(address market, uint256 dolaAmount, uint256 minDolaFromDbr, uint256 dbrAmountToSell, uint256 collateralAmount, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  // the Curve pool or its replacement adapter
  "function dbrSwap() view returns (address)",
  "function curvePool() view returns (address)",
  "function dolaIndex() view returns (uint256)",
  "function dbrIndex() view returns (uint256)",
]);

export const AERO_ROUTER_ABI = parseAbi([
  "function exactOutputSingle((address tokenIn, address tokenOut, int24 tickSpacing, address recipient, uint256 deadline, uint256 amountOut, uint256 amountInMaximum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountIn)",
]);

// The DOLA/DBR Curve pool (tricrypto-ng): a swap with its output sent to `receiver`.
export const CURVE_DBR_POOL_ABI = parseAbi([
  "function exchange(uint256 i, uint256 j, uint256 dx, uint256 min_dy, address receiver) returns (uint256)",
]);

export const F2_ORACLE_ABI = parseAbi([
  "function viewPrice(address collateral, uint256 collateralFactorBps) view returns (uint256)",
  "function feeds(address collateral) view returns (address, uint256)",
]);

// Convex BaseRewardPool (per-market convexRewardsAddress + CVX staking pool).
export const CONVEX_REWARD_POOL_ABI = parseAbi([
  "function earned(address) view returns (uint256)",
  "function extraRewards(uint256) view returns (address)",
  "function extraRewardsLength() view returns (uint256)",
  "function rewardToken() view returns (address)",
  "function token() view returns (address)",
]);

// stkCvxCrv (cvxCRV staking wrapper) — earned is nonpayable on-chain but safe to eth_call.
export const ST_CVX_CRV_ABI = parseAbi([
  "function earned(address) view returns ((address token, uint256 amount)[])",
  "function userRewardWeight(address) view returns (uint256)",
]);

// cvxFXS staking rewards.
export const CVX_FXS_REWARDS_ABI = parseAbi([
  "function claimableRewards(address) view returns ((address rewardToken, uint256 amount)[])",
]);

export const INV_ABI = parseAbi([
  "function delegates(address) view returns (address)",
]);

// Accelerated Leverage Engine. The permit and dbrData params are structs.
export const F2_ALE_ABI = parseAbi([
  "struct AlePermit { uint256 deadline; uint8 v; bytes32 r; bytes32 s; }",
  "struct AleDbrData { uint256 amountIn; uint256 minOut; uint256 dola; }",
  "function markets(address) view returns (address buySellToken, address collateral, address helper, bool useProxy)",
  "function leveragePosition(uint256 value, address market, address exchangeProxy, bytes swapCallData, AlePermit permit, bytes helperData, AleDbrData dbrData) payable",
  "function depositAndLeveragePosition(uint256 initialDeposit, uint256 value, address market, address exchangeProxy, bytes swapCallData, AlePermit permit, bytes helperData, AleDbrData dbrData, bool depositCollateral) payable",
  "function deleveragePosition(uint256 value, address market, address exchangeProxy, uint256 collateralAmount, bytes swapCallData, AlePermit permit, bytes helperData, AleDbrData dbrData) payable",
]);

// DBR-revenue savings vault (sDOLA, sINV, jrDOLA) — the shared ERC4626 surface
// plus the DBR auction bits.
export const SVAULT_ABI = parseAbi([
  "function buyDBR(uint256 exactDolaIn, uint256 exactDbrOut)",
  "function asset() view returns (address)",
  "function deposit(uint256 assets, address receiver)",
  "function withdraw(uint256 assets, address receiver, address owner)",
  "function redeem(uint256 shares, address receiver, address owner)",
  "function totalAssets() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function getDbrReserve() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function convertToAssets(uint256) view returns (uint256)",
  "function convertToShares(uint256) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function weeklyRevenue(uint256 weekIndex) view returns (uint256)",
  "event Buy(address indexed caller, address indexed to, uint256 dolaIn, uint256 dbrOut)",
  "event Deposit(address indexed caller, address indexed owner, uint256 assets, uint256 shares)",
  "event Withdraw(address indexed caller, address indexed receiver, address indexed owner, uint256 assets, uint256 shares)",
]);

export const SDOLA_ABI = [
  ...SVAULT_ABI,
  ...parseAbi(["function getDolaReserve() view returns (uint256)"]),
] as const;