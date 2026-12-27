# NOVA BOT — VK edition

NOVA BOT is a VK community bot for community messages and group conversations. It uses VK Callback API, Netlify Functions and Netlify Blobs.

## Netlify environment variables

Add these in Netlify → Project configuration → Environment variables:

- `VK_GROUP_TOKEN` — community access token with permission to send messages.
- `VK_GROUP_ID` — numeric community ID (without minus sign).
- `VK_CALLBACK_SECRET` — Callback API secret key.
- `VK_CONFIRMATION_CODE` — confirmation string shown in VK Callback API.
- `NOVA_OWNER_IDS` — comma-separated numeric VK user IDs of bot owners.

Never commit access tokens, secret keys or confirmation values to GitHub.

## Callback API

Callback URL:
`https://YOUR-NETLIFY-DOMAIN/.netlify/functions/vk-callback`

In VK community management → API → Callback API:
1. Add a server with the callback URL.
2. Choose API version 5.199 (or the version available in VK settings).
3. Subscribe to `message_new`.
4. Copy the secret key to `VK_CALLBACK_SECRET`.
5. Copy the confirmation code to `VK_CONFIRMATION_CODE`.
6. Set `VK_GROUP_ID`, `VK_GROUP_TOKEN` and `NOVA_OWNER_IDS` in Netlify.
7. Redeploy after setting environment variables.
8. Confirm the server in VK.

The function handles both community private messages and conversation messages received as `message_new` events. VK community settings must allow messages, and the bot must be added to the conversation.

## Commands currently implemented

- `меню`, `старт` — main keyboard
- `помощь`, `команды` — command list
- `стата`, `статистика` — tracked bot profiles and messages
- `профиль` — profile, role, XP, warnings and coins
- `баланс` — NOVA Coins
- `ежедневно` — daily 100-coin reward
- `перевод ID сумма` — transfer coins
- `топ` — XP leaderboard
- `игры` — game menu
- `кубик` — dice reward
- `число`, then `угадай 3` — number guessing game
- `варн ID причина` — warning for a user in bot database (staff role)
- `снятьварн ID` — remove a warning (staff role)
- `роль ID название роли` — set role (owner only)
- `монеты ID сумма` — set balance (owner only)

## Role hierarchy

Владелец, Создатель, Заместитель, Главный администратор, Администратор, Модератор, Помощник, Пользователь.

Set the owner's VK numeric ID in `NOVA_OWNER_IDS`. Owner-only role and balance controls will not work until configured.

## MVP limitations

- Statistics begin after the bot is connected; historical VK messages are not imported.
- Profiles and bot-side moderation records are stored in Netlify Blobs.
- Warning records do not themselves mute or ban VK accounts. Actual VK moderation actions need their own supported VK API methods and permission checks and are not represented as implemented here.
- The current MVP does not yet include a full staff web console, ticket workflows, anti-raid automation, custom per-command permission editor or full AI chat.
- Netlify Functions are request-based. For very high message volume, move the bot worker to a persistent server/queue.
