# Security & Privacy

- Camera permission is requested only on the dedicated shared-camera page.
- Video frames are processed locally by MediaPipe and are not uploaded or stored by the server.
- Only normalized pose landmarks are sent to the local Socket.IO server while a motion round is active.
- The shared-camera role is separate from player accounts; a room accepts one active shared camera.
- Pose-to-player matching currently uses left-to-right screen position and player join order. It does not identify people and can mismatch if players swap positions.
- Keep the server on a trusted private Wi-Fi network. Do not port-forward the development server.
- Use HTTPS for camera APIs. Trust the mkcert development CA only on devices you control, and remove it after testing if no longer needed.
