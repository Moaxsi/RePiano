import { Agent } from "node:http";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const api = `http://127.0.0.1:${process.env.REPIANO_API_PORT || 8080}`;

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api/studio/directo": { target: api, agent: new Agent({ keepAlive: true }) },
      "/api": api,
    },
  },
  build: { outDir: "../src/main/resources/static", emptyOutDir: true },
});
