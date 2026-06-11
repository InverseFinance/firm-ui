import { MarketView } from "@/components/markets/market-view";

export default async function MarketPage({
  params,
}: {
  params: Promise<{ marketName: string }>;
}) {
  const { marketName } = await params;
  return <MarketView marketName={decodeURIComponent(marketName)} />;
}
