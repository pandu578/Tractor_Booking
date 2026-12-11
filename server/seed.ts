import bcrypt from 'bcryptjs';
import { hashDigest } from './middleware/auth.ts';
import { User } from './models/User.ts';
import { Service } from './models/Service.ts';
import { TractorSettings } from './models/TractorSettings.ts';

export function normalizeIndianMobile(input: string | undefined): string {
  const digits = String(input ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export async function ensureDefaultServicesAndSettings(): Promise<void> {
  const defaultServices = [
    {
      name: 'Ploughing',
      hourlyRate: 1000,
      description:
        'Deep primary soil tilling and furrow preparation with Massey Ferguson 745 heavy-duty cultivator plough.',
      isActive: true,
    },
    {
      name: 'Rotavator',
      hourlyRate: 1000,
      description:
        'High-precision rotary tilling for fine seedbed preparation, weed pulverization, and moisture retention.',
      isActive: true,
    },
  ];

  for (const svc of defaultServices) {
    await Service.findOneAndUpdate(
      { name: svc.name },
      { $setOnInsert: svc },
      { upsert: true, returnDocument: 'after' }
    );
  }

  await TractorSettings.findOneAndUpdate(
    { key: 'massey-ferguson-745' },
    {
      $setOnInsert: {
        key: 'massey-ferguson-745',
        tractorModel: 'Massey Ferguson 745',
        isAvailable: true,
        availabilityNote: 'Ready for field bookings across local villages.',
      },
    },
    { upsert: true, returnDocument: 'after' }
  );
}

export async function seedFromEnvironment(): Promise<{
  servicesSeeded: number;
  ownerConfigured: boolean;
  driverConfigured: boolean;
}> {
  await ensureDefaultServicesAndSettings();

  let ownerConfigured = Boolean(await User.findOne({ role: 'owner' }).select('_id').lean());
  let driverConfigured = Boolean(
    await User.findOne({ role: 'driver', isActive: true }).select('_id').lean()
  );

  const ownerEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const ownerPassword = process.env.OWNER_PASSWORD?.trim();
  const rawOwnerName = process.env.OWNER_NAME?.trim() ?? '';
  const ownerName = rawOwnerName.length >= 2 ? rawOwnerName : 'Vijay Owner';

  if (
    ownerEmail &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail) &&
    ownerPassword &&
    !ownerConfigured
  ) {
    const passwordHash = await bcrypt.hash(ownerPassword, 12);
    await User.create({
      name: ownerName,
      email: ownerEmail,
      passwordHash,
      lastSyncedEnvPasswordDigest: hashDigest(ownerPassword),
      role: 'owner',
      isActive: true,
    });
    ownerConfigured = true;
  }

  const driverMobile = normalizeIndianMobile(process.env.DRIVER_MOBILE);
  const driverPassword = process.env.DRIVER_PASSWORD?.trim();
  const rawDriverName = process.env.DRIVER_NAME?.trim() ?? '';
  const driverName = rawDriverName.length >= 2 ? rawDriverName : 'Field Driver';

  if (driverMobile && /^\d{10}$/.test(driverMobile) && driverPassword && !driverConfigured) {
    const passwordHash = await bcrypt.hash(driverPassword, 12);
    await User.create({
      name: driverName,
      mobile: driverMobile,
      passwordHash,
      role: 'driver',
      isActive: true,
    });
    driverConfigured = true;
  }

  const servicesSeeded = await Service.countDocuments();
  return { servicesSeeded, ownerConfigured, driverConfigured };
}
