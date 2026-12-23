# NORTH POLE: THE HEIST

A real-time, browser-based social deduction game for 3–10 friends. Players join from separate phones/computers using a room code. The server keeps secret roles private and synchronizes evidence, votes and the verdict.

## Run locally
1. Install Node.js 18 or newer.
2. In this folder, run `npm install`.
3. Run `npm start`.
4. Open `http://localhost:3000` on the host computer.
5. To test multiple players on one network, use the computer's local IP address and port 3000 on each device.

## Put it online for friends
Deploy this folder as a Node web service on Render, Railway, Fly.io, or another host that supports persistent WebSocket connections.
- Build command: `npm install`
- Start command: `npm start`
- No environment variables are required; the host supplies PORT.
- Use the public HTTPS URL on each device.

## How to play
- One person creates a room and shares the six-character room code.
- 3–10 players join.
- The host starts the game. Each player privately receives either THIEF or INVESTIGATOR plus a secret objective/alibi.
- The host reveals the incident, three evidence clues, and interrogation prompts.
- Players discuss in person or on a group call.
- Everyone locks a private vote. The host reveals the verdict.

## Notes
- This first online version keeps game rooms in server memory. If the server restarts or redeploys, active rooms are lost.
- Players can reconnect with the same browser/device during a game.
- It is a playable MVP, not a production-hardened service. Anyone with the room code can join while the lobby is open.
