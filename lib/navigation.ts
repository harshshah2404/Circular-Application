export const navigationItems = [
  { href: "/", id: "pivotview", title: "Inventory Dashboard / Pivots", short: "Pivots", icon: "📋", roles: ["Floor", "Admin", "Management"] },
  { href: "/greige", id: "greige", title: "Greige Intake & Mill Issue", short: "Greige", icon: "🏭", roles: ["Admin", "Management"] },
  { href: "/fginward", id: "fginward", title: "Finished Goods Inward", short: "FG Inward", icon: "📥", roles: ["Floor", "Admin", "Management"] },
  { href: "/sales", id: "sales", title: "Sale Order", short: "Orders", icon: "📝", roles: ["Floor", "Admin", "Management"] },
  { href: "/scanner", id: "scanner", title: "Scanner Dashboard", short: "Scanner", icon: "📦", roles: ["Floor", "Admin", "Management"] },
  { href: "/analytics", id: "analytics", title: "Ageing Analytics", short: "Ageing", icon: "📊", roles: ["Admin", "Management"] },
  { href: "/master-data", id: "master-data", title: "Master Data", short: "Masters", icon: "🗂️", roles: ["Admin", "Management"] },
  { href: "/reprint", id: "reprint", title: "Print / Re-Print Stickers", short: "Stickers", icon: "🖨️", roles: ["Floor", "Admin", "Management"] },
] as const;

export type NavigationItem = (typeof navigationItems)[number];
