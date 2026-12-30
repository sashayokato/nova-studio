# NOVA Owner login setup

The owner password page is available at `/owner-login.html`. It bootstraps the `Nova` account in Netlify Blobs and requires a first-login password change. The existing VK manager endpoint now accepts this owner session instead of the legacy VK one-time-code login.

## Required Netlify environment variable

Set `NOVA_OWNER_INITIAL_PASSWORD` in Netlify Site configuration → Environment variables. Use the initial password agreed with the owner, then redeploy. Do not place the password in GitHub, source files, commits, or chat logs. The first successful login forces a change to a new password of at least 12 characters.

## Existing bot configuration

The VK manager still requires its existing configuration: `VK_GROUP_ID`, `NOVA_OWNER_IDS`, `VK_CALLBACK_SECRET`, and `VK_GROUP_TOKEN`. The `Nova` account maps to the first numeric ID in `NOVA_OWNER_IDS` to preserve the existing owner permissions in VK command handling.

## Scope and verification

This change connects the owner password session to the existing VK manager. It does not yet provide the requested multi-admin RBAC management UI or a separate Telegram bot-control dashboard. Test login, forced password change, logout, and VK manager actions in a Netlify deploy preview before treating it as production-ready.

## Limits

The included in-memory login throttle is best-effort and per function instance; it is not distributed rate limiting. Configure edge/WAF rate limiting at Cloudflare or another provider for distributed abuse and volumetric DDoS protection.
