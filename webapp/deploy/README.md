# Deployment (parked)

> **Not in use.** RoadVision BD currently runs only on your own computer; see [../docs/SETUP.md](../docs/SETUP.md). The files in this folder are kept ready for when you decide to put the app online. Nothing here runs or deploys on its own.

The planned setup: the **API** runs in Docker on a VPS (2 GB+ RAM) behind **Caddy** for automatic HTTPS, at a free **sslip.io** address. The **website** runs on **Vercel** (free Hobby plan). Supabase and Cloudinary stay the same as in local development.

| File | Purpose |
|---|---|
| [Dockerfile](Dockerfile) | Builds the API image (CPU-only PyTorch, runs as a non-root user). Build from the repository root. |
| [dockerignore](dockerignore) | Copy to the repository root as `.dockerignore` before building. |
| [docker-compose.yml](docker-compose.yml) | Runs the API and Caddy on the VPS. |
| [Caddyfile](Caddyfile) | HTTPS and reverse proxy for the API's address. |
| [.env.example](.env.example) | Template for `~/roadvision/.env` on the VPS (`API_IMAGE`, `API_DOMAIN`). |
| [github-workflow-deploy-api.yml](github-workflow-deploy-api.yml) | GitHub Actions workflow: build image → `ghcr.io` → SSH to the VPS → `docker compose up`. |

Hugging Face Spaces was the original plan, but Docker Spaces now need a paid plan, so a VPS is used instead.

---

## 1. Enable deployment

From the repository root:

```bash
cp webapp/deploy/dockerignore .dockerignore
mkdir -p .github/workflows
cp webapp/deploy/github-workflow-deploy-api.yml .github/workflows/deploy-api.yml
```

Remove the `# PARKED` comment lines at the top of the copied files, commit them, then follow sections 2–4. Test the image locally first if you have Docker:

```bash
docker build -f webapp/deploy/Dockerfile -t roadvision-api .
docker run --rm -p 7860:7860 roadvision-api
```

