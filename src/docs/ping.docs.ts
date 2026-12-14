import type { OpenAPIV3 } from "openapi-types";

export const pingDocs: OpenAPIV3.PathsObject = {
  "/ping": {
    get: {
      tags: ["Health"],
      summary: "Health check",
      responses: {
        200: {
          description: "Server is up",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  message: { type: "string", example: "pong" },
                  timestamp: { type: "string", format: "date-time" },
                },
              },
            },
          },
        },
      },
    },
  },
};
