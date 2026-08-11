import type { Address } from "viem";

// Core FiRM / Inverse Finance mainnet contract addresses.
// Ported from inverse-web variables/extraConfig.ts (mainnet config).
export const ADDRESSES = {
  DOLA: "0x865377367054516e17014CcdED1e7d814EDC9ce4",
  INV: "0x41D5D79431A913C4aE7d69a668ecdfE5fF9DFB68",
  DBR: "0xAD038Eb671c44b853887A7E32528FaB35dC5D710",
  dbrDistributor: "0xdcd2D918511Ba39F2872EB731BB88681AE184244",
  f2Oracle: "0xaBe146CF570FD27ddD985895ce9B138a7110cce8",
  f2controller: "0xEEBea1ed06EeB120CbF72Fad195683746b5A5245",
  // In the current version the DBR helper and the ALE share the same address.
  f2ale: "0x39D167Fe676EFC3be49bE874a37349A5D89f9058",
  f2helper: "0x39D167Fe676EFC3be49bE874a37349A5D89f9058",
  f2dbrRewardsHelper: "0x3363Ad5780316Fd5180Bb9F34297B533fb9cB335",
  // DBR/DOLA Curve pool used for the DBR market price.
  dbrDolaCurvePool: "0x66da369fC5dBBa0774Da70546Bd20F2B242Cd34d",
  firmViewer: "0x545C963eB523199969cf0298395EeAdcE514b691",
  // sDOLA (DOLA savings) — the asset held by jrDOLA.
  sDola: "0xb45ad160634c528Cc3D2926d9807104FA3157305",
  // sINV — ERC4626 vault over INV. Verified onchain: symbol() "sINV",
  // asset() == INV, decimals() 18.
  sInv: "0x08d23468A467d2bb86FaE0e32F247A26C7E2e994",
  // Junior tranche (jrDOLA): the vault, its DOLA deposit helper, the withdrawal
  // escrow, and the dynamic withdraw-delay model.
  jdola: "0x6f80a22a57C7F0257094eA8D426AF3F747defbC7",
  jdolaHelper: "0xcb1cf17F0e579e520458A3a3aa72ECA65eB8560C",
  juniorEscrow: "0x8554d8a6Bcc5B6D6Eb7bEA2189e6a8F8d24c7e45",
  juniorWithdrawModel: "0x75FdA12cB3341CcCD41b77C2515F0DA716119B07",
} as const satisfies Record<string, Address>;

export const WETH_ADDRESS = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2" as Address;
