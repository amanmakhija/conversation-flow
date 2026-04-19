// docker/mongo-init.js
// Runs once on first container start to create the app-level DB user.
// The root user (set via MONGO_INITDB_ROOT_*) is only used for admin tasks.

db = db.getSiblingDB(process.env.MONGO_INITDB_DATABASE || "conversation_flow");

db.createUser({
  user: process.env.MONGO_APP_USER || "cfuser",
  pwd: process.env.MONGO_APP_PASSWORD || "cfpassword",
  roles: [
    {
      role: "readWrite",
      db: process.env.MONGO_INITDB_DATABASE || "conversation_flow",
    },
  ],
});

print(
  "✓ App user created for database: " +
    (process.env.MONGO_INITDB_DATABASE || "conversation_flow"),
);
