-- AlterTable
ALTER TABLE "Reminder" ADD COLUMN "notifiedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Reminder_dueAt_completedAt_notifiedAt_idx" ON "Reminder"("dueAt", "completedAt", "notifiedAt");
