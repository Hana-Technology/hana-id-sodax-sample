/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HANA_ENV?: string;
}

/** Journear Passport's web addresses for VITE_HANA_ENV, from the SDK's environment list (vite.config.ts). */
declare const __JOURNEAR_ORIGINS__: string[];
