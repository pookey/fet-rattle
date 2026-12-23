// The pages anyone can read without signing in. App.tsx serves each at its path; the header of PublicPage and the sign-in page
// link to each, in this order.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { ReactNode } from "react";
import { About } from "./About";
import { Features } from "./Features";
import { Help } from "./Help";

export const PUBLIC_PAGES: { path: string; label: string; element: () => ReactNode }[] = [
  { path: "/features", label: "Features", element: () => <Features /> },
  { path: "/help", label: "Help", element: () => <Help /> },
  { path: "/about", label: "About", element: () => <About /> },
];
