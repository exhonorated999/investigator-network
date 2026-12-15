-- AlterTable
ALTER TABLE "BoardPost" ADD COLUMN     "cohort" TEXT;

-- AlterTable
ALTER TABLE "Enrollment" ADD COLUMN     "cohort" TEXT;

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "cohort" TEXT;

-- CreateIndex
CREATE INDEX "BoardPost_courseId_cohort_idx" ON "BoardPost"("courseId", "cohort");
