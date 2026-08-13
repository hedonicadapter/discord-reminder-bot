# discord-reminder-bot

React to a message with ⏰ and the bot DMs you back later to remind you about it.

## How it works

1. React to any message with ⏰ (configurable).
2. Bot sends you a DM asking when to remind you (e.g. "in 2 hours", "tomorrow at 9am").
3. Reply in that DM. Once a valid future time is parsed, the bot confirms and schedules the reminder.
4. At the scheduled time, the bot DMs you the original message's content, author, and a jump link back to it.

Reminders are in-memory only — they're lost if the bot restarts.

## Setup

1. Create a Discord application + bot at https://discord.com/developers/applications.
2. Under **Bot**, enable the **Message Content Intent**.
3. Invite the bot to your server with the `bot` scope and these permissions: Read Messages/View Channels, Read Message History, Add Reactions (optional), and Send Messages.
4. Copy `.env.example` to `.env` and fill in `DISCORD_TOKEN`.
5. Optionally set `REMINDER_CHANNEL_IDS` (comma-separated) to restrict which channels reminders can be created from, and `REMINDER_EMOJI` to change the trigger emoji.

```bash
npm install
npm start
```

## Notes

- The bot must share a server with you for DMs to work, and you must allow DMs from server members.
- If reacting fails to DM you (DMs closed), it's logged to the console and the reminder is silently dropped.

## Deploy to Azure App Service

App Service scales requests to zero when idle by default, which would drop the
bot's websocket connection to Discord — the bot listens on `PORT` with a
throwaway HTTP server (see `src/index.js`) just so App Service's health check
gets a response and doesn't restart the container, but you still need to turn
on **Always On** below or it sleeps anyway.

```bash
az login

RG=discord-reminder-bot-rg
PLAN=discord-reminder-bot-plan
APP=discord-reminder-bot-$RANDOM   # must be globally unique

az group create --name $RG --location westeurope
az appservice plan create --name $PLAN --resource-group $RG --sku B1 --is-linux
az webapp create --name $APP --resource-group $RG --plan $PLAN --runtime "NODE:20-lts"

# Always On requires at least the B1 tier — Free/Shared tiers can't set it.
az webapp config set --name $APP --resource-group $RG --always-on true

az webapp config appsettings set --name $APP --resource-group $RG --settings \
  DISCORD_TOKEN="your-bot-token-here" \
  REMINDER_CHANNEL_IDS="" \
  REMINDER_EMOJI="⏰" \
  SCM_DO_BUILD_DURING_DEPLOYMENT=true

# Deploy the code (run from the repo root):
zip -r ../app.zip . -x '.git/*' -x 'node_modules/*'
az webapp deploy --name $APP --resource-group $RG --src-path ../app.zip --type zip
```

To redeploy after code changes, just re-run the `zip` + `az webapp deploy` commands.

Alternative: `az webapp up --name $APP --resource-group $RG --runtime "NODE:20-lts"`
run from the repo root does the create + deploy in one step, if you don't need
the fine-grained control above.

To use the `Dockerfile` instead of the native Node runtime (e.g. to deploy via
a container registry), create the app with
`--is-linux` and a container config (`az webapp create ... --deployment-container-image-name ...`)
pointing at an image built from this repo's `Dockerfile`, pushed to a registry
such as Azure Container Registry.
