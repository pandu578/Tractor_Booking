import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/User.ts';
import { normalizeIndianMobile } from '../seed.ts';
import {
  clearAuthCookie,
  createRateLimiter,
  hashDigest,
  requireAuth,
  setAuthCookie,
  signAuthToken,
  timingSafeEqualString,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';

export const authRouter = Router();

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
});

const resetRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  message: 'Too many password reset attempts. Please wait 15 minutes and try again.',
});

export function normalizeRecoveryKey(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

const setupOwnerSchema = z.object({
  name: z.string().trim().min(2, 'Owner name must be at least 2 characters').max(100),
  email: z.string().trim().email('Enter a valid email address').max(150),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  driverName: z.string().trim().min(2).max(100).optional().or(z.literal('')),
  driverMobile: z
    .string()
    .trim()
    .transform((v) => (v ? normalizeIndianMobile(v) : ''))
    .refine((v) => v === '' || /^\d{10}$/.test(v), 'Driver mobile must be 10 digits')
    .optional()
    .default(''),
  driverPassword: z.string().min(6).max(128).optional().or(z.literal('')),
});

const ownerLoginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const driverLoginSchema = z.object({
  mobile: z
    .string()
    .trim()
    .transform((v) => normalizeIndianMobile(v))
    .refine((v) => /^\d{10}$/.test(v), 'Enter a valid 10-digit mobile number'),
  password: z.string().min(1, 'Password is required'),
});

const ownerForgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  recoveryKey: z.string().trim().min(6, 'Enter your Owner Recovery Key').max(128),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

authRouter.get('/bootstrap-status', async (_req, res) => {
  try {
    const [owner, driverCount] = await Promise.all([
      User.findOne({ role: 'owner' }).select('_id recoveryKeyHash').lean(),
      User.countDocuments({ role: 'driver', isActive: true }),
    ]);
    const envRecoveryCode = process.env.OWNER_RECOVERY_CODE?.trim() ?? '';
    res.json({
      ownerInitialized: Boolean(owner),
      driverInitialized: driverCount > 0,
      ownerRecoveryConfigured: Boolean(owner?.recoveryKeyHash) || envRecoveryCode.length >= 6,
    });
  } catch (err) {
    console.error('Bootstrap status error:', err);
    res.status(500).json({ error: 'Unable to check system initialization status.' });
  }
});

authRouter.post('/setup-owner', async (req, res) => {
  try {
    const existingOwner = await User.findOne({ role: 'owner' }).select('_id').lean();
    if (existingOwner) {
      res.status(403).json({
        error: 'The single Owner account is already configured. Please sign in instead.',
      });
      return;
    }

    const parsed = setupOwnerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid setup details.' });
      return;
    }

    const { name, email, password, driverName, driverMobile, driverPassword } = parsed.data;
    const ownerHash = await bcrypt.hash(password, 12);
    const envOwnerPassword = process.env.OWNER_PASSWORD?.trim();

    const owner = await User.create({
      name,
      email: email.toLowerCase(),
      passwordHash: ownerHash,
      lastSyncedEnvPasswordDigest: envOwnerPassword ? hashDigest(envOwnerPassword) : null,
      role: 'owner',
      isActive: true,
    });

    let driverCreated = false;
    if (driverMobile && driverPassword) {
      const existingDriver = await User.findOne({ role: 'driver', isActive: true })
        .select('_id')
        .lean();
      if (!existingDriver) {
        const driverHash = await bcrypt.hash(driverPassword, 12);
        await User.create({
          name: driverName && driverName.length >= 2 ? driverName : 'Field Driver',
          mobile: driverMobile,
          passwordHash: driverHash,
          role: 'driver',
          isActive: true,
        });
        driverCreated = true;
      }
    }

    const token = signAuthToken(owner);
    setAuthCookie(req, res, token);
    res.status(201).json({
      token,
      driverCreated,
      user: {
        id: String(owner._id),
        name: owner.name,
        email: owner.email,
        role: owner.role,
      },
    });
  } catch (err: unknown) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code === 11000) {
      res.status(409).json({
        error: 'An Owner account already exists or email/mobile is already in use.',
      });
      return;
    }
    console.error('Setup owner error:', err);
    res.status(500).json({ error: 'Failed to initialize Owner account.' });
  }
});

