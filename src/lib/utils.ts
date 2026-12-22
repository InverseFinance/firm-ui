import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// declined in the wallet (EIP-1193's 4001, as viem and wagmi wrap it), or Safe{Wallet}'s window closed
// in the Safe App
export function isUserRejection(error: unknown) {
  let cause = error as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown } | undefined;
  for (let depth = 0; cause && depth < 10; depth++, cause = cause.cause as typeof cause) {
    if (cause.code === 4001 || cause.name === "UserRejectedRequestError" || cause.message === "Transaction was rejected") {
      return true;
    }
  }
  return false;
}
