import type { MetadataRoute } from "next";

const BASE = process.env.NEXT_PUBLIC_SITE_URL || "https://firm.inverse.finance";

export default function sitemap(): MetadataRoute.Sitemap {
  const staticPages = [
    { path: "/", priority: 1.0, changeFrequency: "daily" as const },
    { path: "/markets", priority: 0.9, changeFrequency: "daily" as const },
    { path: "/dashboard", priority: 0.5, changeFrequency: "daily" as const },
    { path: "/jrdola", priority: 0.6, changeFrequency: "daily" as const },
    { path: "/jrdola/stakers", priority: 0.4, changeFrequency: "daily" as const },
    { path: "/inv", priority: 0.6, changeFrequency: "daily" as const },
    { path: "/stats", priority: 0.7, changeFrequency: "daily" as const },
    { path: "/comparator", priority: 0.6, changeFrequency: "daily" as const },
    { path: "/community", priority: 0.6, changeFrequency: "weekly" as const },
    { path: "/faq", priority: 0.5, changeFrequency: "monthly" as const },
    { path: "/security", priority: 0.5, changeFrequency: "monthly" as const },
    { path: "/my-credits", priority: 0.4, changeFrequency: "daily" as const },
  ];

  return staticPages.map(({ path, priority, changeFrequency }) => ({
    url: `${BASE}${path}`,
    lastModified: new Date(),
    changeFrequency,
    priority,
  }));
}
