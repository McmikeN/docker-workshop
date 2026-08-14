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