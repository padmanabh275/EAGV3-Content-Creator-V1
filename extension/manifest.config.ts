import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  name: "Content Creator Helper",
  description:
    "Suggests hashtags, keywords, and SEO tips from the page you are viewing. BYOK OpenAI or optional backend.",
  version: "0.2.2",
  action: {
    default_title: "Open Content Creator Helper",
  },
  commands: {
    "cch-analyze-active-tab": {
      suggested_key: {
        default: "Ctrl+Shift+U",
        mac: "Command+Shift+U",
      },
      description: "Open side panel and analyze the active tab",
    },
  },
  permissions: ["activeTab", "storage", "sidePanel", "scripting", "tabs", "downloads"],
  // Required so content scripts + programmatic injection work on sites you analyze (e.g. https://saleswave.in/).
  // Optional grants are NOT active until the user approves them — too narrow host_permissions caused your error.
  host_permissions: ["<all_urls>"],
  background: {
    service_worker: "src/background/index.ts",
    type: "module",
  },
  content_scripts: [
    {
      matches: ["<all_urls>"],
      js: ["src/content/index.ts"],
      run_at: "document_idle",
    },
  ],
  side_panel: {
    default_path: "src/sidepanel/index.html",
  },
  options_page: "src/options/index.html",
});
