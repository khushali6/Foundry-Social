# Privacy and data retention

This text matches what Settings → Your data shows. It describes how Ovelle handles data. It is not a legal policy; have it reviewed before a public launch.

- **Isolation.** Each signed-in user has a separate space: their own database and media folder. Nothing is shared between accounts.
- **What is stored.** Brands, projects, scripts, research, uploaded and produced media, run logs and spend estimates.
- **Keys.** Saved API keys are encrypted at rest and never shown again after saving. An export holds them only in encrypted form, without the master key.
- **Where data goes.** Text and media are sent only to the AI and media providers you choose, under those providers' terms.
- **Retention.** Data is kept until you delete it. Event logs can be trimmed under Settings → Storage. Backups are kept until removed.
- **Export.** Settings → Your data → Download export gives a .tar.gz with a verified database copy and all media (`GET /api/data/export`).
- **Deletion.** Settings → Your data → Delete my data (multi-user mode) removes the database, media and backups at once, after a typed confirmation (`DELETE /api/account`). Your sign-in account itself is managed by Clerk. Running Ovelle on your own computer (single-user), there is no account: everything lives in Ovelle's data folder, and stopping Ovelle and deleting that folder removes it all.
- **Diagnostics.** The support file (`GET /api/diagnostics`) leaves out key values, content and email addresses.

## Before launch (needs people, not code)

- Have a lawyer turn this into a privacy policy and terms, covering your country and your users' (for example GDPR in the EU/UK).
- List the sub-processors your users' data goes to: Clerk (sign-in), your host, and each AI or media provider a user connects.
- Keep Clerk's account linking on, so one person signing in with Google and GitHub gets one space, not two.

## Higgsfield on a hosted Ovelle
When a user connects Higgsfield on a hosted deployment, their video prompts and reference images are sent from the hosted server to Higgsfield under **their own** Higgsfield account. Ovelle stores their Higgsfield sign-in (encrypted) in their own per-user data and removes it, after asking Higgsfield to revoke it, when they disconnect or delete their data. Local installs using the Higgsfield connector send the same content from the user's computer.
