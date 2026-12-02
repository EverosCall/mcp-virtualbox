import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const BACKEND_PORT = 10701;

export default defineConfig({
  plugins: [react()],
  preview: {
    host: "0.0.0.0",
    port: 10700,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
        changeOrigin: true,
        ws: true,
        xfwd: true,
      },
      "/docs": {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
        changeOrigin: true,
      },
      "/openapi.json": {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
        changeOrigin: true,
      },
      "/redoc": {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
        changeOrigin: true,
      },
    },
  },
  server: {
    host: "0.0.0.0",
    allowedHosts: ["goliath"],
    port: 10700,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
        changeOrigin: true,
        ws: true,
        xfwd: true,
      },
      "/docs": {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
        changeOrigin: true,
      },
      "/openapi.json": {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
        changeOrigin: true,
      },
      "/redoc": {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
        changeOrigin: true,
      },
    },
  },
});
