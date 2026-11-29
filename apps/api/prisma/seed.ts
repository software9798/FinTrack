import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { parseMysqlDatabaseUrl } from '../src/config/env';
import { hashPassword } from '../src/utils/security';

dotenv.config();

async function seed() {
  const { url: databaseUrl, invalidReason } = parseMysqlDatabaseUrl(process.env.DATABASE_URL);
  if (!databaseUrl) {
    throw new Error(
      invalidReason ||
        'DATABASE_URL is not configured. Set a valid mysql:// DATABASE_URL in .env before running db:seed.'
    );
  }

  const seedPassword = process.env.FINTRACK_SEED_PASSWORD;
  if (!seedPassword || seedPassword.length < 8) {
    throw new Error(
      'Set FINTRACK_SEED_PASSWORD (min 8 chars) in your local environment before seeding.'
    );
  }

  const prisma = new PrismaClient({
    datasources: {
      db: { url: databaseUrl },
    },
  });
  try {
    const passwordHash = await hashPassword(seedPassword);

    await prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { email: 'owner@fintrack.local' },
        update: {},
        create: {
          email: 'owner@fintrack.local',
          passwordHash,
          profile: {
            create: {
              fullName: 'Saurabh Kumar',
              preferredCurrency: 'INR',
              planTier: 'PREMIUM',
            },
          },
        },
      });

      // Isolated Personal Workspace
      await tx.workspace.upsert({
        where: { slug: 'personal-finance-seed' },
        update: {},
        create: {
          ownerId: user.id,
          name: 'Personal Finance',
          slug: 'personal-finance-seed',
          type: 'PERSONAL',
          currencyCode: 'INR',
          members: { create: { userId: user.id, role: 'OWNER', status: 'ACTIVE' } },
          accounts: {
            create: [
              {
                name: 'HDFC Salary Account',
                institution: 'HDFC Bank',
                accountType: 'CHECKING',
                maskedNumber: '•••• 4821',
                currencyCode: 'INR',
                openingBalance: 245000,
                currentBalance: 245000,
              },
              {
                name: 'ICICI High-Yield Savings',
                institution: 'ICICI Bank',
                accountType: 'SAVINGS',
                maskedNumber: '•••• 9104',
                currencyCode: 'INR',
                openingBalance: 680000,
                currentBalance: 680000,
              },
            ],
          },
        },
      });

      // Isolated Business Workspace (ABC Technologies)
      await tx.workspace.upsert({
        where: { slug: 'abc-technologies-seed' },
        update: {},
        create: {
          ownerId: user.id,
          name: 'ABC Technologies',
          slug: 'abc-technologies-seed',
          type: 'BUSINESS',
          currencyCode: 'INR',
          members: { create: { userId: user.id, role: 'OWNER', status: 'ACTIVE' } },
          business: {
            create: {
              legalName: 'ABC Technologies Pvt Ltd',
              displayName: 'ABC Technologies',
              industry: 'B2B Cloud & Software Services',
              taxId: '29AABCA4821K1Z5',
              baseCurrency: 'INR',
            },
          },
          accounts: {
            create: [
              {
                name: 'HDFC Business Current',
                institution: 'HDFC Corporate',
                accountType: 'BUSINESS_CURRENT',
                maskedNumber: '•••• 7701',
                currencyCode: 'INR',
                openingBalance: 165000,
                currentBalance: 165000,
              },
              {
                name: 'ICICI Treasury Reserve',
                institution: 'ICICI Corporate',
                accountType: 'BUSINESS_RESERVE',
                maskedNumber: '•••• 4119',
                currencyCode: 'INR',
                openingBalance: 85000,
                currentBalance: 85000,
              },
            ],
          },
        },
      });
    });

    console.log('FinTrack MySQL seed completed for Personal Finance and ABC Technologies.');
  } finally {
    await prisma.$disconnect();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
