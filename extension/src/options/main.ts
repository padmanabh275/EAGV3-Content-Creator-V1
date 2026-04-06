import type { PlatformPreset } from "../types";
import { getSettings, saveSettings } from "../lib/storage";

const $ = (id: string) => document.getElementById(id)!;

function showMsg(text: string, err = false) {
  const el = $("msg") as HTMLParagraphElement;
  el.hidden = false;
  el.textContent = text;
  el.className = err ? "msg err" : "msg";
}

async function load() {
  const s = await getSettings();
  ($("openaiApiKey") as HTMLInputElement).value = s.openaiApiKey;
  ($("openaiModel") as HTMLInputElement).value = s.openaiModel;
  ($("useBackend") as HTMLInputElement).checked = s.useBackend;
  ($("backendUrl") as HTMLInputElement).value = s.backendUrl;
  ($("backendToken") as HTMLInputElement).value = s.backendToken;
  ($("platformPreset") as HTMLSelectElement).value = s.platformPreset ?? "generic";
  ($("brandVoice") as HTMLTextAreaElement).value = s.brandVoice;
  ($("dashboardUrl") as HTMLInputElement).value = s.dashboardUrl;
}

async function requestBackendOriginAccess(): Promise<boolean> {
  const raw = ($("backendUrl") as HTMLInputElement).value.trim();
  if (!raw) {
    showMsg("Set a backend URL first.", true);
    return false;
  }
  let origin: string;
  try {
    origin = new URL(raw).origin;
  } catch {
    showMsg("Invalid backend URL.", true);
    return false;
  }
  if (origin.startsWith("http://localhost") || origin.startsWith("http://127.0.0.1")) {
    showMsg("Localhost is already allowed by the extension manifest.");
    return true;
  }
  const granted = await chrome.permissions.request({
    origins: [`${origin}/*`],
  });
  if (!granted) {
    showMsg("Permission was not granted; backend calls may fail.", true);
    return false;
  }
  showMsg(`Allowed: ${origin}/*`);
  return true;
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  await saveSettings({
    openaiApiKey: ($("openaiApiKey") as HTMLInputElement).value.trim(),
    openaiModel: ($("openaiModel") as HTMLInputElement).value.trim() || "gpt-4o-mini",
    useBackend: ($("useBackend") as HTMLInputElement).checked,
    backendUrl: ($("backendUrl") as HTMLInputElement).value.trim(),
    backendToken: ($("backendToken") as HTMLInputElement).value.trim(),
    platformPreset: ($("platformPreset") as HTMLSelectElement).value as PlatformPreset,
    brandVoice: ($("brandVoice") as HTMLTextAreaElement).value.trim(),
    dashboardUrl: ($("dashboardUrl") as HTMLInputElement).value.trim() || "http://localhost:3847/app/",
  });
  showMsg("Saved.");
});

$("grant-host").addEventListener("click", () => void requestBackendOriginAccess());

void load();
