import { getAddress, type Address, type Hex } from "viem";

// EIP-7702: an EOA that delegates to a contract gets this designator, then the
// contract's address, as its code. It still signs with its own key, but FiRM's
// borrow controller counts it as a contract: it borrows only once whitelisted.
const DELEGATION_PREFIX = "0xef0100";

/** The contract an EIP-7702-delegated EOA points to, or undefined when the code isn't a delegation. */
export function delegationOf(code: Hex | null | undefined): Address | undefined {
  if (!code || code.length !== 48 || !code.toLowerCase().startsWith(DELEGATION_PREFIX)) return undefined;
  return getAddress(`0x${code.slice(DELEGATION_PREFIX.length)}`);
}

/** MetaMask's smart account contract (EIP7702StatelessDeleGator), what its "Smart account" switch delegates to. */
export const METAMASK_DELEGATOR: Address = "0x63c0c19a282a1B52b07dD5a65b58948A07DAE32B";

/** MetaMask's steps to revoke its delegation, i.e. switch the account back to a standard one. */
export const METAMASK_SWITCH_BACK_GUIDE =
  "https://support.metamask.com/configure/accounts/switch-to-or-revert-from-a-smart-account/#how-to-switch-back-to-a-standard-account";
