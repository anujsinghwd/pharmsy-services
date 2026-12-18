import { prisma, type DbClient } from '../../db/prisma.js';

export const healthRepository = {
  ping(db: DbClient = prisma) {
    return db.$queryRaw`SELECT 1`;
  },
};
