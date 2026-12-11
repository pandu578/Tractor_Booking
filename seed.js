import 'dotenv/config';
import { connectDatabase, disconnectDatabase } from './server/db.ts';
import { seedFromEnvironment } from './server/seed.ts';

async function runSeed() {
  try {
    await connectDatabase();
    const result = await seedFromEnvironment();
    console.log(
      `Vijay Tractor Service seed complete — Services: ${result.servicesSeeded}, Owner configured: ${result.ownerConfigured}, Driver configured: ${result.driverConfigured}`
    );
  } finally {
    await disconnectDatabase();
  }
}

runSeed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
