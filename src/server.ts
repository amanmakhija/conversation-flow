import "dotenv/config";
import app from "./app";
import connectDB from "./config/database";
import logger from "./utils/logger";

const PORT = parseInt(process.env.APP_PORT ?? "3000", 10);

const startServer = async (): Promise<void> => {
  await connectDB();

  const server = app.listen(PORT, () => {
    logger.info(
      `Server running on port ${PORT} [${process.env.NODE_ENV ?? "development"}]`,
    );
  });

  const shutdown = (signal: string): void => {
    logger.info(`${signal} received. Shutting down gracefully...`);
    server.close(() => {
      logger.info("HTTP server closed.");
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  process.on("unhandledRejection", (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack : undefined;
    logger.error("Unhandled promise rejection", { error: message, stack });
    shutdown("UNHANDLED_REJECTION");
  });
};

startServer();
