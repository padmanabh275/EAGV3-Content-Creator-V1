import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/app/",
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        dashboard: resolve(__dirname, "dashboard.html"),
      },
    },
  },
});
