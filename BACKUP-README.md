# facecial_challenge — backup info

> Backed up on **2026-12-13** from a Mac that was being reset. This file was added by the backup; it is not part of the original project.

## Where it came from

| | |
|---|---|
| Original location | `/Volumes/Code/Facial_scanning/facecial_challenge` |
| What it was | your git repo `17g01acs028/facecial_challenge` — local commits and uncommitted changes were saved on a `backup/2026-12-13/…` branch. `main` and your other branches were not touched. |
| Backed up to | [17g01acs028/facecial_challenge](https://github.com/17g01acs028/facecial_challenge) → branch [`backup/2026-12-13/facecial_challenge`](https://github.com/17g01acs028/facecial_challenge/tree/backup/2026-12-13/facecial_challenge) |
| Original remote | `17g01acs028/facecial_challenge` (local branch `main`) |

## About the project

_No description found in the project (no README/package description)._

- **Stack:** Node.js, Vite
- **Main languages (files):** TypeScript (12), HTML (8), CSS (4), JavaScript (2), XML (1)
- **Files in backup:** 38

Scripts (from package.json):

```
dev: vite
build: tsc && vite build
preview: vite preview
```

Top-level layout:

```
.gitignore
camera.html
index.html
package-lock.json
package.json
pnpm-lock.yaml
public/
response.html
selection.html
src/
tsconfig.json
```

## How to restore

```bash
cd "/Volumes/Code/Facial_scanning/facecial_challenge"   # or a fresh clone of 17g01acs028/facecial_challenge
git fetch origin backup/2026-12-13/facecial_challenge
git checkout -b restore origin/backup/2026-12-13/facecial_challenge
```

Then:

- Reinstall dependencies (`npm install`, `flutter pub get`, `pip install -r requirements.txt`, …). `node_modules`, `vendor`, virtualenvs, build output, logs and IDE folders were **not** backed up.
- Copy back any `.env` / key / credential files from the secrets vault (below).

## Secrets removed from this backup

None found.
