# AI Knowledge Video Studio (Phase 1 MVP)

A modular AI-powered educational & documentary video production studio integrated into this TanStack Start + React + Three.js workspace.

## Architecture Overview

- **Frontend Framework**: TanStack Start + React 19 + TypeScript + Tailwind CSS v4
- **3D Engine**: Three.js + React Three Fiber + Drei (`/shiva` 3D Mount Kailash scene)
- **Programmatic Video Engine**: `src/studio/components/StudioVideoEngine.tsx` (1080p `16:9`, `9:16`, `1:1` compositor + Web Speech TTS + synchronized `.srt` subtitles + MediaRecorder video export)
- **Server APIs**: `src/studio/api/studio.functions.ts` (`createServerFn` with Zod validation & workspace isolation)
- **Pluggable AI Adapters**: `src/studio/adapters/llm.server.ts` (uses `OPENAI_API_KEY` when configured; falls back to a clearly labeled Development Script Adapter when omitted)
- **Database Schema**: `prisma/schema.prisma` (15 PostgreSQL models for Personal & Multi-Tenant SaaS modes) + local file-backed persistence in `.studio-data/studio-db.json` for zero-config development.

## Studio Routes

- `/studio` — Studio Dashboard (stats, Personal/SaaS mode toggle, recent projects)
- `/studio/create` — 4-Step Creation Wizard (text + microphone voice input, format config, script generation)
- `/studio/projects/:id/storyboard` — Scene cards, inline editing, reordering, regeneration & approval
- `/studio/projects/:id/editor` — Timeline preview, voice-controlled editing, `.srt` subtitles & 1080p video export
- `/studio/render-queue` — Persistent render job queue & export history

## Setup & Commands

1. Copy `.env.example` to `.env` and optionally add `OPENAI_API_KEY` (or `DATABASE_URL` / `REDIS_URL` for PostgreSQL + BullMQ in production).
2. Run development server:
   ```powershell
   npm run dev -- --port 8080
   ```
3. Build for production:
   ```powershell
   npm run build
   ```
