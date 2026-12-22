import {
  BaseError,
  concat,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  hashMessage,
  hexToNumber,
  isAddressEqual,
  numberToHex,
  parseAbi,
  recoverAddress,
  size,
  slice,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";

import { getSafeMessageHash } from "@/lib/safe-message";

const SAFE_ABI = parseAbi([
  "function domainSeparator() view returns (bytes32)",
  "function isOwner(address owner) view returns (bool)",
]);

// the account answered, if only with nothing (no code) or a revert: not a Safe. Not the RPC failing
const isContractAnswer = (error: unknown) =>
  error instanceof BaseError &&
  !!error.walk((e) => e instanceof ContractFunctionZeroDataError || e instanceof ContractFunctionRevertedError);

/**
 * Whether one of a Safe's owners signed a message to it: as Safe{Wallet} has each owner sign a message
 * (personal_sign), the Safe's EIP-712 SafeMessage of it (getSafeMessageHash), and keeps their
 * signatures in Safe's Transaction Service until enough of them signed. `owner` signed it, with its key
 * (v 27/28) or as eth_sign (v 31/32, as the Safe encodes it), and was one of the Safe's owners at
 * `blockNumber`. A contract owner's signature (v 0) or an approved hash (v 1) isn't taken. False when
 * `safe` isn't a Safe; throws when the chain can't be read.
 */
export const isSignedBySafeOwner = async (
  client: PublicClient,
  {
    safe,
    owner,
    message,
    signature,
    blockNumber,
  }: {
    safe: Address;
    owner: Address;
    message: string;
    signature: Hex;
    blockNumber?: bigint;
  },
) => {
  if (size(signature) !== 65) return false;
  const v = hexToNumber(slice(signature, 64, 65));

  if (![27, 28, 31, 32].includes(v)) return false;
  const read = <T>(promise: Promise<T>) =>
    promise.catch((e: unknown) => {
      if (isContractAnswer(e)) return undefined;
      throw e;
    });
  const domainSeparator = await read(
    client.readContract({ address: safe, abi: SAFE_ABI, functionName: "domainSeparator" }),
  );

  if (!domainSeparator) return false;
  const safeMessageHash = getSafeMessageHash(domainSeparator, message);
  // eth_sign: the hash signed as a message, its v raised by 4 to tell
  const isEthSign = v > 30;
  const signer = await recoverAddress({
    hash: isEthSign ? hashMessage({ raw: safeMessageHash }) : safeMessageHash,
    signature: isEthSign ? concat([slice(signature, 0, 64), numberToHex(v - 4, { size: 1 })]) : signature,
  }).catch(() => undefined);

  if (!signer || !isAddressEqual(signer, owner)) return false;

  return !!(await read(
    client.readContract({ address: safe, abi: SAFE_ABI, functionName: "isOwner", args: [owner], blockNumber }),
  ));
};
