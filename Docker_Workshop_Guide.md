# Docker Workshop — Containerizing a Node.js App

**Goal:** By the end of this workshop, you'll have taken a plain Node.js/Express app, containerized it with a Dockerfile, and wired it up to a Redis cache using Docker Compose — all running locally in a few commands.

**Time:** ~45–60 minutes
**You'll need:** Docker Desktop installed and running ([docker.com/get-started](https://www.docker.com/get-started)), a terminal, and a code editor.

Check your install before starting:

```bash
docker --version
docker compose version
```

---

## Part 0 — What we're building

A tiny Express web app with two routes:

- `GET /` → returns a welcome message and the container's hostname (so you can *see* isolation in action)
- `GET /visits` → increments and returns a visit counter stored in Redis (so you can *see* multi-container networking in action)

We'll containerize it in three stages:

1. Run the app normally (no Docker) — baseline
2. Containerize just the app with a `Dockerfile`
3. Add Redis and connect the two containers with `docker compose`

---

## Part 1 — Project setup (no Docker yet)

Create a project folder and initialize it:

```bash
mkdir docker-workshop && cd docker-workshop
npm init -y
npm install express redis
```

Create **`server.js`**:

```javascript
const express = require("express");
const os = require("os");
const { createClient } = require("redis");

const app = express();
const PORT = 3000;
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

const redisClient = createClient({ url: REDIS_URL });
redisClient.on("error", (err) => console.error("Redis error:", err.message));

app.get("/", (req, res) => {
  res.json({
    message: "Hello from inside a container!",
    hostname: os.hostname(),
  });
});

app.get("/visits", async (req, res) => {
  try {
    if (!redisClient.isOpen) await redisClient.connect();
    const visits = await redisClient.incr("visits");
    res.json({ visits });
  } catch (err) {
    res.status(500).json({ error: "Could not reach Redis", details: err.message });
  }
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
```

Update **`package.json`** — add a start script:

```json
"scripts": {
  "start": "node server.js"
}
```

Run it locally to confirm it works:

```bash
node server.js
```

Visit `http://localhost:3000` — you should see the welcome message. `/visits` will fail right now because there's no Redis running yet — that's expected. Stop the server (`Ctrl+C`) before moving on.

---

## Part 2 — Write the Dockerfile

Create a file named **`Dockerfile`** (no extension) in the project root:

```dockerfile
# 1. Start from a lightweight Node.js base image
FROM node:20-alpine

# 2. Set the working directory inside the container
WORKDIR /app

# 3. Copy dependency manifests first (better layer caching)
COPY package*.json ./

# 4. Install only production dependencies
RUN npm install --production

# 5. Copy the rest of the application code
COPY . .

# 6. Document the port the app listens on
EXPOSE 3000

# 7. Command to run when the container starts
CMD ["node", "server.js"]
```

**Why `COPY package*.json ./` before `COPY . .`?**
Docker caches each layer. If only your source code changes (not your dependencies), Docker reuses the cached `npm install` layer instead of reinstalling everything — builds go from minutes to seconds.

Create a **`.dockerignore`** file so build context stays small and clean:

```
node_modules
npm-debug.log
.git
.env
```

---

## Part 3 — Build and run the image

Build the image (the trailing `.` means "build context is this folder"):

```bash
docker build -t docker-workshop-app .
```

Confirm it exists:

```bash
docker images
```

Run a container from it, mapping your machine's port 3000 to the container's port 3000:

```bash
docker run -d -p 3000:3000 --name workshop-app docker-workshop-app
```

Check it's running and see the logs:

```bash
docker ps
docker logs workshop-app
```

Visit `http://localhost:3000` again. It works — but now it's running fully isolated inside a container, not on your host machine.

**Try this:** open a shell inside the running container and look around:

```bash
docker exec -it workshop-app sh
ls
hostname
exit
```

Notice the hostname matches what `/` returns in the browser — that's the container's own identity, separate from your laptop.

Stop and remove the container when you're ready to move on:

```bash
docker stop workshop-app
docker rm workshop-app
```

---

## Part 4 — Add Redis with Docker Compose

Running two containers by hand (app + Redis) and connecting them manually works, but it's fiddly. This is exactly what Compose is for.

Create **`docker-compose.yml`** in the project root:

```yaml
services:
  web:
    build: .
    ports:
      - "3000:3000"
    environment:
      REDIS_URL: redis://cache:6379
    depends_on:
      - cache

  cache:
    image: redis:7-alpine
    volumes:
      - redis-data:/data

volumes:
  redis-data:
```

A few things to notice:

- `build: .` — Compose builds the `web` service from your local `Dockerfile`, instead of pulling a prebuilt image.
- `cache` — this is the *service name*, and it doubles as the hostname the `web` container uses to reach Redis (`redis://cache:6379`). No IP addresses needed — Compose sets up an internal network automatically.
- `depends_on` — starts `cache` before `web`.
- `volumes` — gives Redis's data folder a named volume, so cached data survives container restarts.

Bring the whole stack up:

```bash
docker compose up -d
```

Check both containers are running:

```bash
docker compose ps
```

Now visit:

- `http://localhost:3000/` → welcome message
- `http://localhost:3000/visits` → refresh a few times and watch the counter increment — that number is being stored in the `cache` container, reached over the network by service name

Watch logs from both services at once:

```bash
docker compose logs -f
```

Tear it all down:

```bash
docker compose down
```

**Try this:** run `docker compose up -d` again, hit `/visits` a couple of times, then `docker compose down` and `docker compose up -d` once more. The visit count *persists* — because it lives in the named volume, not inside the disposable `cache` container.

---

## Part 5 — Talking points while you demo

| Moment | What to call out |
|---|---|
| `docker build` | Layers being built step by step — point out the cached steps on a rebuild |
| `docker run -p 3000:3000` | The port mapping — container's internal port vs. your machine's port |
| `docker exec -it ... sh` | You're inside an isolated filesystem — different hostname, different `ls` |
| `docker compose up` | One command started two services and networked them automatically |
| `cache` as a hostname | No IP addresses — Docker's internal DNS resolves service names |
| Volume persistence | Data survives `down` + `up` because it isn't stored *in* the container |

---

## Troubleshooting

- **`port is already allocated`** → something else is using port 3000. Stop it, or map to a different host port: `-p 3001:3000`.
- **`Cannot connect to the Docker daemon`** → Docker Desktop isn't running — start it first.
- **Code changes aren't showing up** → you need to rebuild: `docker compose up -d --build` (Compose won't rebuild automatically unless you pass `--build`).
- **`/visits` returns a Redis connection error under Compose** → double-check the service name in `docker-compose.yml` matches `REDIS_URL` (`cache`), and that `cache` started (`docker compose ps`).

---

## Cleanup

When you're completely done:

```bash
docker compose down -v      # -v also removes the named volume
docker rmi docker-workshop-app
```

## Stretch goals (if time allows)

- Add a `HEALTHCHECK` instruction to the Dockerfile so Docker knows when the app is actually ready.
- Use a multi-stage build to keep the final image smaller (build stage installs devDependencies and runs tests; final stage copies only what's needed to run).
- Add a `.env` file and reference it from `docker-compose.yml` with `env_file:` instead of hardcoding `REDIS_URL`.
- Push your image to Docker Hub: `docker tag docker-workshop-app <your-username>/docker-workshop-app` then `docker push <your-username>/docker-workshop-app`.
