import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createVibeQueueServer } from "./server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env"), override: true });

const PORT = Number(process.env.PORT ?? 4000);
const { app } = await createVibeQueueServer();

await app.listen({ port: PORT, host: "0.0.0.0" });
app.log.info(`VibeQueue server running on http://localhost:${PORT}`);
