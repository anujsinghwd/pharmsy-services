import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/db/prisma.js';

export async function ensureDefaultSuperAdmin() {
  const username = process.env.SUPER_ADMIN_USERNAME ?? 'superadmin';
  const password = process.env.SUPER_ADMIN_PASSWORD ?? 'SuperAdmin@123';
  const fullName = process.env.SUPER_ADMIN_NAME ?? 'Platform Super Admin';
  const email = process.env.SUPER_ADMIN_EMAIL ?? 'admin@meddesk.local';

  const passwordHash = await bcrypt.hash(password, 10);

  const admin = await prisma.superAdmin.upsert({
    where: { username },
    update: {
      fullName,
      email,
      isActive: true,
    },
    create: {
      fullName,
      username,
      email,
      passwordHash,
      isActive: true,
    },
  });

  console.log(`Super Admin ready: username="${admin.username}" (id=${admin.id})`);
  return admin;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  ensureDefaultSuperAdmin()
    .then(async () => {
      await prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error('Failed to seed super admin:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
