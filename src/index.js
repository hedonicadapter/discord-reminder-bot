require('dotenv').config();
const http = require('http');
const { Client, GatewayIntentBits, Partials } = require('discord.js');
const chrono = require('chrono-node');

// App Service pings this port and restarts the container if nothing answers.
const PORT = process.env.PORT || 3000;
http.createServer((_req, res) => res.end('ok')).listen(PORT);

const TOKEN = process.env.DISCORD_TOKEN;
const EMOJI = process.env.REMINDER_EMOJI || '⏰';
const CHANNEL_IDS = (process.env.REMINDER_CHANNEL_IDS || '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

if (!TOKEN) {
  console.error('Missing DISCORD_TOKEN in environment.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
});

// userId -> queue of pending targets awaiting a "when" reply, FIFO
const pending = new Map();

function truncate(text, max = 300) {
  if (!text) return '(no text content)';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// setTimeout caps at ~24.8 days; chain timers for longer delays.
const MAX_DELAY = 2 ** 31 - 1;
function scheduleAt(delayMs, callback) {
  if (delayMs > MAX_DELAY) {
    setTimeout(() => scheduleAt(delayMs - MAX_DELAY, callback), MAX_DELAY);
  } else {
    setTimeout(callback, Math.max(delayMs, 0));
  }
}

async function sendReminder(userId, target) {
  try {
    const user = await client.users.fetch(userId);
    await user.send(
      `⏰ Reminder about a message from **${target.authorTag}**:\n> ${truncate(target.content, 500)}\n\n${target.jumpUrl}`
    );
  } catch (err) {
    console.error(`Failed to DM reminder to ${userId}:`, err);
  }
}

client.on('messageReactionAdd', async (reaction, user) => {
  if (user.bot) return;
  if (reaction.emoji.name !== EMOJI) return;

  if (reaction.partial) {
    try {
      await reaction.fetch();
    } catch (err) {
      console.error('Failed to fetch reaction:', err);
      return;
    }
  }

  const message = reaction.message;
  if (CHANNEL_IDS.length && !CHANNEL_IDS.includes(message.channelId)) return;

  const fullMessage = message.partial ? await message.fetch().catch(() => null) : message;
  if (!fullMessage) return;

  const target = {
    authorTag: fullMessage.author?.tag || 'unknown',
    content: fullMessage.content,
    jumpUrl: fullMessage.url,
  };

  const queue = pending.get(user.id) || [];
  queue.push(target);
  pending.set(user.id, queue);

  try {
    await user.send(
      `You reacted to a message from **${target.authorTag}**:\n> ${truncate(target.content)}\n\nWhen should I remind you? Reply here with something like "in 2 hours", "tomorrow at 9am", or "in 30 minutes".`
    );
  } catch (err) {
    console.error(`Failed to DM ${user.id}, dropping pending reminder:`, err);
    queue.pop();
    if (!queue.length) pending.delete(user.id);
  }
});

client.on('messageCreate', async (message) => {
  if (message.author.bot) return;
  if (message.guild) return; // only handle DM replies

  const queue = pending.get(message.author.id);
  if (!queue || !queue.length) return;

  const parsedDate = chrono.parseDate(message.content, new Date(), { forwardDate: true });
  if (!parsedDate || parsedDate.getTime() <= Date.now()) {
    await message.reply(
      'I couldn\'t figure out a future time from that. Try something like "in 2 hours" or "tomorrow at 9am".'
    );
    return;
  }

  const target = queue.shift();
  if (!queue.length) pending.delete(message.author.id);

  scheduleAt(parsedDate.getTime() - Date.now(), () => sendReminder(message.author.id, target));

  await message.reply(`Got it — I'll remind you about that message on ${parsedDate.toLocaleString()}.`);
});

client.once('ready', () => {
  console.log(`Logged in as ${client.user.tag}`);
});

client.login(TOKEN);
