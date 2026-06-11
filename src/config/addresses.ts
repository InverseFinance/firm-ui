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
} as const satisfies Record<string, Address>;

export const WETH_ADDRESS = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2" as Address;
