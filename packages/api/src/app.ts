import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { anthropicClient, copilotClient, type AiClient } from '@jtd/ai';
import type { Registry } from '@jtd/core';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Config } from './config.ts';
import { requestError } from './errors.ts';
import { registerSourceParsers } from './input.ts';
import { openapi } from './openapi.ts';
import { RenderPool } from './pool.ts';
import { exportRoutes } from './routes/export.ts';
import { workbookRoutes, XLSX } from './routes/workbook.ts';
import { generateRoutes } from './routes/generate.ts';
import { metaRoutes } from './routes/meta.ts';
import { microsoftRoutes } from './routes/microsoft.ts';
import { renderRoutes } from './routes/render.ts';
import type { Route } from './routes/route.ts';
import { updateRoutes, type UpdateDeps } from './routes/update.ts';
import { validateRoutes } from './routes/validate.ts';
import { APP_ROOT, VERSION } from './version.ts';

/** REST API (URS-API-001) plus the built web app at `/` when available. */
export async function buildApp(cfg: Config, opts: { logger?: FastifyServerOptions['logger']; claude?: AiClient; copilot?: (token: string, timeZone?: string) => AiClient; signInFetch?: typeof fetch; update?: Partial<UpdateDeps> } = {}): Promise<FastifyInstance> {
  const reg = ((await import(cfg.registryModule)) as { createRegistry(): Registry }).createRegistry();
  const pool = new RenderPool(cfg.renderWorkers, cfg.renderTimeoutMs, { registryModule: cfg.registryModule, maxNodes: cfg.maxNodes, maxEdges: cfg.maxEdges });
  // Request bodies (diagram content) are never logged.
  const app = Fastify({ bodyLimit: cfg.bodyLimit, logger: opts.logger ?? false });
  app.removeContentTypeParser('text/plain');
  registerSourceParsers(app); // JSON, XML or YAML by Content-Type (URS-API-007)
  // A data workbook as the raw body (URS-API-020).
  app.addContentTypeParser([XLSX, 'application/octet-stream'], { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
  await app.register(fastifyMultipart, { limits: { files: cfg.ai.maxFiles, fileSize: cfg.ai.maxFileBytes, fieldSize: cfg.bodyLimit } });

  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
  });
  app.addHook('onClose', () => pool.close());
  app.setErrorHandler((e, _req, reply) => {
    const { status, diagnostics } = requestError(e);
    if (status >= 500) app.log.error(e);
    return reply.code(status).send({ diagnostics });
  });

  // Tests inject a mock; otherwise the SDK client exists only when credentials are configured (URS-API-015).
  const claude = opts.claude ?? (cfg.ai.enabled ? anthropicClient({ model: cfg.ai.model, effort: cfg.ai.effort, fallbacks: cfg.ai.fallbacks, maxTokens: cfg.ai.maxOutputTokens }) : undefined);
  const cp = cfg.ai.copilot;
  const copilot = cp && (opts.copilot ?? ((token: string, timeZone?: string) => copilotClient({ token, baseUrl: cp.graphUrl, ...(timeZone && { timeZone }) })));
  const ctx = { reg, pool, ai: cfg.ai, ...(claude && { claude }), ...(copilot && { copilot }) };
  const routes: Route[] = [...metaRoutes(ctx), ...validateRoutes(ctx), ...renderRoutes(ctx), ...exportRoutes(ctx), ...workbookRoutes(ctx), ...generateRoutes(ctx), ...microsoftRoutes(cfg.ai.copilot, opts.signInFetch), ...updateRoutes({ env: process.env, root: APP_ROOT, version: VERSION, fetch, ...opts.update })];
  let doc: object | undefined;
  routes.push({ method: 'GET', url: '/v1/openapi.json', summary: 'This document.', responses: { 200: 'OpenAPI 3.1' }, handler: async () => (doc ??= openapi(routes, reg)) });
  for (const r of routes) app.route({ method: r.method, url: r.url, handler: r.handler });

  if (cfg.webDist) await app.register(fastifyStatic, { root: cfg.webDist });
  return app;
}
