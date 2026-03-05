import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss()],
    // Optional environment defines can be added here if needed
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // Hot Module Replacement can be disabled with the DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      proxy: {
        // Proxy requests from the browser to the local Ollama server to avoid CORS issues
        // Usage: fetch('/api/ollama/generate') -> forwarded to http://localhost:11434/api/generate
        '/api/ollama': {
          target: 'http://localhost:11434/api',
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(/^\/api\/ollama/, ''),
        },
      },
    },
  };
});
