import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const projectRoot = import.meta.dirname;
const root = path.resolve(projectRoot, 'src/renderer');

export default defineConfig({
  root,
  base: './',
  plugins: [react()],
  build: {
    outDir: path.resolve(projectRoot, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome130',
    rollupOptions: {
      input: {
        shell: path.resolve(root, 'shell.html'),
        panel: path.resolve(root, 'panel.html'),
        overlay: path.resolve(root, 'overlay.html'),
      },
    },
  },
});
