"use client";

import { WalletProvider } from "@/lib/wallet/WalletContext";
import { ContractProvider } from "@/lib/contract-context";
import KeyboardShortcutsProvider from "./KeyboardShortcutsProvider";

/**
 * AppProviders
 *
 * NOTE (FOUC / #1774):
 * This component intentionally does NOT mount any client-only CSS-in-JS provider
 * (styled-components / emotion ThemeProvider, StyleRegistry, etc.) here.
 *
 * Any such provider would inject <style> tags only after client hydration, which
 * produces a flash of unstyled content on first load. Styles must instead be
 * collected during SSR (e.g. via a server-side StyleRegistry rendered in the root
 * layout) and streamed inline in <head>, so that the server-rendered theme is
 * already present in the initial HTML and hydration is a no-op.
 *
 * If a CSS-in-JS provider is ever added here, it MUST be wrapped by a registry
 * that collects styles on the server and hydrates them synchronously on the
 * client, and the theme value must be derived synchronously from the
 * server-rendered markup (no useEffect / localStorage-driven theme switching).
 */
export default function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <WalletProvider>
      <ContractProvider>
        <KeyboardShortcutsProvider>{children}</KeyboardShortcutsProvider>
      </ContractProvider>
    </WalletProvider>
  );
}