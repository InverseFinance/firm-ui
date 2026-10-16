"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { JrDolaStakePanel } from "@/components/community/jrdola-stake-panel";
import { ErrorBoundary } from "@/components/layout/error-boundary";

const JRDOLA_LOGO = "https://www.inverse.finance/assets/jrDOLA.png";

/** The stake/unstake panel as a standalone card — the /jrdola page's counterpart
 *  to the "Stake jrDOLA" button + modal on /security#junior. */
export function JrDolaStakeCard() {
  return (
    <Card>
      <CardHeader className="space-y-1.5">
        <CardTitle className="flex items-center gap-2 text-base">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={JRDOLA_LOGO}
            alt=""
            width={26}
            height={26}
            className="size-[26px] rounded-full ring-1 ring-border/60"
          />
          Stake jrDOLA
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Stake DOLA or sDOLA into jrDOLA to earn a boosted yield. Staking is instant; unstaking is a
          queued withdrawal that returns sDOLA.
        </p>
      </CardHeader>
      <CardContent>
        <ErrorBoundary name="The staking form">
          <JrDolaStakePanel />
        </ErrorBoundary>
      </CardContent>
    </Card>
  );
}
