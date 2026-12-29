import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite's dev server needs an inline script for React Fast Refresh. The built
// app does not, so production gets the stricter policy.
function productionCsp() {
  return {
    name: 'playpick-production-csp',
    transformIndexHtml(html, context) {
      if (context.server) return html;
      return html
        .replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")
        .replace(
          "connect-src 'self' ws://127.0.0.1:* ws://localhost:* http://127.0.0.1:* http://localhost:*",
          "connect-src 'self'",
        );
    },
  };
}

export default defineConfig({
  plugins: [react(), productionCsp()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome140',
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/release/**', '**/.cache/**', '**/.shots/**'],
    },
  },
});
