# Running Foundry for several people

By default Foundry is a single-owner app that only listens on your own computer. Multi-user mode adds sign-in and gives **every user a private workspace**: their own database, files, API keys, budgets, approvals, kill switch and AI team. Nothing is shared between users.

Sign-in is free: Google and GitHub OAuth (called directly, no paid service), plus email + password.

## 1. Create the free OAuth apps (about 5 minutes each)

Use your public address, for example `https://foundry.example.com`.

**Google**: Google Cloud Console → APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
- Authorised redirect URI: `https://foundry.example.com/auth/google/callback`
- On the OAuth consent screen, add the scopes `openid`, `email`, `profile`. Publish the app (or add test users).

**GitHub**: Settings → Developer settings → OAuth Apps → New OAuth App.
- Homepage URL: `https://foundry.example.com`
- Authorization callback URL: `https://foundry.example.com/auth/github/callback`

You only need one of the two. Without either, email + password still works.

## 2. Environment

```
FOUNDRY_MULTI_USER=1
FOUNDRY_PUBLIC_URL=https://foundry.example.com
FOUNDRY_HOST=0.0.0.0
FOUNDRY_MASTER_KEY=<long random string; encrypts saved keys>
GOOGLE_CLIENT_ID=...        GOOGLE_CLIENT_SECRET=...
GITHUB_CLIENT_ID=...        GITHUB_CLIENT_SECRET=...
# optional
FOUNDRY_ALLOWED_EMAILS=alice@x.com,@mycompany.com   # invite list; empty = anyone can sign up
FOUNDRY_PASSWORD_SIGNUP=0                            # turn off email + password accounts
```

Then `npm run build && npm start`. Serve it over HTTPS (Caddy, nginx, or a host that terminates TLS). Session cookies are `Secure` when the public URL is https.

## What it protects

- Every page and API call needs a session. Sessions are random 32-byte tokens, stored hashed, valid for 30 days, ended on sign out.
- Writes from another website are refused (Origin check); cookies are `HttpOnly; SameSite=Lax`.
- OAuth uses a one-time `state` cookie. Only verified Google/GitHub emails are accepted.
- Passwords are hashed with scrypt; at least 10 characters; 20 sign-in attempts per IP per 15 minutes.
- Signing in with Google/GitHub to an email that already has a password removes that password, so nobody can pre-register someone else's email.
- Users only use the keys they add themselves. The server's own `.env` keys are never given to them.
- Users cannot point a model provider at the server's private network, and cannot download Ollama models onto the server.

## Limits (be aware before inviting many people)

- One server process with one SQLite file per user. Fine for tens of users on one machine with a persistent disk; it does not scale across several servers. Hosts that wipe the disk (Vercel, most free serverless tiers) will lose data.
- Every user's workspace stays loaded so scheduled publishing keeps running; memory grows with the number of users.
- No password reset by email and no email verification for password accounts yet. Prefer Google/GitHub, or set `FOUNDRY_PASSWORD_SIGNUP=0`.
- No admin screen: remove a user by deleting their row in `data/auth.db` and their `data/users/<id>` folder.
- Back up the whole data directory.
