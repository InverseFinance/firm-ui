// EIP-712 permits for FiRM "on behalf" actions (ported from util/f2.ts getFirmSignature).
// The market contract verifies a typed signature over domain "DBR MARKET" v1.
import { getAccount, readContract, signTypedData } from "@wagmi/core";
import { parseSignature, type Address, type Hex } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { F2_MARKET_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";

export type FirmPermit = { deadline: bigint; v: number; r: Hex; s: Hex };

export async function getFirmSignature(
  market: Address,
  amount: bigint,
  type: "BorrowOnBehalf" | "WithdrawOnBehalf",
  caller: Address = ADDRESSES.f2helper,
): Promise<FirmPermit> {
  const { address: from } = getAccount(wagmiConfig);
  if (!from) throw new Error("Wallet not connected");

  const nonce = (await readContract(wagmiConfig, {
    address: market,
    abi: F2_MARKET_ABI,
    functionName: "nonces",
    args: [from],
  })) as bigint;

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600); // 10 min

  const signature = await signTypedData(wagmiConfig, {
    domain: { name: "DBR MARKET", version: "1", chainId: 1, verifyingContract: market },
    types: {
      [type]: [
        { name: "caller", type: "address" },
        { name: "from", type: "address" },
        { name: "amount", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: type,
    message: { caller, from, amount, nonce, deadline },
  });

  const { r, s, v, yParity } = parseSignature(signature);
  return { deadline, r, s, v: v !== undefined ? Number(v) : (yParity ?? 0) + 27 };
}
