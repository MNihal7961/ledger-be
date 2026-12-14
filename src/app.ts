import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './docs/swagger.ts';
import { errorHandler, notFound } from './middlewares/error.middleware.ts';
import { requestLogger } from './middlewares/requestLogger.middleware.ts';
import routes from './routes/index.ts';

const app = express();

app.use(requestLogger);
app.use(cors());
app.use(express.json());

app.get('/api-docs.json', (_req, res) => {
  res.json(swaggerSpec);
});
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);

export default app;
