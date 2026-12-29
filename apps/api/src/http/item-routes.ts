import type { DecisionInput, ItemService } from "factory/discovery/application/item-service.js";
import type { FastifyInstance } from "fastify";
import { decisionBody, itemParams, newItemBody } from "./item-schemas.js";

interface ById {
  Params: { id: string };
}
const ACCEPTED = 202;

/** The caller must set `request.user` first. */
export function addItemRoutes(app: FastifyInstance, items: ItemService): void {
  addReadRoutes(app, items);
  addChangeRoutes(app, items);
}

function addReadRoutes(app: FastifyInstance, items: ItemService): void {
  const schema = { params: itemParams };
  app.get("/items", (request) => items.list(request.user));
  app.get<ById>("/items/:id", { schema }, (request) => items.view(request.user, request.params.id));
  app.get<ById>("/items/:id/requirements", { schema }, async (request, reply) => {
    const document = await items.requirements(request.user, request.params.id);
    return reply.type("text/markdown; charset=utf-8").send(document);
  });
}

function addChangeRoutes(app: FastifyInstance, items: ItemService): void {
  app.post<{ Body: { request: string } }>("/items", { schema: { body: newItemBody } }, async (request, reply) => {
    reply.code(ACCEPTED);
    return items.create(request.user, request.body.request.trim());
  });
  const decisionSchema = { params: itemParams, body: decisionBody };
  app.post<ById & { Body: DecisionInput }>(
    "/items/:id/decisions",
    { schema: decisionSchema },
    async (request, reply) => {
      reply.code(ACCEPTED);
      return items.decide(request.user, request.params.id, request.body);
    },
  );
  app.post<ById>("/items/:id/cancel", { schema: { params: itemParams } }, (request) =>
    items.cancel(request.user, request.params.id),
  );
  app.post<ById>("/items/:id/retry", { schema: { params: itemParams } }, async (request, reply) => {
    reply.code(ACCEPTED);
    return items.retry(request.user, request.params.id);
  });
}
