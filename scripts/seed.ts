import "dotenv/config";
import { getPool } from "../src/server/db";
import { seedDatabase } from "../src/server/db/seed";

async function main() {
  const report = await seedDatabase();
  console.log(
    `Seed complete: ${report.restaurantCount} restaurants, ${report.dishCount} dishes, ${report.flaggedInjections} flagged injected descriptions.`
  );
  await getPool().end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
