# Privacy and data retention

This text matches what Settings → Your data shows. It describes how Foundry handles data. It is not a legal policy; have it reviewed before a public launch.

- **Isolation.** Each signed-in user has a separate space: their own database and media folder. Nothing is shared between accounts.
- **What is stored.** Brands, projects, scripts, research, uploaded and produced media, run logs and spend estimates.
- **Keys.** Saved API keys are encrypted at rest and never shown again after saving. An export holds them only in encrypted form, without the master key.
- **Where data goes.** Text and media are sent only to the AI and media providers you choose, under those providers' terms.
- **Retention.** Data is kept until you delete it. Event logs can be trimmed under Settings → Storage. Backups are kept until removed.
- **Export.** Settings → Your data → Download export gives a .tar.gz with a verified database copy and all media (`GET /api/data/export`).
- **Deletion.** Settings → Your data → Delete my data (multi-user mode) removes the database, media and backups at once, after a typed confirmation (`DELETE /api/account`). Your sign-in account itself is managed by Clerk. Running Foundry on your own computer (single-user), there is no account: everything lives in Foundry's data folder, and stopping Foundry and deleting that folder removes it all.
- **Diagnostics.** The support file (`GET /api/diagnostics`) leaves out key values, content and email addresses.

## Before launch (needs people, not code)

- Have a lawyer turn this into a privacy policy and terms, covering your country and your users' (for example GDPR in the EU/UK).
- List the sub-processors your users' data goes to: Clerk (sign-in), your host, and each AI or media provider a user connects.
- Keep Clerk's account linking on, so one person signing in with Google and GitHub gets one space, not two.
