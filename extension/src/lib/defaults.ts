import type { ExtensionSettings } from "../types";

export const DEFAULT_SETTINGS: ExtensionSettings = {
  openaiApiKey: "",
  openaiModel: "gpt-4o-mini",
  useBackend: false,
  backendUrl: "http://localhost:3847",
  backendToken: "",
  brandVoice: "",
  dashboardUrl: "http://localhost:3847/app/",
  platformPreset: "generic",
};

export const STORAGE_KEY = "cch_settings_v1";
