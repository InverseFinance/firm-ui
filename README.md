# FiRM UI — standalone

A modern, standalone web app for the **FiRM** fixed-rate lending protocol by Inverse Finance.
Rebuilt from the FiRM section of the legacy `inverse-web` monorepo onto a current stack.

## Stack

Pinned for safety (see `package.json`):

| Concern        | Choice                                   |
| -------------- | ---------------------------------------- |
| Framework      | Next.js `16.2.9` (App Router, Turbopack) |
| UI runtime     | React `19.2.7`                           |
| Wallet         | RainbowKit `2.2.11`                       |
| Chain client   | wagmi `2.19.5` + viem `2.52.2`           |
| Data fetching  | TanStack Query `5.101.0`                 |
| Styling        | Tailwind CSS v4 + shadcn/ui (Radix)      |
| Toasts         | sonner                                   |

> ⚠️ RainbowKit 2.2.x peer-requires **wagmi 2.x** — wagmi 3 is intentionally **not** used.

## No backend

There are no API routes here. All protocol data comes from the public Inverse
Finance API at `https://www.inverse.finance/api` (configurable via env), reached
through a same-origin rewrite (`/api/inverse/*`) because some upstream endpoints
don't send CORS headers. The connected user's live position is read directly
on-chain via viem multicall — preferring the **connected wallet's RPC**
(`unstable_connector`) with the configured HTTP RPC as fallback.

## Getting started

```bash
bun install
cp .env.example .env.local   # then fill in the values
bun run dev
```

### Environment variables

| Var                                  | Required | Notes                                              |
| ------------------------------------ | -------- | -------------------------------------------------- |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | yes\*  | Free at https://cloud.reown.com. Without it, WalletConnect is disabled (injected wallets still work). |
| `NEXT_PUBLIC_RPC_URL_MAINNET`        | recommended | Alchemy/Infura mainnet URL. Falls back to a public RPC. |
| `NEXT_PUBLIC_INVERSE_API_URL`        | no       | Defaults to `https://www.inverse.finance/api`.     |

## What works today (core)

- Markets list with search + category filters (BTC/ETH, Stablecoins, Stable LPs,
  Compounding, Claimable Yield, Curve/Convex, Leverage) and a phasing-out toggle.
- Market detail page with the combined form: **Deposit, Borrow, Repay, Withdraw**,
  and the combined **Deposit & Borrow** / **Repay & Withdraw**.
- Live position math (health, liquidation price, borrowing power) with before→after preview.
- On-chain reads for the connected wallet (collateral, debt, DBR balance & burn).
- Transaction toasts (pending → confirmed/failed) with Etherscan links.
- "My Positions" portfolio page (multicall across all markets).
- Phasing-out market messaging and borrow-paused handling.
- Usable without a connected wallet (browse markets, see APYs/CF/liquidity).
- **Auto-buy DBR** on borrow (curve-v2 helper + EIP-712 `BorrowOnBehalf` permit):
  duration presets (1/3/6/12 months), live on-chain cost estimate, cost added to
  the health preview.
- **Reward claims** per market: INV (DBR streaming via `claimDBR`), cvxCRV, cvxFXS,
  CVX (with extra reward pools via `claimTo`), and Convex-LP markets
  (`convexRewardsAddress` pools, CRV + minted CVX + extra rewards), with token
  logos and on-chain symbol/decimals fallback for unknown reward tokens.
- **Governance delegation** for gov-token collaterals (INV, gOHM, COMP) —
  view current delegate, change via `escrow.delegate`.
- **Leverage / deleverage (ALE)**: leverage slider (max derived from CF), live
  double-quotes via the inverse.finance ale-proxy (1inch/Odos/Enso), EIP-712
  permits signed for the ALE, transformer encodings per market type
  (`marketAddress`, `marketAddressAndAmount`, Pendle data), direct DOLA-LP
  leverage without swap (`isAleWithoutSwap`), yearn-vault min-mint conversion via
  `pricePerShare`, optional DBR auto-buy riding along, and deleverage with
  debt-capped repayment. Availability gated by the on-chain `ALE.markets()`
  registration, mirroring the legacy `hasAleFeat`.

- **Auto-sell DBR** on repay: sell DBR towards the repayment (helper
  `sellDbrAndRepayOnBehalf` / `sellDbrRepayAndWithdrawOnBehalf` with a
  `WithdrawOnBehalf` permit), with the wallet-DOLA requirement reduced by the
  sale proceeds.
- **DOLA as leverage deposit** for DOLA-LP collaterals: deposit DOLA instead of
  the LP token when leveraging (`depositCollateral=false` ALE path, min-out
  covering the total DOLA converted).
- **Exact Curve-pool math for LP leverage** (`src/lib/curve-lp.ts`, ported from
  the legacy `nonProxySwapGetters`): LP-out via `calc_token_amount` and DOLA-out
  via `calc_withdraw_one_coin` on the real pool, with the DOLA coin index read
  from the ALE market-helper, NG vs classic/meta ABI variants, sDOLA
  conversion on deposit/withdraw for sDOLA-paired pools, and root-LP ↔ vault
  share conversion via `pricePerShare` for yearn markets. Oracle-price estimate
  only as a fallback when the pool calls fail.

- **Loan extension**: buy DBR runway for an existing debt, paid by borrowing the
  cost (`buyDbrAndBorrowOnBehalf` with borrow 0).
- **cvxCRV reward-weight preferences**: CRV+CVX vs crvUSD split via
  `escrow.setRewardWeight` (current weight read from the stkCvxCrv wrapper).
- **Price history chart** per market (oracle price, 1M/3M/6M/ALL ranges).
- **sDOLA-paired LP deleverage** (transformer min converted to sDOLA units).

- **Native ETH for the WETH market** (default mode, with an ETH/WETH switch):
  deposit/withdraw ETH directly via the helper (`depositNativeEthOnBehalf`,
  `withdrawNativeEthOnBehalf` + permit), combined deposit-ETH-and-borrow
  (with optional DBR auto-buy), repay-and-withdraw-ETH, and the native
  sell-DBR variant. Native mode and leverage are mutually exclusive, like the
  legacy app.

- **List page**: Leverage is the default category showing the net-yield at max
  leverage (`supplyApy×maxLev − dbrPrice×100×(maxLev−1)`, legacy formula); the
  current fixed borrow rate (DBR price × 100) heads the protocol stats;
  phased-out markets are hidden unless the user holds > $1 in them; the
  connected user's positions and DBR runway/depletion appear above the markets.
- **Stats page** (`/stats`): TVL/debt/users headline stats with tabs for all
  FiRM positions, DBR users, spenders (burn + depletion), force-replenishments
  and liquidations (Inverse API: `/f2/firm-positions`, `/f2/dbr-deficits?v2`,
  `/f2/last-dbr-replenishments`, `/transparency/firm-liquidations`).
- **My Activity** per market: on-chain log history (deposits, borrows, repays,
  withdrawals, liquidations, force-replenishments, leverage up/down across all
  ALE versions) grouped per transaction, ported from useFirmMarketEvents.

## Layout

```
src/
  app/                 routes (App Router)
  components/
    layout/            header
    markets/           explorer, market view, borrow form, position summary
    ui/                shadcn primitives
  config/              addresses, ABIs (viem), static market metadata
  hooks/               markets, prices, on-chain position/DBR, portfolio, tx
  lib/                 api client, market merge, formatting, FiRM math, tx builders
  types/               FiRM domain types
```
