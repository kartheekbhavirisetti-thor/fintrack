import {
  ArrowLeftRight,
  BarChart3,
  FileText,
  LayoutDashboard,
  Settings,
  Target,
  Upload,
  Wallet,
} from "lucide-react";

export const NAV_ITEMS = [
  { title: "Dashboard", to: "/", icon: LayoutDashboard },
  { title: "Transactions", to: "/transactions", icon: ArrowLeftRight },
  { title: "Import Statements", to: "/import", icon: Upload },
  { title: "Analytics", to: "/analytics", icon: BarChart3 },
  { title: "Budgets", to: "/budgets", icon: Wallet },
  { title: "Savings Goals", to: "/goals", icon: Target },
  { title: "Reports", to: "/reports", icon: FileText },
  { title: "Settings", to: "/settings", icon: Settings },
] as const;

export const AUTH_PATHS = ["/login", "/register", "/forgot-password", "/auth/callback"];

export function isActivePath(pathname: string, to: string) {
  return to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);
}

export function titleForPath(pathname: string) {
  return NAV_ITEMS.find((item) => isActivePath(pathname, item.to))?.title ?? "FinTrack";
}
