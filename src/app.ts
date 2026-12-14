import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.ts";
import { swaggerSpec } from "./docs/swagger.ts";
import { errorHandler, notFound } from "./middlewares/error.middleware.ts";
import { requestLogger } from "./middlewares/requestLogger.middleware.ts";
import routes from "./routes/index.ts";

const app = express();

app.set("trust proxy", env.trustProxy);

app.use(requestLogger);
app.use(cors({ origin: env.corsOrigins, credentials: true }));
app.use(express.json());
app.use(cookieParser());

app.get("/api-docs.json", (_req, res) => {
  res.json(swaggerSpec);
});
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.use("/api", routes);

app.use(notFound);
app.use(errorHandler);

export default app;
