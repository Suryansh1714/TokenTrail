import "dotenv/config";
import { config as loadEnv } from "dotenv";
import path from "node:path";
import { app } from "./app";

// Load .env.local when running locally in Node.js (ignored if absent)
loadEnv({ path: path.resolve(process.cwd(), ".env.local"), override: false });

const port = Number(process.env.PORT ?? "3000") || 3000;

app.listen(port, () => {
  console.log(`TokenTrail Node.js server listening on http://localhost:${port}`);
});
