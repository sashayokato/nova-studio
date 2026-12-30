# NOVA Owner login setup

A dedicated password login page is available at `/owner-login.html`. It bootstraps the owner username `Nova` using Netlify Blobs and requires a first-login password change.

## Required Netlify environment variable
Set `NOVA_OWNER_INITIAL_PASSWORD` in Netlify Site configuration → Environment variables. Use the initial password agreed with the owner, then redeploy. Do not place the password in GitHub, source files, commits, or chat logs. The first successful login forces a change to a new password of at least 12 characters.

## Important integration note
This adds an isolated owner-authentication flow. It does not yet replace the existing VK-gated `/manager.html` moderation endpoints or grant RBAC over VK/Telegram bot controls. Those routes must be migrated to validate this owner session and role grants before the password login can administer production bots. The initial implementation should be reviewed and tested in a Netlify deploy preview before public deployment.

## Limits
The included in-memory login throttle is best-effort and per function instance. Configure edge/WAF rate limiting at Cloudflare or another provider for distributed abuse and volumetric DDoS protection.
