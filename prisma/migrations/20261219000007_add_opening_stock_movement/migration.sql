-- AlterEnum: Add OPENING_STOCK for initial shelf inventory onboarding without creating supplier payables
ALTER TYPE "MovementType" ADD VALUE IF NOT EXISTS 'OPENING_STOCK';
