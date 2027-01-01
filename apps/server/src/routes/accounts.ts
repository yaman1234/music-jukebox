import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AccountInfo } from "@vibequeue/shared";
import type { PostgresPersistence } from "../db/postgres.js";
import type { AccountService } from "../services/accounts.js";
import type { RoomStore } from "../store/roomStore.js";

export function readBearerToken(req: FastifyRequest): string | undefined {
  return req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
}

export function registerAccountRoutes(
  app: FastifyInstance,
  accounts: AccountService,
  store: RoomStore,
  db: PostgresPersistence
): void {
  const requireAccount = async (
    req: FastifyRequest,
    reply: FastifyReply
  ): Promise<AccountInfo | null> => {
    const account = await accounts.resolve(readBearerToken(req));
    if (!account) void reply.code(401).send({ error: "Please sign in again" });
    return account;
  };

  app.post<{ Body: Record<string, unknown> | null }>("/api/auth/signup", async (req, reply) => {
    const res = await accounts.signUp(req.body ?? {});
    if ("error" in res) return reply.code(res.status).send({ error: res.error });
    return reply.code(201).send(res);
  });

  app.post<{ Body: Record<string, unknown> | null }>("/api/auth/login", async (req, reply) => {
    const res = await accounts.signIn(req.body ?? {});
    if ("error" in res) return reply.code(res.status).send({ error: res.error });
    return reply.send(res);
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const token = readBearerToken(req);
    if (token) await accounts.signOut(token);
    return reply.send({ ok: true });
  });

  app.get("/api/me", async (req, reply) => {
    const account = await requireAccount(req, reply);
    return account ? reply.send({ account }) : reply;
  });

  app.get("/api/me/rooms", async (req, reply) => {
    const account = await requireAccount(req, reply);
    if (!account) return reply;
    const rooms = (await db.listOwnedRooms(account.id)) ?? store.listOwnedRooms(account.id);
    return reply.send({ rooms });
  });

  app.post<{ Body: { add?: unknown; remove?: unknown } | null }>(
    "/api/me/favorites/sync",
    async (req, reply) => {
      const account = await requireAccount(req, reply);
      if (!account) return reply;
      const favorites = await accounts.syncFavorites(
        account.id,
        req.body?.add,
        req.body?.remove
      );
      return reply.send({ favorites });
    }
  );
}
