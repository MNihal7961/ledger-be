import cors from 'cors';
import express from 'express';
import { errorHandler, notFound } from './middlewares/error.middleware.ts';
import { requestLogger } from './middlewares/requestLogger.middleware.ts';
import routes from './routes/index.ts';

const app = express();

app.use(requestLogger);
app.use(cors());
app.use(express.json());

app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);

export default app;
