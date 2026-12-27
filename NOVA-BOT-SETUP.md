# NOVA BOT — VK edition

NOVA BOT supports VK community messages and group conversations through VK Callback API.

## Netlify environment variables

Set these in Netlify → Project configuration → Environment variables:

- `VK_GROUP_TOKEN` — community access token with message permissions.
- `VK_GROUP_ID` — numeric community ID, without minus sign.
- `VK_CALLBACK_SECRET` — secret string configured in VK Callback API.
- `VK_CONFIRMATION_CODE` — confirmation string shown by VK.
- `NOVA_OWNER_IDS` — comma-separated VK user IDs allowed to use owner commands.

Never commit real tokens or secrets to GitHub.

## Callback setup

Callback URL:
`https://YOUR-SITE.netlify.app/.netlify/functions/vk-callback`

In VK community management → API → Callback API:
1. Add server with the callback URL above.
2. Select API version 5.199 (or a version supported by the community settings).
3. Subscribe to `message_new`.
4. Copy the secret key into `VK_CALLBACK_SECRET`.
5. Copy the confirmation code into `VK_CONFIRMATION_CODE`.
6. Set the community ID and access token in Netlify.
7. Redeploy after adding environment variables.

VK sends a confirmation event first. The function returns the configured confirmation code, then acknowledges incoming events with `ok`.

## Commands

- `меню`, `старт` — main keyboard
- `помощь`, `команды` — command list
- `стата`, `статистика` — activity overview
- `профиль` — personal profile
- `баланс` — NOVA Coins
- `топ` — XP leaderboard
- `игры` — game center
- `кубик` — dice mini-game
- `варн ID причина` — owner-only warning

## Important MVP notes

- Statistics begin accumulating after the bot is connected; historical VK message history is not imported.
- Current profile storage uses Netlify Blobs.
- VK community bots can only moderate users/actions where VK API permissions and community capabilities allow it. This MVP does not pretend to provide a chat mute or ban where VK does not expose a supported method.
- Role management, ticketing, anti-raid, and expanded games are planned modules, not yet implemented.
