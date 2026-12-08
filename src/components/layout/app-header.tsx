import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  ChevronRight,
  Loader2,
  LogIn,
  LogOut,
  Search,
  Settings,
  UserPlus,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { titleForPath } from "@/lib/navigation";

export function AppHeader() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();
  const { user, displayName, email, initials, signOut, signingOut } = useAuth();
  const [query, setQuery] = useState("");
  const title = titleForPath(pathname);
  const isHome = pathname === "/";

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    void navigate({ to: "/transactions", search: q ? { q } : {} });
    setQuery("");
  };

  const onSignOut = async () => {
    try {
      await signOut();
      toast.success("Signed out");
      void navigate({ to: "/login", replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to sign out");
    }
  };

  return (
    <header className="sticky top-0 z-20 flex min-h-[calc(4rem+var(--safe-top))] shrink-0 items-center gap-3 border-b bg-background/95 px-4 pt-safe backdrop-blur-sm sm:px-6">
      <SidebarTrigger className="-ml-1 text-muted-foreground" />

      <div className="min-w-0 flex-1">
        {!isHome && (
          <nav
            aria-label="Breadcrumb"
            className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex"
          >
            <Link to="/" className="transition-colors hover:text-foreground">
              Dashboard
            </Link>
            <ChevronRight className="size-3" />
            <span className="text-foreground">{title}</span>
          </nav>
        )}
        <h1 className="truncate text-base font-semibold tracking-tight text-foreground">{title}</h1>
      </div>

      <form onSubmit={onSearch} role="search" className="relative hidden w-64 md:block lg:w-80">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search transactions"
          aria-label="Search transactions"
          className="h-9 bg-surface pl-9"
        />
      </form>
      <Button asChild variant="ghost" size="icon" className="text-muted-foreground md:hidden">
        <Link to="/transactions" aria-label="Search transactions">
          <Search />
        </Link>
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            aria-label="Notifications"
          >
            <Bell />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel>Notifications</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <div className="px-3 py-6 text-center">
            <Bell className="mx-auto size-5 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium text-foreground">No notifications yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Budget alerts and import updates will appear here.
            </p>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Account menu"
            className="cursor-pointer rounded-full outline-hidden transition-shadow focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Avatar className="size-8">
              <AvatarFallback className="bg-primary-soft text-xs font-semibold text-primary-strong">
                {initials}
              </AvatarFallback>
            </Avatar>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>
            <p className="truncate text-sm font-medium">{displayName}</p>
            <p className="truncate text-xs font-normal text-muted-foreground">
              {email || "Not signed in"}
            </p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/settings">
              <Settings />
              Settings
            </Link>
          </DropdownMenuItem>
          {user ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={signingOut}
                onSelect={(event) => {
                  event.preventDefault();
                  void onSignOut();
                }}
              >
                {signingOut ? <Loader2 className="animate-spin" /> : <LogOut />}
                {signingOut ? "Signing out..." : "Sign out"}
              </DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuItem asChild>
                <Link to="/login">
                  <LogIn />
                  Sign in
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/register">
                  <UserPlus />
                  Create account
                </Link>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
