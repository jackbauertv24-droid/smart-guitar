import { execSync } from 'node:child_process'

import { defineConfig } from 'vite'

function buildStamp(): string {
  let sha = process.env.GITHUB_SHA?.slice(0, 7)
  if (!sha) {
    try {
      sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    } catch {
      sha = 'dev'
    }
  }
  const time = new Date().toISOString().slice(0, 16).replace('T', ' ')
  return `${sha} · ${time}Z`
}

export default defineConfig({
  // Relative asset paths so the build works under /smart-guitar/ on GitHub Pages.
  base: './',
  define: {
    __BUILD__: JSON.stringify(buildStamp()),
  },
})
