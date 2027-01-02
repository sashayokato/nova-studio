# NOVA Dashboard (standalone)

This directory is intended to be deployed as a separate Netlify site with **Base directory** set to `standalone-dashboard`. Publish directory: `public`; functions directory: `netlify/functions`.

Set `NOVA_OWNER_INITIAL_PASSWORD` in the new site's environment variables. The owner auth uses Netlify Blobs and stores only a scrypt password hash and hashed session tokens. First login forces a password change.

The current standalone release contains the separate owner login and dashboard shell. VK and Telegram operational API adapters, independent bot state, admin RBAC, and live status are **not connected yet**. The cards intentionally show “Требует подключения”; no actions are faked. Do not use this as a production bot control plane until those adapters and permissions are implemented and tested.
