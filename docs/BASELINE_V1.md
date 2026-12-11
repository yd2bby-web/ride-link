# RIDE LINK MVP V1.0 Baseline

- Product: cross-platform PWA, Android Chrome and iOS Safari.
- Target: 50 riders in the online General Room.
- Audio device selection: manual.
- Network: online 4G/5G and offline Wi-Fi local network.
- Voice rooms: Private (two consented participants), General (touring group), Officer (Road Captain, Sweeper, Marshal, explicitly designated Officer).
- Switching: one active audio room at a time; stop transmit and unsubscribe previous room before joining the next.
- Officer permissions are enforced server-side.
- Private room membership is invitation/consent based; group admins do not automatically receive private audio.
- Sprint 1 scope: responsive PWA interface, room selection UI, PWA manifest/service worker foundation, icon asset slots, settings placeholder.
- Explicit limitation: browser PWA support for locked-screen/background microphone, Bluetooth routing, and local Wi-Fi peer connectivity varies by OS/browser. Validate on real devices. Native wrappers/audio modules remain an enhancement path.
