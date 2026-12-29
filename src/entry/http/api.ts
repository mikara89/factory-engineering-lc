import Fastify, { type FastifyInstance } from "fastify";
import type { SignIn } from "../../access/ports/sign-in.js";
import { ItemNotFound, NotAllowedNow } from "../../discovery/application/errors.js";
import type { ItemService } from "../../discovery/application/item-service.js";
import { addItemRoutes } from "./item-routes.js";

declare module "fastify" {
  interface FastifyRequest {
    /** The signed-in user. */
    user: string;
  }
}

export interface ApiParts {
  readonly items: ItemService;
  readonly signIn: SignIn;
  /** Fails when the service cannot work. */
  readonly checkHealth: () => Promise<unknown>;
}

export function buildApi({ items, signIn, checkHealth }: ApiParts): FastifyInstance {
  const app = Fastify({
    bodyLimit: 128 * 1024,
    // Refuse unknown fields. Fastify removes them by default, and the user would not know.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });
  reportErrors(app);
  app.get("/health", async () => {
    await checkHealth();
    return { status: "ok" };
  });
  app.register(async (signedIn) => {
    requireSignIn(signedIn, signIn);
    addItemRoutes(signedIn, items);
  });
  return app;
}

function requireSignIn(app: FastifyInstance, signIn: SignIn): void {
  app.decorateRequest("user", "");
  app.addHook("onRequest", async (request, reply) => {
    const user = await signIn.userOf(request.headers.authorization);
    if (user === undefined) {
      return reply.code(401).send({ error: "sign in first" });
    }
    request.user = user;
  });
}

function reportErrors(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: "not found" }));
  app.setErrorHandler((error: Error, _request, reply) => {
    const status = statusCodeOf(error);
    if (status >= 500) {
      console.error(error);
      return reply.code(status).send({ error: "internal error" });
    }
    return reply.code(status).send({ error: error.message });
  });
}

function statusCodeOf(error: Error & { statusCode?: number }): number {
  if (error instanceof ItemNotFound) {
    return 404;
  }
  if (error instanceof NotAllowedNow) {
    return 409;
  }
  return error.statusCode ?? 500;
}
