# FAMILY PLAY

A local-Wi-Fi party-game platform for Android TV and phones. The TV is the shared game screen, player phones are controllers, and one optional phone acts as the shared camera for group motion games.

## Requirements
- Node.js 20+ (Node 22 LTS recommended)
- npm 10+
- `mkcert` installed and available on PATH
- TV/PC and phones on the same trusted Wi-Fi network

## Install
```bash
npm install
```

## Local HTTPS setup
Camera access on phones requires a secure context. Generate a local certificate using the computer's LAN IP:
```bash
npm run tls -- --host 192.168.1.10
```
Replace the example IP with the LAN IP of the computer running FAMILY PLAY. Install/trust the mkcert root CA on the phone used as the shared camera. Browser trust behavior differs by Android version; verify on the target device.

## Run
```bash
npm run dev
```
- TV: `https://localhost:5173` (or `https://<PC-LAN-IP>:5173`)
- Player controller: scan the **PLAYER CONTROLLER** QR shown on TV (port 5174)
- Shared camera: scan the **SHARED CAMERA** QR with exactly one phone (port 5174)

Allow inbound TCP ports `5173`, `5174`, and `3001` through the host firewall on a trusted private network only.

## Current implementation status
- TV game library UI with 50 catalogue entries
- Room creation, player join, player QR and separate shared-camera QR
- One shared camera phone with MediaPipe multi-person pose tracking (configured for up to 8 poses)
- Pose landmarks sent locally to server; raw video stays on the camera phone
- Initial Dance Battle scoring from detected group poses, with server-side cooldown
- Basic phone tap controller and local drawing canvas
- Server room events, score updates, and round reset

## Important limitations
- This is an early prototype, not a finished 50-game product. Only the Dance Battle motion scoring path is currently playable end-to-end in a basic form; the other entries remain a catalogue and generic controller foundations.
- Shared-camera assignment is left-to-right by player join order. It is not person recognition or persistent tracking identity. Keep players in their assigned screen positions during a round.
- Drawing currently works on the phone canvas but is not yet streamed to the TV.
- Quiz answer validation, full game-specific mechanics, AI provider integration, persistent profiles, and native Android TV packaging are not implemented yet.
- MediaPipe WASM/model assets load from public URLs on first run, so initial model download requires internet. They can be bundled locally for offline use later.
- Install, build and physical-device tests are still required before relying on this setup.
