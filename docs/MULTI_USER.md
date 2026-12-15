# Running Foundry for several people

By default Foundry is a single-owner app that only listens on your own computer. Multi-user mode puts a sign-in in front of it and gives **every user a private workspace**: their own database, files, API keys, budgets, approvals, kill switch and AI team. Nothing is shared between users.

Sign-in and sign-up are handled by **[Clerk](https://clerk.com)** (free plan). Foundry never stores passwords. Clerk provides the sign-in and sign-up screens, Google/GitHub/email options, password reset, email verification, bot protection and a dashboard to see or remove users.

## 1. Set up Clerk (about 5 minutes)

1. Create a free account at clerk.com and click **Create application**.
2. Pick the sign-in options you want (for example Email, Google, GitHub). Clerk's shared Google/GitHub credentials work in development with no extra setup.
3. Open **API keys** and copy:
   - the **Publishable key** (`pk_test_...` or `pk_live_...`)
   - the **Secret key** (`sk_test_...` or `sk_live_...`). Keep this one private.
4. For production, add your domain in Clerk (**Domains**) and switch to the production instance. Clerk shows the DNS records to add.
5. Optional: to restrict who may join, use **Restrictions → Allowlist** in the Clerk dashboard.

## 2. Environment

```
FOUNDRY_MULTI_USER=1
FOUNDRY_PUBLIC_URL=https://foundry.example.com
FOUNDRY_HOST=0.0.0.0
FOUNDRY_MASTER_KEY=<long random string; encrypts saved keys>
CLERK_PUBLISHABLE_KEY=pk_live_...
CLERK_SECRET_KEY=sk_live_...
# optional: verify sign-ins without calling Clerk on startup (Clerk dashboard → API keys → JWT public key)
CLERK_JWT_KEY="-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----"
```

Then `npm run build && npm start` and serve it over HTTPS. `FOUNDRY_PUBLIC_URL` must be exactly the address people open, because sign-in tokens are only accepted for that origin.

## How it works

- `/login` shows Clerk's sign-in box. After sign-in, Clerk sets a short-lived `__session` cookie and its script in the page keeps it fresh.
- Every page and API request checks that token's signature, expiry and origin. The Clerk user id picks the workspace in `data/users/<id>/`.
- Writes from other websites are refused (Origin check).
- Users only use the keys they add themselves. The server's own `.env` keys are never given to them.
- Users cannot point a model provider at the server's private network, and cannot download Ollama models onto the server.

## Limits

- One server process. Each user has their own SQLite file. Comfortable for around 1,000 weekly users on an 8-core server; it does not spread across several servers.
- Workspaces open on sign-in and close when idle; queued jobs and research watches wake them automatically. Social metric refresh for a closed workspace happens the next time its user signs in.
- Removing a user in Clerk stops them signing in; their data stays in `data/users/<id>` until you delete it.
- See [DEPLOY.md](DEPLOY.md) for the production setup, backups and monitoring.
