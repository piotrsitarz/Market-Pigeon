// Client generation only; deliberately no dotenv/application datasource.
import { defineConfig } from "prisma/config";

export default defineConfig({ schema: "prisma/schema.prisma" });
