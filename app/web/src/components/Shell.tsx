import * as Menu from "@radix-ui/react-dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, CalendarRange, Check, ChevronDown, CircleHelp, LogOut, Monitor, Moon, Shield, Sun, Users } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet, useParams } from "react-router";
import { api, type Me } from "../api";
import { useConfig } from "../App";
import { PUBLIC_PAGES } from "../pages/public";

export function Shell({ me }: { me: Me }) {
  const { org } = useParams();
  const qc = useQueryClient();
  const config = useConfig();
  const current = me.orgs.find((o) => o.id === org) ?? me.orgs[0];
  const initials = me.person.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-4 px-4 sm:px-6">
          <Link to={current ? `/o/${current.id}` : "/"} className="flex items-center gap-2 font-semibold">
            <span className="grid size-8 place-items-center rounded-lg bg-accent-600 text-white">
              <CalendarRange className="size-4.5" />
            </span>
            <span>Timetabler</span>
          </Link>
          {current && (
            <>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              {me.orgs.length > 1 ? <OrgSwitcher me={me} current={current.id} /> : <span className="truncate text-sm font-medium text-slate-600 dark:text-slate-300">{current.name}</span>}
            </>
          )}
          <div className="flex-1" />
          <nav aria-label="Organisation" className="flex items-center gap-1">
            {current && (
              <NavLink to={`/o/${current.id}/people`} className={({ isActive }) => `btn-ghost px-2.5 py-1.5 ${isActive ? "bg-slate-100 dark:bg-slate-800" : ""}`}>
                <Users className="size-4" /> <span className="hidden sm:inline">People</span>
                <span className="sr-only sm:hidden">People</span>
              </NavLink>
            )}
            {me.admin && (
              <NavLink to="/admin" className={({ isActive }) => `btn-ghost px-2.5 py-1.5 ${isActive ? "bg-slate-100 dark:bg-slate-800" : ""}`}>
                <Shield className="size-4" /> <span className="hidden sm:inline">Admin</span>
                <span className="sr-only sm:hidden">Admin</span>
              </NavLink>
            )}
            <a href="/help" target="_blank" rel="noreferrer" className="btn-ghost px-2.5 py-1.5">
              <CircleHelp className="size-4" /> <span className="hidden sm:inline">Help</span>
              <span className="sr-only sm:hidden">Help</span>
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </nav>
          <Menu.Root modal={false}>
            <Menu.Trigger className="btn-ghost gap-2 py-1.5 pr-2 pl-1.5">
              <span aria-hidden className="grid size-7 place-items-center rounded-full bg-accent-100 text-xs font-semibold text-accent-700 dark:bg-accent-500/20 dark:text-accent-100">{initials || "?"}</span>
              <span className="hidden text-sm sm:inline">{me.person.name}</span>
              <span className="sr-only">, your account</span>
              <ChevronDown className="size-4 opacity-60" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="end" sideOffset={6} className="card z-50 min-w-56 p-1.5 shadow-lg">
                <div className="px-2.5 py-2">
                  <div className="text-sm font-medium">{me.person.name}</div>
                  <div className="muted text-xs">{me.person.email}</div>
                </div>
                <Menu.Separator className="my-1 h-px bg-slate-200 dark:bg-slate-800" />
                <ThemeChoice />
                <Menu.Separator className="my-1 h-px bg-slate-200 dark:bg-slate-800" />
                <Menu.Item
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-slate-100 dark:data-[highlighted]:bg-slate-800"
                  onSelect={async () => {
                    await api.post("/sign-out");
                    qc.clear();
                    window.location.href = "/";
                  }}
                >
                  <LogOut className="size-4" /> Sign out
                </Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Generates timetables with FET 7.14.1 by Liviu Lalescu, Volker Dirr and contributors, as published or in one of our two faster, modified builds. Free software under the GNU AGPL v3.{" "}
        {config.data?.sourceUrl ? (
          <a className="underline hover:text-slate-700" href={config.data.sourceUrl}>
            Source code
          </a>
        ) : (
          "Ask your administrator for the source code."
        )}
        {PUBLIC_PAGES.map((p) => (
          <span key={p.path}>
            {" · "}
            <a className="underline hover:text-slate-700" href={p.path}>
              {p.label}
            </a>
          </span>
        ))}
      </footer>
    </div>
  );
}

const ITEM = "flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-slate-100 dark:data-[highlighted]:bg-slate-800";

/** For someone in more than one organisation. */
function OrgSwitcher({ me, current }: { me: Me; current: string }) {
  const name = me.orgs.find((o) => o.id === current)?.name;
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className="btn-ghost min-w-0 gap-1.5 px-2 py-1.5 text-sm">
        <span className="truncate">{name}</span>
        <span className="sr-only">, switch organisation</span>
        <ChevronDown className="size-4 shrink-0 opacity-60" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="start" sideOffset={6} className="card z-50 min-w-56 p-1.5 shadow-lg">
          <Menu.Label className="muted px-2.5 pt-1 pb-1 text-xs font-medium">Your organisations</Menu.Label>
          {me.orgs.map((o) => (
            <Menu.Item key={o.id} asChild className={ITEM}>
              <Link to={`/o/${o.id}`}>
                <Building2 className="size-4 opacity-60" />
                <span className="flex-1 truncate">{o.name}</span>
                {o.id === current && <Check className="size-4" aria-label="current" />}
              </Link>
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

type Theme = "system" | "light" | "dark";

/** Light, dark, or as the system is: public/theme.js applies it. */
function ThemeChoice() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem("theme") as Theme | null) ?? "system");
  const choose = (t: string) => {
    if (t === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", t);
    setTheme(t as Theme);
    (window as unknown as { __applyTheme?: () => void }).__applyTheme?.();
  };
  const options: [Theme, string, typeof Sun][] = [
    ["system", "As the system", Monitor],
    ["light", "Light", Sun],
    ["dark", "Dark", Moon],
  ];
  return (
    <Menu.RadioGroup value={theme} onValueChange={choose}>
      <Menu.Label className="muted px-2.5 pt-1 pb-1 text-xs font-medium">Appearance</Menu.Label>
      {options.map(([v, label, Icon]) => (
        <Menu.RadioItem
          key={v}
          value={v}
          className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-slate-100 data-[state=checked]:font-medium data-[state=checked]:text-accent-700 dark:data-[highlighted]:bg-slate-800 dark:data-[state=checked]:text-accent-100"
        >
          <Icon className="size-4" /> {label}
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>
  );
}
