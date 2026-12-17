import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves the app from /10taper/; set BASE_PATH there, '/' elsewhere.
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
})
