# Security

**Found a problem?** Report it privately with [Report a vulnerability](https://github.com/tmnrtn/dinnertime/security/advisories/new),
not in an issue. You'll get an answer within a week or so: this is one person's project. Fixes go into the latest release only.

## What it does, and doesn't, protect against

- Everything but signing in needs an account, and accounts are made by invitation. The first needs a code from the server's log.
- Passwords are hashed with scrypt. Sessions, links and dashboard keys are stored only as hashes. Ten wrong passwords for a name, and it
  has to wait a quarter of an hour.
- People see their own meals and those shared with them. Whoever a meal is shared with can change all of it, and sees the names in it.
  Everybody with an account can see the names of the others.
- API keys and tokens go in and never come out. They're in the database, unencrypted, and so are in its nightly copies: look after `data`.
- The buttons on a notification work without signing in, for three hours, for whoever has the notification. Anyone who knows an ntfy topic
  on a public server can read what's sent to it, so choose a name that can't be guessed.
- Use HTTPS for anything but `localhost` (README → Putting it online). Without it, passwords cross your network as they are.
