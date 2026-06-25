"use client";

import { useEffect, useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { CollateralRequestsTab } from "@/components/community/collateral-requests-tab";
import { TokenGatedPollsTab } from "@/components/community/token-gated-polls-tab";
import { GovernanceProposalsTab } from "@/components/community/governance-proposals-tab";
import { TokensTab } from "@/components/community/tokens-tab";

const FORUM_URL = "https://forum.inverse.finance";

type Tab = "requests" | "polls" | "proposals" | "tokens";
const isTab = (v: string): v is Tab =>
  v === "requests" || v === "polls" || v === "proposals" || v === "tokens";

export function CommunityView() {
  const [tab, setTab] = useState<Tab>("requests");

  // hash-addressable tabs (/community#proposals)
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.replace("#", "");
      if (isTab(h)) setTab(h);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  const selectTab = (v: string) => {
    if (!isTab(v)) return;
    setTab(v);
    window.history.replaceState(null, "", `#${v}`);
  };

  return (
    <div className="relative mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-20 mx-auto h-72 max-w-2xl rounded-full bg-primary/10 blur-3xl"
      />

      <div className="relative mb-8 text-center">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Community</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          FiRM is a product of the <span className="font-medium text-foreground">Inverse Finance DAO&nbsp;</span> and is governed by a
          fully onchain Governance system powered by the INV token. Here the community can also suggest new collaterals or vote on polls via offchain means or via the&nbsp; 
          <a href={FORUM_URL} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            forum
          </a>
          .
        </p>
      </div>

      <Tabs value={tab} onValueChange={selectTab} className="relative">
        <TabsList className="mx-auto mb-6 grid w-full max-w-2xl grid-cols-2 sm:grid-cols-4">
          <TabsTrigger value="requests">Collateral Requests</TabsTrigger>
          <TabsTrigger value="polls">Token-Gated Polls</TabsTrigger>
          <TabsTrigger value="proposals">Onchain Proposals</TabsTrigger>
          <TabsTrigger value="tokens">Tokens</TabsTrigger>
        </TabsList>
        <TabsContent value="requests">
          <CollateralRequestsTab />
        </TabsContent>
        <TabsContent value="polls">
          <TokenGatedPollsTab />
        </TabsContent>
        <TabsContent value="proposals">
          <GovernanceProposalsTab />
        </TabsContent>
        <TabsContent value="tokens">
          <TokensTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