**Extra keys for deployment** (in addition to the local ones in [../docs/SETUP.md](../docs/SETUP.md#where-every-key-goes)):

| Name | Where | Value |
|---|---|---|
| `VPS_HOST` | GitHub Actions secret | VPS IP address |
| `VPS_USER` | GitHub Actions secret | `deploy` |
| `VPS_SSH_KEY` | GitHub Actions secret | private deploy key (2.6) |
| `VPS_PORT` | GitHub Actions variable (only if not 22) | SSH port |
| `API_IMAGE`, `API_DOMAIN` | `~/roadvision/.env` on the VPS | see 2.7 |
| all keys from `webapp/server/.env` | `~/roadvision/api.env` on the VPS | same values as local, with `WEB_ORIGIN` set to the Vercel address |
| `NEXT_PUBLIC_*` keys from `webapp/web/.env.local` | Vercel environment variables | same values as local, with `NEXT_PUBLIC_API_URL` set to the API's https address |

On Vercel, set **Root Directory** to **`webapp/web`** (not `web`).

---

## 2. VPS: the processing API

This section assumes **Ubuntu 22.04 / 24.04 or Debian 12** with a public IPv4 address, and that you can log in as `root` (or a user with `sudo`). Commands marked **(VPS)** run on the VPS; commands marked **(your computer)** run locally.

### 2.1 Check the VPS

**(your computer)**

```bash
ssh root@<VPS-IP>
```

**(VPS)**

```bash
cat /etc/os-release | head -2     # OS name and version
nproc                             # number of CPU cores
free -h                           # RAM (want 2 GB or more)
df -h /                           # free disk (want 10 GB or more; the image is ~2–3 GB)
curl -4 -s ifconfig.me; echo      # public IPv4 address
```

Note the IP address. The rest of this guide calls it `<VPS-IP>`, for example `203.0.113.10`.

If the VPS already runs another website on ports 80/443 (nginx, Apache, another Caddy), stop here and read the note in [section 5](#5-troubleshooting) first.

### 2.2 Create a deploy user and install Docker

GitHub Actions logs in as a separate `deploy` user, so it never needs your root login.

**(VPS, as root)**

```bash
apt update && apt upgrade -y

# Docker Engine + Compose plugin (official install script)
curl -fsSL https://get.docker.com | sh

# User for deployments, allowed to run docker
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy

# Check
docker --version
docker compose version
```

Being in the `docker` group gives `deploy` full control of Docker, which is effectively root access. That's normal for this kind of setup; just protect its SSH key like a root password.

### 2.3 Open the firewall

The API needs ports **80** (for getting the HTTPS certificate) and **443** (HTTPS). Keep **22** (SSH) open.

1. **In your VPS provider's control panel:** if it has a firewall or "security group", allow inbound TCP 22, 80 and 443 (and UDP 443 for HTTP/3, optional).
2. **On the VPS (if you use `ufw`):** allow SSH *before* enabling the firewall, or you lock yourself out.

**(VPS, as root)**

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443
ufw enable
ufw status
```

The API container itself isn't published to the internet. Only Caddy listens on 80/443 and forwards requests to it.

### 2.4 Add swap memory (recommended)

Swap gives PyTorch room for short memory spikes, so the API isn't killed when RAM runs out. Skip this if `free -h` already shows swap.

**(VPS, as root)**

```bash
fallocate -l 2G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
free -h
```

### 2.5 Choose the API's web address

Without a domain, use **sslip.io**: a free service where the name contains the IP, so it needs no DNS setup. Replace the dots in your IP with dashes:

| VPS IP | API address |
|---|---|
| `203.0.113.10` | `api.203-0-113-10.sslip.io` |

Check it points at your VPS:

**(your computer)**

```bash
nslookup api.203-0-113-10.sslip.io
```

It should answer with your VPS IP. Caddy gets a free Let's Encrypt HTTPS certificate for this name automatically.

If you buy a domain later, add a DNS **A record** `api.yourdomain.com → <VPS-IP>`, change `API_DOMAIN` (2.7), and update the address in Vercel (3) and `WEB_ORIGIN` (4).

### 2.6 Create the SSH key for GitHub Actions

**(your computer)**, in a folder outside the repository, for example your home folder:

```bash
ssh-keygen -t ed25519 -C "github-actions-roadvision" -f roadvision_deploy -N ""
```

This creates two files:
- `roadvision_deploy`: the **private** key. It goes into GitHub secrets and nowhere else.
- `roadvision_deploy.pub`: the **public** key. It goes on the VPS.

Show the public key and copy the whole line:

```bash
cat roadvision_deploy.pub
```

**(VPS, as root)**: install it for the `deploy` user. Paste your line between the quotes:

```bash
mkdir -p /home/deploy/.ssh
echo 'ssh-ed25519 AAAA...your-key... github-actions-roadvision' >> /home/deploy/.ssh/authorized_keys
chown -R deploy:deploy /home/deploy/.ssh
chmod 700 /home/deploy/.ssh
chmod 600 /home/deploy/.ssh/authorized_keys
```

**(your computer)**: test the key. It should print an empty container list without asking for a password:

```bash
ssh -i roadvision_deploy deploy@<VPS-IP> docker ps
```

### 2.7 Create the project folder and settings on the VPS

**(VPS)**, logged in as `deploy` (from root: `su - deploy`):

```bash
mkdir -p ~/roadvision
cd ~/roadvision
nano .env
```

Paste, with your own values (template: [.env.example](.env.example)):

```
API_IMAGE=ghcr.io/<your-github-username-in-lowercase>/roadvision-api:latest
API_DOMAIN=api.203-0-113-10.sslip.io
```

For this repository the GitHub username is the part after `github.com/` in the repo URL, written in lowercase (for example `fatin007`).

Save with `Ctrl+O`, `Enter`, then exit with `Ctrl+X`. Next, the API's own settings (template: [../server/.env.example](../server/.env.example)):

```bash
nano api.env
```

For Sprint 0 only one line is needed. Put your Vercel address here once you have it ([section 4](#4-connect-the-website-and-the-api)):

```
WEB_ORIGIN=http://localhost:3000
```

Then protect both files:

```bash
chmod 600 .env api.env
```

The deploy workflow copies `docker-compose.yml` and `Caddyfile` into this folder on every deploy. `.env` and `api.env` stay only on the VPS and are never overwritten.

### 2.8 Give GitHub permission to deploy

On GitHub, open the repository → **Settings → Secrets and variables → Actions**.

**Secrets** tab → **New repository secret**, three times:

| Name | Value |
|---|---|
| `VPS_HOST` | `<VPS-IP>`, for example `203.0.113.10` |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | the full contents of the **private** key file `roadvision_deploy`, including the `-----BEGIN OPENSSH PRIVATE KEY-----` and `-----END OPENSSH PRIVATE KEY-----` lines |

To print the private key: `cat roadvision_deploy` (macOS/Linux/Git Bash) or `Get-Content roadvision_deploy` (PowerShell).

If SSH on your VPS uses a port other than 22, also add a **variable** (Variables tab) `VPS_PORT` with that port number.

After saving the secret, keep the private key file somewhere safe (or delete it; you can always make a new key).

### 2.9 First deploy

Once enabled (section 1), the workflow `.github/workflows/deploy-api.yml` runs whenever a push to `main` changes `webapp/server/`, `processing/`, `detection/`, `models/` or `webapp/deploy/`.

1. Merge your branch into `main`.
2. On GitHub, open **Actions → Deploy API to VPS** and watch it:
   - **build**: builds the Docker image. The first time takes about 5–10 minutes (PyTorch is large). Later builds reuse a cache and are much faster.
   - **deploy**: copies the compose files, pulls the image on the VPS and restarts it.
3. Open `https://api.203-0-113-10.sslip.io/health` (your address). You should see `"model": "ready"`. The very first request may take a few seconds while Caddy gets the HTTPS certificate.

To redeploy without changing code: **Actions → Deploy API to VPS → Run workflow**. This button only appears once the workflow file is on `main`.

### 2.10 Everyday VPS commands

**(VPS, as `deploy`, in `~/roadvision`)**

| Task | Command |
|---|---|
| See what's running | `docker compose ps` |
| Follow API logs | `docker compose logs -f api` |
| HTTPS certificate logs | `docker compose logs caddy` |
| Restart the API | `docker compose restart api` |
| Apply changes to `api.env` or `.env` | `docker compose up -d --force-recreate` |
| Memory and CPU use | `docker stats --no-stream` |
| Free disk space from old images | `docker image prune -f` |

**Roll back** to an earlier version: on GitHub, open **Actions → Deploy API to VPS**, pick the last good run, and click **Re-run all jobs**. That rebuilds and redeploys that commit.

### 2.11 Basic VPS hardening (recommended)

Once key-based login works for your own user, turn off password logins:

**(VPS, as root)**

```bash
# Check your own key login works in a SECOND terminal before doing this.
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
systemctl restart ssh || systemctl restart sshd

# Automatic security updates
apt install -y unattended-upgrades
dpkg-reconfigure -plow unattended-upgrades
```

---

## 3. Vercel: the website

1. Go to https://vercel.com/signup and choose **Continue with GitHub**. Pick the **Hobby** (free) plan.
2. Allow Vercel access to the `RoadVision_BD` repository when asked. You can grant access to only this repository.
3. On the dashboard click **Add New… → Project**, and **Import** `RoadVision_BD`.
4. On the configuration screen:
   - **Framework Preset:** Next.js (detected automatically)
   - **Root Directory:** click **Edit** and choose **`webapp/web`**. *This is the most important setting.* Without it, Vercel looks for the website in the wrong folder and the build fails.
   - Leave the build and output settings at their defaults.
   - Open **Environment Variables** and add:

     | Name | Value |
     |---|---|
     | `NEXT_PUBLIC_API_URL` | `https://api.203-0-113-10.sslip.io` (your API address, no slash at the end) |

5. Click **Deploy**. After about a minute you get a URL like `https://roadvision-bd.vercel.app`. You can change the subdomain under **Settings → Domains**.

From now on:
- every push to `main` updates the live site,
- every pull request gets its own preview URL.

`NEXT_PUBLIC_...` values are built into the site at build time. **After changing one, redeploy**: open **Deployments**, click **⋯** on the latest deployment, then **Redeploy**.

---

## 4. Connect the website and the API

The API only accepts browser requests from addresses listed in `WEB_ORIGIN` (this is called CORS). Add your Vercel address to it:

**(VPS, as `deploy`)**

```bash
cd ~/roadvision
nano api.env
```

Set:

```
WEB_ORIGIN=https://roadvision-bd.vercel.app,http://localhost:3000
```

Apply it:

```bash
docker compose up -d --force-recreate api
```

Rules for `WEB_ORIGIN`:
- separate several addresses with commas, without spaces,
- include `https://` and leave out the slash at the end,
- Vercel *preview* URLs change for every pull request. Add one temporarily when you need to test a preview against the live API.

---

## 5. Troubleshooting

| Problem | Likely cause and fix |
|---|---|
| Deploy fails at **Copy compose files** or **Pull the new image** with `ssh: handshake failed` / `unable to authenticate` | `VPS_SSH_KEY` is incomplete (it must include the BEGIN/END lines), the public key isn't in `/home/deploy/.ssh/authorized_keys`, or the permissions in 5.6 weren't set. Test with `ssh -i roadvision_deploy deploy@<VPS-IP>`. |
| Deploy fails with `dial tcp ... i/o timeout` | Port 22 (or `VPS_PORT`) is blocked by the provider firewall, or `VPS_HOST` is wrong. |
| Deploy fails with `set API_IMAGE in .env` or `set API_DOMAIN in .env` | `~/roadvision/.env` is missing or misspelled on the VPS (2.7). |
| Deploy fails with `api.env: no such file` | Create `~/roadvision/api.env` (2.7). |
| Deploy fails with `denied` / `unauthorized` when pulling | `API_IMAGE` doesn't match the image the workflow built. It must be `ghcr.io/<owner-in-lowercase>/roadvision-api:latest`. |
| Deploy fails with `permission denied ... docker.sock` | `deploy` isn't in the `docker` group. Run `usermod -aG docker deploy` as root, then retry. |
| `https://api...sslip.io` gives a certificate error or doesn't load | Ports 80/443 are blocked (2.3), or Caddy couldn't get a certificate yet. Check `docker compose logs caddy`. If it mentions a Let's Encrypt **rate limit**, wait an hour and run `docker compose restart caddy`. |
| Another website already uses ports 80/443 on the VPS | Caddy can't start next to it. Either remove the `caddy` service from `docker-compose.yml` and add a reverse proxy rule for `API_DOMAIN` → `127.0.0.1:7860` to your existing server (also publish the API with `ports: ["127.0.0.1:7860:7860"]`), or ask for help adapting the setup. |
| API container keeps restarting | `docker compose logs api` shows the Python error. A missing `models/best.pt` or an import error appears there. Check the same thing locally with `uvicorn` ([local setup guide](../docs/SETUP.md)). |
| `docker compose logs api` shows `Killed`, or the container restarts while processing | Out of memory. Add swap (2.4) and check `docker stats`. |
| Badge says "unreachable" with no CORS error | `NEXT_PUBLIC_API_URL` is wrong or missing. Fix it in Vercel and **redeploy**. |
| Vercel build fails with "No Next.js version detected" | **Root Directory** isn't set to `webapp/web` (section 3). |
| VPS disk is filling up | `docker image prune -f` removes old images. The deploy already does this after each update. |
