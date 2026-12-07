# Messenger Chat — Real-Time Chat App

Full-featured Facebook Messenger-style real-time chat app built with **React + Tailwind**, **Node.js + Express + Socket.IO**, **WebRTC**, and **Neon PostgreSQL**.

## Features
- **Real-Time Messaging & Presence:** Multi-tab online indicators, last-seen timestamps, live typing dots, and instant delivery via Socket.IO.
- **Direct Messages & Group Chats:** Create 1-on-1 DMs or multi-member groups with admin member management.
- **Rich Message Interactions:** Quoted replies, emoji reactions (`👍 ❤️ 😂 😮 😢 🙏`), message editing, unsending (soft delete), pinned messages, and in-chat search.
- **Media & Voice Notes:** Photo uploads with lightbox preview + browser `MediaRecorder` voice notes.
- **WebRTC Audio/Video Calls:** 1-on-1 voice and video calls signaled via Socket.IO.
- **24h Stories & Chat Customization:** Ephemeral 24-hour status stories, per-chat theme colors, custom quick-emoji button, mute toggle, and Dark/Light mode.

## Quick Start
1. Copy `.env.example` to `.env` and set `DATABASE_URL` to your Neon PostgreSQL connection string.
2. Run `npm install`
3. Run `npm run migrate` and `npm run seed`
4. Start both servers:
   - `npm run dev:api` (port `4100`)
   - `npm run dev:web` (port `5174`)
5. Open `http://localhost:5174` in two browser windows (e.g. normal + incognito) and sign in with the 1-click demo accounts (`maya@messenger.demo` and `alex@messenger.demo`).
