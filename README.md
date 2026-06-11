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
  duration presets, live on-chain cost estimate, cost added to the health preview.

## Roadmap (next iterations)

These advanced features from the legacy UI are scaffolded for but not yet ported:

1. **Auto-sell DBR** on repay / loan extension (helper `sellDbrAndRepayOnBehalf`,
   `buyDbrAndBorrowOnBehalf` extend flow).
2. **Leverage / deleverage** (ALE) incl. "DOLA as deposit" for DOLA-LP collaterals
   (1inch / Odos / Enso aggregator proxy via the Inverse API).
3. **Reward claims** per market (INV/DBR streaming, cvxCRV, CVX, Convex LP, Zapper).
4. **Governance actions** (delegation) for gov-token collaterals (INV, gOHM, COMP).
5. **Charts** (collateral price history, position worth evolution).
6. Native-ETH deposit/withdraw convenience for the WETH market.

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
