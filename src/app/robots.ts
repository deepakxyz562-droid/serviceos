import type { MetadataRoute } from "next";

/**
 * Dynamic robots.txt for Fieseros.
 * - Allows all good bots to crawl public pages.
 * - Blocks authenticated app routes, API routes, and portal routes that
 *   shouldn't appear in search results.
 * - Points crawlers at the sitemap.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/form/",
          "/f/",
          "/portal/",
          "/accept-invite",
          // Dynamic company-scoped portal/login routes — not indexable.
          "/*/login",
          "/*/customer",
          "/*/employee",
          "/*/accept-invite",
          // Query-parameter filter/auth variants — prevent crawl budget waste.
          "/*?*service=",
          "/*?*auth=",
        ],
      },
    ],
    sitemap: [
      "https://fieseros.com/sitemap-pages.xml",
      "https://fieseros.com/sitemap-hubs.xml",
      "https://fieseros.com/sitemap-industries.xml",
      "https://fieseros.com/sitemap-blog.xml",
      "https://fieseros.com/templates/sitemap.xml",
      "https://fieseros.com/sitemap.xml",
      "https://fieseros.com/sitemap1.xml",
      "https://fieseros.com/sitemap2.xml",
      "https://fieseros.com/sitemap3.xml",
    ],
    host: "https://fieseros.com",
  };
}
