import type { OpenAPIV3 } from 'openapi-types';
import { pingDocs } from './ping.docs.ts';

export const swaggerSpec: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: {
    title: 'Ledger API',
    version: '1.0.0',
  },
  servers: [{ url: '/api' }],
  paths: {
    ...pingDocs,
  },
};
