// Messages signed by a Safe multisig, for the app and the server alike (lib/server/safe-signature.ts).

import { concat, encodeAbiParameters, hashMessage, keccak256, toHex, type Hex } from "viem";

// the EIP-712 type of a message to a Safe (its CompatibilityFallbackHandler, Safe{Wallet}'s messages)
const SAFE_MESSAGE_TYPEHASH = keccak256(toHex("SafeMessage(bytes message)"));

/**
 * A Safe's hash of a message to it (personal_sign): the EIP-712 SafeMessage of the message's EIP-191
 * hash, which each of the Safe's owners signs in Safe{Wallet}, and the message's key in Safe's
 * Transaction Service. From the Safe's own domain separator (its domainSeparator(), whose fields
 * differ between Safe versions).
 */
export const getSafeMessageHash = (domainSeparator: Hex, message: string): Hex =>
  keccak256(
    concat([
      "0x1901",
      domainSeparator,
      keccak256(
        encodeAbiParameters(
          [{ type: "bytes32" }, { type: "bytes32" }],
          [SAFE_MESSAGE_TYPEHASH, keccak256(hashMessage(message))],
        ),
      ),
    ]),
  );