authRouter.post('/owner/login', loginRateLimiter, async (req, res) => {
  try {
    const parsed = ownerLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credentials.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const { password } = parsed.data;

    let owner = await User.findOne({ role: 'owner' });

    // 1. Primary authentication against stored bcrypt password hash
    if (owner && owner.email === email) {
      if (!owner.isActive) {
        res.status(403).json({ error: 'Owner account is currently inactive.' });
        return;
      }
      const valid = await bcrypt.compare(password, owner.passwordHash);
      if (valid) {
        const token = signAuthToken(owner);
        setAuthCookie(req, res, token);
        res.json({
          token,
          user: {
            id: String(owner._id),
            name: owner.name,
            email: owner.email,
            role: owner.role,
          },
        });
        return;
      }
    }

    // 2. Environment-secret bootstrap / explicit Secrets recovery
    // Only applies if no owner exists yet OR if OWNER_PASSWORD in Secrets was changed to a new value
    const envOwnerEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
    const envOwnerPassword = process.env.OWNER_PASSWORD?.trim();
    const rawOwnerName = process.env.OWNER_NAME?.trim() ?? '';
    const envOwnerName = rawOwnerName.length >= 2 ? rawOwnerName : 'Vijay Owner';

    if (
      envOwnerEmail &&
      envOwnerPassword &&
      email === envOwnerEmail &&
      timingSafeEqualString(password, envOwnerPassword)
    ) {
      const envDigest = hashDigest(envOwnerPassword);
      const envPasswordWasUpdated = !owner || owner.lastSyncedEnvPasswordDigest !== envDigest;

      if (envPasswordWasUpdated) {
        const passwordHash = await bcrypt.hash(envOwnerPassword, 12);
        if (!owner) {
          owner = await User.create({
            name: envOwnerName,
            email: envOwnerEmail,
            passwordHash,
            lastSyncedEnvPasswordDigest: envDigest,
            role: 'owner',
            isActive: true,
          });
        } else {
          owner.email = envOwnerEmail;
          owner.passwordHash = passwordHash;
          owner.lastSyncedEnvPasswordDigest = envDigest;
          owner.isActive = true;
          await owner.save();
        }

        const token = signAuthToken(owner);
        setAuthCookie(req, res, token);
        res.json({
          token,
          user: {
            id: String(owner._id),
            name: owner.name,
            email: owner.email,
            role: owner.role,
          },
        });
        return;
      }
    }

    res.status(401).json({ error: 'Invalid owner email or password.' });
  } catch (err) {
    console.error('Owner login error:', err);
    res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

authRouter.post('/owner/forgot-password', resetRateLimiter, async (req, res) => {
  try {
    const parsed = ownerForgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reset details.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const { recoveryKey, newPassword } = parsed.data;

    const owner = await User.findOne({ role: 'owner' });
    if (!owner || owner.email !== email) {
      res.status(401).json({ error: 'Invalid owner email or recovery key.' });
      return;
    }

    let recoveryVerified = false;
    if (owner.recoveryKeyHash) {
      recoveryVerified = await bcrypt.compare(
        normalizeRecoveryKey(recoveryKey),
        owner.recoveryKeyHash
      );
    }

    const envRecoveryCode = process.env.OWNER_RECOVERY_CODE?.trim() ?? '';
    if (!recoveryVerified && envRecoveryCode.length >= 6) {
      recoveryVerified =
        timingSafeEqualString(recoveryKey.trim(), envRecoveryCode) ||
        timingSafeEqualString(
          normalizeRecoveryKey(recoveryKey),
          normalizeRecoveryKey(envRecoveryCode)
        );
    }

    if (!recoveryVerified) {
      res.status(401).json({ error: 'Invalid owner email or recovery key.' });
      return;
    }

    const envOwnerPassword = process.env.OWNER_PASSWORD?.trim();
    owner.passwordHash = await bcrypt.hash(newPassword, 12);
    owner.passwordChangedAt = new Date();
    owner.isActive = true;
    if (envOwnerPassword) {
      owner.lastSyncedEnvPasswordDigest = hashDigest(envOwnerPassword);
    }
    await owner.save();

    clearAuthCookie(req, res);
    res.json({
      message: 'Owner password has been reset successfully. You can now sign in with your new password.',
    });
  } catch (err) {
    console.error('Owner forgot password error:', err);
    res.status(500).json({ error: 'Unable to reset password right now.' });
  }
});

authRouter.post('/driver/login', loginRateLimiter, async (req, res) => {
  try {
    const parsed = driverLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credentials.' });
      return;
    }

    const { mobile, password } = parsed.data;
    let driver = await User.findOne({ mobile, role: 'driver' });

    if (driver) {
      if (!driver.isActive) {
        res.status(403).json({
          error: 'Your driver account is currently inactive. Ask the Owner to reactivate it.',
        });
        return;
      }

      const valid = await bcrypt.compare(password, driver.passwordHash);
      if (valid) {
        const token = signAuthToken(driver);
        setAuthCookie(req, res, token);
        res.json({
          token,
          user: {
            id: String(driver._id),
            name: driver.name,
            mobile: driver.mobile,
            role: driver.role,
          },
        });
        return;
      }
    }

    // Check configured environment Driver credentials
    const envDriverMobile = normalizeIndianMobile(process.env.DRIVER_MOBILE);
    const envDriverPassword = process.env.DRIVER_PASSWORD?.trim();
    const rawDriverName = process.env.DRIVER_NAME?.trim() ?? '';
    const envDriverName = rawDriverName.length >= 2 ? rawDriverName : 'Field Driver';

    if (
      envDriverMobile &&
      /^\d{10}$/.test(envDriverMobile) &&
      envDriverPassword &&
      mobile === envDriverMobile &&
      timingSafeEqualString(password, envDriverPassword)
    ) {
      const existingDriver = driver ?? (await User.findOne({ role: 'driver' }));
      if (!existingDriver) {
        const passwordHash = await bcrypt.hash(envDriverPassword, 12);
        driver = await User.create({
          name: envDriverName,
          mobile: envDriverMobile,
          passwordHash,
          role: 'driver',
          isActive: true,
        });
      } else if (!existingDriver.isActive) {
        res.status(403).json({
          error: 'Your driver account is currently inactive. Ask the Owner to reactivate it.',
        });
        return;
      } else {
        existingDriver.mobile = envDriverMobile;
        existingDriver.passwordHash = await bcrypt.hash(envDriverPassword, 12);
        await existingDriver.save();
        driver = existingDriver;
      }

      const token = signAuthToken(driver);
      setAuthCookie(req, res, token);
      res.json({
        token,
        user: {
          id: String(driver._id),
          name: driver.name,
          mobile: driver.mobile,
          role: driver.role,
        },
      });
      return;
    }

    res.status(401).json({ error: 'Invalid driver mobile number or password.' });
  } catch (err) {
    console.error('Driver login error:', err);
    res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

authRouter.post('/logout', (req, res) => {
  clearAuthCookie(req, res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.authUser });
});
