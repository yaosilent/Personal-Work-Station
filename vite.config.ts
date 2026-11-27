/// <reference types="vitest/config" />
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages 项目页需要仓库名前缀（/Personal-Work-Station/）。
// 用环境变量注入，本地与局域网不设置时保持根路径 `/`，避免把部署路径写死。
const basePath = process.env.APP_BASE_PATH ?? '/'

// https://vite.dev/config/
export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    VitePWA({
      // prompt：新版本先等待，由用户点击「立即刷新」再 skipWaiting，避免旧页面混用新旧 chunk。
      registerType: 'prompt',
      includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Study Desk · 个人学习工作台',
        short_name: 'StudyDesk',
        description: '以知识体系为底层、以每日计划为入口、以真实学习记录为依据的个人学习工作台。',
        lang: 'zh-CN',
        dir: 'ltr',
        theme_color: '#2f5d50',
        background_color: '#f4f1e9',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: './',
        scope: './',
        categories: ['education', 'productivity'],
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // HashRouter 下所有路径最终都落在 index.html
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // 关键：不能用 skipWaiting=true，否则新 SW 会立即接管并打乱旧页面。
        // clientsClaim=true 让用户确认后新 SW 能接管当前页面并触发刷新。
        clientsClaim: true,
        skipWaiting: false,
      },
      devOptions: {
        // 开发阶段默认关闭 SW，避免缓存干扰调试；构建产物中正常生成
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    restoreMocks: true,
    // 并行 worker 过多时，本机 jsdom 启动会超时；限制并发保证 `npm test` 稳定。
    maxWorkers: 2,
  },
})
