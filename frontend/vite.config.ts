import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

/*
 * Giao diện React của VCCONS HCNS (Express phục vụ frontend/dist tại /).
 * Dev: http://localhost:5180/ ; /api chuyển sang máy chủ Node (mặc định http://localhost:3200).
 * public/ (icon, manifest) được chép nguyên vào dist/.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.API_PROXY_TARGET || 'http://localhost:3200';
  const proxy = { target, changeOrigin: true };
  return {
    base: '/',
    plugins: [react()],
    build: {
      // Điện thoại đời cũ (iOS 15, WebView Android): hạ cú pháp như Cam
      target: ['es2020', 'chrome87', 'edge88', 'firefox78', 'safari14'],
      chunkSizeWarningLimit: 1500,
    },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      port: 5180,
      strictPort: true,
      proxy: { '/api': proxy },
    },
  };
});
