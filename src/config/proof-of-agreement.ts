// The proof of agreement: the terms a wallet signs before it enters a position (see lib/poa). The
// Inverse API checks the signature against its own text (inverse-web's config/proof-of-agreement-texts.ts,
// POA_CURRENT_MSG_TO_SIGN), so this is a copy of its current version, word for word: a text that differs
// is refused, and a new version there takes this copy updated too.
export const POA_VERSION = "1.0.5";

// at most 1024 characters, as some wallets sign no longer a message (Trezor's limit)
export const POA_TEXTS = [
  `I have read and understood, and agree as a "User" to the Terms, including all future amendments. Such agreement is irrevocable and will apply to all of the Site.`,
  `I'm at least 18 years of age (or the age of legal majority in the jurisdiction in which I reside), and not a citizen or resident of the USA, UK or UAE or subject to any personal, national or international Sanctions.`,
  `I acknowledge and agree that the Site solely provides access and information for data on the blockchain and that displayed information may be approximate or may contain inaccuracies. I accept that Site operators have no custody over my funds, ability or duty to transact on my behalf or power to reverse my transactions. The Site does not provide any warranty with respect to any of its provided operations.`,
  `Don't invest unless you're prepared to lose all the money you invest. This is a high-risk investment and you should not expect to be protected if something goes wrong. Take time to learn more before investing or using the Site.`,
];

/** The message the wallet signs: the terms, a blank line between each. */
export const POA_MESSAGE = POA_TEXTS.join("\n\n");
