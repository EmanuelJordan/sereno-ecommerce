-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'EXTRAVIADO';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "shipDeadlineAt" TIMESTAMP(3);
